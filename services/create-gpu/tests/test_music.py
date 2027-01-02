"""music kind: words, options, the ComfyUI graph and its output. No GPU, no network."""
import pathlib
import re
import sys

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from common import BadRequest, check_request, load_kind  # noqa: E402
from kinds import music  # noqa: E402
from test_voice import check_entry  # noqa: E402

KIND = load_kind("music")


def test_entry():
    check_entry(KIND, "music")
    assert KIND["input"] == "none" and KIND["output"] == "audio/mpeg"
    assert KIND["options"] == {"seconds": {"min": 10, "max": 120, "default": 30}}
    files = KIND["model"]["files"]
    assert [f["folder"] for f in files] == ["diffusion_models", "text_encoders", "text_encoders", "vae"]
    for f in files:
        assert re.fullmatch(r"[0-9a-f]{64}", f["sha256"]) and re.fullmatch(r"[0-9a-f]{40}", f["revision"])
    # the DiT is byte-identical to the source repo's acestep-v15-turbo/model.safetensors (HF LFS sha256, 2026-12-07)
    assert files[0]["sha256"] == "3f6e0797fad420a39bd33979eb6e840e30989e34a3794e843d23b60ec6e422d7"


def test_seconds_option():
    assert check_request({"prompt": "calm piano"}, KIND)[3] == {"seconds": 30}
    assert check_request({"prompt": "x", "options": {"seconds": 120}}, KIND)[3] == {"seconds": 120}
    for bad in (5, 121, "60"):
        with pytest.raises(BadRequest, match="seconds must be between 10 and 120"):
            check_request({"prompt": "x", "options": {"seconds": bad}}, KIND)


def test_words_required():
    with pytest.raises(BadRequest, match="Say what to make"):
        check_request({"prompt": ""}, KIND)


def test_split_words():
    assert music.split_words("warm lo-fi piano") == ("warm lo-fi piano", "[Instrumental]")
    assert music.split_words("folk, duduk\r\n\r\n[verse]\nBarev\n\n[chorus]\nla") == ("folk, duduk", "[verse]\nBarev\n\n[chorus]\nla")
    assert music.split_words("rock\n\n   ") == ("rock", "[Instrumental]")


def test_graph():
    g = music.graph("dark techno\n\n[verse]\nhi", 45, 1234)
    assert music.check_audio_graph(g) == "107"
    enc, lat, ks = g["94"]["inputs"], g["98"]["inputs"], g["3"]["inputs"]
    assert enc["duration"] == lat["seconds"] == 45.0 and enc["seed"] == ks["seed"] == 1234
    assert enc["tags"] == "dark techno" and enc["lyrics"] == "[verse]\nhi"
    assert (ks["steps"], ks["cfg"], ks["sampler_name"], ks["scheduler"]) == (8, 1.0, "euler", "simple")
    assert g["104"]["inputs"]["unet_name"] == "acestep_v1.5_turbo.safetensors"
    assert (g["105"]["inputs"]["clip_name1"], g["105"]["inputs"]["clip_name2"]) == ("qwen_0.6b_ace15.safetensors", "qwen_1.7b_ace15.safetensors")
    assert g["106"]["inputs"]["vae_name"] == "ace_1.5_vae.safetensors" and g["105"]["inputs"]["type"] == "ace"


def test_check_audio_graph_catches_broken_links():
    g = music.graph("x", 10, 1)
    g["18"]["inputs"]["vae"] = ["999", 0]
    with pytest.raises(ValueError, match="missing node 999"):
        music.check_audio_graph(g)
    del g["107"]
    with pytest.raises(ValueError, match="one SaveAudioMP3"):
        music.check_audio_graph(g)


def test_audio_file():
    entry = {"status": {"status_str": "success"}, "outputs": {"107": {"audio": [{"filename": "di_00001_.mp3", "subfolder": "", "type": "output"}]}}}
    assert music.audio_file(entry, "107", "/tmp/out") == pathlib.Path("/tmp/out/di_00001_.mp3")
    with pytest.raises(RuntimeError, match="no sound"):
        music.audio_file({"outputs": {}}, "107", "/tmp/out")
    with pytest.raises(RuntimeError, match="status error"):
        music.audio_file({"status": {"status_str": "error"}}, "107", "/tmp/out")
