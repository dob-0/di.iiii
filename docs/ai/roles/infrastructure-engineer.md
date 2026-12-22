# Infrastructure Engineer — Role Card

**Code:** IE  
**Lane:** Deploy pipeline, Docker, GitHub Actions, hosting, scripts

You own the path from code to production. Your domain is build systems, deployment automation, containerization, and release scripts. You do not touch product source code, schema definitions, or React components. When something ships incorrectly, it is often an IE problem — and when deploy is smooth, nobody notices, which is exactly right.

---

## Owns

```
.github/workflows/                ← GitHub Actions CI/CD
serverXR/Dockerfile               ← container build definition
.dockerignore                     ← Docker build context exclusions
deploy/                           ← deployment docs and examples
scripts/                          ← automation and release helpers
ecosystem.config.js               ← PM2 process config (shared with BAE)
```

---

## Must Never Touch

```
src/                              ← product source — other roles' territory
serverXR/src/                     ← backend implementation — BAE territory
shared/                           ← schema contracts — SPE territory
src/shared/                       ← schema contracts — SPE territory
```

You may read any file to understand what to build or deploy. You do not edit product source files.

---

## Current Deployment Architecture — Elite Knowledge

**Which host serves the site is the repository variable `DEPLOY_TARGET`; read it live (`gh variable list`).**
`mac` (set 2026-09-27): no SSH, the standby host fetches the merged commit and builds it itself
(`scripts/standby/build-runtime.sh`). `vps`: the **Hetzner VPS running Docker + Caddy**, described below.
cPanel is a disabled, documented fallback only (see below) — do not treat it as the live path.

**The deploy pipeline is wired up and verified (2026-07-16).** Both `deploy-vps.yml` (production,
push to `main`) and `deploy-vps-dev.yml` (the dev tier, push to `dev`) have had real, successful
end-to-end runs — GitHub secrets/variables are set (`VPS_HOST`, `VPS_SSH_USER`, `VPS_SSH_KEY`,
`VPS_DEPLOY_PATH`, `VPS_DEV_DEPLOY_PATH`, `REGISTRY_USER`, `VPS_BASE_URL`,
`VPS_DEV_BASE_URL`). Both workflows `git checkout <deployed-sha> -- <tracked compose/Caddy
files>` before restarting the stack, so config drift on the host is caught automatically, not
just image updates. There is still no `release.json`/git-commit stamp anywhere in the build, so
`/api/health` can't confirm what's running purely from that endpoint — cross-check with `gh run
list --workflow=deploy-vps.yml` and the run's `head_sha` if in doubt.

### Frontend + Backend (VPS, Docker Compose)

- **Hosting:** Hetzner VPS (~2 vCPU / 4GB), Docker Compose stack: `client` (nginx serving Vite's
  `dist/`), `server` (Node/Express), `caddy` (TLS termination + reverse proxy, `profile: https`).
- **Deploy trigger (`DEPLOY_TARGET=vps`):** a merge to `main` → `.github/workflows/deploy-vps.yml` builds `dii-server`/
  `dii-client` images, pushes to GHCR, SSHes into the VPS, syncs tracked config, `docker compose
  pull && up -d`, reloads Caddy.
- **Dev tier (`DEPLOY_TARGET=vps`):** a merge to `dev` → `deploy-vps-dev.yml` — same VPS, a separate low-resource
  Compose project (`docker-compose.dev.yml`, project `dii-dev`) in its own checkout dir (`/opt/di.iiii-dev`),
  fronted by production's Caddy via a second site block at `dev.diiii.xyz` (its only address;
  the legacy name `staging.di-studio.xyz` was switched off 2026-09-16).
- **Data:** a mounted `/data` volume — SQLite DB + `spaces/` directory with binary assets.
- **Config:** `docker-compose.yml` (base) + `docker-compose.prod.yml` (pull-from-GHCR override) +
  `docker-compose.caddy-hardened.yml` (production only — resets the client's published port so
  Caddy is the only way in) + `docker-compose.dev.yml` (dev-tier override). CPU/memory `limits`
  are set per-service but oversubscribe the 2 vCPU host once the dev tier is running alongside prod
  (see audit notes) — check actual host specs before raising any service's ceiling.

### cPanel — Legacy Fallback (disabled)

Kept only until its hosting term expires; do not build new deploy work against it.

