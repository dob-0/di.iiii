"""model3d kind (no GPU, no network)."""
import base64
import importlib
import pathlib
import re
import struct
import sys

import numpy as np
import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from common import BadRequest, answer_headers, check_request, load_kind  # noqa: E402
from kinds import model3d  # noqa: E402

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 16
# The models / image_cond_model / rembg_model part of microsoft/TRELLIS.2-4B@af44b45 pipeline.json (read 2026-12-07).
PIPELINE = {"name": "Trellis2ImageTo3DPipeline", "args": {
    "models": {
        "sparse_structure_decoder": "microsoft/TRELLIS-image-large/ckpts/ss_dec_conv3d_16l8_fp16",
        "sparse_structure_flow_model": "ckpts/ss_flow_img_dit_1_3B_64_bf16",
        "shape_slat_decoder": "ckpts/shape_dec_next_dc_f16c32_fp16",
        "shape_slat_flow_model_512": "ckpts/slat_flow_img2shape_dit_1_3B_512_bf16",
        "shape_slat_flow_model_1024": "ckpts/slat_flow_img2shape_dit_1_3B_1024_bf16",
        "tex_slat_decoder": "ckpts/tex_dec_next_dc_f16c32_fp16",
        "tex_slat_flow_model_512": "ckpts/slat_flow_imgshape2tex_dit_1_3B_512_bf16",
        "tex_slat_flow_model_1024": "ckpts/slat_flow_imgshape2tex_dit_1_3B_1024_bf16"},
    "image_cond_model": {"name": "DinoV3FeatureExtractor", "args": {"model_name": "facebook/dinov3-vitl16-pretrain-lvd1689m"}},
    "rembg_model": {"name": "BiRefNet", "args": {"model_name": "briaai/RMBG-2.0"}},
    "default_pipeline_type": "1024_cascade"}}
LAYOUT = {"base_color": slice(0, 3), "metallic": slice(3, 4), "roughness": slice(4, 5), "alpha": slice(5, 6)}


def test_kind_entry_pinned_and_checked():
    kind = load_kind("model3d")
    m = kind["model"]
    assert kind["key"] == "model3d" and re.fullmatch(r"[A-Z0-9][A-Za-z0-9 ]{0,11}", kind["label"])
    assert m["id"] == "microsoft/TRELLIS.2-4B" and m["licence"].startswith("mit") and "DINOv3" in m["licence"] and m["checked"] == "2026-12-07"
    for entry in [m, *m["parts"]]:
        assert re.fullmatch(r"[0-9a-f]{40}", entry["revision"]), entry["id"]
    assert kind["input"] == "picture" and kind["prompt"] == "none" and kind["options"] == {}
    assert kind["output"] == "model/gltf-binary" and kind["endpoint"] == "di-create-model3d" and kind["gpu"] == "L4"
    named = [v for v in PIPELINE["args"]["models"].values() if v.startswith("ckpts/")]
    assert sorted(m["files"]) == sorted(["pipeline.json"] + [f"{v}.{e}" for v in named for e in ("json", "safetensors")])
    ids = [p["id"] for p in m["parts"]]
    assert "briaai/RMBG-2.0" not in ids and not any("hunyuan" in i.lower() for i in ids)


def test_needs_a_picture_and_ignores_words():
    with pytest.raises(BadRequest, match="needs a picture"):
        check_request({"prompt": "a chair"}, model3d.KIND)
    body = {"input": {"mime": "image/png", "base64": base64.b64encode(PNG).decode()}}
    prompt, raw, mime, options = check_request(body, model3d.KIND)
    assert raw == PNG and prompt == "" and options == {}
    with pytest.raises(BadRequest, match="Unknown option"):
        check_request(dict(body, options={"steps": 9}), model3d.KIND)


def test_picture_type_by_bytes():
    assert model3d.picture_type(PNG) == "png"
    assert model3d.picture_type(b"\xff\xd8\xff\xe0" + b"\x00" * 8) == "jpeg"
    assert model3d.picture_type(b"RIFF\x00\x00\x00\x00WEBPVP8 ") == "webp"
    with pytest.raises(BadRequest, match="PNG, JPEG or WEBP"):
        model3d.picture_type(b"GIF89a....")


def test_pipeline_loads_only_pinned_folders():
    cfg = model3d.pinned_pipeline_args(PIPELINE, root="/models")
    sha = model3d.KIND["model"]["revision"]
    models = cfg["args"]["models"]
    assert models["shape_slat_decoder"] == f"hf/microsoft/TRELLIS.2-4B/{sha}/ckpts/shape_dec_next_dc_f16c32_fp16"
    assert models["sparse_structure_decoder"] == (
        "hf/microsoft/TRELLIS-image-large/25e0d31ffbebe4b5a97464dd851910efc3002d96/ckpts/ss_dec_conv3d_16l8_fp16")
    assert all(not v.startswith("/") and re.search(r"/[0-9a-f]{40}/", v) for v in models.values())
    assert cfg["args"]["image_cond_model"]["args"]["model_name"] == (
        "/models/hf/facebook/dinov3-vitl16-pretrain-lvd1689m/ea8dc2863c51be0a264bab82070e3e8836b02d51")
    assert cfg["args"]["rembg_model"]["args"]["model_name"] == (
        "/models/hf/ZhengPeng7/BiRefNet/e2bf8e4460fc8fa32bba5ea4d94b3233d367b0e4")
    assert "RMBG" not in str(cfg) and PIPELINE["args"]["rembg_model"]["args"]["model_name"] == "briaai/RMBG-2.0"


