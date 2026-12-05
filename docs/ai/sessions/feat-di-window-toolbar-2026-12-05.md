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

## Round 4 fix (2026-12-06, after REVIEW-r3)
- Show mode while di is open, and the other way round: one app per profile; a second start hands its wish
  (`requestSingleInstanceLock` additionalData) to the app that runs. `--show` opens a show window there (one per
  screen); a plain start while only a show window runs opens a normal di window beside it. The session keeper
  keeps normal windows only, and is on only once a normal window was open. Smoke case: both orders.
- Screen names a person reads (`screens.js`): built-in = "Laptop", a monitor's own name, else "Screen N";
  ", turned" for a rotated screen. `--screen` still takes the system label (eDP-1). The name never gives way:
  the size note shrinks and drops (`dropNotes`), asserted at 480x360.
- No words point into the hidden menu row: "Forget camera and microphone answers" is a row of the tab's drawn
  menu; the dialog says "right-click a tab, then ..." (File > ... only for `--plain`); README names keys only.
- Show hint: 300x28 box in the bottom right corner, 2.5 s, "Ctrl+Shift+F11 leaves show mode".
- Reveal picture waits for a painted frame (no running animation, transform final, two frames); the picture
  helper places each view where it was when captured.
- Esc rule unchanged (`ESC_TAP_LEAVES_FULL_SCREEN = false`): waits for the owner.

## Round 5 fix (2026-12-06, after REVIEW-r4)
- Questions and pickers never appear on a show (audience) screen. The camera/mic question, the share picker and the
  quit/close question go to the normal di window used last (`questionWindow`, by focus order). A show page that asks
  while a di window is open is asked there ("The show screen: ..."; share always asks then, even for one source).
  With only show windows open: camera/mic/share are refused, an answer given before still holds, the refusal is not
  remembered; a quit or close asks "End the show?" (Keep / End, Esc = Keep) drawn in the hints 300x28 corner box.

## Round 5 fix (2026-12-06, after REVIEW-r4)
- Questions and pickers never appear on a show (audience) screen. The camera/mic question, the share picker and the
  quit/close question go to the normal di window used last (`questionWindow`, by focus order). A show page that asks
  while a di window is open is asked there ("The show screen: ..."; share always asks then, even for one source).
  With only show windows open: camera/mic/share are refused, an answer given before still holds, the refusal is not
  remembered; a quit or close asks "End the show?" (Keep / End, Esc = Keep) drawn in the hint's 300x28 corner box.
- Tab menu label "Forget camera & mic answers" (whole at 480x360); the long text is its hover. The fit check now
  counts text cut with "..." inside any drawn list, menu, hint or question as a problem ("cut in a list"), and the
  "N more" list is opened at every size (new tabs until it shows); the hint is fit-checked at 480x360, 864x1536, 1536x864.
- `--show` while a `--plain` app runs: the running app writes one stderr line saying why (plain has no show mode).
- Show-hint picture: `DI_DESKTOP_TEST_HOLD_HINT=1` (unpacked only) keeps the hint until the test sends `releaseHint`;
  `DI_DESKTOP_QUESTION_LOG` (unpacked only) records where each question goes. Smoke: "questions never on the show screen".
