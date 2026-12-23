## 2026-12-24 — the Open Call board shows every call that has received something

- The admin Open Call board showed one hard-coded call, so entries sent to any other call id were stored and never seen.
- `GET /api/open-calls` (admin only) lists the calls that have received something; the board has a button for each, shows every field it was sent, and draws inline raster pictures (`data:image/png|jpeg|webp` only).
- The CSV export has every field and leaves pictures out.
- Nothing changed in the public submit route.
