## 2026-12-16 — Monitor Machines card: the brain block (owner N9812, N9896, N9899; plan step 5)

What: the Machines card shows where the brain lives and how fresh it is: each brain machine (on/off by a real ping, its last memory
push, its last work arrival) and the parts (memory, rules, tools, his words, HANDOVERs), measured on the main server.

- Server: `serverXR/src/monitorStore.js` panel `brain`: runs the one fixed program `~/.local/bin/di-brain-status --json` (di-atlas
  `tools/brain-status`), no shell, nothing from the page; reused 60 s, renewed in the background (as credits); a changed shape or
  a silent main server greys the panel with its words; not installed = not configured (nothing drawn); never in a machine report.
- Page: `MonitorBrain.jsx` (reading only, no buttons), one grid, machines first; state tones ok/off/late/bad = success/muted/warning/danger.
- Tests: `monitorStore.test.js` (6 new), `MonitorBrain.test.jsx` (4).
- Fit walk: the tree on `brain-status.diiii.localhost` with the installed di's real `/api/monitor` plus the real di-brain-status
  reading from the main server added as `panels.brain`; 1534x830, 1536x864, 766x830, 390x844: rows 9, wider 0, fit 0, parts missing 0.
  First walk found two half-empty rows (two grids) at 766: merged into one grid.
