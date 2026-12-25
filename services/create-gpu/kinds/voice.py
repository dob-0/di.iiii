"""voice: words spoken aloud, optionally in the voice of a short sample. openbmb/VoxCPM2, pinned.

Reference code: the model card's "Quick Start" (openbmb/VoxCPM2@7936080b41163874f38610f46f438e2c0757f9fd) and
voxcpm==2.0.3 (OpenBMB/VoxCPM@19b6bf7590025418821a86dcb817504e0ad7e5df, src/voxcpm/core.py):
VoxCPM.from_pretrained(<local dir>, load_denoiser=False); generate(text, reference_wav_path=…, cfg_value=2.0,
inference_timesteps=10). A voice description in brackets at the start of the words, "(a calm old man)Hello",
shapes the voice when no sample is given (card: "Voice Design").

This file also holds the sound layer the other sound kinds (transcribe, cleanvoice, music) share, as
kinds/picture.py does for ComfyUI: the sound-aware request check (common.check_request maps only
"picture" to image/*, so "sound" needs audio/*; and "input_optional"), ffmpeg decoding, FLAC encoding,
the pure web answer and the sound image. Proposal in the helper report: move it into common.py / sound.py.

Pure, GPU-free parts (tests/test_voice.py): check_sound_request(), decode_args(), to_flac(), handle(), voice_note(), image_pins().
"""
import asyncio
import io
import json
import pathlib
import subprocess
import sys
import tempfile
import time
import traceback

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from common import MODELS_DIR, BadRequest, answer_headers, check_request, load_kind, make_app  # noqa: E402

KEY = "voice"
KIND = load_kind(KEY)

SOUND_MIMES = ("audio/", "video/")  # a video's sound track is read too (ffmpeg drops the picture)
SAMPLE_MAX_S = 20                   # a voice sample longer than this is cut to its first 20 s
SAMPLE_RATE_IN = 16000              # card: "AudioVAE V2 (asymmetric encode/decode, 16kHz in → 48kHz out)"
CFG_VALUE = 2.0                     # card Quick Start
INFERENCE_TIMESTEPS = 10            # card Quick Start
SCALEDOWN_S = 90                    # contract: 60-120 s
STARTUP_S = 1200                    # first run fetches the weights into the volume
MAX_CONTAINERS = 3                  # a cap on rented GPUs running at once
# One torch line for every non-ComfyUI sound image: torchaudio 2.11.1 needs torch>=2.11; torchcodec 0.11 is
# the pair of torch 2.11 (torchcodec README compatibility table).
TORCH = ["torch==2.11.0", "torchaudio==2.11.1", "torchcodec==0.11.1"]
WEB_PINS = ["fastapi[standard]==0.165.2", "soundfile==0.14.0", "numpy==2.3.5"]
HUB_PIN = "huggingface_hub==2.6.0"  # a kind may pass its own (transformers 4.x needs huggingface_hub<1)
# Checked 2026-12-07 with `uv pip compile --no-build` for linux/py3.12: cleanvoice and transcribe resolve on wheels;
# voice resolves once argbind, oss2 and distance (sdist only, built in the image) are set aside.


# ---- pure parts -----------------------------------------------------------------------------------------
def check_sound_request(body, kind):
    """common.check_request for kinds whose input is a sound: audio/* or video/*; "input_optional" lets it be absent."""
    needs = kind.get("input", "none")
    if needs != "sound":
        return check_request(body, kind)
    data = body.get("input") if isinstance(body, dict) else None
    if data is None and kind.get("input_optional"):
        return check_request(body, {**kind, "input": "none"})
    if not isinstance(data, dict) or not data.get("base64"):
        raise BadRequest("This needs a sound to start from.")
    mime = str(data.get("mime") or "")
    if not mime.startswith(SOUND_MIMES):
        raise BadRequest(f"This needs a sound, not {mime or 'an unknown file'}.")
    return check_request(body, {**kind, "input": "any"})


def decode_args(src, dst, rate, max_s=None):
    """ffmpeg argv: any sound or video file -> mono float WAV at `rate`; at most max_s seconds when given."""
    args = ["ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", "-y", "-i", str(src), "-vn", "-ac", "1",
            "-ar", str(int(rate)), "-c:a", "pcm_f32le"]
    if max_s is not None:
        args += ["-t", str(max_s)]
    return args + ["-f", "wav", str(dst)]


def decode(raw, rate, max_s=None, workdir=None):
    """Decode the person's file with ffmpeg; returns (samples float32 mono, rate). A file ffmpeg cannot read is a BadRequest."""
    import soundfile  # noqa: PLC0415

    with tempfile.TemporaryDirectory(dir=workdir) as tmp:
        src, dst = pathlib.Path(tmp, "in"), pathlib.Path(tmp, "in.wav")
        src.write_bytes(raw)
        done = subprocess.run(decode_args(src, dst, rate, max_s), capture_output=True, check=False)  # noqa: S603
        if done.returncode != 0 or not dst.exists():
            print("ffmpeg:", done.stderr[-2000:], file=sys.stderr)
            raise BadRequest("The sound could not be read.")
        samples, got = soundfile.read(str(dst), dtype="float32")
    if len(samples) == 0:
        raise BadRequest("The sound is empty.")
    return samples, got


def to_flac(samples, rate):
    """Lossless 24-bit FLAC bytes (browsers play audio/flac); samples are clipped to [-1, 1]."""
    import numpy as np  # noqa: PLC0415
    import soundfile  # noqa: PLC0415

    buf = io.BytesIO()
    soundfile.write(buf, np.clip(np.asarray(samples, dtype="float32"), -1.0, 1.0), int(rate), format="FLAC", subtype="PCM_24")
    return buf.getvalue()


