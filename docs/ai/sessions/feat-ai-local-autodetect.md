## 2026-12-03 — the agent node finds LM Studio, Ollama, Jan or the keeper by itself

- Owner asked for the simplest possible path for analog artists: one link, an AI that leads, connect anything later, nothing a third party can switch off.
- `serverXR/src/localModelDetect.js`: when LLM_BASE_URL is unset, the local operator's chat asks the keeper (8099), LM Studio (1234), Ollama (11434) and Jan (1337) for `/v1/models` on loopback and uses the first chat model (embedders/rerankers skipped). Cached 30 s found / 10 s missing; `DI_LOCAL_MODEL_DETECT=0` turns it off; a named LLM_BASE_URL always wins.
- `aiChatRoutes.js`: `localModelFn` may be async; the found address is passed to `streamLocalModel` as `env`, so the app that was found is the one asked. `/api/ai/providers` now also says `source` and `label` ("LM Studio").
- Wiki "Chat with Claude" says no file needs editing.
- Roadmap for the rest (guide tools in di, two keeper sizes, di.studio model server, signed one-link installer, one-sentence errors): `docs/roadmaps/ARTIST_AI_PATH.md`.
- Validation here: the three affected test files (28 tests) and the wiki tests pass; eslint on changed files clean. `test:server-contracts` could not boot serverXR in this cloud session (`Cannot find module 'dotenv'`, same on a clean tree) — run it on aylmo before landing. Not verified in a browser: the change has no UI of its own.
