"""upscale kind (no GPU, no network)."""
import pathlib
import sys

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from common import BadRequest, check_request, load_kind  # noqa: E402
from kinds import upscale  # noqa: E402
from test_picture import assert_graph_ok, assert_kind_entry, png_body  # noqa: E402


def test_kind_entry():
    kind = load_kind("upscale")
    assert_kind_entry(kind, "upscale")
    assert kind["model"]["id"] == "ByteDance-Seed/SeedVR2-3B" and kind["input"] == "picture"
    assert kind["prompt"] == "none" and kind["options"]["scale"] == {"choices": [2, 4], "default": 2}


def test_no_words_needed_default_scale_two():
    prompt, raw, mime, options = check_request(png_body(), upscale.KIND)
    assert prompt == "" and options == {"scale": 2}
    with pytest.raises(BadRequest, match="scale must be one of 2, 4"):
        check_request(png_body(options={"scale": 3}), upscale.KIND)


@pytest.mark.parametrize("w,h,scale,want", [(1024, 768, 2, 2048), (1024, 768, 4, 4096), (1500, 800, 4, 4096), (300, 500, 4, 2000)])
def test_target_longer(w, h, scale, want):
    assert upscale.target_longer(w, h, scale) == want


def test_already_large_refused():
    with pytest.raises(BadRequest, match="already 4096"):
        upscale.target_longer(4096, 1000, 2)


def test_graph_is_the_blueprint_without_video_nodes():
    g = upscale.graph("in-1.png", 2048, 11)
    assert_graph_ok(g)
    assert g["4"]["inputs"]["resize_type"] == "scale longer dimension" and g["4"]["inputs"]["resize_type.longer_size"] == 2048
    assert g["8"]["inputs"]["steps"] == 1 and g["8"]["inputs"]["cfg"] == 1.0 and g["8"]["inputs"]["seed"] == 11
    assert g["8"]["inputs"]["positive"] == ["7", 0] and g["8"]["inputs"]["negative"] == ["7", 1]
    assert g["1"]["inputs"]["unet_name"] == "seedvr2_3b_fp16.safetensors"
    assert g["2"]["inputs"]["vae_name"] == "seedvr2_ema_vae_fp16.safetensors"
    assert g["10"]["inputs"]["original_resized_images"] == ["4", 0]
