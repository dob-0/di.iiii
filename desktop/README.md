# di.iiii desktop app

di.iiii in its own window, with Web MIDI, WebGPU and screen share. It is a thin Electron shell around the web app: no page of di.iiii is copied here, the window opens the live address. It sits beside `android-twa/` (the phone wrapper) and has its own `package.json`, so the web app's install does not grow.

Engine: Electron `45.3.4` (pinned exact; the newest stable on the npm registry on 2026-11-18, published 2026-11-17). Packaging: electron-builder `26.18.0`. It builds Linux AppImage and deb, macOS dmg for arm64 and x64, and Windows nsis from one config; Electron Forge has no AppImage maker, so it would have needed a second tool.

## Run

```bash
cd desktop
npm ci
npm start                          # https://diiii.xyz
npm start -- --dev                 # https://dev.diiii.xyz
npm start -- --local               # http://diiii.localhost
npm start -- --url http://127.0.0.1:5173   # any other address (or DI_DESKTOP_URL)
npm start -- --local --plain       # the plain window of before: one page, no toolbar (or DI_DESKTOP_PLAIN=1)
```

Each kind of address keeps its own profile (`di-desktop-prod`, `-dev`, `-local`, `-test`, `-custom-<hash>` under the system's app data folder), so sign-ins never cross.

**One show app, one test app (owner 2026-12-18).** A start never opens a second app beside the one that runs:
- **show (main) app**: the local di. A dev copy, `--url http://<tree>.diiii.localhost/...`, opens there as a **tab**, not as an app of its own; while a live desk is locked or a show is up the tab opens behind and nothing is raised.
  A **newer merged build** (CI stamp `src/build.json` from `dev` or `main`) never restarts it under your hands: it is armed, and when this app quits (Ctrl+Q, closing it) the newer program starts in its place with this app's own arguments, so the same windows and tabs. A pull request's build is never armed: start it with `--test`. If the armed program is gone at the quit, nothing starts.
- **test app**: `--test` (or `DI_DESKTOP_TEST=1`), any address. A **new build or another address** takes its place at once (the running test app saves, quits, and the new start runs with its own arguments, folder and `DI_DESKTOP_*` settings); the same build at the same address is handed over. Never while a live desk is locked or a show is up in the test app.
- an app from before this change does not know the rule: quit it once by hand.
Old `di-desktop-custom-<hash>` profiles of dev copies stay on disk unused.

## The di window (toolbar and tabs)

The default window is the di window drawn and approved on 2026-11-29 (`agent-reports-2026-11-29/di-window/fable/final.src.html`): no browser bar, a 64 px toolbar in di's own tokens and fonts, and the pages under it.

- Row 1, tabs: the open tab has a 2 px cyan line; a dev copy's tab says `copy` in amber before its title; the live Light desk has a padlock and no close; `+` opens a new tab on your di's address; tabs that do not fit go into `N more` (a list of them); a long title ends in `…` and shows whole on hover. A tab shows the page's title without the trailing ` — di.iiii`.
- Row 2: back, forward, reload, the address box (the host bright, the rest dim; on a copy the copy's name is the bright part). Enter opens the address in the open tab, di or any other web page; words that are not an address search the web (Google). In a show window only di opens; the rest goes to the system browser (the same gate as a link). On a copy the right side says `dev copy · your di's data`.
- Your di and its copies are tabs of ONE window. A dev copy is `<tree>.diiii.localhost` next to a local di (`--local`), or `dev.diiii.xyz` next to a di that is not the dev tier. Only a local di trusts its copies (see below); a prod or dev window trusts its own address only, so dev.diiii.xyz never becomes a tab of a prod window.
- The live desk: `/light` on the window's own address (never on a copy) opens locked. Reload, back, forward, close tab, the address box and their keys do nothing until you click `locked` in the bar. A tab that leaves the desk and comes back is locked again.
- No trap: a quit or window close at the locked desk asks "The live desk is locked. Quit anyway?" (Keep it open / Quit); a second `Ctrl+Q` or close within 2 s quits. A log out, shut down (`powerMonitor` 'shutdown', Windows 'session-end') or SIGTERM/SIGINT/SIGHUP always quits.
- Camera and microphone: asked once per address and kind; right-click a tab, then Forget camera & mic answers, to be asked again. Questions (camera, microphone, share a screen, quit) never appear on a show screen: they are asked in the di window used last; with only show screens open, camera, microphone and share are refused (an answer given before still holds) and a quit or close asks "End the show?" in the show screen's corner, as small as the hint.
- A crashed tab is loaded again at most 3 times, 1 s, 5 s and 30 s after the crash (`src/crashRetry.js`); the next crash shows the offline page, "This page stopped", with Try again. The count starts again after 2 minutes up or a Try again. Never a reload loop: the live desk holds ~255 MB of state.
- Headless: no File/Edit/View row over the toolbar, not even with `Alt` (`setMenuBarVisibility(false)`); the menu keeps its keys. `--plain` keeps the menu row.
- Hide, full screen, zoom, show mode, restore, move to screen (round 3, 2026-12-05):
  - Hide: `Ctrl+Shift+B` folds the bar to a 3 px line; the pointer at the top edge slides the bar back OVER the page (the page does not move) and it folds again 600 ms after the pointer leaves.
  - Full screen: `F11` (`Ctrl+Cmd+F` on macOS): no bar, no line (a 2 px see-through edge); the pointer at the top edge or `Ctrl+L` slides the bar in, with a button that leaves full screen. `F11` again leaves.
  - Esc in full screen (`src/escRule.js`, one switch `ESC_TAP_LEAVES_FULL_SCREEN`, now `true` by the owner's pick 2026-12-06): a tap of Esc leaves full screen (the page does not get that Esc). Set the switch to `false` and a tap stays the page's (di pages use Esc for dialogs, lists, the Light desk); Esc then leaves only when the bar is revealed or when held 1 s. Either way never on the live desk (`/light`), never in the page's own HTML full screen, never in show mode.
  - Zoom: `Ctrl+=`/`Ctrl++`, `Ctrl+-`, `Ctrl+0` (zoom in, out, 100 %), Chromium's steps, per site, kept in `zoom.json`; the bar shows e.g. `110 %` when not 100 %.
  - Show mode: `--show` (or `DI_DESKTOP_SHOW=1`), `--screen <name or number>` (or `DI_DESKTOP_SCREEN`): full screen on that screen, no bar; keys that would close, reload, zoom or open a tab do nothing and show a small 2.5 s hint in the bottom right corner, "Ctrl+Shift+F11 leaves show mode"; quit and close ask; `Ctrl+Shift+F11` leaves. An unknown screen: the primary, said on stderr, moved there when the screen appears. Show mode works whether di is open or not: a second start with `--show` opens the show window in the di that runs (one per screen), and a plain start while only a show window runs opens a normal di window beside it.
  - Restore: tabs, the open tab, window place and size, screen, full screen and folded are kept in `session.json` (per profile) and come back at the next start; any web page (http, https); not in show mode; `--fresh` (or `DI_DESKTOP_FRESH=1`) starts clean. A screen that is gone: the primary.
  - Move to screen: right-click a tab, Move to screen, a screen (named as a person reads it: `Laptop`, the monitor's own name, else `Screen 2`, `Screen 3`; `turned` for a screen on its side): the tab (same page, no reload) moves into a di window on that screen.
  - Every list (tab menu, `N more`, Move to screen) is drawn by the toolbar, never a native menu; there is never a native menu row, not even with Alt.
- A copy started in scratch mode (its page tag, `.tree-chip[data-mode=scratch]`, read in an isolated world) says `dev copy · SCRATCH data, thrown away`.
- Keys: `Ctrl+Shift+B` (`Cmd+Shift+B` on macOS) folds the toolbar to a 3 px line (amber on a copy) and back; browsers use it for their bookmarks bar and no di page uses it. `Ctrl+T` new tab, `Ctrl+W` close tab, `Ctrl+R`/`F5` reload, `Alt+Left`/`Alt+Right` back and forward (`Cmd+[`/`Cmd+]`), `Ctrl+L` address, `Ctrl+Q` quit.
- How it is built: one `BaseWindow`; the toolbar is a local page (`src/chrome/`, served by the app's own `di-app://chrome/` scheme with a CSP that allows only itself) in a `WebContentsView`; each tab is one `WebContentsView` with the same settings as the plain window. The toolbar page talks to the app through two functions of a sandboxed preload, and the app takes actions only from that page. What a tab is (copy, live, locked) is decided in `src/tabs.js`, which has no Electron import.
- `--plain` or `DI_DESKTOP_PLAIN=1` gives exactly the window of before (one `BrowserWindow`, one page).

## What the window allows

- A full browser (owner 2026-12-21: "build the di app to full that we not have any limit on it"). In a normal di window any `http`/`https` page opens inside: a link, a redirect, the address box, a new tab (`target=_blank`) and a page's popup (a sign-in window) stay in the app. Not inside, as before: a show window, the toolbar, `--plain`, and an address with a user name or password in it; for those the di-only rule below holds. Other sites get with no question what a browser tab gets (full screen, pointer lock, copying text out); camera and microphone are asked with the same dialog as di, naming the site; MIDI on a site that is not di is asked once per site (kept with the camera answers); screen share always asks; notifications and location are refused. The app sends Electron's own user agent and never pretends to be another browser, so a site that refuses sign-in in apps (Google: `disallowed_useragent`) says so on its own page; there is no hand-off to the system browser for that yet. A named window (a projector or perform output) opened at a di address, a locked live desk and a di page framed by another site keep di's rules: the first two never leave di, the third gets only what any site gets. MIDI system messages (sysex) are asked apart from MIDI on other sites.
- The window trusts its own address and nothing else: the default window `https://diiii.xyz` (prod does not trust dev or local); `--dev` trusts `https://dev.diiii.xyz`; `--local` trusts `http://diiii.localhost` and its dev copies `http://<tree>.diiii.localhost` (one label, same port; only for a local di); `--url` trusts that one origin. A link to anything else opens in the system browser (web and mail links only; other schemes are dropped), only after a click or key press in that window (within 2 s), at most 1 per second and 5 per minute; a refused open is logged once per host. The rule is for the main frame and windows opened from it; an iframe loads as in a browser tab. The click or key counts from any frame of the window: Electron's `input-event` reports the main frame, and a frame inside the page reports its own press through `pageInput.js` (trusted events only); `input-event` gives only a type and modifiers (the `InputEvent` structure has no frame field), and `setWindowOpenHandler` details have no frame either, so input in an iframe cannot be told apart from input in the main frame; the 2 s window, the 1 per second and 5 per minute limits and the one-use input bound it.
- Web MIDI (with sysex) is granted to those origins with no question; any other site is asked (above). Screen share goes through the app's own picker. Camera and microphone are asked once per address and kind with a native dialog that names the address; the answer is kept in `media-permissions.json` in the profile, and File, Forget camera and microphone answers clears it. Full screen, pointer lock and copy-out keep working as in a browser tab.
- Screen awake (`screen-wake-lock`): di and any other site, with no question, as in a browser; a show window also keeps the screen on by itself. The list of screens (`window-management`, for picking a projector on the Projection page): di only.
- Right click (`src/pageMenu.js` says which lines, `src/pageActions.js` does the ones outside the window; drawn by the toolbar in the bar's style): a picture, a link, chosen words, a field you type in, an empty place, and a tab each have their own list. A page with a right click of its own (the graph, the map, the 3D view) keeps it; a show screen has none. The page keeps its keys while its list is open: arrows, Enter and Esc work the list, and a name being changed stays open. Reload, back, find and print are off on the locked desk.
  - Put it in my work: the picture, link or words arrive in an open editor of this di as a drop made by hand (undo and refusals are the editor's own): pictures in Nodes, Studio and Projection, links and words in Nodes. Several open: a list; none open: the line says so. Another site's page never counts as an editor.
  - The address and the find words have the list too (cut, copy, paste, choose all).
  - Find on this page (Ctrl+F) takes the address's place; Print or save as PDF is Ctrl+P. A page that uses one of these keys itself keeps it. Ctrl+Shift+T opens the tab closed last, with its way back (the last 25, until the app closes).
  - Show it full on a screen: a di page opens as a show on that screen (Ctrl+Shift+F11 ends it), another site as a full window (F11 ends it).
  - Tests: `test/page-menu.check.js`, `test/page-menu-smoke.check.js`, `test/find-tabs-smoke.check.js`; `DI_DESKTOP_SAVE_DIR` (an unpacked app only) answers the save question with a folder. Playwright's own keys pass the app's key handler, and it keeps every page focused: a change to the keys or to the field hold (`holdField` in `src/diWindow.js`) is tried with a real mouse.
- Text that is not saved (`src/unsaved.js`): a page that holds back its closing (`beforeunload`) gets a question, "This page has changes that are not saved", with Stay and Leave without saving. Asked when a tab or the window closes, at Ctrl+Q (every window, and small windows a page opened), and at a reload, back, a link or a new address. A reload or a leaving is asked about only in the open tab and after a click or Enter there; a page's own script that tries to leave just stays. When the app cannot know where a button was going, the question says to press it once more. Never on a show screen or for the locked desk's own page; a quit from outside (log out, a kill signal) never waits, and a newer copy taking over does not ask. Not covered: a small window's own close button (it stays, silently), a small window that closes with the tab that opened it, and `--plain`. Tests: `test/gaps-smoke.check.js`, `test/unsaved-smoke.check.js`; `DI_DESKTOP_UNSAVED_ANSWER=keep|quit|open` answers this question only.
- The page gets no Node: `contextIsolation` and `sandbox` on, `nodeIntegration` off, `webSecurity` untouched.
- Screen share: the system picker on macOS 15 and later, a short list otherwise (on Linux the system's own picker lists the sources).
- DevTools port: only with `DI_DESKTOP_CDP=<port>` (1024 to 65535, loopback only). Never on by default.
- WebGPU: Windows and macOS need no switch. On Linux the app adds `enable-unsafe-webgpu` and `enable-features=Vulkan`; `DI_DESKTOP_GPU=default` drops them. The pinned Electron's docs name no WebGPU switch, so on Linux this is measured on a machine, not documented.

## Sign-in

- Works today: password sign-in inside the app.
- GitHub and Google sign-in: since 2026-12-21 the hop to the provider stays inside the app (a full browser), so the session can land in the app. Google may refuse sign-in in an app (`disallowed_useragent`); the app does not hide what it is to get past that.
- Open choice (the owner decides, nothing built yet): (a) a server hand-off, sign-in in the system browser and a one-time code back to the app (RFC 8252); (b) an in-app sign-in window.

## Hardening of the shipped app

Electron fuses are set at build time from `build.electronFuses` in `package.json` (RunAsNode off, cookie encryption on, NODE_OPTIONS and `--inspect` off, ASAR integrity on, load only from the ASAR, file-protocol extra privileges off). The offline page is therefore served by the app's own `di-offline` scheme, not `file://`. `node scripts/check-fuses.js <built app>` reads them back with `@electron/fuses read` and fails on a difference; CI runs it after every build. A fused app cannot be driven by Playwright's `_electron` (no Node inspector), so the smoke test runs the unpacked Electron (with a fake camera, `--use-fake-device-for-media-stream`, so a refusal can only come from the app's policy). CI also starts the packaged Linux app under Xvfb (`node scripts/check-packaged.js dist/linux-unpacked/di-desktop`), loads a fixture page, loads the offline page (`di-offline://app/offline.html`) for a dead address, and reads them over the loopback DevTools port. A packaged macOS or Windows build refuses `DI_DESKTOP_CDP` and `--remote-debugging-port`: it prints why and exits with code 2 before a port opens (a process of the same user could read the camera and microphone grant and the cookie key through it); `DI_DESKTOP_REFUSE_CDP=1` forces that guard on, and `check-packaged.js` tests it on Linux. On Linux that port opens only when `DI_DESKTOP_CDP` is set; it is bound to 127.0.0.1 and whoever can set the app's environment already runs code as the same user. (Chromium's own `--remote-debugging-port` switch on the command line also works; the fuses do not cover it.)

## Test

```bash
cd desktop
npm run test:unit                                  # origin, permission, navigation policy
xvfb-run -a npm run test:smoke                     # real window against a local fixture page
```

The smoke test needs a display: use `xvfb-run` or `di-agent-screen exec`, never a person's own screen. On a runner without user namespaces add `DI_TEST_NO_SANDBOX=1` (adds `--no-sandbox` to the test launch only). `DI_DESKTOP_SHOTS=<dir>` writes pictures: the plain window at 1536x864 and 864x1536, the di window at the design's five sizes at their real device scale (laptop 1536x832 and half 768x832 and minimum 480x360 at 1.6667; dp3 1536x832 and turned 864x1504 at 1.25, via `--force-device-scale-factor`; names end in `@<scale>x`, pixels = size x scale) with 4 tabs, 12 tabs and the locked desk, folded, offline and crashed, plus a grab of the real X window (`screen-*.png`, ImageMagick `import`) that shows whether a menu row is there. The di window runs behind a test proxy (`--proxy-server`, `<-loopback>`) so its addresses are the real `diiii.localhost/...` with no port. The display must be at least 3000x1920. `test/modes-smoke.check.js` (round 3) covers hide, full screen, zoom, show mode, restore and move to screen; `DI_DESKTOP_TEST_SCREENS` stands in for several screens and `DI_DESKTOP_TEST_ESC_TAP=1` or `0` to force either Esc setting (an unpacked app only). At every size the test checks the toolbar's fit: 0 elements past the edge, clipped, overlapping or on two lines (a title or address may end in `…` when its whole text is on hover). Playwright's keyboard goes in through DevTools, which Electron's `before-input-event` does not see, so the test sends keys with `webContents.sendInputEvent`.

## Installers (unsigned)

`.github/workflows/desktop-app.yml` builds them. On a pull request touching `desktop/` they are workflow artifacts; on a published release (or by hand with a tag) they are attached to the release.

- **macOS**: ad-hoc signed (`identity: "-"`, hardened runtime off, per electron-builder's own option notes). Apple Silicon refuses code with no signature at all; an ad-hoc signature satisfies that, so the app starts. It is not notarized, so Gatekeeper still asks on first open (right-click, Open). Notarization needs a paid Apple Developer Program account: $99 annual membership, read on developer.apple.com/programs on 2026-11-18.
- **Windows**: unsigned, so SmartScreen shows a warning on first run ("More info", then "Run anyway"). A signing certificate removes it.
- **Linux**: AppImage and deb need no signing.

## Undo

The toolbar: `--plain` (or `DI_DESKTOP_PLAIN=1`) gives the window of before; reverting the toolbar's pull request removes it.

Delete `desktop/` and `.github/workflows/desktop-app.yml`. Nothing else in the repo refers to them except the copy-guard file list in `src/copyVocabulary.test.js`.
