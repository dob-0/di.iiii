## 2026-12-11 — a code page starts under the floating site bar on an install (N9155)

- Owner N9155: on his local di a team code page's hero picture top and a poster's top lay under the site bar
  ("Spaces Studio Create Nodes Tools Light Wiki").
- Cause: on an install PublicProjectViewer draws SurfaceBar `float` (fixed, top 0, 38 px; taller on a phone) and the
  code page's iframe stood at top 0, 100dvh, behind it. A scene clears the bar with --sbar-h; a code page runs in a
  sandboxed frame and cannot read it.
- Fix: the code-page iframe (src and srcdoc) gets margin-top var(--sbar-h) and height calc(100dvh - var(--sbar-h)) only
  where the bar is drawn (local install, not ?embed=1, not ?preview=1); hosted, embed and preview stay at 0px.
- Test: PublicProjectViewer.codeUnderBar.test.jsx (both cases; red without the fix).
