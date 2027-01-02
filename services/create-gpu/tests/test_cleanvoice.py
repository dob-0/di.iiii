"""cleanvoice kind. No GPU, no network."""
import base64
import pathlib
import sys

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from common import BadRequest, load_kind  # noqa: E402
from kinds import cleanvoice as cv  # noqa: E402
from kinds.voice import check_sound_request, handle  # noqa: E402
from test_voice import check_entry  # noqa: E402

KIND = load_kind("cleanvoice")


def test_entry():
    check_entry(KIND, "cleanvoice")
    assert KIND["input"] == "sound" and KIND["prompt"] == "none" and KIND["options"] == {}
    assert KIND["model"]["revision"] == "9b0285b3fe8403aa8e2f1dbb2165a80a4294c970"  # = the package registry's pin


def test_words_ignored_sound_needed():
    body = {"prompt": "", "input": {"mime": "audio/wav", "base64": base64.b64encode(b"RIFF").decode()}}
    assert check_sound_request(body, KIND)[1] == b"RIFF"
    with pytest.raises(BadRequest, match="needs a sound"):
        check_sound_request({"prompt": "clean it"}, KIND)


def test_length_limit():
    cv.check_length(48000 * 1800, 48000)
    with pytest.raises(BadRequest, match="longer than 30 minutes"):
        cv.check_length(48000 * 1800 + 1, 48000)


def test_answer_headers():
    body = {"input": {"mime": "audio/wav", "base64": "UklGRg=="}}
    status, headers, data = handle(KIND, body, lambda *a: (b"fLaC", "audio/flac", None), clock=iter([0.0, 0.5]).__next__)
    assert status == 200 and headers["X-Di-Model"].startswith("inworld/voice-isolator@9b0285b") and headers["X-Di-Seconds"] == "0.5"
