# deploy AGENTS

Short routing guide for AI agents working in `deploy/`.

## What This Area Owns

- versioned deployment docs
- cPanel env examples and release templates
- checked-in deploy contracts that explain how artifacts should be staged and applied

## Current deploy path

- [docs/deploy/LIVE_DEPLOY.md](../docs/deploy/LIVE_DEPLOY.md) is the current deploy truth.
- [deploy-vps.yml](../.github/workflows/deploy-vps.yml) (`main`) and
  [deploy-vps-dev.yml](../.github/workflows/deploy-vps-dev.yml) (`dev`) build the `dii-server`/`dii-client` images and push them to GHCR.
- The repository variable `DEPLOY_TARGET` decides what happens next. `mac` (set 2026-09-27): no SSH, the standby host
  fetches the commit and builds it itself, without Docker (`scripts/standby/build-runtime.sh`). `vps`: SSH into the VPS and Docker Compose restart, as in
  [docs/deploy/VPS_DOCKER_DEPLOY.md](../docs/deploy/VPS_DOCKER_DEPLOY.md). Read it live before you rely on it: `gh variable list`.
- cPanel (`publish-cpanel-prebuilt-v2.yml`, `cpanel-staging`/`cpanel-production`) is untouched and
  remains the documented fallback until its hosting term expires.

## When To Edit Here

- edit here for deployment documentation, env examples, and checked-in deploy templates
- start here when the deploy contract changes but the change is primarily documentary or example-driven
- move to `scripts/` when the actual automation behavior changes
- check `serverXR/README.md` when backend runtime or auth/runtime deployment truth changes

## Adjacent Systems To Check

- [../AGENTS.md](../AGENTS.md)
- [../docs/ai/index.md](../docs/ai/index.md)
- [../scripts/AGENTS.md](../scripts/AGENTS.md)
- `../docs/deploy/`
- `../serverXR/README.md`

## Do Not Assume

- do not store secrets, private host paths, or personal machine notes here
- do not let deploy docs drift away from the actual automation scripts
- do not describe legacy fallback deploy paths as the default future path

## Validation And Tests

- `npm run docs:ai:check`
- cross-check deploy docs against:
  - `scripts/deploy.mjs`
  - `deploy/cpanel/DEPLOY.md`
  - `.github/workflows/publish-cpanel-prebuilt-v2.yml`
  - `.github/workflows/deploy-vps.yml` and `docs/deploy/VPS_DOCKER_DEPLOY.md`

## One-Line Summary

Use `deploy/` for versioned deploy docs and examples, but keep real automation behavior in `scripts/` and keep both layers aligned.
