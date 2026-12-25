"""edit kind (no GPU, no network)."""
import pathlib
import sys

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from common import BadRequest, check_request, load_kind  # noqa: E402
from kinds import edit  # noqa: E402
from test_picture import assert_graph_ok, assert_kind_entry, png_body  # noqa: E402


def test_kind_entry_same_model_as_picture():
    kind = load_kind("edit")
    assert_kind_entry(kind, "edit")
    assert kind["input"] == "picture" and kind["prompt"] == "required" and kind["options"] == {}
    assert kind["model"] == load_kind("picture")["model"]


def test_needs_words_and_a_picture():
    with pytest.raises(BadRequest, match="Say what to make"):
        check_request(png_body(), edit.KIND)
    with pytest.raises(BadRequest, match="needs a picture"):
        check_request({"prompt": "make it blue"}, edit.KIND)
    with pytest.raises(BadRequest, match="needs a picture, not audio/wav"):
        check_request({"prompt": "x", "input": {"mime": "audio/wav", "base64": "AAAA"}}, edit.KIND)


def test_graph_matches_template():
    prompt, raw, mime, options = check_request(png_body(prompt="make the bag blue"), edit.KIND)
    g = edit.graph(prompt, "in-1.png", 5)
    assert_graph_ok(g)
    assert g["4"]["inputs"]["image"] == "in-1.png"
    assert g["5"]["inputs"]["megapixels"] == 1.0
    assert g["14"]["inputs"]["positive"] == ["10", 0] and g["14"]["inputs"]["negative"] == ["11", 0]
    assert g["10"]["inputs"]["latent"] == ["7", 0] and g["11"]["inputs"]["latent"] == ["7", 0]
    assert g["13"]["inputs"]["steps"] == 4 and g["14"]["inputs"]["cfg"] == 1.0
    assert g["12"]["inputs"]["width"] == ["6", 0] and g["12"]["inputs"]["height"] == ["6", 1]
