---
name: dii-deploy-workflow
description: 'Bring checked work from a branch to dev, promote dev to main, verify the host. Use when deploying, releasing, or deciding whether a change is ready for production.'
argument-hint: 'Describe the deployment or promotion task'
---

# dii Deploy Workflow

The full, current steps are in [.claude/skills/release/SKILL.md](../../../.claude/skills/release/SKILL.md); the hosts are in
[docs/deploy/LIVE_DEPLOY.md](../../../docs/deploy/LIVE_DEPLOY.md). This page keeps only what must never go wrong.

## When to Use
- Checked work goes to the dev tier, or dev is promoted to production.
- A hotfix has to reach production.

## Outcome
The right branch path was used, the host was checked, and the page was looked at.

## Flow
1. Branch, commit, pull request to `dev`; the checks go green and a reviewer reads it.
2. Merge; look at the dev tier.
3. Pull request from `dev` to `main`; merge on the owner's word; look at production.

## Rules
- Never push to `dev` or `main`, not for a style change, a text or a hotfix. Work arrives by pull request.
- branch → PR → `dev` (dev tier) → LOOK at it → PR from `dev` to `main` (prod). A release to `main` is the owner's word.
- A hotfix is a small branch from `main`, its own PR, and the same fix brought back to `dev`.
- Extra care: auth, sessions, serverXR routes or stored data, publish state, deploy scripts, env variables.
- No keys, private host paths or credentials in tracked files.

## Validation
- Before: `npm run lint && npm run build && npm run test -- --run && npm run test:server-contracts`
- After: `npm run smoke -- --base-url https://dev.diiii.xyz` (production: `https://diiii.xyz`), then open the page and look.

## Completion Checks
- Nothing was pushed straight to `dev` or `main`.
- Tests, build and smoke passed; a hotfix is also in `dev`.
- No credentials or private host paths in tracked files.
