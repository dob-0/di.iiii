"""picture: words to a picture. FLUX.2 [klein] 4B (distilled) in ComfyUI, pinned.

The graph follows the official ComfyUI template "Text to Image (FLUX.2 Klein 4B Distilled)"
(Comfy-Org/workflow_templates@be42bbea934d80421cbb5b3c3959850af54f46bd,
templates/image_flux2_klein_text_to_image.json): 4 steps, cfg 1, euler, ConditioningZeroOut as negative.

This file also holds the ComfyUI layer the other picture kinds (edit, upscale, cutout, depth) share:
pinned ComfyUI image, weights at pinned revisions into the models volume, the local ComfyUI server,
and the web answer. (Proposal in the helper report: move it to a shared comfy.py next to common.py.)

Pure, GPU-free parts (tested in tests/test_picture.py): SHAPES, graph(), check_graph(), weight_target(),
output_file(), error_answer().
"""
import asyncio
import hashlib
import json
import os
import pathlib
import secrets
import subprocess
import sys
import time
import urllib.error
import urllib.request
import uuid

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from common import MODELS_DIR, BadRequest, answer_headers, check_request, load_kind, make_app  # noqa: E402

KEY = "picture"
KIND = load_kind(KEY)

# ---- pinned stack (checked 2026-12-07) -------------------------------------------------------------
COMFY_REPO = "https://github.com/Comfy-Org/ComfyUI"
COMFY_COMMIT = "237920dcce5b5c100e91789f9058c486ceeb60cc"  # master 2026-12-06T13:09:13Z
COMFY_DIR = "/root/comfy"
COMFY_PORT = 8188
TORCH = ["torch==2.14.1", "torchvision==0.29.1"]  # ComfyUI README: "cu130 or higher" on Nvidia
TORCH_INDEX = "https://download.pytorch.org/whl/cu130"  # Modal hosts: CUDA driver API 13.3
PY_PINS = ["huggingface_hub==2.6.0", "fastapi[standard]==0.165.2"]
SCALEDOWN_S = 90           # contract: 60-120 s
STARTUP_S = 1800           # first run fetches the weights into the volume

# ---- pure part -----------------------------------------------------------------------------------
SHAPES = {"square": (1024, 1024), "wide": (1344, 768), "tall": (768, 1344)}
STEPS = 4   # BFL card: num_inference_steps=4, guidance_scale=1.0; same in the ComfyUI template
CFG = 1.0


def flux_loaders(kind):
    """Loader nodes 1-3 for the FLUX.2 klein files of a kind (file names from kinds.d)."""
    names = {f["folder"]: pathlib.PurePosixPath(f["path"]).name for f in kind["model"]["files"]}
    return {
        "1": {"class_type": "UNETLoader", "inputs": {"unet_name": names["diffusion_models"], "weight_dtype": "default"}},
        "2": {"class_type": "CLIPLoader", "inputs": {"clip_name": names["text_encoders"], "type": "flux2", "device": "default"}},
        "3": {"class_type": "VAELoader", "inputs": {"vae_name": names["vae"]}},
    }


def graph(prompt, options, seed, kind=KIND):
    """ComfyUI API graph for words to a picture."""
    width, height = SHAPES[options.get("shape") or "square"]
    g = flux_loaders(kind)
    g.update({
        "4": {"class_type": "CLIPTextEncode", "inputs": {"clip": ["2", 0], "text": prompt}},
        "5": {"class_type": "ConditioningZeroOut", "inputs": {"conditioning": ["4", 0]}},
        "6": {"class_type": "EmptyFlux2LatentImage", "inputs": {"width": width, "height": height, "batch_size": 1}},
        "7": {"class_type": "Flux2Scheduler", "inputs": {"steps": STEPS, "width": width, "height": height}},
        "8": {"class_type": "CFGGuider", "inputs": {"model": ["1", 0], "positive": ["4", 0], "negative": ["5", 0], "cfg": CFG}},
        "9": {"class_type": "KSamplerSelect", "inputs": {"sampler_name": "euler"}},
        "10": {"class_type": "RandomNoise", "inputs": {"noise_seed": seed}},
        "11": {"class_type": "SamplerCustomAdvanced", "inputs": {
            "noise": ["10", 0], "guider": ["8", 0], "sampler": ["9", 0], "sigmas": ["7", 0], "latent_image": ["6", 0]}},
        "12": {"class_type": "VAEDecode", "inputs": {"samples": ["11", 0], "vae": ["3", 0]}},
        "13": {"class_type": "SaveImage", "inputs": {"images": ["12", 0], "filename_prefix": "di"}},
    })
    return g


