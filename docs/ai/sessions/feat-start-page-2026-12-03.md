## 2026-12-03 — /start: install di by hand and with a helper, side by side (slice 1)

- Owner (ledger N8296, N8309–N8313): "connecting everyone easy to di" … "both parallel … mannual way where u can by hand install and go for fast and also ai" … "its to round" … "ok lets build we will change if something".
- New public page `/start` (src/pages/start/): left, the install line for Mac / Linux / Windows (detected, with a switcher) and the four steps of docs/ai/public/join.md, one lit at a time, "I did it" and Back, progress in localStorage; right, the helper: it knows the step and answers from the known problems in `startGuide.js` (join.md "If something goes wrong", install.sh, get.ps1, scripts/di/ui.mjs).
- `pickAnswerer()` is the one seam for who answers: guide → the visitor's own Claude (existing aiChatRoutes, only when signed in with a key or a local Claude) → a person from us (the address /privacy and /ai/setup already give). Our own model on di-server is not in this slice; it goes into that function.
- `start` reserved in spaceRouting.js and shared/reservedSegments.cjs (checked: spaces/projects/resolve `start` answer 404 on diiii.xyz and dev.diiii.xyz, 2026-12-03); og card for crawlers in ogRoutes.js.
- No "Download for Mac" button: there is no released desktop app, only the install line.
- Not done: real pictures per step (marked empty slots); the full lint/build/test is owed on di-work.
