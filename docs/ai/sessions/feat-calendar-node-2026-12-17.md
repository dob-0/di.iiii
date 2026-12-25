## 2026-12-17 — the Calendar node, real and editable on its card

- Owner N10087 ("make it real in node", one tool at a time, Calendar first), N10090 ("just the looks not the editable nodes
  you can't do editings there"), N10089 (zoomed out, cards went black).
- `view.calendar` (Calendar, family make): events live in the node's own values (`src/project/nodes/view.calendar/calendarEvents.js`);
  the card body (`src/raw/components/CalendarCard.jsx`) is the editor at the full zoom tier: pick a day, + or double-click adds,
  click edits under the month, drag moves, Delete removes; one patch per gesture → one `updateNode` op → one undo step.
  The same component fills the canvas inside the node (inside kind `calendar`, outputs on the rail).
- Wires: Events (named events, date order, one per line) and Next (first from today by the local clock).
- Zoomed out (summary, header, block tiers) the card reads as its coming events (`getNodeCardLines`), never an empty box.
- Card size: `CARD_TOOL_SIZE` in cardGeometry.js (640×620, floor 460×480). Studio's read-only canvas draws the month, no handlers.
- Not in this change: Tasks and di.bo (next, on his word), Google Calendar two-way, layers editing.
