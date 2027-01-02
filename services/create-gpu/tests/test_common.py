import base64
import pathlib
import sys

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from common import BadRequest, check_request  # noqa: E402

KIND = {"input": "picture", "prompt": "optional", "options": {"shape": {"choices": ["square", "wide"], "default": "square"}},
        "model": {"id": "x/y", "revision": "abc"}}


def test_needs_a_picture():
    with pytest.raises(BadRequest, match="needs a picture"):
        check_request({"prompt": ""}, KIND)


def test_picture_ok_and_default_option():
    body = {"input": {"mime": "image/png", "base64": base64.b64encode(b"png").decode()}}
    prompt, raw, mime, options = check_request(body, KIND)
    assert raw == b"png" and mime == "image/png" and options == {"shape": "square"}


def test_unknown_option_refused():
    body = {"input": {"mime": "image/png", "base64": "cG5n"}, "options": {"steps": 99}}
    with pytest.raises(BadRequest, match="Unknown option"):
        check_request(body, KIND)


def test_words_required():
    with pytest.raises(BadRequest, match="Say what to make"):
        check_request({"prompt": "  "}, {"input": "none", "model": {"id": "a", "revision": "b"}})


def test_sound_input_accepts_audio():
    kind = {"input": "sound", "prompt": "none", "model": {"id": "a", "revision": "b"}}
    _, raw, mime, _ = check_request({"input": {"mime": "audio/wav", "base64": "cG5n"}}, kind)
    assert raw == b"png" and mime == "audio/wav"


def test_optional_input_may_be_missing():
    kind = {"input": "sound", "input_optional": True, "model": {"id": "a", "revision": "b"}}
    prompt, raw, _, _ = check_request({"prompt": "hello"}, kind)
    assert prompt == "hello" and raw is None