def test_pipeline_with_an_unpinned_repo_fails_loudly():
    cfg = {"args": dict(PIPELINE["args"], models={"x": "someone/else/ckpts/y"})}
    with pytest.raises(KeyError, match="not pinned"):
        model3d.pinned_pipeline_args(cfg)


def test_nvdiffrast_guard_imports_but_refuses_use():
    mods = {}
    model3d.install_nvdiffrast_guard(mods)
    saved = {k: sys.modules.pop(k) for k in ("nvdiffrast", "nvdiffrast.torch") if k in sys.modules}
    try:
        sys.modules.update(mods)
        dr = importlib.import_module("nvdiffrast.torch")
        import nvdiffrast.torch as dr2  # noqa: PLC0415  the exact line in o_voxel/postprocess.py
        assert dr is dr2
        with pytest.raises(RuntimeError, match="research or evaluation"):
            dr.RasterizeCudaContext()
    finally:
        for k in ("nvdiffrast", "nvdiffrast.torch"):
            sys.modules.pop(k, None)
        sys.modules.update(saved)


def test_guard_never_replaces_an_installed_module():
    real = object()
    mods = {"nvdiffrast.torch": real}
    assert model3d.install_nvdiffrast_guard(mods) is real


def test_srgb_to_linear_reference_values():
    out = model3d.srgb_to_linear([0.0, 0.04045, 0.5, 1.0])
    assert np.allclose(out, [0.0, 0.04045 / 12.92, 0.21404, 1.0], atol=1e-5)


def test_glb_arrays_axes_and_colours():
    v = np.array([[1, 2, 3], [0, 0, 0]], np.float32)
    n = np.array([[0, 2, 0], [0, 0, 0]], np.float32)
    a = np.array([[1, 0, 0.5, 0.2, 0.6, 1], [0, 1, 0, 0.4, 0.8, 1]], np.float32)
    pos, nrm, rgba, metallic, roughness = model3d.glb_arrays(v, n, a, LAYOUT)
    assert pos[0].tolist() == [1, 3, -2] and nrm[0].tolist() == [0, 0, -1] and nrm[1].tolist() == [0, 0, 1]
    assert rgba.dtype == np.uint8 and rgba[0].tolist() == [255, 0, 55, 255]
    assert metallic == pytest.approx(0.3) and roughness == pytest.approx(0.7)
    assert v[0].tolist() == [1, 2, 3]   # input untouched


def test_write_glb_is_valid_gltf2():
    pos = np.array([[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], np.float32)
    nrm = np.tile(np.array([[0, 0, 1]], np.float32), (4, 1))
    rgba = np.array([[255, 0, 0, 255]] * 4, np.uint8)
    faces = np.array([[0, 1, 2], [0, 2, 3], [0, 3, 1]], np.int64)
    glb = model3d.write_glb(pos, nrm, rgba, faces, 0.25, 0.75)
    assert len(glb) % 4 == 0 and struct.unpack_from("<4sII", glb) == (b"glTF", 2, len(glb))
    gltf, blob = model3d.read_glb(glb)
    acc = gltf["accessors"]
    prim = gltf["meshes"][0]["primitives"][0]
    assert prim["attributes"] == {"POSITION": 0, "NORMAL": 1, "COLOR_0": 2} and prim["indices"] == 3
    assert acc[0]["min"] == [0, 0, 0] and acc[0]["max"] == [1, 1, 1] and acc[3]["count"] == 9
    assert acc[2]["componentType"] == 5121 and acc[2]["normalized"] is True and acc[2]["type"] == "VEC4"
    assert gltf["buffers"][0]["byteLength"] == len(blob)
    for view, acc_i in zip(gltf["bufferViews"], acc):
        assert view["byteOffset"] % 4 == 0 and view["byteOffset"] + view["byteLength"] <= len(blob)
    v0 = gltf["bufferViews"][0]
    back = np.frombuffer(blob[v0["byteOffset"]:v0["byteOffset"] + v0["byteLength"]], "<f4").reshape(-1, 3)
    assert np.array_equal(back, pos)
    v3 = gltf["bufferViews"][3]
    idx = np.frombuffer(blob[v3["byteOffset"]:v3["byteOffset"] + v3["byteLength"]], "<u4")
    assert idx.tolist() == faces.reshape(-1).tolist()
    pbr = gltf["materials"][0]["pbrMetallicRoughness"]
    assert pbr["metallicFactor"] == 0.25 and pbr["roughnessFactor"] == 0.75


def test_write_glb_refuses_mismatched_arrays():
    pos = np.zeros((3, 3), np.float32)
    with pytest.raises(ValueError):
        model3d.write_glb(pos, pos, np.zeros((3, 4), np.uint8), np.array([[0, 1, 3]]), 0, 1)
    with pytest.raises(ValueError):
        model3d.write_glb(pos, pos[:2], np.zeros((3, 4), np.uint8), np.array([[0, 1, 2]]), 0, 1)


def test_read_glb_refuses_garbage():
    with pytest.raises(ValueError):
        model3d.read_glb(b"glTF" + struct.pack("<II", 1, 12))


def test_answer_headers_name_the_pinned_model():
    h = answer_headers(model3d.KIND, 3.0)
    assert h["X-Di-Model"] == "microsoft/TRELLIS.2-4B@af44b45f2e35a493886929c6d786e563ec68364d" and "X-Di-Note" not in h
