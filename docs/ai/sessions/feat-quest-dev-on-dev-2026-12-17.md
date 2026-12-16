## 2026-12-17 — dev:quest: the dev server inside a Meta Quest over adb

- New `npm run dev:quest` (`scripts/dev-quest.mjs`): `adb reverse` makes the headset's own `localhost:<port>` reach this computer's dev server, so WebXR is on (localhost is a secure context) with no certificate and no shared wifi; vite live reload rides the same port. `--port`, `--path`, `--serial`, `--stop`.
- Finds adb on PATH, `ANDROID_HOME`/`ANDROID_SDK_ROOT`, or the Windows/macOS/Linux SDK folders; picks the Quest over phones and emulators; says plainly when the headset is missing or waiting for "Always allow".
- `npm run dev:xr` (HTTPS on the LAN, one "not private" tap per session) stays; dev:quest is the cable route.
- Seen on a Quest 2 by USB (dev copy on its di-dev port): algovrithm opened, secure context true, `immersive-vr` supported, vite client loaded.

### Ready the moment it is picked up (second round, same day)
- Open check + fallback: after `am start` it reads the headset browser's devtools (`adb forward tcp:0 localabstract:chrome_devtools_remote`, `/json/list`) for a NEW tab with the address; when a system dialog in front swallowed the start, it opens the page with `Target.createTarget` instead (`DEV_QUEST_OPEN=devtools` forces that path).
- `--start`: starts the dev server when nothing answers — `di-dev up <tree>` where di-dev is installed (and this folder's tree port is the default port), else `node scripts/dev-stack.mjs` in front.
- `--connect host[:port]`: `adb connect` first, then uses that serial (the headset over wifi).
- Keeps the display awake while developing (`com.oculus.vrpowermanager.prox_close`); `--stop` hands it back (`automation_disable`).
- By cable it re-opens the wifi door (`adb tcpip 5555`) when a headset restart closed it (`service.adb.tcp.port` empty), before any link, since it restarts adbd.
- Seen on the Quest 2 over wifi: `--start` brought the dev server up and the page opened by the browser start; the devtools-only path opened it as a new tab; both read secure true, immersive-vr true, vite client loaded; virtual proximity CLOSE while on, DISABLED after `--stop`. The cable re-open path is unit-tested only.
- Tests: `scripts/dev-quest.test.js` (11). Review fixes: a di-dev tree never falls back to 5173; `--start` without di-dev refuses another port; a failure or Ctrl-C undoes the dev stack, link and awake display; `--connect` waits for the device state.
