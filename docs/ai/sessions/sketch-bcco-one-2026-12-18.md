## 2026-12-21 — one node tree for the BCCO night: previews on every node, Output lens, saved views, Room node, real wires

- Joins the 12-18 node sketches into one branch: saved named views on the brick canvas, the Output lens (each brick shows what it puts out, Hide preview per card), the Room node (lamps in a 3D room, Studio ?geo=), the full map of real wires (desk -> universes -> decoders -> lamps), and the light-node-view cards (Light Desk, APC40, Cue Stack, lamp previews).
- Every BCCO node kind gets a preview: room = its lamps as beams, groups = their fixtures or one cover picture, Beat = four beats stepping at its tempo, Slider = its level, Image = its picture, Colour = its colour, look cards = their look picture, ON AIR mark on the look the desk plays.
- Browser cards refuse the live light desk unless a board script allows it; MIDI, camera, mic and USB are off by name in a Browser card.
- Show-night only change kept for review: the test copy reads the live desk less often (look-only).
- Still open: 4 cubes inside the room draw a blank canvas; the room level's graph sits behind the 3D room view (cards overlap there); Browser cards show no thumbnail; Studio and the explorer get no asset map, so they draw no pictures.
- The mood board node project was carried from the test copy into the owner's di (hayfilm, "Mood board nodes · BCCO × Death Bell") on 2026-12-21, add-only.

## 2026-12-24 — DMX built by hand, live card faces, MIDI Control, the light line in the installed di

- By hand, mouse and keyboard only: Number -> Math -> DMX Out (DMX Channels comes in by itself), Oscillator -> DMX Fixture -> Room View; insert, move and heal wires; values on the cards; copy, paste, bypass; five ready examples in the add list.
- DMX Out sends to the test line, Art-Net or sACN. Real lights are a switch per project, off at every start. When a DMX Out is off, unwired or deleted, its page closed or the switch turned off, the server sends half a second of dark (heads keep their place).
- The light routes and their WebSocket are joined to serverXR (local installs only), no longer only the dev server; the page asks under the install's own base path. The desk's old nodes are now named Desk Out and Desk In.
- Never tried on a real Art-Net or sACN box, nor with a real controller on macOS or Windows; Safari has no Web MIDI.
- Still open: a killed server sends no dark packet; universe 0 cannot be picked alone; a MIDI Control starts from "At start" after a reload; port names and values vanish below about 85 % zoom; many channels in one wire, fixture library, group and spread, cues.
