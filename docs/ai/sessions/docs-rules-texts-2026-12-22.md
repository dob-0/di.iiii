## 2026-12-22 — agent instructions no longer contradict each other

- An audit of every place agent rules live found pages that told an agent to push straight to `dev` or `main` while AGENTS.md forbids it. The deploy skill, LIVE_DEPLOY, PUBLISH_WORKFLOW, the infrastructure role card and both READMEs now say pull request.
- `deploy/AGENTS.md` and the infra helper described deploys by SSH only; the route depends on `DEPLOY_TARGET`, and they now say so.
- `golden_rules.md` and `model-routing.md` told agents to read all of PROGRESS.md at every start and to keep unfinished commits on `dev`; both fixed.
- The eight helpers pinned to a smaller model now follow the chat's own model (`model: inherit`), as AGENTS.md already said.
- Still open: `npm run deploy:dev` / `deploy:production` still exist as scripts; the old cPanel pages keep their old commands as history.
- Still open: the CURRENT.md "Deploy & validation" lines show the same push commands (only the landing step writes that file); the Edit/Write checks in `.claude/settings.json` read an input name Claude Code does not set.