def handle(kind, body, make, clock=time.monotonic):
    """The whole web answer without a web server: (status, headers, body bytes).

    make(prompt, raw, mime, options) -> (bytes, mime, note). X-Di-Seconds measures make() only (the GPU work).
    """
    try:
        prompt, raw, mime, options = check_sound_request(body, kind)
        started = clock()
        data, out_mime, note = make(prompt, raw, mime, options)
        headers = answer_headers(kind, clock() - started, note)
        headers["Content-Type"] = out_mime
        return 200, headers, data
    except BadRequest as exc:
        status, msg = 400, str(exc)
    except Exception:  # noqa: BLE001  the log keeps the stack trace, the body never does
        traceback.print_exc()
        status, msg = 500, "Something went wrong on the GPU side; nothing was made. Try again."
    return status, {"Content-Type": "application/json"}, json.dumps({"error": msg}).encode()


def to_response(answer):
    from fastapi.responses import Response  # noqa: PLC0415

    status, headers, data = answer
    headers = dict(headers)
    return Response(content=data, status_code=status, media_type=headers.pop("Content-Type"), headers=headers)


async def read_json(request):
    try:
        return await request.json()
    except Exception:  # noqa: BLE001
        return None  # check_request answers "The request is not a JSON object."


def voice_note(with_sample):
    if with_sample:
        return f"Spoken in the voice of your sample (first {SAMPLE_MAX_S} s). Use a voice only with its owner's yes."
    return None


def image_pins(*pins):
    """torch line + the kind's packages + web pins; the default huggingface_hub unless the kind pins its own."""
    hub = [] if any(p.startswith("huggingface_hub") for p in pins) else [HUB_PIN]
    return [*TORCH, *pins, *WEB_PINS, *hub]


def sound_image(modal, *pins):
    """A pinned Debian image with ffmpeg, torch and the kind's own packages; common.py and kinds/ go in as source."""
    here = pathlib.Path(__file__).resolve().parents[1]
    return (
        modal.Image.debian_slim(python_version="3.12")
        .apt_install("ffmpeg")
        .uv_pip_install(*image_pins(*pins))
        .env({"HF_HOME": f"{MODELS_DIR}/hf", "HF_HUB_DISABLE_TELEMETRY": "1"})
        .add_local_dir(str(here / "kinds.d"), "/root/kinds.d")
        .add_local_python_source("common", "kinds")
    )


def sound_cls_options(modal, kind, volume, *pins):
    return {
        "image": sound_image(modal, *pins),
        "gpu": kind["gpu"],
        "volumes": {MODELS_DIR: volume},
        "timeout": kind["timeout_s"],
        "startup_timeout": STARTUP_S,
        "scaledown_window": SCALEDOWN_S,
        "max_containers": MAX_CONTAINERS,
    }


def fetch_snapshot(kind, volume):
    """The model repo at its pinned revision, in the models volume (first run downloads, later runs reuse)."""
    from huggingface_hub import snapshot_download  # noqa: PLC0415

    target = pathlib.Path(MODELS_DIR, "hf", kind["model"]["id"], kind["model"]["revision"])
    if not (target / ".complete").exists():
        snapshot_download(kind["model"]["id"], revision=kind["model"]["revision"], local_dir=str(target))
        (target / ".complete").write_text(kind["model"]["revision"])
        volume.commit()
    return str(target)


# ---- Modal function -------------------------------------------------------------------------------------
try:
    import modal
except ImportError:  # tests run without modal
    modal = None
try:
    from fastapi import Request  # in the image; FastAPI reads this annotation
except ImportError:
    Request = None

if modal is not None:
    app, volume = make_app()

    # transformers 4.x: VoxCPM2 loads LlamaTokenizerFast (src/voxcpm/model/voxcpm2.py); 4.57.6 needs huggingface_hub<1.
    @app.cls(**sound_cls_options(modal, KIND, volume, "voxcpm==2.0.3", "transformers==4.57.6", "huggingface_hub==0.36.2"))
    class Voice:
        @modal.enter()
        def start(self):
            from voxcpm import VoxCPM  # noqa: PLC0415

            # load_denoiser=False: the optional ZipEnhancer comes from ModelScope (not checked, not needed).
            # optimize=False: no torch.compile, so a cold start does not pay for compiling.
            self.model = VoxCPM.from_pretrained(fetch_snapshot(KIND, volume), load_denoiser=False, optimize=False)
            self.rate = self.model.tts_model.sample_rate

        def make(self, prompt, raw, mime, options):
            with tempfile.TemporaryDirectory() as tmp:
                ref = None
                if raw is not None:
                    import soundfile  # noqa: PLC0415

                    samples, rate = decode(raw, SAMPLE_RATE_IN, SAMPLE_MAX_S)
                    ref = str(pathlib.Path(tmp, "sample.wav"))
                    soundfile.write(ref, samples, rate)
                wav = self.model.generate(text=prompt, reference_wav_path=ref,
                                          cfg_value=CFG_VALUE, inference_timesteps=INFERENCE_TIMESTEPS)
            return to_flac(wav, self.rate), KIND["output"], voice_note(raw is not None)

        @modal.fastapi_endpoint(method="POST", label=KIND["endpoint"], requires_proxy_auth=True)
        async def web(self, request: Request):
            body = await read_json(request)
            return to_response(await asyncio.to_thread(handle, KIND, body, self.make))
