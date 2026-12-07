"""cutout: take the background away. BiRefNet in ComfyUI, pinned; a PNG with alpha.

The graph follows ComfyUI's own blueprint "Remove Background (BiRefNet)"
(Comfy-Org/ComfyUI@237920dcce5b5c100e91789f9058c486ceeb60cc, blueprints/Remove Background (BiRefNet).json):
RemoveBackground -> InvertMask -> JoinImageWithAlpha. Pure part: graph() (tests/test_cutout.py).
"""
import asyncio
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from common import load_kind, make_app  # noqa: E402
from kinds.picture import (  # noqa: E402
    ComfyServer, Request, answer, comfy_cls_options, ensure_weights, modal, read_json)

KEY = "cutout"
KIND = load_kind(KEY)
RESOLUTION = 1024  # node default; the node's tooltip: "1024 for BiRefNet"


def graph(image_name, kind=KIND):
    model_file = pathlib.PurePosixPath(kind["model"]["files"][0]["path"]).name
    return {
        "1": {"class_type": "LoadBackgroundRemovalModel", "inputs": {"bg_removal_name": model_file}},
        "2": {"class_type": "LoadImage", "inputs": {"image": image_name}},
        "3": {"class_type": "RemoveBackground", "inputs": {"bg_removal_model": ["1", 0], "image": ["2", 0], "resolution": RESOLUTION}},
        "4": {"class_type": "InvertMask", "inputs": {"mask": ["3", 0]}},
        "5": {"class_type": "JoinImageWithAlpha", "inputs": {"image": ["2", 0], "alpha": ["4", 0]}},
        "6": {"class_type": "SaveImage", "inputs": {"images": ["5", 0], "filename_prefix": "di"}},
    }


if modal is not None:
    app, volume = make_app()

    @app.cls(**comfy_cls_options(modal, KIND, volume))
    class Cutout:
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
