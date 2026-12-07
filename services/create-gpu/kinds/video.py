"""video: a short video from words, optionally from a starting picture. Wan2.2-TI2V-5B in ComfyUI, pinned.

The graph follows the official ComfyUI template "Wan2.2 5B text/image to video"
(Comfy-Org/workflow_templates@be42bbea934d80421cbb5b3c3959850af54f46bd, templates/video_wan2_2_5B_ti2v.json):
UNETLoader wan2.2_ti2v_5B_fp16, CLIPLoader umt5_xxl_fp8 type wan, VAELoader wan2.2_vae, ModelSamplingSD3 shift 8,
Wan22ImageToVideoLatent (start_image optional), KSampler 20 steps cfg 5 uni_pc simple, CreateVideo 24 fps, SaveVideo.
Sizes from the Wan card: "the 720P resolution of the Text-Image-to-Video task is 1280*704 or 704*1280".

The ComfyUI layer (pinned image, weights into the volume, local server, web answer) is the one in kinds/picture.py,
so the whole app runs one ComfyUI pin. A picture is optional: kinds.d/video.json says input "picture" plus
input_optional true; kind_for() checks a request without a picture as words only.

Pure, GPU-free parts (tests/test_video.py): kind_for(), picture_type(), frames_for(), size_for(), graph(), check_video_graph().
"""
import asyncio
import pathlib
import sys
import time
import json
import urllib.error
import urllib.request

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from common import BadRequest, load_kind, make_app  # noqa: E402
from kinds.picture import (  # noqa: E402
    ComfyServer, Request, answer, comfy_cls_options, ensure_weights, modal, new_seed, output_file, read_json)

KEY = "video"
KIND = load_kind(KEY)

# ---- pure part -----------------------------------------------------------------------------------
FPS = 24                       # Wan card: "720P resolution with 24fps"; template CreateVideo fps 24
SIZES = {"wide": (1280, 704), "tall": (704, 1280)}
STEPS, CFG, SHIFT = 20, 5.0, 8.0
SAMPLER, SCHEDULER = "uni_pc", "simple"
# The template's negative words (Wan's own default negative prompt), kept verbatim.
NEGATIVE = ("色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，"
            "丑陋的，残缺的，多余的手指，画得不好的手部，画得不好的脸部，畸形的，毁容的，形态畸形的肢体，手指融合，"
            "静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走")


def kind_for(body, kind=KIND):
    """The kind entry check_request should see: words only when the request carries no starting picture.

    kinds.d/video.json says input "picture" with input_optional true (as voice.json; serverXR forwards a picture
    only for input != "none" and the page shows it as optional). check_request has no "optional", so a request
    without a picture is checked as input "none".
    """
    if kind.get("input_optional") and not (isinstance(body, dict) and body.get("input") is not None):
        return dict(kind, input="none")
    return kind


def picture_type(raw):
    """'png' | 'jpeg' | 'webp' from the file's first bytes, or BadRequest (check_request only saw the mime).
    Same as kinds/model3d.py picture_type; proposal: move it to common.py."""
    if raw.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if raw.startswith(b"\xff\xd8\xff"):
        return "jpeg"
    if raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
        return "webp"
    raise BadRequest("Use a PNG, JPEG or WEBP picture.")


def frames_for(seconds):
    """Frame count for a length in seconds at 24 fps; Wan22ImageToVideoLatent wants 4k+1 frames (step 4)."""
    return 4 * round(seconds * FPS / 4) + 1


def size_for(shape):
    return SIZES[shape or "wide"]


