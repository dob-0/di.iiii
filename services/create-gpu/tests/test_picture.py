import re
"""picture kind + the shared ComfyUI layer in kinds/picture.py (no GPU, no network)."""
import base64
import json
import pathlib
import sys

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from common import BadRequest, answer_headers, check_request, load_kind  # noqa: E402
from kinds import picture  # noqa: E402

# Input names of every node the picture kinds use, read from the pinned ComfyUI source
# (Comfy-Org/ComfyUI@237920dc: nodes.py, comfy_extras/nodes_flux.py, nodes_seedvr.py, nodes_bg_removal.py,
# nodes_depth_anything_3.py, nodes_post_processing.py, nodes_mask.py, nodes_compositing.py) and the
# official templates; dotted names are DynamicCombo sub-inputs (comfy_api/latest/_io.py finalize_prefix).
NODE_INPUTS = {
    "UNETLoader": {"unet_name", "weight_dtype"},
    "CLIPLoader": {"clip_name", "type", "device"},
    "VAELoader": {"vae_name"},
    "CLIPTextEncode": {"clip", "text"},
    "ConditioningZeroOut": {"conditioning"},
    "EmptyFlux2LatentImage": {"width", "height", "batch_size"},
    "Flux2Scheduler": {"steps", "width", "height"},
    "CFGGuider": {"model", "positive", "negative", "cfg"},
    "KSamplerSelect": {"sampler_name"},
    "RandomNoise": {"noise_seed"},
    "SamplerCustomAdvanced": {"noise", "guider", "sampler", "sigmas", "latent_image"},
    "VAEDecode": {"samples", "vae"},
    "VAEEncode": {"pixels", "vae"},
    "SaveImage": {"images", "filename_prefix"},
    "LoadImage": {"image"},
    "ImageScaleToTotalPixels": {"image", "upscale_method", "megapixels", "resolution_steps"},
    "GetImageSize": {"image"},
    "ReferenceLatent": {"conditioning", "latent"},
    "ResizeImageMaskNode": {"input", "resize_type", "resize_type.longer_size", "scale_method"},
    "SeedVR2Preprocess": {"resized_images"},
    "VAEEncodeTiled": {"pixels", "vae", "tile_size", "overlap", "temporal_size", "temporal_overlap"},
    "VAEDecodeTiled": {"samples", "vae", "tile_size", "overlap", "temporal_size", "temporal_overlap"},
    "SeedVR2Conditioning": {"model", "vae_conditioning"},
    "KSampler": {"model", "seed", "steps", "cfg", "sampler_name", "scheduler", "positive", "negative", "latent_image", "denoise"},
    "SeedVR2PostProcessing": {"images", "original_resized_images", "color_correction_method"},
    "LoadBackgroundRemovalModel": {"bg_removal_name"},
    "RemoveBackground": {"bg_removal_model", "image", "resolution"},
    "InvertMask": {"mask"},
    "JoinImageWithAlpha": {"image", "alpha"},
    "LoadDA3Model": {"model_name", "weight_dtype"},
    "DA3Inference": {"da3_model", "image", "resolution", "resize_method", "mode"},
    "DA3Render": {"da3_geometry", "output", "output.normalization", "output.apply_sky_clip"},
}
SHA40 = set("0123456789abcdef")


def assert_graph_ok(g):
    """Links resolve, one SaveImage, every node and input name exists in the pinned ComfyUI."""
    picture.check_graph(g)
    for nid, node in g.items():
        assert node["class_type"] in NODE_INPUTS, node["class_type"]
        assert set(node["inputs"]) == NODE_INPUTS[node["class_type"]], (nid, node)
    json.dumps(g)  # what goes to /prompt


def assert_kind_entry(kind, key):
    """The kinds.d entry follows CONTRACT.md and the brief."""
    assert kind["key"] == key and re.fullmatch(r"[A-Z0-9][A-Za-z0-9 ]{0,11}", kind["label"])
    m = kind["model"]
    assert len(m["revision"]) == 40 and set(m["revision"]) <= SHA40
    assert m["licence"] in ("apache-2.0", "mit") and m["checked"] == "2026-12-07"
    assert m["card_url"] == f"https://huggingface.co/{m['id']}"
    for f in m["files"]:
        assert len(f["revision"]) == 40 and set(f["revision"]) <= SHA40
        assert len(f["sha256"]) == 64 and f["folder"]
    assert kind["gpu"] in ("T4", "L4", "A10", "L40S")
    assert kind["prompt"] in ("required", "optional", "none")
    assert kind["endpoint"] == f"di-create-{key}" and 10 <= kind["timeout_s"] <= 600
    assert kind["output"] == "image/png"


