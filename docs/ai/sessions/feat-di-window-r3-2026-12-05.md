## 2026-12-05 — di window round 3: hide, full screen, zoom, show mode, restore, move to screen

- Working branch for round 3 of the di desktop app (PR #1426); its commits go onto `feat/di-window-toolbar-2026-12-05`, and this note is folded into that branch's note there.
- Built: fold to a 3 px line and slide back at the top edge (`Ctrl+Shift+B`); full screen (`F11`) with a see-through edge and a slide-in bar; zoom per site (`zoom.json`); show mode (`--show --screen`); restore of tabs, size, screen (`session.json`); move a tab to another screen; drawn lists only, never a native menu row.
- The Esc rule of full screen is one switch, `ESC_TAP_LEAVES_FULL_SCREEN` in `desktop/src/escRule.js` (now false: a tap stays the page's); the owner picks.
