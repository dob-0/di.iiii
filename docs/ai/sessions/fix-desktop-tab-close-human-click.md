## 2026-12-07 — di desktop app: a tab closes when a person clicks its ×

- Cause, reproduced on the merged app (agent screen, real X clicks): pressing × also
  pressed the tab, which opened it; the main process sent a new state and the toolbar
  rebuilt every tab between the press and the release, so the release met a new ×
  and no click came. A click held 120-150 ms failed 4 of 4; an instant click closed.
  Ctrl+W and a middle click on the tab closed fine. CI passed because Playwright's
  default click releases at once.
- Fix: the toolbar draws its tabs in place by id (a tab that stays keeps its node and
  its ×), and the press on × no longer opens the tab first (as in other browsers).
- Test: the smoke suite now closes tabs with held clicks (180 ms) on the open tab and
  on a tab behind, and checks a redraw keeps the tab node.
