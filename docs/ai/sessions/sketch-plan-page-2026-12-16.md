## 2026-12-16 — plan page sketch: calendars, tasks and di.bo on one page

- New route `/{space}/plan` (src/plan/PlanSurface.jsx + plan.css), behind the same member gate as `/{space}/scan`.
- Sketch only: layers personal / di / di team / nights, a two-week grid (agenda list on a phone), "nights worked back"
  step cards, a to-do column, and a di.bo strip with what it noticed and an ask box. No button writes anything.
- Its data is a local `src/plan/sketchData.json` built from private calendars; it is never committed (public repo).
  Without the file the page renders empty.
- Checked at 1534x830, 1536x864, 766x830 and 390x844: wider 0, fit 0, style 0, parts missing 0.
