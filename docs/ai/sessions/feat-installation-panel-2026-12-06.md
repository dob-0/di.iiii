## 2026-12-06 — installation panel: machines as nodes on the canvas, wires stored in the space, kinds as add-ons

- The owner's ask (2026-12-05, verbatim): "i need to controll panel flex one mac and the [laptop] screen"; "we need to control
  why we build connected systems so make the installations and visual art"; "what i dont like in control panel it limited so
  so limited, i mean when and how to connect new devices, so we need to what build that not limited with the devices what
  have and we will not build with new ones? so what we build that reusable and not limited". He approved the drawn design
  (sketch v4) before the build. His scope: the 360 camera and the TV come after this UI works, so no live wire is made here.
- Subject: the raw project canvas (where the Desk node lives), not a new page.
- `src/project/installation/kinds.js`: the kind registry. `registerKind({label, group, side, carries, find})` is the add-on
  door; the 16 built-in kinds use the same door. The panel draws a thing only through its kind; nothing device-specific is
  hard-coded. A "+ a new kind" node on the canvas registers an add-on kind while it exists.
- `src/project/installation/installation.js`: one node per machine linked into the space, its things grouped
  Sees / Hears / Plays / Shows / Makes / Controls / Lights / Senses, a port per thing (out right, in left). A "Found on the
  network" node for things with no di on them; a device node by kind or by address. "joined …" on a machine that joined,
  "new" on a thing plugged in since you looked; an unplugged thing keeps its port, its wires go grey.
- Wires are the canvas's own project edges (fit checked per kind), so they are saved in the project, `di follow` carries
  them and a reload puts them back. Each wire shows live / starting / failed + reason. Arrangements ("Arrangement 1",
  "+ arrangement") are a field on the edge.
- serverXR hub keeps any well-formed kind slug (add-on kinds). `serverXR/src/machines/wires.js` (+ test, picture-wire.sh)
  brought in from the paused share-wires branch with made-up names; not started from the canvas.
- Browser test `scripts/check-installation-panel.mjs`: three made-up machines (one joins mid-test), draw a wire, reload, a
  made-up kind registered by an add-on appears and wires, cut a wire, reload.
- OPEN: "live" needs a runner that writes the wire state (none yet, so a wire says "starting · waiting for <machine>");
  arrangement names exist only once they hold a wire; the 360 camera and TV wires come next, by his word; fresh review.
