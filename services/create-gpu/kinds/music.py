"""music: music from words. ACE-Step 1.5 (turbo) in ComfyUI, pinned; an MP3.

ComfyUI supports ACE-Step 1.5 natively (comfy_extras/nodes_ace.py: TextEncodeAceStepAudio1.5,
EmptyAceStep1.5LatentAudio). The graph follows the official template "audio_ace_step_1_5_split"
(Comfy-Org/workflow_templates@be42bbea934d80421cbb5b3c3959850af54f46bd, templates/audio_ace_step_1_5_split.json):
UNETLoader + DualCLIPLoader(type "ace") + VAELoader, ModelSamplingAuraFlow shift 3, KSampler 8 steps cfg 1
euler/simple, ConditioningZeroOut as negative, VAEDecodeAudio, saved as MP3 V0 (the template's SaveAudioAdvanced
mp3/V0; SaveAudioMP3 is the same save with fewer knobs). One seed feeds both the encoder and the sampler, one
duration both the encoder and the empty latent, as the template's two PrimitiveNodes do.

The words: the style first; lyrics after an empty line. No lyrics = "[Instrumental]"
(ace-step/ACE-Step-1.5 acestep/inference.py: 'Use "[Instrumental]" for instrumental songs.').

Runs in the one ComfyUI image of the app (kinds/picture.py: comfy_cls_options, ensure_weights, ComfyServer).
Pure, GPU-free parts (tests/test_music.py): split_words(), graph(), check_audio_graph(), audio_file().
"""
import asyncio
import json
import pathlib
import secrets
import sys
import time
import urllib.error
import urllib.request

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from common import load_kind, make_app  # noqa: E402
from kinds.picture import ComfyServer, comfy_cls_options, ensure_weights  # noqa: E402
from kinds.voice import Request, handle, modal, read_json, to_response  # noqa: E402

KEY = "music"
KIND = load_kind(KEY)
INSTRUMENTAL = "[Instrumental]"
# Template values (audio_ace_step_1_5_split.json); bpm/key/time are the node's required inputs: the node
# default bpm 120, 4/4 as in the template, C major as a neutral key. Language "en" as in the template.
STEPS, CFG, SHIFT = 8, 1.0, 3.0
BPM, TIMESIG, KEYSCALE, LANGUAGE = 120, "4", "C major", "en"
LM = {"generate_audio_codes": True, "cfg_scale": 2.0, "temperature": 0.85, "top_p": 0.9, "top_k": 0, "min_p": 0.0}


# ---- pure parts -----------------------------------------------------------------------------------------
def split_words(prompt):
    """'style\\n\\nlyrics' -> (style, lyrics); without an empty line the whole text is the style and the piece is instrumental."""
    text = prompt.replace("\r\n", "\n").strip()
    style, sep, lyrics = text.partition("\n\n")
    lyrics = lyrics.strip() if sep else ""
    return style.strip(), lyrics or INSTRUMENTAL


def file_name(kind, folder):
    return next(pathlib.PurePosixPath(f["path"]).name for f in kind["model"]["files"] if f["folder"] == folder)


def graph(prompt, seconds, seed, kind=KIND):
    style, lyrics = split_words(prompt)
    te = [pathlib.PurePosixPath(f["path"]).name for f in kind["model"]["files"] if f["folder"] == "text_encoders"]
    return {
        "104": {"class_type": "UNETLoader", "inputs": {"unet_name": file_name(kind, "diffusion_models"), "weight_dtype": "default"}},
        "105": {"class_type": "DualCLIPLoader", "inputs": {"clip_name1": te[0], "clip_name2": te[1], "type": "ace", "device": "default"}},
        "106": {"class_type": "VAELoader", "inputs": {"vae_name": file_name(kind, "vae")}},
        "78": {"class_type": "ModelSamplingAuraFlow", "inputs": {"model": ["104", 0], "shift": SHIFT}},
        "94": {"class_type": "TextEncodeAceStepAudio1.5", "inputs": {
            "clip": ["105", 0], "tags": style, "lyrics": lyrics, "seed": seed, "bpm": BPM, "duration": float(seconds),
            "timesignature": TIMESIG, "language": LANGUAGE, "keyscale": KEYSCALE, **LM}},
        "47": {"class_type": "ConditioningZeroOut", "inputs": {"conditioning": ["94", 0]}},
        "98": {"class_type": "EmptyAceStep1.5LatentAudio", "inputs": {"seconds": float(seconds), "batch_size": 1}},
        "3": {"class_type": "KSampler", "inputs": {
            "model": ["78", 0], "positive": ["94", 0], "negative": ["47", 0], "latent_image": ["98", 0],
            "seed": seed, "steps": STEPS, "cfg": CFG, "sampler_name": "euler", "scheduler": "simple", "denoise": 1.0}},
        "18": {"class_type": "VAEDecodeAudio", "inputs": {"samples": ["3", 0], "vae": ["106", 0]}},
        "107": {"class_type": "SaveAudioMP3", "inputs": {"audio": ["18", 0], "filename_prefix": "di", "quality": "V0"}},
    }


def check_audio_graph(g):
    """Every link points at a node that exists; exactly one SaveAudioMP3. Returns its node id."""
    saves = [nid for nid, n in g.items() if n["class_type"] == "SaveAudioMP3"]
    if len(saves) != 1:
        raise ValueError(f"graph needs one SaveAudioMP3, has {len(saves)}")
    for nid, n in g.items():
        for v in n["inputs"].values():
            if isinstance(v, list) and len(v) == 2 and v[0] not in g:
                raise ValueError(f"node {nid} links to missing node {v[0]}")
    return saves[0]


def audio_file(entry, save_id, out_dir):
    """The made file's path from one ComfyUI /history entry (ui output {"audio": [{filename, subfolder, type}]})."""
    status = entry.get("status") or {}
    if status.get("status_str") not in (None, "success"):
        raise RuntimeError(f"ComfyUI status {status.get('status_str')}")
    files = ((entry.get("outputs") or {}).get(save_id) or {}).get("audio") or []
    if not files:
        raise RuntimeError("ComfyUI made no sound")
    return pathlib.Path(out_dir, files[0].get("subfolder") or "", files[0]["filename"])


def new_seed():
    return secrets.randbits(48)


# ---- Modal function -------------------------------------------------------------------------------------
if modal is not None:
    app, volume = make_app()

    class AudioComfy(ComfyServer):
        """kinds/picture.py's ComfyServer, with an audio graph check and an audio output (its run() wants a SaveImage)."""

        def run(self, g, timeout_s):
            save_id = check_audio_graph(g)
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
                    return audio_file(hist[prompt_id], save_id, self.output_dir)
                time.sleep(0.2)
            raise RuntimeError("ComfyUI took longer than the kind's time limit")

    @app.cls(**comfy_cls_options(modal, KIND, volume))
    class Music:
        @modal.enter()
        def start(self):
            ensure_weights(KIND, volume)
            self.comfy = AudioComfy()
            self.comfy.start()

        def make(self, prompt, raw, mime, options):
            seed = new_seed()
            path = self.comfy.run(graph(prompt, options["seconds"], seed), KIND["timeout_s"] - 10)
            data = path.read_bytes()
            path.unlink(missing_ok=True)
            return data, KIND["output"], f"seed {seed}"

        @modal.fastapi_endpoint(method="POST", label=KIND["endpoint"], requires_proxy_auth=True)
        async def web(self, request: Request):
            body = await read_json(request)
            return to_response(await asyncio.to_thread(handle, KIND, body, self.make))
