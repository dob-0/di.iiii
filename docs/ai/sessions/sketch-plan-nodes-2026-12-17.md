## 2026-12-17 — sketch: Calendar, Tasks and di.bo as cards on the Nodes canvas

- Owner N9880 ("calendar is calendar task is tasks so like the nodes") and N9881 (check the names, paths and arrangement first).
- Three node kinds: `view.calendar` (Calendar) and `view.tasks` (Tasks) in the palette family make, `agent.dibo` (di.bo) in agents.
  Their body is drawn on the card under its ports (src/raw/components/PlanCardBody.jsx + planCards.css), in today's card look,
  at the full and summary zoom tiers; wires Calendar Events → di.bo, Tasks Rows → di.bo.
- Sketch only, not for merge: read-only bodies, no button writes. Data is seeded into a scratch server from local, private data;
  nothing private is in the repo.
- Checked at 1534x830, 1536x864, 862x701, 480x702 and 390x844, 8 wheel steps out at each desktop size: 0 cut, 0 past the card, 0 overlap.
