"""Shared parts of the di-create Modal app (CONTRACT.md).

The pure helpers (check_request, answer_headers, load_kind) need no GPU and no
network, so tests/ runs them anywhere. Modal itself is imported lazily inside
make_app(), so the tests do not need the modal package.
"""
import base64
import json
import pathlib

HERE = pathlib.Path(__file__).resolve().parent
MAX_INPUT_BYTES = 25 * 1024 * 1024
MAX_PROMPT_CHARS = 2000
APP_NAME = "di-create"
MODELS_VOLUME = "di-create-models"
MODELS_DIR = "/models"


# the kind's input word -> the mime type family it accepts
MIME_PREFIX = {"picture": "image/", "sound": "audio/", "video": "video/"}


class BadRequest(ValueError):
    """A request the person can fix; its message is shown to them as is."""


def load_kind(key):
    """One kind's entry, from kinds.d/<key>.json (merged into kinds.json for serverXR)."""
    path = HERE / "kinds.d" / f"{key}.json"
    return json.loads(path.read_text())


def check_request(body, kind):
    """Validate a request against the kind's entry; returns (prompt, input_bytes|None, input_mime|None, options)."""
    if not isinstance(body, dict):
        raise BadRequest("The request is not a JSON object.")
    prompt = body.get("prompt") or ""
    if not isinstance(prompt, str):
        raise BadRequest("The words must be text.")
    prompt = prompt.strip()
    if len(prompt) > MAX_PROMPT_CHARS:
        raise BadRequest(f"The words are longer than {MAX_PROMPT_CHARS} letters.")
    needs = kind.get("input", "none")
    if kind.get("prompt", "required") == "required" and not prompt:
        raise BadRequest("Say what to make.")
    data = body.get("input")
    raw, mime = None, None
    optional = bool(kind.get("input_optional"))
    has_input = isinstance(data, dict) and bool(data.get("base64"))
    if needs != "none" and (has_input or not optional):
        if not has_input:
            raise BadRequest(f"This needs a {needs} to start from.")
        mime = str(data.get("mime") or "")
        prefix = MIME_PREFIX.get(needs, needs)
        if needs != "any" and not mime.startswith(prefix):
            raise BadRequest(f"This needs a {needs}, not {mime or 'an unknown file'}.")
        try:
            raw = base64.b64decode(data["base64"], validate=True)
        except Exception as exc:  # noqa: BLE001
            raise BadRequest("The file could not be read.") from exc
        if len(raw) > MAX_INPUT_BYTES:
            raise BadRequest("The file is larger than 25 MB.")
    options = {}
    declared = kind.get("options", {})
    for name, value in (body.get("options") or {}).items():
        spec = declared.get(name)
        if spec is None:
            raise BadRequest(f"Unknown option: {name}.")
        if "choices" in spec and value not in spec["choices"]:
            raise BadRequest(f"{name} must be one of {', '.join(map(str, spec['choices']))}.")
        if "min" in spec and (not isinstance(value, (int, float)) or value < spec["min"] or value > spec["max"]):
            raise BadRequest(f"{name} must be between {spec['min']} and {spec['max']}.")
        options[name] = value
    for name, spec in declared.items():
        options.setdefault(name, spec.get("default"))
    return prompt, raw, mime, options


def answer_headers(kind, seconds, note=None):
    model = kind["model"]
    headers = {
        "X-Di-Model": f"{model['id']}@{model['revision']}",
        "X-Di-Seconds": f"{seconds:.1f}",
    }
    if note:
        headers["X-Di-Note"] = note
    return headers


def make_app():
    """The Modal app and the shared models volume (imported only where modal is installed)."""
    import modal  # noqa: PLC0415

    app = modal.App(APP_NAME)
    volume = modal.Volume.from_name(MODELS_VOLUME, create_if_missing=True)
    return app, volume
