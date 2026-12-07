# feat: the light desk's MIDI pane draws the APC40 mkII (2026-11-27)

Owner N7270/N7272: "where the ui of the apc40 that i can see what is what", "we have the midi ui from the di sound".
Stacks on #1388 (`perf/midi-led-instant-2026-11-27`): merge that first.

## What
- `ui/apc40draw.js` (new): the music page's APC40 drawing (studio-music `page/devices.js`) ported with its geometry, sources and a licence note in the header. Brand: no glow/bevel, mono type.
- Pure part `apc40View(model)`: pad name + LED colour (through `apc40Lights`, so drawing = real LEDs), button labels from the map (preset layout when unmapped), blackout marked danger.
- Pane above the two columns: drawing + legend (what each button does, on-air look, colour key). Pad click = same `target.apply()` as the real pad, so the ARM gate holds; a press flashes (2px outline, 160 ms).
- Blackout (SCENE LAUNCH 5) is now a toggle (owner N7276: he hit it twice by accident and could not undo it from the controller): a press posts `api/master {blackout: !current}` through midiSend (ARM gate); the LED is red on, dim off; drawn label and legend read "Blackout on/off". The B key stays one-way. `midiBlackoutToggle` in panicKeys.js; the page's last send wins for 2.5 s over a stale poll.
- Under 640 px wide the drawing is hidden, the legend stays.

## Checked (test copy `di-dev up apc40-drawn --api scratch`, copy of the Sample Night checkpoint 2026-11-26-222045, output disabled; live desk and music page untouched)
- vitest `serverXR/src/lighting`: 13 files, 126 tests pass (apc40draw.test.js: 17 new; panicKeys row 17 rewritten for the toggle).
- Pictures at 1534x830, 1536x864 (eDP-1 2560x1440 at 1.667), 1280x720, 900x800, 390x800: 48 labels, 0 cut, 0 outside, 0 side text cut; smallest label drawn 6.2 px (1534), 6.6 px (1536) for the longest look names; full names in the legend title/hover.
- Safe click: no POST, text "(not armed - nothing sent)". Armed click: one `api/looks/fire`, pad turns red.
- Blackout on the scratch desk (armed, clicked twice): desk blackout false -> true -> false, LED rgb(89,0,0) -> rgb(255,0,0) -> rgb(89,0,0).
- Not checked: the real APC40 (the owner is playing it), real Web MIDI. 390 px page overflow is the top nav, not this pane.
## Rollback
Revert the PR.
