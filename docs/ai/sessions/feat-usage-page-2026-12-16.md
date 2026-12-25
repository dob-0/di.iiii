## 2026-12-16 — Monitor → Usage: how the AI week goes, from every machine

- The owner asked for "charts of usage but extended ... in which point and how its going like advanced usage tracking" (N9814),
  picked a page in the di app with every login, chat and helper, keys, Colab and credits, and a week line with forecast, day by day,
  weeks compared and a warning when over pace (N9815), said yes to the sketch (N9820) and to the build (N9828).
- `GET /api/monitor/usage` runs ONE program, `di-usage page` (di-atlas `tools/usage/di-usage`), on the Models tab's local door: the
  local tier only, admin, the same machine at di's own address, di's own page. Kept 60 s, one read at a time.
- The Usage tab (key 0) reads it every minute: strip per plan login, the week line with safe pace and forecast, over pace, keys and
  credits, day by day, weeks compared ("reset moved" when a reset came early), and every chat and helper of every machine.
- Walked before merge with the door's real answer routed into the page (the tree's vite proxy is refused by the same-machine guard,
  as the Models door is): fit 0 at five sizes. The installed walk at http://diiii.localhost/ comes after the install.
