## 2026-12-04 — Mapping desk: smooth wall and monitors, and the studio screen's effects

Two pieces of work on the mapping desk (`src/map`), as they run on the bar machine for the bar and the studio screen. They are separate commits, so either can be dropped.

- **Smooth wall and monitors** (owner: "mapping desk is laggy"). Chrome throttles a sandboxed clip page at `opacity: 0`, so the relay rack is now a 1 px window at opacity 0.01. A plain stage paints as one picture (`stageBatch.js`, `meshRenderer.drawStage`) instead of one canvas per slice; anything else falls back per frame. The desk shares one rack between Output, Preview and the Mapping window (`MapRackHost.jsx`). Measured headless on the bar machine's NVIDIA GPU: /out clip 30 → 120 fps, late frames 236 → 0; painter on vs off differs by at most 2/255. Off switch for comparing: `localStorage['di.map.oneCanvas'] = 'off'`. Guard `src/map/stageBatch.test.js`; known-fixes entry of the same date.
- **Studio effects** for the studio's wide projection screen (about 2.4:1). Contour Stripes and Depth Scan (Stylize), 4-Colour Palette (Colour), and Shape Mask made into Shape (Key): 9 shapes measured in the screen's own shape, several in a row, outline, turn, and jump / step / walk on the beat without bending. Depth Scan is the VJ deck's depth scanner, with the camera frame and green palettes left out. `deskBeat.js` takes the show engine's address from `VITE_DESK_ENGINE` (default still the bar's :4780), so a second desk can follow the studio engine. Wiki updated: 64 effects.
- Tests: `vitest src/map src/wiki` all pass; the same run also picks up serverXR lighting files whose regex tests fail on a Windows CRLF checkout (unchanged by this branch).
- Not done: the effects have been checked headless and in the desk, but not yet on the real studio projector. The studio clips themselves live only in the bar machine's local mapping data, not in this repo.

## 2026-12-05 — review fixes: old Shape Mask looks unchanged, fades seen again

Fresh review of the PR (owner: "yes fix it first then the merges") found two should-fix points; both fixed here.
- Old looks: a Shape Mask look saved before this branch (none of area/count/move/every/turn/line, one of the three old
  shapes) now plays exactly as before: the shader takes an old-drawing branch (a.x + 64) with the old maths (picture-fraction
  middle, y down, softness up to 0.5, default 0.01). It is never converted: the dock shows its own old controls (card
  "Shape Mask (old)"), on load and on edit. Tests: same packing as the old uniforms, soft default, new looks never read as old.
- Fades: a layer that just became ready is `entering` for the fade time (+60 ms), so the one-canvas painter (`batchable`)
  leaves the fade-in to the slices instead of snapping it on. A fade of 0 goes straight to `shown`. Tests updated.
- Names: personal and machine names in added lines made neutral (the CI layer guard).
- Checked: `npx vitest run src/map` 623/623 tests pass (the only failing file, a serverXR sitemap test, needs serverXR's node_modules);
  eslint 0 errors; the Shape shader compiles (glslangValidator, GLSL ES 1.00).
- Still open: a surface's own opacity 0 → 1 change also pops under the one-canvas painter (not changed); Shape params are set
  twice a frame in stage mode (harmless). Not seen on the studio projector.

## 2026-12-05 — second review round
- An old Shape Mask look is no longer converted: it keeps its own old controls (shape circle/square/diamond, size, softness 0 … 0.5, middle, keep) for play, edit and LFO, so an edit never moves it (`paramSpecs`, `oldForm`). Converting was tried and dropped: the dock showed old values over new units, and the clip frame is not always the output shape.
- stageBatch test: an 'entering' layer is never batched.
- Third review: 0 blockers; added a dock test (old controls, reset stays old; fails with the old reset put back), softness limit tests, card name "Shape Mask (old)".
- Still open: second reveal during a fade waits for the first timer (cost, no snap); legacy GLSL compile is checked by regex only; not seen on the projector.

## Review 4 fixes (2026-12-07)
- Preview thumbnails for clip pages: taken from the canvas that is shown (`shownCanvas`): under the one-canvas painter the slice canvas stays blank.
- Shared rack: a clip page takes one set of settings, so a visual with its own settings gets its own page (`rackKeyFor(source, frame, owner)`); the same visual on Output, Preview and the Mapping window still shares one. "Has settings" = at least one (stored visuals carry `params: {}`), so clips without settings still share; review 5: a clip announcing its settings for the first time changes key once (one page reload).
- A surface's own opacity fade (CSS, the mapping's fade) holds the slices for fade + 60 ms (`createFadeHold`), so it no longer jumps at the end.
- Private production name taken out of comments and this note.
- Tests: `src/map/reviewFour.test.jsx`; `vitest src/map` 642/642.