def test_kind_entry():
    kind = load_kind("picture")
    assert_kind_entry(kind, "picture")
    assert kind["input"] == "none" and kind["prompt"] == "required"
    assert kind["model"]["id"] == "black-forest-labs/FLUX.2-klein-4B"


@pytest.mark.parametrize("shape,size", [("square", (1024, 1024)), ("wide", (1344, 768)), ("tall", (768, 1344))])
def test_shapes_reach_the_graph(shape, size):
    _, _, _, options = check_request({"prompt": "a red boat", "options": {"shape": shape}}, picture.KIND)
    g = picture.graph("a red boat", options, 7)
    assert_graph_ok(g)
    assert (g["6"]["inputs"]["width"], g["6"]["inputs"]["height"]) == size
    assert (g["7"]["inputs"]["width"], g["7"]["inputs"]["height"]) == size
    assert all(v % 16 == 0 for v in size)


def test_default_shape_is_square_and_template_values():
    _, _, _, options = check_request({"prompt": "x"}, picture.KIND)
    g = picture.graph("x", options, 1)
    assert options == {"shape": "square"}
    assert g["7"]["inputs"]["steps"] == 4 and g["8"]["inputs"]["cfg"] == 1.0
    assert g["1"]["inputs"]["unet_name"] == "flux-2-klein-4b.safetensors"
    assert g["2"]["inputs"]["clip_name"] == "qwen_3_4b.safetensors" and g["2"]["inputs"]["type"] == "flux2"
    assert g["3"]["inputs"]["vae_name"] == "flux2-vae.safetensors"
    assert g["10"]["inputs"]["noise_seed"] == 1


def test_bad_shape_and_missing_words_refused():
    with pytest.raises(BadRequest, match="shape must be one of"):
        check_request({"prompt": "x", "options": {"shape": "round"}}, picture.KIND)
    with pytest.raises(BadRequest, match="Say what to make"):
        check_request({"prompt": ""}, picture.KIND)


def test_check_graph_catches_a_broken_link():
    g = picture.graph("x", {"shape": "square"}, 1)
    g["12"]["inputs"]["vae"] = ["99", 0]
    with pytest.raises(ValueError, match="links to"):
        picture.check_graph(g)


def test_weight_target_is_pinned_path():
    f = picture.KIND["model"]["files"][0]
    t = picture.weight_target(f, root="/models")
    assert str(t) == f"/models/hf/Comfy-Org/Flux-2-Klein-4B/{f['revision']}/split_files/diffusion_models/flux-2-klein-4b.safetensors"
    assert t.is_relative_to(picture.weight_dir(f, root="/models"))


def test_output_file_and_errors(tmp_path):
    entry = {"status": {"status_str": "success"}, "outputs": {"13": {"images": [{"filename": "di_00001_.png", "subfolder": "", "type": "output"}]}}}
    assert picture.output_file(entry, "13", tmp_path) == tmp_path / "di_00001_.png"
    with pytest.raises(RuntimeError, match="status error"):
        picture.output_file({"status": {"status_str": "error", "messages": [["execution_error", {}]]}}, "13", tmp_path)
    with pytest.raises(RuntimeError, match="no picture"):
        picture.output_file({"status": {"status_str": "success"}, "outputs": {}}, "13", tmp_path)


def test_error_answer_never_leaks_a_trace():
    assert picture.error_answer(BadRequest("Say what to make.")) == (400, {"error": "Say what to make."})
    status, body = picture.error_answer(RuntimeError("Traceback ... /root/comfy secret"))
    assert status == 500 and "Traceback" not in body["error"] and "/root" not in body["error"]


def test_headers_name_model_and_seconds():
    h = answer_headers(picture.KIND, 2.345, "seed 9")
    assert h["X-Di-Model"] == "black-forest-labs/FLUX.2-klein-4B@e7b7dc27f91deacad38e78976d1f2b499d76a294"
    assert h["X-Di-Seconds"] == "2.3" and h["X-Di-Note"] == "seed 9"


def test_input_name_keeps_type():
    assert picture.input_name("image/jpeg").endswith(".jpg") and picture.input_name("image/png").endswith(".png")
    assert picture.input_name("image/png") != picture.input_name("image/png")


def test_seed_in_comfy_range():
    assert all(0 <= picture.new_seed() < 2**48 for _ in range(100))


def png_body(**extra):
    return {"input": {"mime": "image/png", "base64": base64.b64encode(b"\x89PNG fake").decode()}, **extra}
