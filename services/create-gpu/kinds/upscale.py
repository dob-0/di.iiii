"""upscale: a picture made sharper and larger. SeedVR2 3B (one step) in ComfyUI, pinned.

The graph is ComfyUI's own blueprint "Upscale Video (SeedVR2 3B Int8)"
(Comfy-Org/ComfyUI@237920dcce5b5c100e91789f9058c486ceeb60cc) with the video-only nodes (slice, temporal
chunk/merge, CreateVideo) left out, since one picture is one frame: Resize -> SeedVR2Preprocess ->
VAEEncodeTiled -> SeedVR2Conditioning -> KSampler (1 step, cfg 1, euler/simple) -> VAEDecodeTiled ->
SeedVR2PostProcessing (colour matched to the input, "lab", the node's default). fp16 weights instead of int8.
SeedVR2 takes no words (SeedVR2Conditioning has no text input), so the kind declares prompt: none.
Pure part: target_longer(), graph() (tests/test_upscale.py).
"""
import asyncio
import io
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from common import BadRequest, load_kind, make_app  # noqa: E402
from kinds.picture import (  # noqa: E402
    ComfyServer, Request, answer, comfy_cls_options, ensure_weights, modal, new_seed, read_json)

KEY = "upscale"
KIND = load_kind(KEY)
MAX_SIDE = 4096   # the made picture's longer side at most; keeps one L4 (24 GB) in reach (not yet measured)
TILE = {"tile_size": 512, "overlap": 128, "temporal_size": 64, "temporal_overlap": 8}  # blueprint values


def target_longer(width, height, scale, max_side=MAX_SIDE):
    """The made picture's longer side: scale x the input, capped at max_side."""
    longer = max(width, height)
    if longer < 1:
        raise BadRequest("The picture has no size.")
    if longer >= max_side:
        raise BadRequest(f"The picture is already {longer} pixels wide or tall; the largest this makes is {max_side}.")
    return min(int(longer * scale), max_side)


def graph(image_name, longer_size, seed, kind=KIND):
    names = {f["folder"]: pathlib.PurePosixPath(f["path"]).name for f in kind["model"]["files"]}
    return {
        "1": {"class_type": "UNETLoader", "inputs": {"unet_name": names["diffusion_models"], "weight_dtype": "default"}},
        "2": {"class_type": "VAELoader", "inputs": {"vae_name": names["vae"]}},
        "3": {"class_type": "LoadImage", "inputs": {"image": image_name}},
        "4": {"class_type": "ResizeImageMaskNode", "inputs": {
            "input": ["3", 0], "resize_type": "scale longer dimension", "resize_type.longer_size": longer_size,
            "scale_method": "lanczos"}},
        "5": {"class_type": "SeedVR2Preprocess", "inputs": {"resized_images": ["4", 0]}},
        "6": {"class_type": "VAEEncodeTiled", "inputs": {"pixels": ["5", 0], "vae": ["2", 0], **TILE}},
        "7": {"class_type": "SeedVR2Conditioning", "inputs": {"model": ["1", 0], "vae_conditioning": ["6", 0]}},
        "8": {"class_type": "KSampler", "inputs": {
            "model": ["1", 0], "positive": ["7", 0], "negative": ["7", 1], "latent_image": ["6", 0], "seed": seed,
            "steps": 1, "cfg": 1.0, "sampler_name": "euler", "scheduler": "simple", "denoise": 1.0}},
        "9": {"class_type": "VAEDecodeTiled", "inputs": {"samples": ["8", 0], "vae": ["2", 0], **TILE}},
        "10": {"class_type": "SeedVR2PostProcessing", "inputs": {
            "images": ["9", 0], "original_resized_images": ["4", 0], "color_correction_method": "lab"}},
        "11": {"class_type": "SaveImage", "inputs": {"images": ["10", 0], "filename_prefix": "di"}},
    }


if modal is not None:
    app, volume = make_app()

    @app.cls(**comfy_cls_options(modal, KIND, volume))
    class Upscale:
        @modal.enter()
        def start(self):
            ensure_weights(KIND, volume)
            self.comfy = ComfyServer()
            self.comfy.start()

        def make(self, prompt, raw, mime, options):
            from PIL import Image  # noqa: PLC0415  (Pillow comes with ComfyUI)

            try:
                width, height = Image.open(io.BytesIO(raw)).size
            except Exception as exc:  # noqa: BLE001
                raise BadRequest("The picture could not be read.") from exc
            longer = target_longer(width, height, int(options["scale"]))
            seed = new_seed()
            name = self.comfy.put_input(raw, mime)
            path = self.comfy.run(graph(name, longer, seed), KIND["timeout_s"] - 10)
            return path.read_bytes(), KIND["output"], f"longer side {longer} px"

        @modal.fastapi_endpoint(method="POST", label=KIND["endpoint"], requires_proxy_auth=True)
        async def web(self, request: Request):
            return await asyncio.to_thread(answer, KIND, await read_json(request), self.make)
