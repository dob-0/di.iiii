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
- Checked live on studio-mac and aylmo (the reader run on each; the hello through a scratch stack on studio-mac).
- Not done yet: wires (step 2, capture card → aylmo's TV "MT5531" first), sound/MIDI, USB/clipboard/folders, keyboard+mouse.
