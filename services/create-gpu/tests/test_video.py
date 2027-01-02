"""video kind (no GPU, no network)."""
import base64
import pathlib
import re
import sys

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from common import BadRequest, answer_headers, check_request, load_kind  # noqa: E402
from kinds import video  # noqa: E402

MODAL_GPUS = {"T4", "L4", "A10", "L40S", "A100", "A100-40GB", "A100-80GB", "RTX-PRO-6000", "H100", "H200", "B200", "B300"}
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 16


def picture(mime="image/png", raw=PNG):
    return {"mime": mime, "base64": base64.b64encode(raw).decode()}


def test_kind_entry_pinned_and_checked():
    kind = load_kind("video")
    assert kind["key"] == "video" and re.fullmatch(r"[A-Z0-9][A-Za-z0-9 ]{0,11}", kind["label"])
    m = kind["model"]
    assert m["id"] == "Wan-AI/Wan2.2-TI2V-5B" and re.fullmatch(r"[0-9a-f]{40}", m["revision"])
    assert m["licence"] == "apache-2.0" and m["checked"] == "2026-12-07" and m["card_url"].endswith(m["id"])
    for f in m["files"]:
        assert re.fullmatch(r"[0-9a-f]{40}", f["revision"]) and re.fullmatch(r"[0-9a-f]{64}", f["sha256"])
    assert {f["folder"] for f in m["files"]} == {"diffusion_models", "text_encoders", "vae"}
    assert kind["gpu"] in MODAL_GPUS and kind["output"] == "video/mp4" and kind["endpoint"] == "di-create-video"
    assert kind["input"] == "picture" and kind["input_optional"] is True and kind["prompt"] == "required"
    refused = ("hunyuan", "ltx")
    assert not any(word in str(kind).lower() for word in refused)


def test_words_only_works():
    body = {"prompt": "a red kite over the sea"}
    assert video.kind_for(body)["input"] == "none" and video.KIND["input"] == "picture"   # the loaded entry is not changed
    prompt, raw, mime, options = check_request(body, video.kind_for(body))
    assert prompt == "a red kite over the sea" and raw is None and options == {"seconds": 5, "shape": "wide"}


def test_optional_picture_is_checked_like_any_picture():
    body = {"prompt": "the cat turns its head", "input": picture()}
    kind = video.kind_for(body)
    assert kind is video.KIND and kind["input"] == "picture"
    _, raw, mime, _ = check_request(body, kind)
    assert raw == PNG and mime == "image/png"
    bad = {"prompt": "x", "input": picture(mime="audio/wav")}
    with pytest.raises(BadRequest, match="needs a picture, not audio/wav"):
        check_request(bad, video.kind_for(bad))
    with pytest.raises(BadRequest, match="could not be read"):
        body = {"prompt": "x", "input": {"mime": "image/png", "base64": "@@@"}}
        check_request(body, video.kind_for(body))


def test_words_required_and_options_bounded():
    with pytest.raises(BadRequest, match="Say what to make"):
        check_request({"prompt": " ", "input": picture()}, video.kind_for({"input": picture()}))
    for bad in ({"seconds": 6}, {"seconds": 2}, {"seconds": "5"}, {"shape": "square"}, {"steps": 50}):
        with pytest.raises(BadRequest):
            body = {"prompt": "x", "options": bad}
            check_request(body, video.kind_for(body))


def test_start_picture_must_really_be_a_picture():
    assert video.picture_type(PNG) == "png" and video.picture_type(b"\xff\xd8\xff\xe0") == "jpeg"
    assert video.picture_type(b"RIFF\x00\x00\x00\x00WEBPVP8 ") == "webp"
    for raw in (b"<svg xmlns='http://www.w3.org/2000/svg'/>", b"GIF89a", b"\x00\x00\x00\x18ftypheic"):
        with pytest.raises(BadRequest, match="PNG, JPEG or WEBP"):
            video.picture_type(raw)


def test_frames_are_4k_plus_1_at_24_fps():
    assert [video.frames_for(s) for s in (3, 4, 5)] == [73, 97, 121]   # 121 = template length for 5 s
    for s in (3, 3.3, 3.5, 4.2, 4.9, 5):
        n = video.frames_for(s)
        assert (n - 1) % 4 == 0 and abs((n - 1) / 24 - s) <= 2 / 24


def test_sizes_are_the_cards_720p_and_fit_the_node():
    assert video.size_for("wide") == (1280, 704) and video.size_for("tall") == (704, 1280)
    assert video.size_for(None) == (1280, 704)
    for w, h in video.SIZES.values():
        assert w % 32 == 0 and h % 32 == 0   # Wan22ImageToVideoLatent width/height step=32


def test_graph_words_only_matches_template():
    g = video.graph("a kite", {"seconds": 5, "shape": "tall"}, seed=7)
    assert video.check_video_graph(g) == "12"
    assert "8" not in g and "start_image" not in g["7"]["inputs"]
    lat = g["7"]["inputs"]
    assert (lat["width"], lat["height"], lat["length"], lat["batch_size"]) == (704, 1280, 121, 1)
    k = g["9"]["inputs"]
    assert (k["steps"], k["cfg"], k["sampler_name"], k["scheduler"], k["denoise"], k["seed"]) == (20, 5.0, "uni_pc", "simple", 1.0, 7)
    assert g["4"]["inputs"]["shift"] == 8.0 and g["11"]["inputs"]["fps"] == 24.0
    assert g["2"]["inputs"]["type"] == "wan"
    names = {pathlib.PurePosixPath(f["path"]).name for f in video.KIND["model"]["files"]}
    assert {g["1"]["inputs"]["unet_name"], g["2"]["inputs"]["clip_name"], g["3"]["inputs"]["vae_name"]} == names
    assert g["12"]["inputs"]["format"] == "mp4" and g["12"]["inputs"]["format.codec"] == "auto"
    assert g["5"]["inputs"]["text"] == "a kite" and g["6"]["inputs"]["text"] == video.NEGATIVE


def test_graph_with_start_picture():
    g = video.graph("a kite", {"seconds": 3, "shape": "wide"}, seed=1, image_name="in-x.png")
    video.check_video_graph(g)
    assert g["8"] == {"class_type": "LoadImage", "inputs": {"image": "in-x.png"}}
    assert g["7"]["inputs"]["start_image"] == ["8", 0] and g["7"]["inputs"]["length"] == 73


def test_check_video_graph_refuses_broken_graphs():
    g = video.graph("a", {}, seed=1)
    g["10"]["inputs"]["samples"] = ["99", 0]
    with pytest.raises(ValueError, match="links to"):
        video.check_video_graph(g)
    g = video.graph("a", {}, seed=1)
    del g["12"]
    with pytest.raises(ValueError, match="one SaveVideo"):
        video.check_video_graph(g)


def test_answer_headers_name_the_pinned_model():
    h = answer_headers(video.KIND, 12.34, "seed 5")
    assert h["X-Di-Model"] == "Wan-AI/Wan2.2-TI2V-5B@921dbaf3f1674a56f47e83fb80a34bac8a8f203e"
    assert h["X-Di-Seconds"] == "12.3" and h["X-Di-Note"] == "seed 5"
