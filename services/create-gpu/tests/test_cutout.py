"""cutout kind (no GPU, no network)."""
import pathlib
import sys

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from common import BadRequest, check_request, load_kind  # noqa: E402
from kinds import cutout  # noqa: E402
from test_picture import assert_graph_ok, assert_kind_entry, png_body  # noqa: E402


def test_kind_entry():
    kind = load_kind("cutout")
    assert_kind_entry(kind, "cutout")
    assert kind["model"]["id"] == "ZhengPeng7/BiRefNet" and kind["model"]["licence"] == "mit"
    assert kind["prompt"] == "none" and kind["input"] == "picture" and kind["gpu"] == "T4"


def test_picture_only():
    prompt, raw, mime, options = check_request(png_body(), cutout.KIND)
    assert prompt == "" and raw.startswith(b"\x89PNG") and options == {}
    with pytest.raises(BadRequest, match="Unknown option"):
        check_request(png_body(options={"shape": "wide"}), cutout.KIND)


def test_graph_is_the_blueprint():
    g = cutout.graph("in-1.jpg")
    assert_graph_ok(g)
    assert g["1"]["inputs"]["bg_removal_name"] == "birefnet.safetensors"
    assert g["3"]["inputs"]["resolution"] % 32 == 0
    assert g["5"]["inputs"]["alpha"] == ["4", 0] and g["4"]["inputs"]["mask"] == ["3", 0]
