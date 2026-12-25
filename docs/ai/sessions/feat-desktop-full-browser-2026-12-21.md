## 2026-12-21 — the di desktop app is a full browser (owner N11015)

Owner: "i want to that we build the di app to full that we not have any limit on it" (N11015), after Gmail and Google Docs opened black in the app (N10965).
Cause of the black page: the window trusted only its start address; Gmail's redirect to `accounts.google.com` was stopped and the page left empty.

Changed (desktop/ only): `policy.js` (`isWebUrl`, `WEB_PERMISSIONS`, `ASKED_ON_WEB`), `handlers.js` (`webOk` on the navigation guards; MIDI and camera asked on other sites; screen share `web`), `main.js` (`webOkFor`: a normal di window's tabs and the windows they open; tabs of any web page restored), `diWindow.js` (address box opens any page, words search), `tabs.js` (`searchUrlFor`), `mediaStore.js` (kind `midi`). Show window, toolbar and `--plain` keep the di-only rule. The user agent is not changed.

Validation: `npm run test:unit` in desktop/ 97 of 97 pass (5 new full-browser tests, red on the old guard). Smoke tests and the agent-screen walk run on the PR build.
