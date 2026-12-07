## 2026-11-29 — new look, phase 1: shared style layer flat and minimal, the old look kept as "classic" (?look=classic, di.look, Preferences row)

Owner, 2026-11-29 (N8230): "the new style update every where minimal sterile and cool"; (N8231) "look to every where and fix the design in every UI". Spec and plan: `~/work/agent-reports-2026-11-29/style/SPEC.md`, `core.md` §2–5. This branch is phase 1 only: the SHARED layer (`src/styles/**`, `src/ViewPanel.css`, the MUI theme) and the switch. Not in it: the shared top bar, studio.css screens, the Make page (`makeSurface.css`), the light and laser desks (`serverXR/src/lighting/ui`, `serverXR/src/laser/ui`), the exhibitions (WCC, Beyond Form, br_id_ge, algovrithm).

What changed
- `src/styles/base.css` declares the new value of every role token: drop shadows, blurs and decorative gradients are `none`/flat, fills are transparent or `--di-wash` (white .06), the scrollbar thumb is grey, secondary text is `--di-front-dim` (6.46:1), scrims are black, `--ui-border` is white .42, `--ui-divider` is `--di-front-rule`. `--di-radius-pill` is gone from the new look.
- `src/styles/look-classic.css` (imported last) holds, under `:root[data-look="classic"]`, the exact old literal for each of those tokens (one token per literal, so classic is the old look exactly).
- The shared sheets read the tokens instead of literals. 166 neutral `rgba(255,255,255,a)` / `rgba(0,0,0,a)` became `rgba(var(--di-white-rgb|--di-black-rgb), a)` (same pixels).
- Kept on purpose: inset 1 px lines, 0-blur rings, the indeterminate sweeps, the success pulse, the controls.css text-shadow over the 3D scene, PresentationCanvas.css (paper, by design). Small labels stay in normal letters; the warm amber card and note tokens stay.
- Switch: inline `<script data-di-look>` in `src/index.html` (after the Iterator shim) and `src/styles/lookBoot.js` (first import of `src/index.jsx`) read `?look=classic|new` (remembered) then `localStorage['di.look']`. `src/styles/look.js` + `src/components/LookSwitch.jsx` give the "Look: New · Classic" row on the Preferences page. MUI: `diThemeNew` (no shadows, notice on #111114 with a 1 px #1f1f1f edge) and `diThemeClassic`; picked at load, so the MUI part follows a switch on the next load.

Guards
- `src/styles/lookClassic.test.js`: every role token has a classic value, classic adds no second palette, spot values word for word.
- `src/styles/lookSwitch.test.jsx`: runs the real inline script in a vm (no look, ?look=classic, stored, ?look=new over stored, blocked storage) and clicks the row.
- `src/styles/squareCorners.test.js` "flat in every shared stylesheet": fails on any drop shadow, blur or decorative gradient in `src/styles/**` (look-classic.css excepted). Proved by planting one: 2 failures.
- Updated pins: brandTokens, spine, contrast, muiTheme, wikiStyles.

Pictures and fit: `~/work/agent-reports-2026-11-29/style/build-1-pics/{before,after,classic}/` (8 pages × laptop 1536x864@1.667, screens 1536x864@1.25, phone 390x844), report `~/work/agent-reports-2026-11-29/style/build-1.md`. Fit counts before = after = classic (no new clipping or overlap; the old ones on the perform and studio-project phone views stay open).
