## 2026-11-29 — owner's domain rules move into di.iiii

- What: AGENTS.md names Opus as the default model (owner choice). His domain rules stay in his private memory, not this repo (layer guard: machine names).
- Why: workflow check N8142/N8143 — global rules cut to a 12 KB core; domain rules live with the project they govern.
- Tests: docs only; `npm run docs:ai:check` passes.
