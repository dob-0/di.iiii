"""edit: change a picture with words. FLUX.2 [klein] 4B (distilled) in ComfyUI, pinned.

The graph follows the official ComfyUI template "Image Edit (FLUX.2 Klein 4B Distilled)"
(Comfy-Org/workflow_templates@be42bbea934d80421cbb5b3c3959850af54f46bd,
templates/image_flux2_klein_image_edit_4b_distilled.json): the input picture scaled to 1 megapixel,
VAE-encoded and given to both conditionings as a ReferenceLatent; 4 steps, cfg 1, euler.
Pure part: graph() (tests/test_edit.py).
"""
import asyncio
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from common import load_kind, make_app  # noqa: E402
from kinds.picture import (  # noqa: E402
    CFG, STEPS, ComfyServer, Request, answer, comfy_cls_options, ensure_weights, flux_loaders, modal, new_seed, read_json)

KEY = "edit"
KIND = load_kind(KEY)
MEGAPIXELS = 1.0  # template value; the made picture keeps the input's shape at about 1 MP


def graph(prompt, image_name, seed, kind=KIND):
    """ComfyUI API graph: change the picture in the input folder named image_name with words."""
    g = flux_loaders(kind)
    g.update({
        "4": {"class_type": "LoadImage", "inputs": {"image": image_name}},
        "5": {"class_type": "ImageScaleToTotalPixels", "inputs": {
            "image": ["4", 0], "upscale_method": "nearest-exact", "megapixels": MEGAPIXELS, "resolution_steps": 1}},
        "6": {"class_type": "GetImageSize", "inputs": {"image": ["5", 0]}},
        "7": {"class_type": "VAEEncode", "inputs": {"pixels": ["5", 0], "vae": ["3", 0]}},
        "8": {"class_type": "CLIPTextEncode", "inputs": {"clip": ["2", 0], "text": prompt}},
        "9": {"class_type": "ConditioningZeroOut", "inputs": {"conditioning": ["8", 0]}},
        "10": {"class_type": "ReferenceLatent", "inputs": {"conditioning": ["8", 0], "latent": ["7", 0]}},
        "11": {"class_type": "ReferenceLatent", "inputs": {"conditioning": ["9", 0], "latent": ["7", 0]}},
        "12": {"class_type": "EmptyFlux2LatentImage", "inputs": {"width": ["6", 0], "height": ["6", 1], "batch_size": 1}},
        "13": {"class_type": "Flux2Scheduler", "inputs": {"steps": STEPS, "width": ["6", 0], "height": ["6", 1]}},
        "14": {"class_type": "CFGGuider", "inputs": {"model": ["1", 0], "positive": ["10", 0], "negative": ["11", 0], "cfg": CFG}},
        "15": {"class_type": "KSamplerSelect", "inputs": {"sampler_name": "euler"}},
        "16": {"class_type": "RandomNoise", "inputs": {"noise_seed": seed}},
        "17": {"class_type": "SamplerCustomAdvanced", "inputs": {
            "noise": ["16", 0], "guider": ["14", 0], "sampler": ["15", 0], "sigmas": ["13", 0], "latent_image": ["12", 0]}},
        "18": {"class_type": "VAEDecode", "inputs": {"samples": ["17", 0], "vae": ["3", 0]}},
        "19": {"class_type": "SaveImage", "inputs": {"images": ["18", 0], "filename_prefix": "di"}},
    })
    return g


if modal is not None:
    app, volume = make_app()

    @app.cls(**comfy_cls_options(modal, KIND, volume))
    class Edit:
        @modal.enter()
        def start(self):
            ensure_weights(KIND, volume)
            self.comfy = ComfyServer()
            self.comfy.start()

        def make(self, prompt, raw, mime, options):
            seed = new_seed()
            name = self.comfy.put_input(raw, mime)
            path = self.comfy.run(graph(prompt, name, seed), KIND["timeout_s"] - 10)
            return path.read_bytes(), KIND["output"], f"seed {seed}"

        @modal.fastapi_endpoint(method="POST", label=KIND["endpoint"], requires_proxy_auth=True)
        async def web(self, request: Request):
            return await asyncio.to_thread(answer, KIND, await read_json(request), self.make)
