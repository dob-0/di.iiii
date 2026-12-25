## 2026-12-04 — every machine lists everything it can share (step 1 of sharing between machines)

- The owner wants his machines as one system: any machine's screens, capture cards, sound, MIDI, USB,
  keyboard, mouse, clipboard and graphics card usable from another, rearranged by wires per space. Spec:
  `docs/architecture/SPEC_machine_share.md` (his words verbatim, every kind and its standard transport, the order of work).
- Step 1 here: `serverXR/src/machines/things.js` reads this machine's own hardware (Linux: sysfs, /proc,
  `pactl -f json`, `lspci -mm`) behind a 15 s cache; the machine hello merges it with the page's list
  (`mergeThings`: the machine's screens replace the page's; a page camera keeps its id so Camera In still opens it).
  Hosted tiers pass no reader (`hasLocalRuntime()`), so they list nothing new.
- The Desk node groups them per machine (Screens, Cameras and capture cards, Graphics, Sound out/in, MIDI in/out,
  Keyboards, Mice and touchpads, USB devices, Clipboard, NDI), machines side by side, names wrap instead of eliding.
- A screen reports the size it runs at now (Hyprland `monitors -j`, found from the user's runtime dir when the
  server has no session env), not the first EDID mode: the TV "MT5531" prefers 1360×768 and runs at 1920×1080.
- This machine's own card shows what its server read (`machinesIn` merged peer devices into the self card too);
  named screens replace the page's "Screen 1". The Mac trackpad (`bcm5974`) reads "Built-in trackpad".
- Inside a card the kinds flow into columns (`.raw-desk-groups`), cards do not stretch (`align-items: start`:
  a stretched card spilled its columns sideways under the side panel, seen in a picture).
- Seen maximised at 1280×800 (studio-laptop), 1536×864 (main-desk's three screens at their scales) and a 390×844 phone,
  both machines listed: 0 items cut or past an edge. Open: a maximised window still reaches under the open side
  panel (window system, not the Desk).
- A fresh review found 10 things; fixed: pactl lost PipeWire without a session env (main-desk listed no sound),
  guests received the hardware lists, "Mic" in the input skip list dropped Microsoft devices, sound listed twice
  under page and machine names, unclear names, duplicate screen ids across two cards, ids that change on a
  replug, Picture Out shown per screen though it picks none, NDI crowding out hardware. Open: sound names on
  Intel boards stay long ("500 Series Chipset Family HD Audio Speaker"); MIDI read from real hardware is
  unchecked (no MIDI device plugged into either machine today); a Pi's graphics name unchecked on test-pi.
- Checked live on studio-laptop and main-desk (the reader run on each; the hello through a scratch stack on studio-laptop).
- Not done yet: wires (step 2, capture card → main-desk's TV "MT5531" first), sound/MIDI, USB/clipboard/folders, keyboard+mouse.
