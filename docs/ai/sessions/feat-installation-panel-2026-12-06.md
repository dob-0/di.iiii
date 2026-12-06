## 2026-12-06 — installation panel: machines as nodes on the canvas, wires stored in the space, kinds as add-ons

- The owner's ask (2026-12-05, verbatim): "i need to controll panel flex one mac and the [laptop] screen"; "we need to control
  why we build connected systems so make the installations and visual art"; "what i dont like in control panel it limited so
  so limited, i mean when and how to connect new devices, so we need to what build that not limited with the devices what
  have and we will not build with new ones? so what we build that reusable and not limited". He approved the drawn design
  (sketch v4) before the build. His scope: the 360 camera and the TV come after this UI works, so no live wire is made here.
- Subject: the raw project canvas (where the Desk node lives), not a new page.
- `src/project/installation/kinds.js`: the kind registry. `makeKind({label, group, side, carries, find})` makes a kind
  from an add-on and `createKindBook(addOns)` holds the built-in kinds plus the add-ons a document's Kind nodes carry
  (`documentKinds`); there is no global `registerKind`. The panel draws a thing only through its kind; nothing device-specific is
  hard-coded. A "+ a new kind" node on the canvas registers an add-on kind while it exists.
- `src/project/installation/installation.js`: one node per machine linked into the space, its things grouped
  Sees / Hears / Plays / Shows / Makes / Controls / Lights / Senses, a port per thing (out right, in left). A "Found on the
  network" node for things with no di on them; a device node by kind or by address. "joined …" on a machine that joined,
  "new" on a thing plugged in since you looked; an unplugged thing keeps its port, its wires go grey.
- Wires are the canvas's own project edges (fit checked per kind), so they are saved in the project, `di follow` carries
  them and a reload puts them back. Each wire shows the state a machine reports (live / starting / failed + reason); with
  no runner yet every wire reads "saved · not running yet". Arrangements ("Arrangement 1",
  "+ arrangement") are a field on the edge.
- serverXR hub keeps any well-formed kind slug (add-on kinds). `serverXR/src/machines/wires.js` (+ test, picture-wire.sh)
  brought in from the paused share-wires branch with made-up names; not started from the canvas.
- Browser test `scripts/check-installation-panel.mjs`: three made-up machines (one joins mid-test), draw a wire, reload, a
  made-up kind registered by an add-on appears and wires, cut a wire, reload.
- Part 3 (after the first look): a wire status label is placed beside its wire (src/raw/utils/wireLabel.js), never across a
  wire, a card or another label; with no room the reason drops and the state stays. The kind add-on card shows its name as the
  title and one named row per setting (no unlabelled ports). The right-click menu shows each group's examples from its kinds,
  "By address" and "+ a new kind" with their hints. The intro line sits top left (a fit leaves its band free; hidden on a phone).
  "new" works: the last-looked time was written in a state initializer, which StrictMode ran twice, so nothing was ever new;
  it is now written after mount. The picture check measures wire labels against wires, cards and each other.
- OPEN: "live" needs a runner that writes the wire state (none yet, so a wire says "saved · not running yet", corrected
  2026-12-06 round 4a; it said "starting · waiting for <machine>" when this line was written); arrangement names exist
  only once they hold a wire; the 360 camera and TV wires come next, by his word. Wires now go round cards (routeWire).

## 2026-12-06, fixes after the fresh review
Done: unknown kinds drawn under "Other"; a kind add-on's "How to find it" is a rule checked against what machines list;
"By address" says no machine looks for it yet; wires read "saved · not running yet"; one elected page writes the machines;
installation menu only on an installation or empty canvas; per-document kinds; long cards fold; wires go round cards;
demo things in pictures. OPEN: a machine probing an address; a runner for live wires (the phone sheet's "nothing" for a
wired thing is fixed: it reads "from Machine A · Camera 1"; the SCRATCH badge is checked in every picture); machine-made kinds can only be "out"/data (no side hint from the machine).

## 2026-12-06, round 3b: readable on open, the smaller points
- Readable: the machines' columns are 150 apart (were 300) and a machine that joins goes under the shortest column; text on
  installation cards 13 px (titles 14), wire labels 14 px mono; a fit ends the cards above a dev copy's chip and counts the wire
  labels. The browser check measures the smallest text on every picture (>= 12 px asserted).
- One writer among LIVE pages only (`PEER_LIVE_MS` 12 s of server `seenAt`): a reloaded page no longer blocks writing; the
  browser wait is back to 20 s.
