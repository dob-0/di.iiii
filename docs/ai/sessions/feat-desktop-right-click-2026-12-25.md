## 2026-12-25 — di desktop app: what a browser does and the app did not (owner N11699, N11717, N11731)

Tried live in the real app (Electron 45.3.4, hidden X screen) before the fix: `navigator.wakeLock` "NotAllowedError: Wake Lock permission request denied"; `getScreenDetails` "NotAllowedError: Permission denied."; closing a tab with unsaved text closed it with no question; a reload with unsaved text did nothing and said nothing; `prompt()` "is not supported" (18 places in `src/`, owned by the pages' chat, not changed here).

Changed (desktop/ only): `policy.js` (`screen-wake-lock` for di and the web, `window-management` for di), `unsaved.js` (new: `hasUnsaved`, `createLeaveAsk`), `diWindow.js` (ask before a tab or window closes, a show window keeps the screen on), `main.js` (the question, Ctrl+Q asks every window first).

Trap: Electron drops a navigation started right after `will-prevent-unload` (1 ms later: dropped); it is started again 100 ms later.

Validation: `npm run test:unit`; `test/gaps-smoke.check.js` (new) with web, resize and modes smoke on a hidden X screen; `smoke.check.js` in CI.
