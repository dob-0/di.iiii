## 2026-12-07 — release: dev goes to main, so the public site catches up with five weeks of dev
- Owner words (N8829 "we need to fix them right", N8830 "go"): the public site (the Mac, prod) ran main from 2026-10-30, 299 commits behind dev; then the Pi follows the same build.
- dev merged into main on this branch, no conflicts; the code tree equals dev, only main's two older notes differ.
- Risk read: database additive only (two tables, four columns with defaults, no new migration id); project schema additive; auth surface changed (CLI/device login scopes). The old build ignores the new columns, so a rollback keeps working.
- Rollback: SHA=4e8ae6023e8da9bff5900471c602c0bf0f2c12e2 di-atlas tools/standby-deploy.sh upgrade prod.