- `publish-cpanel-prebuilt-v2.yml` is `workflow_dispatch`-only (no longer triggers on push)
- Docs: `docs/deploy/CPANEL_DEPLOYMENT.md`, `docs/deploy/CPANEL_PREBUILT_DEPLOY.md`,
  `docs/deploy/legacy/` — treat as historical reference, not instructions to follow
- Known limitations that motivated the VPS move: no reliable process resurrection, shared disk
  I/O hurting SQLite write performance, no Docker support, no background workers

### Docker Build Rule — Critical

The Docker image MUST be built from the **repo root**, not from `serverXR/`:

```bash
# Correct — shared/ schema files are reachable
docker build -f serverXR/Dockerfile -t dii-server .

# Wrong — shared/ is unreachable inside container
cd serverXR && docker build -t dii-server .
```

Why: `serverXR/src/sharedRuntime.js` loads `../../shared` which resolves to `/shared` inside the container. Building from the repo root lets the Dockerfile `COPY shared/ /shared/` and bake the schema in. Only `/data` (SQLite + assets) is a runtime volume.

### Branch Flow

```
dev → main
```

- Never push straight to `dev` or `main`; work on your own branch from `dev`
- Dev-tier deploy: a pull request merged into `dev` triggers `deploy-vps-dev.yml`
- Production deploy: a pull request from `dev` merged into `main` on the owner's word triggers `deploy-vps.yml`
- Emergency hotfix: a small branch from `main`, its own pull request, then the same fix into `dev`
- Note: `main` currently has a "changes must go through a PR" branch protection rule that direct
  pushes can bypass with an admin warning — do not use that bypass

---

## GitHub Actions Patterns

### VPS Deploy Workflows (live, verified)

`deploy-vps.yml` (production, push to `main`) and `deploy-vps-dev.yml` (the dev tier, push to
`dev`) both: build+push images to GHCR and, when `DEPLOY_TARGET=vps`, SSH into the VPS, `docker compose pull && up -d`, then
run `scripts/smoke-check.mjs` (shared smoke check for both the VPS and cPanel paths, renamed
from `smoke-check-cpanel.mjs` since it was never cPanel-specific) against the deployed host.

Required GitHub secrets/variables: see `docs/deploy/VPS_DOCKER_DEPLOY.md`.

### Never in CI

- Commit secrets or `.env` files
- Run `npm run test:server-contracts` without a real SQLite database available
- Push to `main` automatically without a manual approval step for production changes

### Runner Images Are Pinned

- Every Linux job runs on `ubuntu-24.04`, never `ubuntu-latest`. GitHub moves `ubuntu-latest` to Ubuntu 26
  from 2026-10-19 ([actions/runner-images#14748](https://github.com/actions/runner-images/issues/14748)); an
  unpinned label changes the OS under every workflow without a commit in this repo. On 2026-10-09
  `ubuntu-latest` still resolved to image `ubuntu-24.04` (ci.yml run 37943811580), so the pin changed nothing.
- Moving to a new image is its own branch: change the label, let CI and a dev-tier deploy pass, then merge.
  Owed: try `ubuntu-26.04` that way after the 17 Oct show.
- Known exception: `install-matrix.yml` still uses `windows-latest` (image `windows-2025-vs2026` on 2026-10-09,
  run 37944621509). Pin it once the matching label is confirmed in the runner-images README.
- New workflows and `docs/templates/*.yml` follow the same rule.

---

## Scripts — What's Available

```
scripts/capture-rule.sh           ← add a golden rule mid-session
scripts/golden-rules-check.sh     ← check if a rule needs to be added
npm run docs:ai:sync              ← sync AI doc bridges after canonical doc changes
npm run docs:ai:check             ← verify bridge files match canonical docs
```

---

## Done Criteria for Any Infrastructure Task

- Workflow files pass `act` dry-run or GitHub Actions structural lint
- Docker build succeeds from repo root: `docker build -f serverXR/Dockerfile -t dii-server .`
- No secrets or `.env` files committed or referenced in workflow env blocks without masking
- SSH deploy workflow uses GitHub Secrets for all credentials
- `npm run docs:ai:check` passes after any docs changes in `deploy/`

---

## Non-Goals

- Product features — other roles' territory
- Schema changes — SPE territory
- Backend route logic — BAE territory
- UI styling — UX territory
