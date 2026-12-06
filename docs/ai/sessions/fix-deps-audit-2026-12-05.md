## 2026-12-05 — security check green again: ws, cross-spawn, engine.io, node-forge bumped

Owner N8430: "yes fix it first then the merges" (the CI `checks` job failed on every PR since 2026-12-02).

## What
- Cause: `npm audit --production --audit-level=high` in CI found new advisories: root ws 8.21.1 (DoS via pong
  responses), cross-spawn 7.0.6 (critical, Windows command injection); serverXR ws 8.22.1, engine.io 6.6.11,
  socket.io-adapter 2.5.8 (high), node-forge 1.4.2 (moderate).
- Root: ws pinned to 8.23.1; an override scoped to engine.io-client (`"engine.io-client": { "ws": "$ws" }`) so socket.io-client's engine.io-client (asks `~8.21.0`)
  uses the same patched ws instead of npm's suggested downgrade of socket.io-client to 4.2.0. cross-spawn → 7.1.2.
- serverXR: ws pinned to 8.23.1; `npm audit fix` moved engine.io → 6.6.13, socket.io-adapter → 2.5.9, node-forge → 1.4.4.
- Lockfiles written with npm 12 on the build machine (`--package-lock-only`, then `npm ci` to prove they install); the full test suite runs in CI.
- Remove the override once engine.io-client ships a ws range that allows 8.23 (6.6.8 still asks `~8.21.0`).

## Measured
- Before: root "4 vulnerabilities (3 high, 1 critical)", serverXR "4 vulnerabilities (1 moderate, 3 high)" (CI run of 2026-12-04).
- After: `npm audit --omit=dev --audit-level=high` → "found 0 vulnerabilities" in both trees.
- Supersedes dependabot's serverXR ws 8.23.1 PR (it failed on the root audit).

## Rollback
Revert the PR; the lockfiles go back to the old versions.
