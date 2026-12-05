## 2026-12-05 — the di window: the approved toolbar and tabs in the desktop app

- The desktop app (`desktop/`) now opens the di window drawn and approved on 2026-11-29: a 64 px toolbar in di's
  tokens and fonts (tabs; back, forward, reload, address), the pages under it as tabs of one window. A local page
  (`desktop/src/chrome/`, served by `di-app://chrome/`) in a `WebContentsView`; one `WebContentsView` per tab with
  the same settings and policy as the old window.
- Dev copies are marked: `<tree>.diiii.localhost` next to a local di, `dev.diiii.xyz` next to local or prod. The
  allow-list of a local di (`--local`) now also trusts `http://<tree>.diiii.localhost` (one label, same port), so
  copies open as tabs; prod and dev trust their own address only, as before.
- The live Light desk (`/light` on the window's own address, not a copy) opens locked: reload, back, forward,
  close, quit, the address box and their keys do nothing until "locked" is clicked. `Ctrl+Shift+B` folds the
  toolbar to a 3 px line and back.
- Decisions the lead made, reversible: your di and its copies are tabs of ONE window; only the live Light desk opens locked.
- The plain window survives as `--plain` / `DI_DESKTOP_PLAIN=1`.
- Tests: unit tests for the tab model, copy detection, lock rules, allow-list, toolbar scheme and menu; the smoke
  test drives the real window (tabs, copy, lock, fold, 12 tabs) with a fit check at the design's five sizes.
- Not done (still undrawn in the design, judge.md section 7): the loading sign, the page "+" opens (it opens your
  di's home), the list behind "N more" (a plain system menu for now), the mark of a page an agent opened, the
  question before a second copy of a heavy page, the macOS window buttons; the "SCRATCH data" tag (the app cannot
  tell a scratch copy from its address, so every copy says "your di's data").
