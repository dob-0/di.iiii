"""voice kind + the shared sound layer in kinds/voice.py. No GPU, no network."""
import base64
import json
import pathlib
import re
import sys

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from common import BadRequest, load_kind  # noqa: E402
from kinds import voice  # noqa: E402

KIND = load_kind("voice")
GPUS = {"T4", "L4", "A10", "L40S", "A100", "A100-40GB", "A100-80GB", "RTX-PRO-6000", "H100", "H200", "B200"}  # modal.com/docs/guide/gpu, 2026-12-07


def snd(mime="audio/mpeg", data=b"ID3fake"):
    return {"mime": mime, "base64": base64.b64encode(data).decode()}


def check_entry(kind, key):
    """The contract's kinds.json fields, as every sound kind writes them."""
    assert kind["key"] == key and kind["endpoint"] == f"di-create-{key}"
    assert re.fullmatch(r"[A-Z0-9][A-Za-z0-9 ]{0,11}", kind["label"])  # plain words, short enough for the page's row
    m = kind["model"]
    assert re.fullmatch(r"[0-9a-f]{40}", m["revision"]) and m["licence"] in {"apache-2.0", "mit"}
    assert m["checked"] == "2026-12-07" and m["card_url"] == f"https://huggingface.co/{m['id']}" and "commercial" in m["use"]
    assert kind["gpu"] in GPUS and kind["input"] in {"none", "picture", "sound", "video"}
    assert kind["prompt"] in {"required", "optional", "none"} and isinstance(kind["timeout_s"], int)
    assert "/" in kind["output"]


def test_entry():
    check_entry(KIND, "voice")
    assert KIND["input"] == "sound" and KIND["input_optional"] is True and KIND["prompt"] == "required"
    assert "hy" not in KIND["languages"] and len(KIND["languages"]) == 30  # card: 30 languages, no Armenian


def test_words_only_is_fine():
    prompt, raw, mime, options = voice.check_sound_request({"prompt": " Hello "}, KIND)
    assert (prompt, raw, mime, options) == ("Hello", None, None, {})


def test_words_and_sample():
    prompt, raw, mime, _ = voice.check_sound_request({"prompt": "Hi", "input": snd("audio/webm", b"webm")}, KIND)
    assert raw == b"webm" and mime == "audio/webm"


def test_video_sound_track_accepted():
    _, raw, mime, _ = voice.check_sound_request({"prompt": "Hi", "input": snd("video/mp4", b"mp4")}, KIND)
    assert mime == "video/mp4"


def test_picture_refused_as_sample():
    with pytest.raises(BadRequest, match="needs a sound, not image/png"):
        voice.check_sound_request({"prompt": "Hi", "input": snd("image/png")}, KIND)


def test_words_required():
    with pytest.raises(BadRequest, match="Say what to make"):
        voice.check_sound_request({"prompt": "", "input": snd()}, KIND)


def test_required_sound_missing():
    with pytest.raises(BadRequest, match="This needs a sound to start from"):
        voice.check_sound_request({"prompt": ""}, {**KIND, "input_optional": False, "prompt": "none"})


def test_options_refused():
    with pytest.raises(BadRequest, match="Unknown option"):
        voice.check_sound_request({"prompt": "Hi", "options": {"speed": 2}}, KIND)


def test_decode_args():
    args = voice.decode_args("/t/in", "/t/out.wav", 16000, 20)
    assert args[0] == "ffmpeg" and args[-1] == "/t/out.wav" and "-nostdin" in args and "-vn" in args
    assert args[args.index("-ac") + 1] == "1" and args[args.index("-ar") + 1] == "16000" and args[args.index("-t") + 1] == "20"
    assert "-t" not in voice.decode_args("/t/in", "/t/out.wav", 48000)


def test_to_flac_roundtrip():
    np = pytest.importorskip("numpy")
    sf = pytest.importorskip("soundfile")
    import io
    data = voice.to_flac(np.sin(np.linspace(0, 100, 48000)) * 1.5, 48000)  # 1.5: clipped, not wrapped
    assert data[:4] == b"fLaC"
    back, rate = sf.read(io.BytesIO(data))
    assert rate == 48000 and len(back) == 48000 and back.max() <= 1.0


def test_handle_ok_headers():
    ticks = iter([10.0, 12.25])
    status, headers, body = voice.handle(KIND, {"prompt": "Hi"}, lambda p, r, m, o: (b"fLaC..", "audio/flac", None),
                                         clock=lambda: next(ticks))
    assert status == 200 and body == b"fLaC.." and headers["Content-Type"] == "audio/flac"
    assert headers["X-Di-Model"] == "openbmb/VoxCPM2@7936080b41163874f38610f46f438e2c0757f9fd"
    assert headers["X-Di-Seconds"] == "2.2" and "X-Di-Note" not in headers


def test_handle_bad_request_is_plain_json():
    status, headers, body = voice.handle(KIND, "not json", lambda *a: None)
    assert status == 400 and headers["Content-Type"] == "application/json"
    assert json.loads(body) == {"error": "The request is not a JSON object."}


def test_handle_failure_has_no_stack_trace():
    def boom(*a):
        raise RuntimeError("CUDA out of memory at /root/secret/path.py line 9")
    status, _, body = voice.handle(KIND, {"prompt": "Hi"}, boom)
    assert status == 500 and b"Traceback" not in body and b"secret" not in body and json.loads(body)["error"]


def test_handle_badrequest_from_make():
    def unreadable(*a):
        raise BadRequest("The sound could not be read.")
    status, _, body = voice.handle(KIND, {"prompt": "Hi", "input": snd()}, unreadable)
    assert status == 400 and json.loads(body) == {"error": "The sound could not be read."}


def test_voice_note_ascii():
    assert voice.voice_note(False) is None
    note = voice.voice_note(True)
    assert note.isascii() and "yes" in note  # HTTP header values must be latin-1; ours stay ASCII


def test_modal_definition_imports():
    """With the modal package present, the module defines one app with the Voice class (no network)."""
    if voice.modal is None:
        pytest.skip("modal not installed")
    assert voice.app.name == "di-create" and hasattr(voice, "Voice")


def test_image_pins_one_hub_and_torch_pair():
    pins = voice.image_pins("voxcpm==2.0.3", "huggingface_hub==0.36.2")
    assert [p for p in pins if p.startswith("huggingface_hub")] == ["huggingface_hub==0.36.2"]
    assert "huggingface_hub==2.6.0" in voice.image_pins("inworld-voice-isolation==1.0.0")
    assert all("==" in p for p in pins) and {"torch==2.11.0", "torchaudio==2.11.1", "torchcodec==0.11.1"} <= set(pins)