def check_graph(g):
    """Every link points at a node that exists; exactly one SaveImage. Returns the SaveImage node id."""
    saves = [nid for nid, n in g.items() if n["class_type"] == "SaveImage"]
    if len(saves) != 1:
        raise ValueError(f"graph needs one SaveImage, has {len(saves)}")
    for nid, node in g.items():
        for name, value in node["inputs"].items():
            if isinstance(value, list):
                if len(value) != 2 or value[0] not in g or not isinstance(value[1], int):
                    raise ValueError(f"node {nid} input {name} links to {value}")
    return saves[0]


def new_seed():
    return secrets.randbits(48)


def weight_dir(f, root=MODELS_DIR):
    """The download folder of one pinned repo revision in the models volume: <root>/hf/<repo>/<revision>."""
    return pathlib.PurePosixPath(root, "hf", f["repo"], f["revision"])


def weight_target(f, root=MODELS_DIR):
    """Where one pinned weight file lives in the models volume: <root>/hf/<repo>/<revision>/<path>."""
    return weight_dir(f, root) / f["path"]


def output_file(entry, save_id, out_dir):
    """The made file's path from one ComfyUI /history entry, or a RuntimeError with ComfyUI's own status."""
    status = entry.get("status") or {}
    if status.get("status_str") not in (None, "success"):
        msgs = [m[0] for m in status.get("messages", []) if m and m[0] == "execution_error"]
        raise RuntimeError(f"ComfyUI status {status.get('status_str')} {msgs}")
    images = ((entry.get("outputs") or {}).get(save_id) or {}).get("images") or []
    if not images:
        raise RuntimeError("ComfyUI made no picture")
    img = images[0]
    return pathlib.Path(out_dir, img.get("subfolder") or "", img["filename"])


def error_answer(exc):
    """(status, body) for a failure: the person's own sentence for BadRequest, a plain line otherwise."""
    if isinstance(exc, BadRequest):
        return 400, {"error": str(exc)}
    return 500, {"error": "Something went wrong on the GPU side; nothing was made. Try again."}


def input_name(mime):
    ext = {"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp"}.get(mime, "img")
    return f"in-{uuid.uuid4().hex}.{ext}"


# ---- GPU side (runs only in the Modal container) -------------------------------------------------
def ensure_weights(kind, volume):
    """Fetch each pinned file into the volume once (sha256 checked), then link it where ComfyUI looks."""
    from huggingface_hub import hf_hub_download  # noqa: PLC0415

    fetched = False
    for f in kind["model"]["files"]:
        target = pathlib.Path(weight_target(f))
        if not target.exists():
            hf_hub_download(f["repo"], f["path"], revision=f["revision"], local_dir=str(weight_dir(f)))
            digest = hashlib.sha256()
            with open(target, "rb") as fh:
                for block in iter(lambda: fh.read(1 << 24), b""):
                    digest.update(block)
            if digest.hexdigest() != f["sha256"]:
                target.unlink()
                raise RuntimeError(f"sha256 mismatch for {f['repo']}/{f['path']}")
            fetched = True
        link = pathlib.Path(COMFY_DIR, "models", f["folder"], target.name)
        link.parent.mkdir(parents=True, exist_ok=True)
        if not link.is_symlink():
            link.symlink_to(target)
    if fetched:
        volume.commit()


class ComfyServer:
    """One ComfyUI per container, on localhost only; the web endpoint is the only door in."""

    def __init__(self):
        self.input_dir = pathlib.Path("/tmp/comfy-in")
        self.output_dir = pathlib.Path("/tmp/comfy-out")
        self.base = f"http://127.0.0.1:{COMFY_PORT}"

    def start(self, wait_s=300):
        self.input_dir.mkdir(exist_ok=True)
        self.output_dir.mkdir(exist_ok=True)
        self.proc = subprocess.Popen([  # noqa: S603
            sys.executable, "main.py", "--listen", "127.0.0.1", "--port", str(COMFY_PORT),
            "--disable-auto-launch", "--disable-metadata", "--offline",
            "--input-directory", str(self.input_dir), "--output-directory", str(self.output_dir),
            "--database-url", "sqlite:///:memory:",
        ], cwd=COMFY_DIR)
        deadline = time.monotonic() + wait_s
        while time.monotonic() < deadline:
            if self.proc.poll() is not None:
                raise RuntimeError(f"ComfyUI exited with {self.proc.returncode}")
            try:
                urllib.request.urlopen(f"{self.base}/system_stats", timeout=2).read()
                return
            except (urllib.error.URLError, ConnectionError):
                time.sleep(0.5)
        raise RuntimeError("ComfyUI did not start")

    def put_input(self, raw, mime):
        name = input_name(mime)
        (self.input_dir / name).write_bytes(raw)
        return name

    def run(self, g, timeout_s):
        save_id = check_graph(g)
        req = urllib.request.Request(f"{self.base}/prompt", data=json.dumps({"prompt": g, "client_id": "di"}).encode(),
                                     headers={"Content-Type": "application/json"})
        try:
            prompt_id = json.loads(urllib.request.urlopen(req, timeout=30).read())["prompt_id"]
        except urllib.error.HTTPError as exc:  # ComfyUI refused the graph: log it, answer plainly
            print("ComfyUI refused the graph:", exc.read()[:2000], file=sys.stderr)
            raise RuntimeError("ComfyUI refused the graph") from exc
        deadline = time.monotonic() + timeout_s
        while time.monotonic() < deadline:  # a prompt enters /history only once it has finished
            hist = json.loads(urllib.request.urlopen(f"{self.base}/history/{prompt_id}", timeout=10).read())
            if prompt_id in hist:
                if (hist[prompt_id].get("status") or {}).get("status_str") != "success":
                    print("ComfyUI status:", json.dumps(hist[prompt_id].get("status"))[:4000], file=sys.stderr)
                return output_file(hist[prompt_id], save_id, self.output_dir)
            time.sleep(0.1)
        raise RuntimeError("ComfyUI took longer than the kind's time limit")


