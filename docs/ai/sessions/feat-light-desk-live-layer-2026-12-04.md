# feat: the studio desk's 11-26..28 work in di's /light — K2 live layer, group faders, undo, WLED Effect tab, Range (2026-12-04)

Owner (emily): "push our last studio patch … open here i see and then push" — the standalone studio desk
(`OneDrive\Desktop\last version`, :8090, working copy `~/dev/light-desk-ui`) had grown since the last port (#1352,
merged 11-23). This brings that work into `serverXR/src/lighting`, on top of dev's own desk work since then (the APC40
patch #1393–#1406, on-air poll, flash cap setting N7618).

## What
- **K2 live layer** — new `live.js` (`engine.k2`, never in the show file, the page sees it as `S.live`), route
  `POST api/live {target, …}`. Groups bulbs / beams / led / strobe: colour, colour → white, motion amount, zoom, ring
  glow, mute, held strobes and white chases (re-sent every 1 s, let go 2.5 s after the last), blackout, next colour,
  red ↔ cyan colour turn. Bulbs, beams and the strip never flash faster than 3 a second. A scene recalled by hand
  (`api/scenes/recall` only) resets the look and puts the beams / led faders back to full.
- **Group faders** — `state.submasters` [{id, name, fixtureIds, level, pan, tilt}], `POST api/submasters` (replace) and
  `api/submaster`; `engine.js` multiplies the level in where the master is applied; pan / tilt are offsets on the rest
  position. Saved with the show, never in a scene.
- **The XONE:K2 preset** (`ui/app.js` MIDI_PRESETS) builds the groups from the patch (a one-channel dimmer is in none) and
  binds the owner's confirmed layout; `midiFoldK2` folds Layer 2 / 3 notes back onto layer 1.
  Fitted into dev's MIDI model, not beside it: the K2's endless knobs are dev's relative targets (`rel: true`, stepped by
  `midiPatch.relDelta`), its held buttons are dev's hits (`up()`, released by `midiRelease`), `k2ArmReset()` /
  `k2ReleaseAll()` run in `midiSetArmed`.
- **Undo** (page only): Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y revert only what this tab's own posts touched, merged by id into
  the current desk; never patch or addresses; history per tab and per show. Uses `api/scenes/replace`, which existed
  in `desk.js` but was missing from `api-contract.json` (added, probe last in the file).
- **Per-page stage views**, **stacked dimmer-limit handles**, **floating status line** — see known-fixes 2026-12-04.
- **WLED Effect tab** for a fixture on a profile named "WLED effect 15ch" (aux1 = effect): 46 named colour-free effects,
  Reverse / Mirror, speed, intensity. There is no such profile in `library.js` yet: the tab shows for a show that made one.
- **Range** colour FX mode (`colorfx.js`): there and back between colours a and b the way that skips green.
- **LFO phase and duty** (`lfo.js`): optional, kept only when set; no UI fields yet (the page posts the list whole, so
  they survive edits).
- **Engine**: a level's fine byte is 0 when its coarse output is below 0.5 (known-fixes 2026-12-04).

## Changed from dev, at the owner's ask
- Setup's Library + Patch list open by default (`aimpanel.js`). Dev (#1372, 11-26) folded them on any window under
  1200 px tall, so on her laptop the patch list read as gone ("we need keep light patch list we had"). Patch ▾ still
  folds them and the choice is still remembered (`aimPatchHidden`). Guard: `ui/studioPortUi.test.js`.

## Kept from dev where the two disagreed
- Setup re-frames the whole plan each time it opens (`setupNeedFit`).
- `ROLE_DEFAULTS[role]` (dev dropped `roleDefault()`); dev's flash depth inside the K2's motion softening.

## Checked
- `npx eslint serverXR/src/lighting src/wiki`: 0 errors; `npm run lint:api-contract`: ok.
- New tests: `liveLayer.test.js` (18), `groupFaders.test.js` (9), `lfoPhaseDuty.test.js` (5), `colorfxRange.test.js` (3),
  `deskLiveRoutes.test.js` (6, a desk in-process, offline, temp dir), `ui/studioPortUi.test.js` (4).
- `vitest serverXR/src/lighting src/wiki src/copyVocabulary` against a clean dev worktree on the same Windows laptop,
  both with LF files: the same 4 failures on both (test-http.js, test-strobe-cap.js, looksCache timing, copyVocabulary's
  pre-existing hits outside the desk); everything else passes, including `midiArm` (31) and `test-wiring.js`
  (which now reads `pixelmap.js` routes too: undo posts `/api/video` back).
- Offline preview (standalone.js, ARTNET_OFFLINE=1, a copy of the owner's show, :4625): no page errors on desktop or
  phone, her 9 containers / 138 scenes, the 4 groups, the K2 targets, the Effect tab and the Range pad present.
- Not checked: the real K2 against this build, the real rig (the live :8090 desk was never touched).

## Rollback
Revert the PR. A show saved by this build keeps `submasters`; an older desk ignores the field.
