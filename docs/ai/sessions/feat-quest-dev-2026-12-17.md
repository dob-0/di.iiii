## 2026-12-17 — dev:quest: the dev server inside a Meta Quest over adb

- New `npm run dev:quest` (`scripts/dev-quest.mjs`): `adb reverse` makes the headset's own `localhost:<port>` reach this computer's dev server, so WebXR is on (localhost is a secure context) with no certificate and no shared wifi; vite live reload rides the same port. `--port`, `--path`, `--serial`, `--stop`.
- Finds adb on PATH, `ANDROID_HOME`/`ANDROID_SDK_ROOT`, or the Windows/macOS/Linux SDK folders; picks the Quest over phones and emulators; says plainly when the headset is missing or waiting for "Always allow".
- `npm run dev:xr` (HTTPS on the LAN, one "not private" tap per session) stays; dev:quest is the cable route.
- Seen on a Quest 2 by USB on aylmo (dev copy on port 5327): algovrithm opened, secure context true, `immersive-vr` supported, vite client loaded. Tests: `scripts/dev-quest.test.js` (6).
- Known limit: the headset's adb-over-wifi (`adb tcpip`) closes at each headset restart; a host on another network cannot reach it.
