## 2026-12-25 — di desktop app: what a browser does and the app did not (owner N11699, N11717, N11731)

Tried live in the real app (Electron 45.3.4, hidden X screen) before the fix: `navigator.wakeLock` "NotAllowedError: Wake Lock permission request denied"; `getScreenDetails` "NotAllowedError: Permission denied."; closing a tab with unsaved text closed it with no question; a reload with unsaved text did nothing and said nothing; `prompt()` "is not supported" (18 places in `src/`, owned by the pages' chat, not changed here).

Changed (desktop/ only): `policy.js` (`screen-wake-lock` for di and the web, `window-management` for di), `unsaved.js` (new: `hasUnsaved`, `createLeaveAsk`), `diWindow.js` (ask before a tab or window closes, a show window keeps the screen on), `main.js` (the question, Ctrl+Q asks every window first).

Trap: Electron drops a navigation started right after `will-prevent-unload` (1 ms later: dropped); it is started again 100 ms later.

Fresh review (Opus) found 8 cases, each seen in the real app and fixed: a background page's own reload loop asked 13 times over the locked desk; closing a window with a locked desk lost the text of its other tab; a window gone under its question stopped every later Ctrl+Q; a refused quit kept the old yes; a small window's text was not asked about at Ctrl+Q; Leave after an in-page Back repeated the Back; a button that navigates needs a second press (the question says so now); text typed in another window while the question was open.

Re-check: a locked desk moved into a window whose question was open closed with it unasked (the close now starts again when the window's tabs changed); a `#` link whose script leaves never got through.

Validation: `test/unsaved-smoke.check.js` (new, the review's cases and a show window's screen); `npm run test:unit`; `test/gaps-smoke.check.js` (new) with web, resize and modes smoke on a hidden X screen; `smoke.check.js` in CI.
