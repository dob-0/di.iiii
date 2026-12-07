# create-gpu — the GPU side of di Create (/{space}/create)

Owner 2026-12-06/07: "di open tools and everyone can login and create" · "we dont sell" ·
"where is the other agents 3d, voice and other others all possible".

One Modal app, `di-create`, one web endpoint per kind. serverXR (serverXR/src/createRoutes.js) is the ONLY caller:
it checks the person's sign-in and daily share, then calls the kind's endpoint with Modal proxy auth
(`Modal-Key` / `Modal-Secret` headers; endpoint declared with `requires_proxy_auth=True`). No key ever reaches a browser.

## One source: kinds.json
Every kind is one entry in `kinds.json` (read by serverXR for the page's list AND by the Modal app):
  key, label (one plain word for the page), model {id, revision (HF commit sha, pinned), licence, use, card_url},
  gpu (Modal GPU type), input: none | picture | sound | video, output: mime type, shapes/options, endpoint (the label in the URL).
A kind enters kinds.json only when its licence allows public AND commercial use (offer.tsv commercial = yes),
checked on the model card the same day (the entry says the date).

## Request (POST JSON, from serverXR)
  { "prompt": "<words, may be empty for input-only kinds>",
    "input": { "mime": "image/png", "base64": "..." } | null,   // max 25 MB decoded
    "options": { "shape": "square|wide|tall", "seconds": 5, ... } }  // only options the kind declares
## Answer
  200, body = the made file's bytes, Content-Type = its mime;
  headers: X-Di-Model (id@revision), X-Di-Seconds (GPU seconds, measured in the function), X-Di-Note (optional, plain).
  4xx JSON {"error": "<plain sentence>"} for a bad request; 5xx for a failure. Never a stack trace in the body.

## Rules
- Weights fetched from the source at a pinned revision into a Modal Volume `di-create-models` (first run), never baked by hand.
- Scale to zero (no min containers); `scaledown_window` small (60-120 s); timeout per kind stated.
- ComfyUI (pinned commit) where it supports the model natively (owner's method); otherwise the model's own reference code, pinned.
- Each kind file has a pure, GPU-free part (request check, option mapping, answer headers) with tests in tests/ (pytest, no GPU, no network).
- Nothing runs or is stored on anyone's personal computer. Deploy: `modal deploy app.py` from the team's worker machine after the Modal sign-up.

## Deploy (after the Modal sign-up), from the team's worker machine
1. Modal secret `di-create-hf` = HF_TOKEN of a Hugging Face account approved for the gated
   facebook/dinov3-vitl16-pretrain-lvd1689m (used inside the 3D kind). Without it the deploy of app.py fails for every kind.
2. `modal deploy app.py` (never a single kinds/<key>.py: that would replace the whole app).
3. A Modal proxy auth token → di's secrets as DI_CREATE_MODAL_KEY / DI_CREATE_MODAL_SECRET, and
   DI_CREATE_MODAL_URL = https://<workspace>--{endpoint}.modal.run ; optional DI_CREATE_DAILY_MAX (per person, 20)
   and DI_CREATE_DAILY_GPU_TRIES (whole server, 300 GPU calls per UTC day, made or failed).
4. First run per kind: one make each from a test account, measured (seconds, cost); a kind that fails is set "ready": false.
