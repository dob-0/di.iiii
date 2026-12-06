# fix/desk-fader-one-2026-12-06 — one group-fader design, fine dimmer dark in blackout under both names

Stacks on #1422 (the studio desk's group faders, `state.submasters`). Replaces #1407 (per-lamp `sub`), which clashed with
#1422 in `engine.js` and fixed the fine-dimmer glow for only one of the two names real shows use.

## What
- `engine.js`: a 16-bit dimmer's fine byte is scaled with its coarse byte as one level by master, blackout, group faders,
  effects and the K2 gate, for `dimmerFine` AND `dimmer_fine` (`dimmerFineIndex`). Before: #1422 handled only `dimmerFine`
  (and only zeroed it below 0.5), #1407 only `dimmer_fine`. Real shows: one show file uses `dimmer_fine`, another `dimmerFine`.
- `ui/app.js`, `ui/midiPatch.js`: the APC40's three truss-group faders drive desk group faders `apc-<key>` (on top of
  whatever plays, like the master) instead of writing the lamps' dimmers, which a running look overwrites (owner N7670).
  SOLO is one more group fader, `apc-solo` (the lamps a solo leaves at SOLO_REST); levels multiply in `subFrame`.
  The K2 preset keeps the `apc-*` faders; the K2 target list skips them.

## Tests (a 4-core build box)
- New `fineBoth.test.js` (14): 7 fail without the engine change, all pass with it.
- `fineBoth`, `groupFaders`, `apc40MapAll`, `midiPatch`: 94 passed. Two source-pattern tests updated for the new wiring.
- Whole `serverXR/src/lighting`: same timing failures as the untouched #1422 base on this machine (test-http test move,
  test-cues, looksCache 120 s); test-strobe-cap passes alone.
- eslint on the changed files: 0 errors.

## Not tested
- The real APC40 and the real rig. The live desk was not touched.
