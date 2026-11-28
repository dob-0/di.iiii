# docs/owner-domain-rules-2026-11-29

- What: the owner's domain rules (lights+laser one scene, di.iiii signature, local addresses, install door, carry to dev, show/place) moved word for word from his global agent rules into `docs/ai/owner-domain-rules.md`, loaded from AGENTS.md by one `@` line.
- Why: workflow check N8142/N8143 — global rules cut to a 12 KB core; domain rules live with the project they govern.
- Tests: docs only; `npm run docs:ai:check` passes.
