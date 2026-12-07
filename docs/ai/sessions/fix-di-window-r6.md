## 2026-12-06 — di window round 6 fix (after REVIEW-r5)

- Working branch for the round 6 fixes of the di desktop app (PR #1426); its commits go onto `feat/di-window-toolbar-2026-12-05`. Fold this file into that branch note when the PR lands.
- Fail closed: screen share from a window that cannot be told is refused like a show window; a normal window is always asked, even with one screen. A show page's camera, microphone and share are always refused, never asked, never kept (lead decision for live shows).
- The offline/crash page never renames a tab; the session keeper keeps the last real title (smoke: restart with the server down).
- Keep/Esc on the corner question gives the keys back to the show page; at 480x360 this window's screen keeps a short "here".
- Esc rule unchanged (`ESC_TAP_LEAVES_FULL_SCREEN = false`): the owner picks.