def graph(prompt, options, seed, image_name=None, kind=KIND):
    """ComfyUI API graph for words (and an optional starting picture in the input folder) to an mp4."""
    names = {f["folder"]: pathlib.PurePosixPath(f["path"]).name for f in kind["model"]["files"]}
    width, height = size_for(options.get("shape"))
    latent = {"vae": ["3", 0], "width": width, "height": height,
              "length": frames_for(options.get("seconds") or 5), "batch_size": 1}
    g = {
        "1": {"class_type": "UNETLoader", "inputs": {"unet_name": names["diffusion_models"], "weight_dtype": "default"}},
        "2": {"class_type": "CLIPLoader", "inputs": {"clip_name": names["text_encoders"], "type": "wan", "device": "default"}},
        "3": {"class_type": "VAELoader", "inputs": {"vae_name": names["vae"]}},
        "4": {"class_type": "ModelSamplingSD3", "inputs": {"model": ["1", 0], "shift": SHIFT}},
        "5": {"class_type": "CLIPTextEncode", "inputs": {"clip": ["2", 0], "text": prompt}},
        "6": {"class_type": "CLIPTextEncode", "inputs": {"clip": ["2", 0], "text": NEGATIVE}},
        "7": {"class_type": "Wan22ImageToVideoLatent", "inputs": latent},
        "9": {"class_type": "KSampler", "inputs": {
            "model": ["4", 0], "positive": ["5", 0], "negative": ["6", 0], "latent_image": ["7", 0],
            "seed": seed, "steps": STEPS, "cfg": CFG, "sampler_name": SAMPLER, "scheduler": SCHEDULER, "denoise": 1.0}},
        "10": {"class_type": "VAEDecode", "inputs": {"samples": ["9", 0], "vae": ["3", 0]}},
        "11": {"class_type": "CreateVideo", "inputs": {"images": ["10", 0], "fps": float(FPS)}},
        # SaveVideo's format/codec are a DynamicCombo: API keys "format" and "format.codec" (comfy_api _io.finalize_prefix).
        # mp4 + codec auto = H.264 (comfy_api video_types: AUTO -> H264 unless webm).
        "12": {"class_type": "SaveVideo", "inputs": {
            "video": ["11", 0], "filename_prefix": "di", "format": "mp4", "format.codec": "auto"}},
    }
    if image_name:
        g["8"] = {"class_type": "LoadImage", "inputs": {"image": image_name}}
        latent["start_image"] = ["8", 0]
    return g


def check_video_graph(g):
    """Every link points at a node that exists; exactly one SaveVideo. Returns the SaveVideo node id."""
    saves = [nid for nid, n in g.items() if n["class_type"] == "SaveVideo"]
    if len(saves) != 1:
        raise ValueError(f"graph needs one SaveVideo, has {len(saves)}")
    for nid, node in g.items():
        for name, value in node["inputs"].items():
            if isinstance(value, list) and (len(value) != 2 or value[0] not in g or not isinstance(value[1], int)):
                raise ValueError(f"node {nid} input {name} links to {value}")
    return saves[0]


# ---- GPU side (runs only in the Modal container) -------------------------------------------------
class VideoComfy(ComfyServer):
    """ComfyServer.run checks for one SaveImage; a video graph ends in SaveVideo (same /history shape: 'images')."""

    def run(self, g, timeout_s):
        save_id = check_video_graph(g)
        req = urllib.request.Request(f"{self.base}/prompt", data=json.dumps({"prompt": g, "client_id": "di"}).encode(),
                                     headers={"Content-Type": "application/json"})
        try:
            prompt_id = json.loads(urllib.request.urlopen(req, timeout=30).read())["prompt_id"]
        except urllib.error.HTTPError as exc:
            print("ComfyUI refused the graph:", exc.read()[:2000], file=sys.stderr)
            raise RuntimeError("ComfyUI refused the graph") from exc
        deadline = time.monotonic() + timeout_s
        while time.monotonic() < deadline:
            hist = json.loads(urllib.request.urlopen(f"{self.base}/history/{prompt_id}", timeout=10).read())
            if prompt_id in hist:
                if (hist[prompt_id].get("status") or {}).get("status_str") != "success":
                    print("ComfyUI status:", json.dumps(hist[prompt_id].get("status"))[:4000], file=sys.stderr)
                return output_file(hist[prompt_id], save_id, self.output_dir)
            time.sleep(1.0)
        raise RuntimeError("ComfyUI took longer than the kind's time limit")


if modal is not None:
    app, volume = make_app()

    @app.cls(**comfy_cls_options(modal, KIND, volume))
    class Video:
        @modal.enter()
        def start(self):
            ensure_weights(KIND, volume)
            self.comfy = VideoComfy()
            self.comfy.start()

        def make(self, prompt, raw, mime, options):
            seed = new_seed()
            name = None
            if raw:
                picture_type(raw)   # an SVG/HEIC/broken file is the person's 400, not ComfyUI's 500
                name = self.comfy.put_input(raw, mime)
            path = self.comfy.run(graph(prompt, options, seed, name), KIND["timeout_s"] - 15)
            return path.read_bytes(), KIND["output"], f"seed {seed}"

        @modal.fastapi_endpoint(method="POST", label=KIND["endpoint"], requires_proxy_auth=True)
        async def web(self, request: Request):
            body = await read_json(request)
            return await asyncio.to_thread(answer, kind_for(body), body, self.make)
