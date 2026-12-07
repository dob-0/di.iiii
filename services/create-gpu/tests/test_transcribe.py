"""transcribe kind: request check, .srt and text answers. No GPU, no network."""
import base64
import pathlib
import sys

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from common import BadRequest, load_kind  # noqa: E402
from kinds import transcribe as tr  # noqa: E402
from kinds.voice import check_sound_request  # noqa: E402
from test_voice import check_entry  # noqa: E402

KIND = load_kind("transcribe")
SND = {"mime": "audio/ogg", "base64": base64.b64encode(b"OggS").decode()}


def test_entry():
    check_entry(KIND, "transcribe")
    assert KIND["prompt"] == "none" and KIND["input"] == "sound"
    langs = KIND["options"]["language"]["choices"]
    assert langs[0] == "auto" and "hy" in langs and len(langs) == 1 + len(set(langs[1:]))


def test_defaults():
    prompt, raw, mime, options = check_sound_request({"input": SND}, KIND)
    assert raw == b"OggS" and options == {"format": "text", "language": "auto"}


def test_armenian_and_srt():
    _, _, _, options = check_sound_request({"input": SND, "options": {"language": "hy", "format": "srt"}}, KIND)
    assert tr.generate_kwargs(options) == {"task": "transcribe", "language": "hy"}
    assert tr.generate_kwargs({"language": "auto"}) == {"task": "transcribe"}


def test_unknown_language_refused():
    with pytest.raises(BadRequest, match="language must be one of"):
        check_sound_request({"input": SND, "options": {"language": "klingon"}}, KIND)


def test_needs_sound():
    with pytest.raises(BadRequest, match="This needs a sound to start from"):
        check_sound_request({"prompt": "", "input": None}, KIND)


def test_srt_time():
    assert tr.srt_time(0) == "00:00:00,000" and tr.srt_time(3661.5) == "01:01:01,500" and tr.srt_time(-1) == "00:00:00,000"


def test_to_srt_fills_missing_end():
    chunks = [{"timestamp": (0.0, 2.5), "text": " Barev "}, {"timestamp": (2.5, None), "text": "dzez"},
              {"timestamp": (3.0, 3.0), "text": "  "}]
    assert tr.to_srt(chunks, total_s=4.0) == ("1\n00:00:00,000 --> 00:00:02,500\nBarev\n\n"
                                              "2\n00:00:02,500 --> 00:00:04,000\ndzez\n")


def test_answer_body():
    result = {"text": " Hello there. ", "chunks": [{"timestamp": (0.0, 1.0), "text": "Hello there."}]}
    data, mime, note = tr.answer_body(result, {"format": "text"}, 1.0)
    assert data == "Hello there.\n".encode() and mime.startswith("text/plain") and note is None
    data, mime, _ = tr.answer_body(result, {"format": "srt"}, 1.0)
    assert mime.startswith("application/x-subrip") and data.startswith(b"1\n00:00:00,000 --> 00:00:01,000")
    _, _, note = tr.answer_body({"text": ""}, {"format": "text"}, 1.0)
    assert note == "No speech was heard."
