# feat/new-look-studio-2026-11-29 — new look, phase 3: studio, editors, rig pages

Owner's words (N8230/N8231, 2026-11-29): "the new style update every where minimal sterile and cool";
"look to every where and fix the design in every UI, light show studio every desk".
Spec and findings: agent-reports-2026-11-29/style/SPEC.md, studio.md, desks.md §2 §6 §7. Base: feat/new-look-shared-2026-11-29 (phase 1, PR #1413).

## What changed (React app only)
- Studio project: floating panels, control cluster, quick popup, view buttons and badges lose blur glass and drop shadows
  (studio.css). Cluster labels are words; each old glyph is a `.look-classic-only` span. An empty project shows one
  centred first step ("Add a box", cyan line) — StudioEditor.jsx.
- Rig sheets (plot, equipment, cards): dark on screen. Their --ink/--paper/--desk and new --sheet-* tokens hold the new
  values; the exact paper values return under `:root[data-look="classic"]` and in `@media print`. Primary = cyan line.
- Patch sheet: dark on screen (PAGE_CSS, screen only); the downloaded file (SHEET_CSS), print and classic stay paper.
- Rig bar: RigBar publishes its real height as --rigbar-h (ResizeObserver). The token guess was 76px, the bar is 98px
  at 1536 — the equipment and cards headers sat under it.
- Next step buttons (nextStep.css): primary is a cyan line, not a filled block.
- Scan: outline buttons; the walk start is the largest control with its words; disabled = dim words + dashed line.
- Build: the mode button is a cyan line (filled while building) and says what a press does ("Build" / "Done building").
- Map: red = on air (the wall), cyan = preview. Emily's 2026-11-10 red preview is kept exactly in classic.
- Jam/room: the desk chip's dot is dim while no cue of this room plays, red without glow while one does.
- Raw node cards: the family colour is a 2px inset edge on the left only; neutral icon, grip and group words; no glow.
- Scenes: colours only (tokens, cyan lit state, square corners); the owner-approved layout is untouched.

## The old look
Every changed value is kept under `:root[data-look="classic"]` in the same file (blur/shadow blocks appended by a
scripted move; the sheet tokens; scan, build, scenes, map, raw blocks). The jam dot reads useLookPreference().

## Not done here
Perform (uppercase sentences, states vs buttons) — OPEN. The Make page, serverXR light/laser desks, exhibitions: out of scope.