- Top bar: "this + 2" (machines) stays at 1280, the number the SHARED light counts; the "+" has its tooltip.
- Phone: a wired row says where it comes from, no "nothing" above it; the dev chip sits short in the top row.
- Level node ports: labels show at full tier (>= 85 %); why its dots are red is not checked yet (OPEN).
- OPEN: at 1280x800 the fit is ~97 %, so a regular (non-installation) card's 12.16 px title reads 11.8 px; opening a long
  card's fold can cover the card below it.

## 2026-12-06, round 4a (review #3 of #1430)
The fit check measures every card (B1), the top bar's rows and the zoom bar (B2), the mode chip (S2), shortened wire
labels (S1), the count wording and "+ arrangement" (N6); a six-machine space opens with text >= 12 px on desk, laptop and
phone (S3); the test deletes its spaces. Fixes: a family tag is whole or not drawn; the phone bar keeps its rows on its
ground and the fit frames below it; the zoom bar is over the cards and above the mode chip's strip; an installation opens
no smaller than 12 px text; a short wire label ends in "…"; "3 machines" at every width. NOT here: S4 visual node, S6.

## 2026-12-06, rounds 4b + 4c (S4, S6, phone)
- S4: a picture operator on an installation canvas is a "visual": eyebrow above the name, ports picture in /
  reacts to sound / out in the live green, its wires green, its live picture. "reacts to sound" is stored only
  (the engine does not read it): the port says "not yet" (tooltip "saved · not running yet").
- S6: causes: (1) a page wrote the machines before it had read its own devices / heard the server (useMachinePresence
  `ready`; RawEditor waits for it): it marked the others offline and dropped its camera, mic, speaker; (2) a machine
  away for a moment came back "joined" (installation.js REJOIN_AFTER_MS, offlineAt; 2 unit tests); (3) per-profile
  media ids (buildThingPorts keeps the port of the same kind and name; round 4b).
  Proof: 3 browser runs, all exit 0, identical card lines: A and B "machine", new 0; C "joined 1 min ago", new 4.
- Phone: a card name cut by the sheet now FAILS the check; the view moves so no name straddles the sheet edge.
- chromeBehindCards.test.js: the zoom strip is above the cards (round 4a, review B2/S2).
- NOT run on this commit: full src/raw units, serverXR machines units, npm run lint, npm run build, layer guard.

## 2026-12-06, round 5 (pictures of round 4c)
- Zoom bar solid (`--di-surface-2`); the check allows a card under it only when its background alpha is 1.
- New machines fill a grid in reading order (RawEditor placeInColumns: first free slot, rows under the tallest
  folded card, columns by the writer's width); a machine that joins goes before the network node di placed.
- Drawn only: when every card on the canvas was placed by di (`values.autoPlaced`), they flow over the viewer's
  width in reading order (src/raw/utils/installationFlow.js, 4 tests): desk 3 columns to the right edge, phone one
  column. A card a person moves leaves the flow; any card a person placed keeps the stored layout for all.
- Phone: the dev chip is a cell of the bar's first row (TreeChip `bar`), never over the space name.
- Six-machine run fails on any problem but a cut by the canvas edge (allowed on that open only), checks reading
  order, one phone column, and no empty band over 80 px on the right.
- Counts: "N machines" = machine nodes online on the canvas, this one included; the light = machines following
  this one (sync followers). Both right; the light now reads "SHARED WITH N MACHINES · LIVE".

## 2026-12-06, round 7b part 1 (review #4: S1, S4, S5; owner N8564 "yes": a move shows on every screen)
- S1: a move pins ONLY the moved card (pinFlowOps: autoPlaced false + values.flowFrom = its stored place before);
  every other card stays autoPlaced and flows per screen round the person-placed cards (fixed obstacles, 24 px
  clear), the moved card's old slot held so nothing else moves on any screen. One op, one undo (schema inverse:
  autoPlaced true, flowFrom null). A layout with a person's card wider than the canvas is drawn squeezed or
  wrapped (fitLayoutToWidth, drawn only); the count chip carries data-layout-fit (as placed / squeezed / wrapped).
- S1 follow-up: the flow places by each card's FOLDED height (an open fold pushes the cards under it, never sends
  its own card to another slot). The check logs "person-placed cards drawn as placed / squeezed / wrapped".
- S4: a wire label is whole on one line, else whole on two lines (broken at the " · " nearest the middle), and
  only then shortened; the check now FAILS on any shortened label. Run 3: 0 shortened on desk and laptop.
- S5: the host light says "LIVE · +2 MACHINES" (one: "LIVE · +NAME") on every width; wiki line updated.
- OPEN after run 3 (exit 1): laptop opens at 100 % with Demo picture cut at the bottom; phone: a wire under a
  card and the Machine C sheet wait timed out; the fixture places its visuals from the machines' STORED places,
  which now differ from where the machines are drawn; a moved card's held slot leaves a hole (desk row 1).
