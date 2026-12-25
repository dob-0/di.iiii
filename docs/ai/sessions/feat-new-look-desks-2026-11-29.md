# feat/new-look-desks-2026-11-29 — the new look on the Light, Laser and Show desks and the Show page

Owner: N8230 "new style update every where minimal sterile and cool", N8231 "fix the design in every UI, light show
studio every desk". Spec and findings: agent-reports-2026-11-29/style/SPEC.md, desks.md §1-3. Base: feat/new-look-shared-2026-11-29.

## What changed
- `serverXR/src/lighting/ui/look.css` (new): the spine tokens the desks use, same values as src/styles/base.css, and
  @font-face for Inter + JetBrains Mono served from the same folder (two woff2 copies of public/fonts, flat: the
  node desk bundle reads ui/ as one flat list). The desks never load base.css (they run on a show machine without the web build).
- `serverXR/src/lighting/ui/look.js` (new): the look switch before first paint — ?look=classic|new (remembered), then
  localStorage di.look, else new. Loaded by the Light, Laser (../light/) and Show desk (../light/) pages.
- Light desk style.css / Laser desk.css: :root reads the spine (black, cyan #4df9ff, Inter/JetBrains Mono, 1px rules);
  the old skin kept whole under :root[data-look="classic"]. The 2026-09-09 "own skin" decision comment is marked superseded by N8231.
  New-look-only rules sit in one block scoped html:not([data-look="classic"]): "Load this machine's own show" outlined
  (not filled), output/input/save pills read as a state (square dot + mono word), one Blackout (the top bar's; the
  Control rail, Stage and Fader copies hidden, Touch's pad and framed mode untouched), no glows or drop shadows,
  inputs accent-color cyan, laser badge / remove "x" / LFO mark square.
- Laser overlap bug (both looks): `html[data-layout="grid"] .editor.is-empty > .editbody { display: none }` —
  the grid rule (0,3,1) outranked the is-empty rule (0,3,0) and the help sentence was drawn over the controls.
- Show page (src/rigbuild/show.css): spine tokens, cyan instead of ember, no glow, square corners, full width
  (bricks auto-fill 220 px at >= 1100 px), operator settings as rules not a grey card, tag in normal letters.
  Ember look kept under :root[data-look="classic"] .show-page.

## Tests
- New serverXR/src/lighting/ui/deskLook.test.js (tokens = base.css, fonts = public/fonts bytes, look.js order and
  inputs, classic keeps old values, new-look block scoped and shadow-free).
- laser/ui/deskLayout.test.js: the empty Edit pane computes display:none in grid (fails without the fix: 2 failed).

## How to see it
`di-dev up new-look-desks --api scratch` → http://new-look-desks.diiii.localhost/light/ , /laser/ , /serverXR/show/ ,
/open/show/desk-look-check ; add ?look=classic for the old skin.
