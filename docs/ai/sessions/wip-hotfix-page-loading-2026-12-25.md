## 2026-12-25 — The own loading picture of a page, on the version the real site runs

- Emily, for the toy shop on diiii.xyz: the loading picture from dev should also show on the real site, before the event on 2026-12-26, 19:00. Emily leads the toy shop; the merge and the deploy stay the owner's own approval.
- Only the change of #1486, taken over from dev on top of the release of 2026-10-29. One conflict, in `PublicProjectViewer.jsx`: this version writes the frame's `sandbox` and `allow` out by hand. Those two lines stay as they were, `onLoad={endOwnLoading}` is added.
- No change of the database, no new setting, nothing to migrate. A page without `loading.html` keeps the ring.
- `CURRENT.md` is dev's copy, unchanged: the release guide asks for it in a hotfix (section 5).
- The notes of the last release still lie in this folder on main, so "Check AI docs" stops the GitHub run after a merge, as it did on 2026-10-29. Not touched here.
- The way back is the release of 2026-10-29. It ignores a `loading.html` that a project already has.
- The change is in dev already, so nothing has to be brought back.
