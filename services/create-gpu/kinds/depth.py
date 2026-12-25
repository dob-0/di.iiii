"""depth: a depth map from a picture. Depth Anything 3 MONO-LARGE (Apache-2.0) in ComfyUI, pinned.

Only DA3MONO-LARGE: its card says Apache 2.0; DA3-LARGE (1.0) and the GIANT/NESTED cards say CC BY-NC 4.0 (refused).
The graph follows ComfyUI's own blueprint "Image Depth Estimation (Depth Anything 3)"
(Comfy-Org/ComfyUI@237920dcce5b5c100e91789f9058c486ceeb60cc): LoadDA3Model -> DA3Inference (mono, 504,
upper_bound_resize; output upsampled back to the input size) -> DA3Render (depth, v2_style): a greyscale PNG.
Pure part: graph() (tests/test_depth.py).
"""
import asyncio
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from common import load_kind, make_app  # noqa: E402
from kinds.picture import (  # noqa: E402
    ComfyServer, Request, answer, comfy_cls_options, ensure_weights, modal, read_json)

KEY = "depth"
KIND = load_kind(KEY)
RESOLUTION = 504  # node and blueprint default (step 14)


def graph(image_name, kind=KIND):
    model_file = pathlib.PurePosixPath(kind["model"]["files"][0]["path"]).name
    return {
        "1": {"class_type": "LoadDA3Model", "inputs": {"model_name": model_file, "weight_dtype": "default"}},
        "2": {"class_type": "LoadImage", "inputs": {"image": image_name}},
        "3": {"class_type": "DA3Inference", "inputs": {
            "da3_model": ["1", 0], "image": ["2", 0], "resolution": RESOLUTION,
            "resize_method": "upper_bound_resize", "mode": "mono"}},
        "4": {"class_type": "DA3Render", "inputs": {
            "da3_geometry": ["3", 0], "output": "depth", "output.normalization": "v2_style", "output.apply_sky_clip": False}},
        "5": {"class_type": "SaveImage", "inputs": {"images": ["4", 0], "filename_prefix": "di"}},
    }


if modal is not None:
    app, volume = make_app()

    @app.cls(**comfy_cls_options(modal, KIND, volume))
    class Depth:
        @modal.enter()
        def start(self):
            ensure_weights(KIND, volume)
            self.comfy = ComfyServer()
            self.comfy.start()

        def make(self, prompt, raw, mime, options):
            name = self.comfy.put_input(raw, mime)
            path = self.comfy.run(graph(name), KIND["timeout_s"] - 10)
            return path.read_bytes(), KIND["output"], None

        @modal.fastapi_endpoint(method="POST", label=KIND["endpoint"], requires_proxy_auth=True)
        async def web(self, request: Request):
            return await asyncio.to_thread(answer, KIND, await read_json(request), self.make)
