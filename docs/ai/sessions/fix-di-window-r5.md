## 2026-12-06 — di window round 5 fix (after REVIEW-r4)

- Working branch for the round 5 fixes of the di desktop app (PR #1426); its commits go onto `feat/di-window-toolbar-2026-12-05`. What changed is in that branch note, section "Round 5 fix"; fold this file into it when the PR lands.
- Questions and pickers never on a show screen; the forget item is short and whole at 480x360; every drawn list is fit-checked with 0 cut; the show-hint picture is taken while a test hold keeps the hint up.
- Esc rule unchanged (`ESC_TAP_LEAVES_FULL_SCREEN = false`): the owner picks.
