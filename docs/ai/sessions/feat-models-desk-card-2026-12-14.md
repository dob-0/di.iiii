## Models card on the Desk (owner N9473, 2026-12-14)

Owner N9473 (2026-12-14): "yes add it on the desk too" — the Monitor's Models view as a card on the Desk (Nodes canvas).

- New node `view.models` (watch family, panel-2d, 760x640): renders `MonitorModels place="card"`; same feed
  (`/api/monitor/models`), same Start/Stop (coder-on-demand tools), no second start/stop.
- `models.css`: viewport media queries → container queries on `.models`, so a narrow card on a wide screen folds like
  the phone layout; `--pref-border*` set on `.models` (outside the Monitor page the Start border read them unset: 0 px).
- A card running on another card than its usual one (create batch on an A100) no longer shows the usual card's memory.
- `shared/layers.cjs` window list, all-nodes example, wiki entry `monitor-models`.
- Checks: vitest src/project + preferences + raw/components + styles; card fit at 4 sizes (agent-reports models-ui/desk-card/card.mjs,
  control run fails); tab fit re-checked after the container change.
