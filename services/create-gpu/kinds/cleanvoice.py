"""cleanvoice: the voice kept, the noise around it removed. inworld/voice-isolator, pinned.

Reference code: the model card's Python quick start (inworld/voice-isolator@9b0285b3fe8403aa8e2f1dbb2165a80a4294c970)
and inworld-voice-isolation==1.0.0 (inworld-ai/voice-isolator tag v1.0.0 = c73b3fab81a870410cbac50d2f05f25edc4d10aa):
VoiceIsolator("inworld/voice-isolator") in offline mode, isolate(wav, 48000). The package's own registry pins
the weights to revision 9b0285b… and checks their sha256 (denoiser.safetensors 647335a6…) on download.
Input is one channel at 48 kHz (card: "Input is one channel at 48 kHz"), so ffmpeg makes the person's file mono 48 kHz.

Pure, GPU-free parts (tests/test_cleanvoice.py): check_length(), the shared handle() and to_flac() from kinds/voice.py.
"""
import asyncio
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from common import BadRequest, load_kind, make_app  # noqa: E402
from kinds.voice import Request, decode, handle, modal, read_json, sound_cls_options, to_flac, to_response  # noqa: E402

KEY = "cleanvoice"
KIND = load_kind(KEY)
RATE = 48000          # the model's only rate
MAX_S = 30 * 60       # the longest sound taken: 30 min


def check_length(n_samples, rate, max_s=MAX_S):
    if n_samples / rate > max_s:
        raise BadRequest(f"The sound is longer than {max_s // 60} minutes.")


if modal is not None:
    app, volume = make_app()

    @app.cls(**sound_cls_options(modal, KIND, volume, "inworld-voice-isolation==1.0.0"))
    class CleanVoice:
        @modal.enter()
        def start(self):
            from inworld import voice_isolation  # noqa: PLC0415

            # HF_HOME is on the models volume (sound_image), so the pinned, checksummed download happens once.
            self.isolator = voice_isolation.VoiceIsolator(KIND["model"]["id"], mode="offline", device="cuda")
            volume.commit()

        def make(self, prompt, raw, mime, options):
            samples, rate = decode(raw, RATE, MAX_S + 1)
            check_length(len(samples), rate)
            voice = self.isolator.isolate(samples, rate)
            if hasattr(voice, "detach"):
                voice = voice.detach().float().cpu().numpy()
            return to_flac(voice, rate), KIND["output"], None

        @modal.fastapi_endpoint(method="POST", label=KIND["endpoint"], requires_proxy_auth=True)
        async def web(self, request: Request):
            body = await read_json(request)
            return to_response(await asyncio.to_thread(handle, KIND, body, self.make))
