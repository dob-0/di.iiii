"""transcribe: sound to text (or .srt subtitles). openai/whisper-large-v3-turbo, pinned.

Reference code: the model card's transformers example (openai/whisper-large-v3-turbo@41f01f3fe87f28c78e2fbf8b568835947dd65ed9):
AutoModelForSpeechSeq2Seq + AutoProcessor (transformers==5.26.0: 4.57.6 needs huggingface_hub<1, the app pins 2.6.0) + pipeline("automatic-speech-recognition"), float16 on CUDA,
the card's default sequential long-form algorithm with return_timestamps=True (needed past 30 s and for .srt),
generate_kwargs {"language", "task": "transcribe"}. Language "auto" lets Whisper find it (card: "Whisper predicts
the language of the source audio automatically"). Armenian ("hy") is in the card's language list.

Pure, GPU-free parts (tests/test_transcribe.py): srt_time(), to_srt(), plain_text(), generate_kwargs(), answer_body().
"""
import asyncio
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from common import BadRequest, load_kind, make_app  # noqa: E402
from kinds.voice import Request, decode, fetch_snapshot, handle, modal, read_json, sound_cls_options, to_response  # noqa: E402

KEY = "transcribe"
KIND = load_kind(KEY)
RATE = 16000          # Whisper's feature extractor rate
MAX_S = 2 * 60 * 60   # the longest sound taken: 2 h
SRT_MIME = "application/x-subrip; charset=utf-8"
TEXT_MIME = "text/plain; charset=utf-8"


# ---- pure parts -----------------------------------------------------------------------------------------
def srt_time(seconds):
    ms = max(0, int(round(float(seconds) * 1000)))
    h, ms = divmod(ms, 3_600_000)
    m, ms = divmod(ms, 60_000)
    s, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def to_srt(chunks, total_s=None):
    """Pipeline chunks [{"timestamp": (start, end|None), "text"}] -> SRT text. A missing end takes the next start or the end of the sound."""
    rows = [c for c in chunks if (c.get("text") or "").strip()]
    out = []
    for i, c in enumerate(rows):
        start, end = c["timestamp"]
        start = start or 0.0
        if end is None:
            nxt = rows[i + 1]["timestamp"][0] if i + 1 < len(rows) else None
            end = nxt if nxt is not None else (total_s if total_s is not None else start + 2.0)
        end = max(end, start + 0.2)
        out.append(f"{len(out) + 1}\n{srt_time(start)} --> {srt_time(end)}\n{c['text'].strip()}\n")
    return "\n".join(out)


def plain_text(result):
    return (result.get("text") or "").strip() + "\n"


def generate_kwargs(options):
    kw = {"task": "transcribe"}
    if options.get("language") not in (None, "auto"):
        kw["language"] = options["language"]
    return kw


def answer_body(result, options, total_s):
    """(bytes, mime, note) from one pipeline result."""
    if options.get("format") == "srt":
        return to_srt(result.get("chunks") or [], total_s).encode(), SRT_MIME, None
    text = plain_text(result)
    note = None if text.strip() else "No speech was heard."
    return text.encode(), TEXT_MIME, note


# ---- Modal function -------------------------------------------------------------------------------------
if modal is not None:
    app, volume = make_app()

    @app.cls(**sound_cls_options(modal, KIND, volume, "transformers==5.26.0", "accelerate==1.16.0"))
    class Transcribe:
        @modal.enter()
        def start(self):
            import torch  # noqa: PLC0415
            from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor, pipeline  # noqa: PLC0415

            path = fetch_snapshot(KIND, volume)
            dtype = torch.float16  # card: float16 when CUDA is available
            # transformers 5 names the card's torch_dtype "dtype" (torch_dtype: "deprecated! Use `dtype` instead!")
            model = AutoModelForSpeechSeq2Seq.from_pretrained(path, dtype=dtype, use_safetensors=True).to("cuda")
            processor = AutoProcessor.from_pretrained(path)
            self.pipe = pipeline("automatic-speech-recognition", model=model, tokenizer=processor.tokenizer,
                                 feature_extractor=processor.feature_extractor, dtype=dtype, device="cuda")

        def make(self, prompt, raw, mime, options):
            samples, rate = decode(raw, RATE, MAX_S + 1)
            total_s = len(samples) / rate
            if total_s > MAX_S:
                raise BadRequest("The sound is longer than 2 hours.")
            result = self.pipe({"raw": samples, "sampling_rate": rate}, return_timestamps=True,
                               generate_kwargs=generate_kwargs(options))
            return answer_body(result, options, total_s)

        @modal.fastapi_endpoint(method="POST", label=KIND["endpoint"], requires_proxy_auth=True)
        async def web(self, request: Request):
            body = await read_json(request)
            return to_response(await asyncio.to_thread(handle, KIND, body, self.make))
