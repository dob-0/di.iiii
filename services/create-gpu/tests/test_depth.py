"""depth kind (no GPU, no network)."""
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from common import check_request, load_kind  # noqa: E402
from kinds import depth  # noqa: E402
from test_picture import assert_graph_ok, assert_kind_entry, png_body  # noqa: E402


def test_kind_entry_apache_mono_only():
    kind = load_kind("depth")
    assert_kind_entry(kind, "depth")
    assert kind["model"]["id"] == "depth-anything/DA3MONO-LARGE" and kind["model"]["licence"] == "apache-2.0"
    assert all("GIANT" not in f["path"].upper() and "NESTED" not in f["path"].upper() for f in kind["model"]["files"])
    assert kind["prompt"] == "none" and kind["gpu"] == "T4"


def test_graph_is_the_blueprint():
    check_request(png_body(), depth.KIND)
    g = depth.graph("in-1.png")
    assert_graph_ok(g)
    assert g["1"]["inputs"]["model_name"] == "depth_anything_3_mono_large.safetensors"
    assert g["3"]["inputs"]["mode"] == "mono" and g["3"]["inputs"]["resolution"] % 14 == 0
    assert g["4"]["inputs"]["output"] == "depth" and g["4"]["inputs"]["output.normalization"] == "v2_style"
