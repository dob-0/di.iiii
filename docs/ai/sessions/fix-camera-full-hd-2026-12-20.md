## 2026-12-20 — every camera asks for full HD by default

- A camera asked for nothing got Chrome's default 640x480 at 30 fps. Measured on a laptop with a USB HDMI capture card
  (MacroSilicon) feeding the projection output: "page gets 640x480 at 30 fps; card can do 1920x1200 at 60 fps".
- `src/project/tops/cameraPool.js` now exports `FULL_HD_VIDEO` (ideal 1920x1080 at 60) and `withFullHd(video)`; the
  pool's first open of a device asks it, and the map media rack's camera asks it too. Ideal values never fail on a
  smaller camera; the caller's own values (a Camera In's constraints, a script's frameRate) still win.
- The browser opens a device in one format, so all openers ask the same; a short permission/label probe still asks
  `{ video: true }` and stops at once.
- Tests: cameraPool, MapSourceView.reacquire and useTopNetwork.camera updated to expect the full HD ask.
