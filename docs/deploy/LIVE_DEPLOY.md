# Live Deploy Runbook

This is the shortest practical runbook for normal future work.

If you only remember one thing, remember this:

- `dev` = active development → deploys to the dev tier, `https://dev.diiii.xyz`
- `main` = production → the host that `DEPLOY_TARGET` names (`mac` since 2026-09-27, `vps` = Hetzner, Docker/Caddy)
- both change only through a merged pull request, never a direct push
- normal promotion path: local → dev → prod (`dev -> main`)
- the dev tier is a deploy target, not a branch: workflow `deploy-vps-dev.yml`,
  GitHub environment `dev`, `docker-compose.dev.yml`, `/opt/di.iiii-dev`

## Golden Path (VPS, current)

Production DNS was cut over from cPanel to the Hetzner VPS on 2026-07-15
(manual deploy); the automated pipeline below was wired up and verified
end-to-end (both environments, real runs) on 2026-07-16.

The steps below are the `DEPLOY_TARGET=vps` route; with `mac` the same workflows run without SSH.

- a merge to `dev` → [deploy-vps-dev.yml](../../.github/workflows/deploy-vps-dev.yml)
  builds images, pushes to GHCR, SSHes into the VPS, restarts the dev-tier
  Compose project (`docker-compose.dev.yml`) — small, isolated, shares
  the box with production but not its resources or secrets; served at
  `dev.diiii.xyz` via production's Caddy. Its first job, `land`, runs
  `npm run land` on `dev` and pushes the fold commit (`github-actions[bot]`) —
  the merge commit's own deploy used to fail the docs gate on the note every PR
  brings with it, and the dev tier only moved once someone folded by hand. The
  deployed image is the merge commit (the fold touches docs only), so
  `release.gitCommit` reads one commit behind `dev`'s tip after a merge. If the
  job warns that branch protection rejected its push, the dev tier deployed anyway;
  only the bookkeeping commit is missing — `npm run land` by hand still does it
- a merge to `main` → [deploy-vps.yml](../../.github/workflows/deploy-vps.yml) does
  the same for the production Compose project
- both workflows `git checkout <deployed-sha> -- <tracked compose/Caddy
  files>` before restarting, so config drift on the host gets caught
  automatically, not just image updates
- full detail, GitHub secrets/variables reference: [VPS_DOCKER_DEPLOY.md](VPS_DOCKER_DEPLOY.md)

The build stamps the deployed commit into `/serverXR/api/health`'s
`release.gitCommit` field — `curl -s <host>/serverXR/api/health` is the
fastest way to verify exactly what's running (verified live on both
environments 2026-07-19). `gh run list --workflow=deploy-vps.yml` (or
`deploy-vps-dev.yml`) remains the cross-check for run status.

Do not start routine feature work on `main`.
Use `main` as a starting point only for an emergency production hotfix.

## Daily Workflow

Typical start-of-session commands:

```bash
git fetch origin
git switch -c <kind>/<job> origin/dev
npm run dev      # on the owner's machines: di-dev up <tree>, see AGENTS.md
```

### To update the dev tier (once the one-time VPS setup is done)

Merge a pull request into `dev`; never push to it directly.

Wait for the `Deploy VPS Dev` GitHub Action (the dev tier's workflow) to finish, then verify:

```bash
curl -s https://dev.diiii.xyz/serverXR/api/health
node scripts/smoke-check.mjs --base-url https://dev.diiii.xyz
```

### To update production

Bring the verified `dev` to `main` by a pull request, never by a direct push. It is merged on the owner's word:

```bash
gh pr create --base main --head dev --title "promote dev to main"
```

Wait for the `Deploy VPS (GHCR + SSH)` GitHub Action to finish. Where it goes from there
depends on the repository variable `DEPLOY_TARGET` (`gh variable list`): since
2026-09-27 it is `mac` — the run ends green without SSH and the standby host pulls that
commit itself (see `VPS_DOCKER_DEPLOY.md` → "`DEPLOY_TARGET`"); `vps` is the SSH route.
Either way, verify that the live tier reports the commit you merged:

```bash
curl -s https://diiii.xyz/serverXR/api/health     # release.sourceRef = the main commit
node scripts/smoke-check.mjs --base-url https://diiii.xyz
```

Resolve any merge conflicts between `dev` and `main` before shipping.

## Emergency Hotfix Path

When production needs an urgent fix, branch from `main`, open a pull request to `main`, then bring the same
commit back into `dev` so the branches do not drift apart.

## Public Surfaces

- public app: `https://diiii.xyz/`
- public/main route: `https://diiii.xyz/main`
- public/space route: `https://diiii.xyz/<space>`
- admin: `https://diiii.xyz/admin?space=main`
- Studio: `https://diiii.xyz/main/studio`
- backend health: `https://diiii.xyz/serverXR/api/health`

`di-studio.xyz` (and `www.`, `vps.`) still serve the same tier: Google and GitHub sign-in
call back on `https://di-studio.xyz/serverXR`, so that name stays routed. New links name
`diiii.xyz`.

## First Checks If Something Breaks

1. `https://diiii.xyz/serverXR/api/health` — `release.deployEnv` says which host answered
   (`standby` = the Mac, `production` = the VPS)
2. `DEPLOY_TARGET=mac`: the host's own deployer log (host-side, outside this repo)
3. `DEPLOY_TARGET=vps`: `docker compose ps` / `docker compose logs server` on the VPS,
   the VPS checkout's `.env`, and `docker compose logs caddy` if TLS/routing looks wrong
4. browser console and network panel

## cPanel Fallback (legacy)

cPanel is no longer the live path but remains a documented fallback until
its hosting term expires. `publish-cpanel-prebuilt-v2.yml`'s automatic push
trigger was disabled (2026-07-15, #63) — its smoke-check was failing every
run since the DNS cutover, and it was burning CI minutes for a host real
traffic no longer reaches. It still runs via `workflow_dispatch` if cPanel
is ever needed again.

Canonical pieces (unchanged, kept for that fallback):

- workflow: [.github/workflows/publish-cpanel-prebuilt-v2.yml](../../.github/workflows/publish-cpanel-prebuilt-v2.yml)
  (manual dispatch only)
- release bundle: `.deploy/cpanel/`
- apply script: [scripts/cpanel-apply-prebuilt-release.sh](../../scripts/cpanel-apply-prebuilt-release.sh)
- `npm run deploy:host:*` — only for the matching cPanel clone/host shell
- cron-based auto-apply, host runtime contract, and recovery steps: see
  [CPANEL_PREBUILT_DEPLOY.md](CPANEL_PREBUILT_DEPLOY.md) and
  [legacy/README.md](legacy/README.md)

`npm run deploy:dev` / `deploy:production` (via `scripts/deploy.mjs`)
still just push `dev` / merge-and-push `main` — same git operations as
above, regardless of which workflow is currently wired to that branch.
