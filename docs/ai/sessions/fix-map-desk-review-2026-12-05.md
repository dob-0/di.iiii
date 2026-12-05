## 2026-12-04 — Mapping desk: smooth wall and monitors, and the studio screen's effects

Two pieces of work on the mapping desk (`src/map`), as they run on the bar machine for the bar and the studio screen. They are separate commits, so either can be dropped.

- **Smooth wall and monitors** (owner: "mapping desk is laggy"). Chrome throttles a sandboxed clip page at `opacity: 0`, so the relay rack is now a 1 px window at opacity 0.01. A plain stage paints as one picture (`stageBatch.js`, `meshRenderer.drawStage`) instead of one canvas per slice; anything else falls back per frame. The desk shares one rack between Output, Preview and the Mapping window (`MapRackHost.jsx`). Measured headless on the bar machine's NVIDIA GPU: /out clip 30 → 120 fps, late frames 236 → 0; painter on vs off differs by at most 2/255. Off switch for comparing: `localStorage['di.map.oneCanvas'] = 'off'`. Guard `src/map/stageBatch.test.js`; known-fixes entry of the same date.
- **Studio effects** for the studio's wide projection screen (about 2.4:1). Contour Stripes and Depth Scan (Stylize), 4-Colour Palette (Colour), and Shape Mask made into Shape (Key): 9 shapes measured in the screen's own shape, several in a row, outline, turn, and jump / step / walk on the beat without bending. Depth Scan is the Platina deck's depth scanner, with the camera frame and green palettes left out. `deskBeat.js` takes the show engine's address from `VITE_DESK_ENGINE` (default still the bar's :4780), so a second desk can follow the studio engine. Wiki updated: 64 effects.
- Tests: `vitest src/map src/wiki` all pass; the same run also picks up serverXR lighting files whose regex tests fail on a Windows CRLF checkout (unchanged by this branch).
- Not done: the effects have been checked headless and in the desk, but not yet on the real studio projector. The studio clips themselves live only in the bar machine's local mapping data, not in this repo.

## 2026-12-05 — review fixes: old Shape Mask looks unchanged, fades seen again

Fresh review of the PR (owner: "yes fix it first then the merges") found two should-fix points; both fixed here.
- Old looks: a Shape Mask look saved before this branch (none of area/count/move/every/turn/line, one of the three old
  shapes) now plays exactly as before: the shader takes an old-drawing branch (a.x + 64) with the old maths (picture-fraction
  middle, y down, softness up to 0.5, default 0.01). Its first edit in the dock moves it to the new Shape (`editableParams`),
  never on load. Tests: same packing as the old uniforms, soft default, upgrade on edit, new looks never read as old.
- Fades: a layer that just became ready is `entering` for the fade time (+60 ms), so the one-canvas painter (`batchable`)
  leaves the fade-in to the slices instead of snapping it on. A fade of 0 goes straight to `shown`. Tests updated.
- Names: personal and machine names in added lines made neutral (the CI layer guard).
- Checked: `npx vitest run src/map` 623/623 tests pass (the only failing file, a serverXR sitemap test, needs serverXR's node_modules);
  eslint 0 errors; the Shape shader compiles (glslangValidator, GLSL ES 1.00).
- Still open: a surface's own opacity 0 → 1 change also pops under the one-canvas painter (not changed); Shape params are set
  twice a frame in stage mode (harmless). Not seen on the studio projector.

## 2026-12-05 — second review round
- First edit of an old Shape Mask look now keeps the picture: area = the output's width/height (dock passes it; 16/9 when unknown), y flipped, diamond size × √2, softness capped at 0.2 (the only lossy part). Test samples both shaders' maths on a 65×65 grid at 16:9 and 4:3: gap under 1e-4.
- An LFO on an old look's Softness swings over the old 0 … 0.5 slider (`savedParams`).
- stageBatch test: an 'entering' layer is never batched.
- Still open: second reveal during a fade waits for the first timer (cost, no snap); the dock shows an old look's softness on the new 0 … 0.2 slider until its first edit; legacy GLSL compile is checked by regex only; not seen on the projector.