def answer(kind, request_body, make):
    """Shared web answer: check the request, run make(prompt, raw, mime, options) -> (bytes, mime, note)."""
    from fastapi.responses import JSONResponse, Response  # noqa: PLC0415

    try:
        prompt, raw, mime, options = check_request(request_body, kind)
        started = time.monotonic()
        data, out_mime, note = make(prompt, raw, mime, options)
        seconds = time.monotonic() - started
        return Response(content=data, media_type=out_mime, headers=answer_headers(kind, seconds, note))
    except Exception as exc:  # noqa: BLE001  never a stack trace in the body; the log keeps it
        if not isinstance(exc, BadRequest):
            import traceback  # noqa: PLC0415
            traceback.print_exc()
        status, body = error_answer(exc)
        return JSONResponse(body, status_code=status)


async def read_json(request):
    try:
        return await request.json()
    except Exception:  # noqa: BLE001
        return None  # check_request answers "The request is not a JSON object."


def comfy_image(modal):
    """The pinned ComfyUI image every picture kind runs in."""
    here = pathlib.Path(__file__).resolve().parents[1]
    return (
        modal.Image.debian_slim(python_version="3.12")
        .apt_install("git", "libgl1", "libglib2.0-0")
        .run_commands(f"git clone {COMFY_REPO} {COMFY_DIR} && git -C {COMFY_DIR} checkout {COMFY_COMMIT}")
        .uv_pip_install(*TORCH, index_url=TORCH_INDEX)
        .run_commands(f"cd {COMFY_DIR} && printf '%s\\n' {' '.join(TORCH)} > /tmp/torch-pin.txt"
                      f" && pip install -r requirements.txt -c /tmp/torch-pin.txt")
        .uv_pip_install(*PY_PINS)
        .env({"HF_HUB_DISABLE_TELEMETRY": "1"})
        .add_local_dir(str(here / "kinds.d"), "/root/kinds.d")
        .add_local_python_source("common", "kinds")
    )


def comfy_cls_options(modal, kind, volume):
    return {
        "image": comfy_image(modal),
        "gpu": kind["gpu"],
        "volumes": {MODELS_DIR: volume},
        "timeout": kind["timeout_s"],
        "startup_timeout": STARTUP_S,
        "scaledown_window": SCALEDOWN_S,
        # a cap on copies running at once: the bill can never run away (serverXR also caps tries per day)
        "max_containers": int(kind.get("max_containers", 2)),
    }


# ---- Modal function ------------------------------------------------------------------------------
try:
    import modal
except ImportError:  # tests run without modal
    modal = None
try:
    from fastapi import Request  # in the image; FastAPI reads this annotation
except ImportError:
    Request = None

if modal is not None:
    app, volume = make_app()

    @app.cls(**comfy_cls_options(modal, KIND, volume))
    class Picture:
        @modal.enter()
        def start(self):
            ensure_weights(KIND, volume)
            self.comfy = ComfyServer()
            self.comfy.start()

        def make(self, prompt, raw, mime, options):
            seed = new_seed()
            path = self.comfy.run(graph(prompt, options, seed), KIND["timeout_s"] - 10)
            return path.read_bytes(), KIND["output"], f"seed {seed}"

        @modal.fastapi_endpoint(method="POST", label=KIND["endpoint"], requires_proxy_auth=True)
        async def web(self, request: Request):
            return await asyncio.to_thread(answer, KIND, await read_json(request), self.make)
