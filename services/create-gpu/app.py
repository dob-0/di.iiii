"""di-create: the ONE Modal app holding every kind (CONTRACT.md).

Deploy only this file: `modal deploy app.py` (from the team's worker machine, after the Modal sign-up).
Each kinds/<key>.py builds its own App("di-create"); deploying one of those alone would
replace the whole app with that one kind, so this file includes them all.
A kind is listed here AND has kinds.d/<key>.json; tests/test_app.py checks both lists match.
"""
import importlib
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

KINDS = ["picture", "edit", "upscale", "cutout", "depth", "model3d", "video", "voice", "music", "transcribe", "cleanvoice"]

import modal  # noqa: E402

from common import APP_NAME  # noqa: E402

app = modal.App(APP_NAME)
for key in KINDS:
    app.include(importlib.import_module(f"kinds.{key}").app)
