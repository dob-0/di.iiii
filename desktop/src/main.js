'use strict'

const path = require('node:path')
const fs = require('node:fs')
const electron = require('electron')
const { app, BrowserWindow, Menu, session, shell, desktopCapturer, dialog, protocol, powerMonitor } = electron
const { resolveTarget, resolveCdpPort, refuseCdp, resolvePlain, resolveShow, resolveFresh, isAllowedUrl, readBuild, takeoverOf, parseWebUrl, isWebUrl } = require('./policy')
// The tabs of last time: any web page a normal di window had open (it is a full browser).
const WEB_ALLOWED = Object.freeze({ size: Infinity, copies: null, has: (origin) => typeof origin === 'string' && parseWebUrl(origin)?.origin === origin })
const { createPermissionHandlers, createDisplayMediaHandler, shareRoute, attachNavigationGuards, createExternalGate, mediaRefusedFor } = require('./handlers')
const { buildMenuTemplate, mediaDialogDetail } = require('./menu')
const { createMediaStore } = require('./mediaStore')
const { SCHEME: OFFLINE_SCHEME, offlineUrl, serveOffline } = require('./offlineProtocol')
const { SCHEME: APP_SCHEME, TOOLBAR_URL, serveApp } = require('./appProtocol')
const { createDiWindow } = require('./diWindow')
const { createPageActions } = require('./pageActions')
const { crashDelaysFrom } = require('./crashRetry')
const { createQuitGuard } = require('./quitGuard')
const { hasUnsaved } = require('./unsaved')
const { createZoomStore } = require('./zoom')
const { readSession, createSessionKeeper } = require('./session')
const { describeScreens, findScreen, placeWindow, centreOn } = require('./screens')

const argv = process.argv.slice(app.isPackaged ? 1 : 2)
const target = resolveTarget(argv, process.env)
const cdp = resolveCdpPort(process.env)
// --plain (or DI_DESKTOP_PLAIN=1): the window as it was before the toolbar,
// one page and no tabs. Default: the di window with the toolbar.
const plain = resolvePlain(argv, process.env)
// --show [--screen <name or number>]: show mode (policy.js); --fresh: not the tabs of last time.
const showMode = resolveShow(argv, process.env)
const fresh = resolveFresh(argv, process.env)
// an address given on the command line (or DI_DESKTOP_URL), not the default one
const urlNamed = argv.some((a) => a === '--url' || a.startsWith('--url=')) || Boolean(process.env.DI_DESKTOP_URL)

const fail = (message) => {
    process.stderr.write(`di.iiii: ${message}\n`)
    app.exit(2)
}

// A test double for the system browser: when set, links that would leave di
// are appended to this file instead of opening a browser.
const openExternal = (url) => {
    const log = process.env.DI_DESKTOP_EXTERNAL_LOG
    if (log) {
        fs.appendFileSync(log, `${url}\n`)
        return
    }
    shell.openExternal(url)
}

const cdpRefusal = refuseCdp({ argv: process.argv, env: process.env, isPackaged: app.isPackaged, hasSwitch: (name) => app.commandLine.hasSwitch(name) })

if (cdpRefusal) {
    fail(cdpRefusal)
} else if (target.error) {
    fail(target.error)
} else if (cdp && cdp.error) {
    fail(cdp.error)
} else if (showMode.error) {
    fail(showMode.error)
} else {
    // One profile per channel: prod, dev, local and the one test app (every
    // other address) keep their own sign-ins and storage.
    const dataBase = process.env.DI_DESKTOP_DATA_DIR || app.getPath('appData')
    app.setPath('userData', path.join(dataBase, `di-desktop-${target.channel}`))

    // WebGPU: Windows and macOS need nothing. No page of the pinned Electron's
    // docs names a WebGPU switch for Linux, so these two Chromium switches are
    // a measured choice, not a documented one; DI_DESKTOP_GPU=default drops them.
    if (process.platform === 'linux' && process.env.DI_DESKTOP_GPU !== 'default') {
        app.commandLine.appendSwitch('enable-unsafe-webgpu')
        app.commandLine.appendSwitch('enable-features', 'Vulkan')
    }
    if (cdp && cdp.port) {
        app.commandLine.appendSwitch('remote-debugging-port', String(cdp.port))
        app.commandLine.appendSwitch('remote-debugging-address', '127.0.0.1')
    }

    // One app per profile. A second start hands its wish to the one that runs
    // (review r3, 2026-12-06): --show opens the show window there, whether a
    // normal window is open or not; a normal start while only a show window
    // runs opens a normal di window beside it; else the open window comes forward.
    // The wish also carries this start's build, its program (the .AppImage,
    // not its mount, which goes when this start ends) and its arguments, so a
    // newer main app or a new test app can take the running one's place
    // (takeoverOf in policy.js; owner 2026-12-18).
    const build = readBuild({ env: process.env, file: path.join(__dirname, 'build.json') })
    const startArgs = process.argv.slice(1)
    const CARRIED = (k) => k.startsWith('DI_DESKTOP_') || k === 'DISPLAY' || k === 'WAYLAND_DISPLAY'
    const startEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => CARRIED(k)))
    const lock = app.requestSingleInstanceLock({ show: Boolean(showMode.show), screen: String(showMode.screen || ''), url: target.url, fresh, named: urlNamed || Boolean(target.copy), build, exe: process.env.APPIMAGE || process.execPath, args: startArgs, env: startEnv, cwd: process.cwd() })
    if (!lock) {
        app.quit()
    } else {
        let mainWindow = null
        // The di windows: the first one, and one more for each screen a tab was
        // moved to, and the show windows.
        const diWindows = []
        // the first normal di window (a show window only when there is no other)
        const firstDi = () => diWindows.find((w) => !w.isShow()) || diWindows[0] || null
        // set once the di windows are up: the wish of a second start (see the lock)
        let openFromAnother = null
        // a takeover under way: later starts wait for the new app (app.relaunch
        // twice would start two); a newer main build armed for this one's quit
        let takingOver = false
        let armed = null
        let relaunched = false
        let shuttingDown = false
        // Start the new start's own program, arguments, folder and di settings,
        // never this process's (app.relaunch keeps this process's environment).
        const relaunchAs = (wish) => {
            if (relaunched) return
            relaunched = true
            // its program is gone (a cleaned folder): nothing to start, this app just ends
            if (!fs.existsSync(wish.exe)) { process.stderr.write(`di.iiii: the new app was not started: ${wish.exe} is gone.\n`); return }
            for (const k of Object.keys(process.env)) if (CARRIED(k)) delete process.env[k]
            for (const [k, v] of Object.entries(wish.env && typeof wish.env === 'object' ? wish.env : {})) if (CARRIED(k) && typeof v === 'string') process.env[k] = v
            if (typeof wish.cwd === 'string' && wish.cwd) { try { process.chdir(wish.cwd) } catch { /* its folder is gone: start from this one */ } }
            // An AppImage (Linux): app.relaunch starts its helper from THIS app's
            // mount, which goes away as this app ends, so a relaunch asked at the
            // quit never came up (agent-screen run 2026-12-18: 0 of 2 starts).
            // A small /bin/sh waiter, outside the mount and in its own session,
            // waits for this process to end, then starts the new .AppImage.
            if (process.platform === 'linux' && process.env.APPIMAGE) {
                const env = { ...process.env }
                for (const k of ['APPIMAGE', 'APPDIR', 'ARGV0', 'OWD']) delete env[k]
                const waiter = require('node:child_process').spawn('/bin/sh', ['-c', 'n=0; while [ -e "/proc/$1" ] && ! grep -q "^State:[[:space:]]*Z" "/proc/$1/status" 2>/dev/null; do n=$((n+1)); [ $n -gt 300 ] && exit 1; sleep 0.2; done; shift; exec "$@"', 'di-relaunch', String(process.pid), wish.exe, ...wish.args], { detached: true, stdio: ['ignore', 'inherit', 'inherit'], env, cwd: process.cwd() })
                waiter.unref()
            } else {
                app.relaunch({ execPath: wish.exe, args: wish.args })
            }
            process.stderr.write('di.iiii: the new app starts as this one ends.\n')
        }
        // armed: at the quit that passes the guard (before-quit below), and again
        // at will-quit for a quit that skips before-quit; relaunchAs runs once
        const startArmed = () => { if (armed && !shuttingDown) relaunchAs({ exe: armed.exe, args: startArgs, env: { ...Object.fromEntries(Object.entries(startEnv).filter(([k]) => k !== 'DI_DESKTOP_BUILD')), ...(armed.env && armed.env.DI_DESKTOP_BUILD ? { DI_DESKTOP_BUILD: armed.env.DI_DESKTOP_BUILD } : {}) }, cwd: process.cwd() }) }
        app.on('will-quit', startArmed)
        app.on('second-instance', (event, otherArgv, workingDirectory, wish) => {
            // --plain has no show mode: said on stderr, the plain window comes forward
            if (plain && wish && wish.show === true) process.stderr.write('di.iiii: a --show start was not opened: this di.iiii runs with --plain (one page, no show mode). Quit it, then start --show again.\n')
            const asked = wish && typeof wish === 'object' ? wish : {}
            // A new test app takes this one's place; a newer main app is armed
            // for when this one quits (takeoverOf in policy.js).
            if (takingOver) return
            const held = Boolean(lockedWindow()) || diWindows.some((w) => !w.win.isDestroyed() && w.isShow())
            const over = takeoverOf({ channel: target.channel, mine: build, wish: asked, mineOrigin: target.origin, held })
            if (over.take) {
                takingOver = true
                process.stderr.write(`di.iiii: ${over.why}: this one quits and the new one starts in its place.\n`)
                relaunchAs(asked)
                endNow()
                return
            }
            if (over.arm && (!armed || Date.parse(asked.build.time) > Date.parse(armed.build.time))) armed = asked
            if (over.arm || over.why.includes('was not')) process.stderr.write(`di.iiii: ${over.why}.\n`)
            if (openFromAnother && openFromAnother(asked)) return
            if (firstDi()) return firstDi().focus()
            if (!mainWindow) return
            if (mainWindow.isMinimized()) mainWindow.restore()
            mainWindow.focus()
        })

        // Every webContents gets the guard: the plain window, each tab, the toolbar.
        // In the di window a di address opened as a new window becomes a tab.
        // Any web page opens inside (owner 2026-12-21: "full ... not have any
        // limit"): a tab of a normal di window, and a window a page there opened
        // (a sign-in popup), inherit it. A show window, the toolbar, --plain and
        // a webContents the app does not know stay on di only.
        // A window opened from such a tab: decided at did-create-window by the
        // address it opened (a di address = a di output such as a projector or
        // perform screen: di only; any other site = a sign-in popup: the web).
        // Before that event (the popup's first hops may come first), the opener
        // decides, through contents.opener (review of the full browser).
        const webContentsOk = new WeakSet()
        const webDecided = new WeakSet()
        const openerOf = (contents) => {
            try { return contents.opener ? electron.webContents.fromFrame(contents.opener) || null : null } catch { return null }
        }
        const webOkFor = (contents, depth = 0) => {
            if (plain || !contents || depth > 8) return false
            const owner = diWindows.find((w) => w.owns(contents))
            if (owner) return contents !== owner.toolbar && !owner.isShow() && !owner.lockedFor(contents)
            if (webDecided.has(contents)) return webContentsOk.has(contents)
            const opener = openerOf(contents)
            return Boolean(opener && opener !== contents && webOkFor(opener, depth + 1))
        }
        app.on('web-contents-created', (event, contents) => {
            const openTab = (url) => {
                const owner = diWindows.find((w) => w.owns(contents)) || firstDi()
                // never another site as a tab of a show window (firstDi can be one)
                if (owner && owner.isShow() && !isAllowedUrl(url, target.allowed)) return
                if (owner) owner.openTab(url)
            }
            attachNavigationGuards(contents, { allowed: target.allowed, openExternal, openTab: plain ? null : openTab, webOk: () => webOkFor(contents) })
            contents.on('did-create-window', (child, details = {}) => {
                if (!child || !child.webContents) return
                webDecided.add(child.webContents)
                const url = details && details.url
                // by the address, not the name: sign-in libraries name their popups too
                // (MSAL, Auth0, Firebase); a di address or about:blank (an output) stays di
                if (webOkFor(contents) && isWebUrl(url) && !isAllowedUrl(url, target.allowed)) webContentsOk.add(child.webContents)
            })
        })

        const showOffline = (win, code) => {
            win.loadURL(offlineUrl(target.url, code))
        }

        // A live desk that is locked, or a show screen, keeps the app open
        // against one stray Ctrl+Q; a second within 2 s, or "Quit" in the
        // question, quits. A quit from outside (kill signal, log out, shut
        // down) always passes (quitGuard.js).
        // The question when a quit or close meets the locked desk or a show
        // screen. A test double: DI_DESKTOP_CONFIRM_ANSWER=keep|quit answers it
        // (and DI_DESKTOP_CONFIRM_LOG records it) without a dialog.
        // Questions and pickers never appear on a show (audience) screen
        // (review r4): they go to the di window used last that is not a show.
        let usedCount = 0
        const live = (w) => w && !w.win.isDestroyed()
        const questionWindow = () => diWindows.filter((w) => live(w) && !w.isShow()).sort((a, b) => b.usedAt - a.usedAt)[0] || null
        const ofContents = (contents) => (contents ? diWindows.find((w) => live(w) && w.owns(contents)) || null : null)
        // the di window of a screen-share request: the page of its frame (by the frame, else by the top frame ids)
        const ofRequest = (request) => {
            const frame = request && request.frame
            if (!frame) return null
            let contents = null
            try { contents = electron.webContents.fromFrame(frame) || null } catch { contents = null }
            if (!contents) {
                const top = frame.top || frame
                contents = electron.webContents.getAllWebContents().find((c) => { try { return c.mainFrame.processId === top.processId && c.mainFrame.routingId === top.routingId } catch { return false } }) || null
            }
            return ofContents(contents)
        }
        // A test double (an unpacked app only): DI_DESKTOP_QUESTION_LOG records
        // where each question goes; camera and share questions are then not
        // shown and answered no (not remembered).
        const questionLog = app.isPackaged ? '' : process.env.DI_DESKTOP_QUESTION_LOG || ''
        const tag = (w) => (live(w) ? `${w.isShow() ? 'show' : 'normal'}:${w.win.id}` : plain ? 'plain' : 'none')
        const noteQuestion = (line) => { if (questionLog) fs.appendFileSync(questionLog, `${line}\n`) }
        const confirmQuit = async (win, reason) => {
            const from = diWindows.find((w) => live(w) && w.win === win) || null
            const host = questionWindow()
            // only show windows are open: the smallest drawn question, in the show window's corner
            const corner = !host && from && from.isShow() ? from : null
            noteQuestion(`quit-${reason === 'show' ? 'show' : 'locked'} from=${tag(from)} on=${corner ? `corner:${corner.win.id}` : tag(host)}`)
            const canned = process.env.DI_DESKTOP_CONFIRM_ANSWER
            if (canned === 'keep' || canned === 'quit') {
                if (process.env.DI_DESKTOP_CONFIRM_LOG) fs.appendFileSync(process.env.DI_DESKTOP_CONFIRM_LOG, `quit-${reason === 'show' ? 'show' : 'locked'} ${canned}\n`)
                return canned === 'quit'
            }
            if (corner) return corner.askInCorner('End the show?')
            const { response } = await dialog.showMessageBox(host ? host.win : win, {
                type: 'question',
                title: 'di.iiii',
                message: reason === 'show' ? 'This is a show screen.' : 'The live desk is locked.',
                detail: reason === 'show' ? 'Quit anyway? The show screen closes with di.iiii.' : 'Quit anyway? The Light desk closes with di.iiii.',
                buttons: ['Keep it open', 'Quit'],
                cancelId: 0,
                defaultId: 0
            })
            return response === 1
        }
        // While a quit waits for the desk's question: the pages it asked about.
        let quitAsked = null
        const guard = createQuitGuard({
            app,
            confirmQuit: async (win, reason) => {
                const quitting = quitAsked
                if (!await confirmQuit(win, reason)) return false
                // something may have been typed in another window since
                return quitting ? askEveryPage(quitting) : true
            }
        })
        // Pages that are not saved (unsaved.js): one question, in the window
        // that holds them, never on a show screen. Answered in tests like the
        // question above; DI_DESKTOP_UNSAVED_ANSWER (keep, quit, or open = not
        // answered until it changes) is for this question only. Resolves true for "leave".
        // One at a time for each window: another try while it is open changes
        // nothing. A window that closes under its question answers "stay".
        const unsavedOpen = new Set()
        const askUnsaved = async (w, count, again = false, popup = '') => {
            if (!live(w) || w.isShow() || unsavedOpen.has(w)) return false
            unsavedOpen.add(w)
            let gone = null
            const closed = new Promise((resolve) => { gone = () => resolve(false) })
            w.win.once('closed', gone)
            try {
                return await Promise.race([closed, unsavedQuestion(w, count, again, popup)])
            } finally {
                unsavedOpen.delete(w)
                if (!w.win.isDestroyed()) w.win.removeListener('closed', gone)
            }
        }
        const unsavedQuestion = async (w, count, again, popup) => {
            noteQuestion(`unsaved from=${tag(w)} on=${tag(w)}`)
            const canned = process.env.DI_DESKTOP_UNSAVED_ANSWER || process.env.DI_DESKTOP_CONFIRM_ANSWER
            if (canned === 'keep' || canned === 'quit' || canned === 'open') {
                if (process.env.DI_DESKTOP_CONFIRM_LOG) fs.appendFileSync(process.env.DI_DESKTOP_CONFIRM_LOG, `unsaved ${count} ${canned}\n`)
                while (process.env.DI_DESKTOP_UNSAVED_ANSWER === 'open') await new Promise((resolve) => setTimeout(resolve, 50))
                return (process.env.DI_DESKTOP_UNSAVED_ANSWER || canned) === 'quit'
            }
            const { response } = await dialog.showMessageBox(w.win, {
                type: 'question',
                title: 'di.iiii',
                message: popup ? `The small window "${popup.slice(0, 60)}" has changes that are not saved.`
                    : count > 1 ? `${count} pages have changes that are not saved.` : 'This page has changes that are not saved.',
                detail: again ? 'If you leave now, those changes are lost. After "Leave without saving", press the same thing once more.' : 'If you leave now, those changes are lost.',
                buttons: ['Stay', 'Leave without saving'],
                cancelId: 0,
                defaultId: 0
            })
            return response === 1
        }
        // A person quits: every window's pages are asked first, then the locked
        // desk or show screen (the guard). A quit from outside never comes here.
        let quitRefused = false
        let quitAsking = false
        let quitSettled = false
        // Every page that is not saved, in every window, asked about once
        // (`asked`: page -> true). Looked at again after each yes: a page in
        // another window can be typed in while a question is open.
        const popupsLetGo = new WeakSet()
        const askEveryPage = async (asked) => {
            for (;;) {
                const windows = diWindows.filter(live)
                const held = await Promise.all(windows.map(async (w) => (await w.unsavedTabs()).map((id) => ({ id, contents: w.contentsOf(id) })).filter((p) => p.contents && !asked.has(p.contents))))
                const at = held.findIndex((pages) => pages.length)
                if (at !== -1) {
                    const w = windows[at]
                    if (live(w)) { w.focus(); w.showTab(held[at][0].id) }
                    if (!await askUnsaved(w, held[at].length)) return false
                    for (const { contents } of held[at]) asked.add(contents)
                    continue
                }
                // the windows a page opened (a sign-in, an output): asked in a di window, never on their own screen
                const popups = electron.BrowserWindow.getAllWindows().map((b) => b.webContents).filter((c) => !asked.has(c))
                const unsaved = await Promise.all(popups.map((c) => hasUnsaved(c)))
                const popup = popups[unsaved.indexOf(true)]
                if (!popup || popup.isDestroyed()) return true
                const host = questionWindow()
                if (!host) return true
                host.focus()
                if (!await askUnsaved(host, 1, false, popup.getTitle() || popup.getURL())) return false
                asked.add(popup)
                if (!popup.isDestroyed() && !popupsLetGo.has(popup)) {
                    popupsLetGo.add(popup)
                    popup.on('will-prevent-unload', (event) => { if (quitSettled || guard.isLeaving()) event.preventDefault() })
                }
            }
        }
        const quitByPerson = async () => {
            if (quitAsking) return
            quitAsking = true
            try {
                const asked = new Set()
                if (!await askEveryPage(asked)) return
                const settle = (value) => { quitSettled = value; for (const w of diWindows.filter(live)) w.settleUnsaved(value) }
                settle(true)
                quitRefused = false
                quitAsked = asked
                try { guard.quitByPerson() } finally { quitAsked = null }
                // the desk is locked: the app stays, so the next close asks again
                if (quitRefused) settle(false)
            } finally {
                quitAsking = false
            }
        }
        const lockedWindow = () => diWindows.find((w) => w.anyLocked()) || null
        app.on('before-quit', (event) => {
            const held = lockedWindow()
            if (!guard.beforeQuit(Boolean(held), held && held.win, held && held.isShow() ? 'show' : 'desk')) {
                event.preventDefault()
                quitRefused = true
                return
            }
            if (keeper) keeper.final()
            startArmed()
        })
        const endNow = () => {
            guard.letGo()
            app.quit()
        }
        let keeper = null

        // Screen share (review r5, lead r6): only a normal di window (or --plain) is
        // asked, always with a question, even for one screen. A show screen's
        // page, or a request whose window cannot be told, is refused with no
        // question anywhere (handlers.js shareRoute).
        const routeShare = (request) => {
            const from = plain ? null : ofRequest(request)
            const way = shareRoute({ plain, from })
            noteQuestion(`share from=${plain ? 'plain' : from ? tag(from) : 'unknown'} on=${way === 'ask' ? (plain ? 'plain' : tag(from)) : 'none'}`)
            return way
        }
        const chooseSource = async (sources, request) => {
            const shown = sources.slice(0, 8)
            const from = plain ? null : ofRequest(request)
            // the question is in the window that asked; any doubt is a no
            const parent = plain ? mainWindow : shareRoute({ plain, from }) === 'ask' ? from.win : null
            if (!parent || parent.isDestroyed() || questionLog) return null
            const { response } = await dialog.showMessageBox(parent, {
                type: 'question',
                title: 'di.iiii',
                message: 'Share a screen or window',
                buttons: [...shown.map((source) => source.name.slice(0, 60)), 'Cancel'],
                cancelId: shown.length,
                defaultId: shown.length
            })
            return response < shown.length ? shown[response] : null
        }

        // Camera and microphone: asked once per address and kind, answers kept
        // in one small file in this channel's profile; a tab's drawn menu (the
        // di window) or the File menu (--plain) forgets them.
        const mediaStore = createMediaStore({ file: path.join(app.getPath('userData'), 'media-permissions.json') })
        // A show screen's page, or a page in a window that is not a di window (a
        // pop-out such as a projector output), asks for camera or microphone:
        // refused with no question and nothing kept, even while a di window is
        // open and even if that address was allowed before (review r6: a question
        // box never covers the Light desk mid-show; an unknown window fails closed).
        const refuseMedia = (contents, why) => {
            const from = plain ? null : ofContents(contents)
            if (!mediaRefusedFor(from, { plain })) return false
            if (why === 'request') noteQuestion(`media from=${tag(from)} on=none`)
            return true
        }
        const askMedia = async (origin, kinds, contents) => {
            const from = plain ? null : ofContents(contents)
            const host = plain ? null : questionWindow()
            const parent = plain ? mainWindow : host && host.win
            noteQuestion(`media from=${tag(from)} on=${tag(host)}`)
            // no di window to ask in: a no, not remembered
            if (!parent || questionLog) return null
            const { response } = await dialog.showMessageBox(parent, {
                type: 'question',
                title: 'di.iiii',
                message: `${origin} wants to use your ${kinds.map((k) => ({ midi: 'MIDI devices', midiSysex: 'MIDI devices with system messages (they can change a device\'s settings and firmware)' }[k] || k)).join(' and ')}.`,
                detail: mediaDialogDetail(process.platform === 'darwin', { drawn: !plain }),
                buttons: ['Allow', 'Do not allow'],
                cancelId: 1,
                defaultId: 1
            })
            return response === 0
        }

        // The screens, from Electron's screen API. A test double (an unpacked
        // app only): DI_DESKTOP_TEST_SCREENS='[{"id":1,"label":"","bounds":{...}}]'
        // stands for several screens on a test display that has one.
        const testScreens = (() => {
            if (app.isPackaged || !process.env.DI_DESKTOP_TEST_SCREENS) return null
            try {
                const list = JSON.parse(process.env.DI_DESKTOP_TEST_SCREENS)
                return Array.isArray(list) && list.length ? list.map((d) => ({ scaleFactor: 1, rotation: 0, workArea: d.bounds, ...d })) : null
            } catch { return null }
        })()
        const screens = {
            all: () => testScreens || electron.screen.getAllDisplays(),
            primary: () => (testScreens ? testScreens[0] : electron.screen.getPrimaryDisplay()),
            matching: (bounds) => {
                if (!testScreens) return electron.screen.getDisplayMatching(bounds)
                const cx = bounds.x + bounds.width / 2
                const cy = bounds.y + bounds.height / 2
                return testScreens.find((d) => cx >= d.bounds.x && cx < d.bounds.x + d.bounds.width && cy >= d.bounds.y && cy < d.bounds.y + d.bounds.height) || testScreens[0]
            }
        }
        const screenOfWindow = (w) => screens.matching(w.win.getBounds())
        const screensOf = (w) => describeScreens(screens.all(), { primaryId: screens.primary().id, currentId: w && !w.win.isDestroyed() ? screenOfWindow(w).id : null })
            // a screen that shows a page full (a show window)
            .map((s) => ({ ...s, show: Boolean(showOn(s.id)) }))
        const showOn = (id) => diWindows.find((w) => !w.win.isDestroyed() && w.isShow() && screenOfWindow(w).id === id) || null

        const startDiWindows = () => {
            // The toolbar's own key or Enter is a person's input: the system
            // browser opens under the same gate as a link in a page.
            const gate = createExternalGate({ openExternal })
            const zoomStore = createZoomStore({ file: path.join(app.getPath('userData'), 'zoom.json') })
            const sessionFile = path.join(app.getPath('userData'), 'session.json')
            // Show mode neither reads nor writes the tabs of last time: the
            // keeper is on once a normal di window is open, and keeps those only.
            let normalSeen = false
            // The right-click lines (pageActions.js). DI_DESKTOP_SAVE_DIR: a test double
            // (an unpacked app only) for the system's save question.
            const closedTabs = []
            const pageActions = createPageActions({
                electron,
                saveDir: app.isPackaged ? '' : process.env.DI_DESKTOP_SAVE_DIR || '',
                note: noteQuestion,
                allTabs: () => diWindows.filter((w) => live(w) && !w.isShow()).flatMap((w) => w.model.ids().map((id) => ({
                    contents: w.contentsOf(id),
                    title: w.model.view().tabs.find((tab) => tab.id === id).title,
                    // di's own pages only: another site never gets a person's picture by looking like an editor
                    di: isAllowedUrl(w.model.get(id).url, target.allowed),
                    show: () => { if (live(w)) { w.showTab(id); w.focus() } }
                }))).filter((tab) => tab.di && tab.contents)
            })
            keeper = createSessionKeeper({ file: sessionFile, enabled: () => normalSeen, snapshot: () => diWindows.filter((w) => !w.win.isDestroyed() && !w.isShow()).map((w) => w.snapshot()) })

        // The other Esc rule (escRule.js), for the test of both settings: an
        // unpacked app only, DI_DESKTOP_TEST_ESC_TAP=1 or 0. The shipped rule is the constant.
        const escTest = app.isPackaged ? undefined : process.env.DI_DESKTOP_TEST_ESC_TAP
        const escTapLeaves = escTest === '1' ? true : escTest === '0' ? false : undefined
            const makeWindow = (start) => {
                const w = createDiWindow({
                    electron,
                    target,
                    escTapLeaves,
                    // a test's hold on the show hint (an unpacked app only), let go by the test
                    holdHint: !app.isPackaged && process.env.DI_DESKTOP_TEST_HOLD_HINT === '1',
                    toolbarUrl: TOOLBAR_URL,
                    preload: path.join(__dirname, 'chrome', 'preload.js'),
                    openExternalGate: gate,
                    showOffline: (contents, url, code) => contents.loadURL(offlineUrl(url, code)),
                    guard,
                    askUnsaved,
                    onQuit: quitByPerson,
                    zoomStore,
                    crashDelays: crashDelaysFrom(process.env),
                    start,
                    screensOf,
                    displayOf: (bounds) => screens.matching(bounds),
                    onMoveTab: moveTab,
                    pageActions,
                    closedTabs,
                    openOutside: openExternal,
                    onOpenOnScreen: openOnScreen,
                    onShowFull: showFull,
                    onChange: () => keeper.changed(),
                    onForgetMedia: () => mediaStore.clear(),
                    // the last window closing: its tabs are what comes back next
                    // time; the last normal one beside a show window: kept now
                    onClosing: (closing) => {
                        const others = diWindows.filter((x) => x !== closing && !x.win.isDestroyed())
                        if (others.length === 0) keeper.final()
                        else if (!closing.isShow() && others.every((x) => x.isShow())) keeper.save()
                    },
                    onClosed: (closed) => {
                        const i = diWindows.indexOf(closed)
                        if (i !== -1) diWindows.splice(i, 1)
                        if (!keeper.isDone()) keeper.changed()
                        mainWindow = firstDi() ? firstDi().win : null
                        if (closed.isShow()) diWindows.forEach((w) => w.resend())
                    }
                })
                diWindows.push(w)
                // the order of use: the di window a question goes to
                w.usedAt = ++usedCount
                w.win.on('focus', () => { w.usedAt = ++usedCount })
                w.toolbar.on('input-event', (event, input) => gate.noteInput(input))
                if (!mainWindow) mainWindow = w.win
                return w
            }

            // Move to screen: the tab goes, with its page as it is (no second
            // copy, no reload), to a di window on that screen: one already
            // there, else a new one.
            const moveTab = (from, id, screenId) => {
                const display = screens.all().find((d) => d.id === screenId)
                if (!display) return
                const there = diWindows.find((w) => w !== from && !w.win.isDestroyed() && !w.isShow() && screenOfWindow(w).id === display.id)
                if (!there && screenOfWindow(from).id === display.id && from.model.count() < 2) return
                const moved = from.release(id)
                if (!moved) return
                if (there) {
                    there.adopt(moved)
                    there.focus()
                    return
                }
                const size = from.win.isDestroyed() ? { width: 1440, height: 900 } : from.win.getNormalBounds()
                makeWindow({ adopt: moved, bounds: centreOn(display, size) })
            }

            // A link on another screen: a tab in the di window there, else a new window.
            const openOnScreen = (from, url, screenId) => {
                const display = screens.all().find((d) => d.id === screenId)
                if (!display) return
                const there = diWindows.find((w) => w !== from && live(w) && !w.isShow() && screenOfWindow(w).id === display.id)
                if (there) {
                    there.openTab(url)
                    there.focus()
                } else makeWindow({ bounds: centreOn(display, from.win.getNormalBounds()), tabs: [{ url }] })
            }
            // A page full on a screen: a di page in show mode (locked, the screen
            // stays awake; Ctrl+Shift+F11 leaves), any other site in a di window in
            // full screen (F11 leaves). Never over a page that is shown there now.
            const showFull = (url, screenId) => {
                const display = screens.all().find((d) => d.id === screenId)
                if (!display || showOn(display.id)) return
                if (isAllowedUrl(url, target.allowed)) makeWindow({ show: true, bounds: { ...display.bounds }, tabs: [{ url }] })
                else makeWindow({ bounds: { ...display.bounds }, fullScreen: true, tabs: [{ url }] })
                diWindows.forEach((w) => w.resend())
            }

            // An address from another start: a di address of this profile, else the home.
            const safeUrl = (url) => (typeof url === 'string' && url && isAllowedUrl(url, target.allowed) ? url : target.url)

            // Show mode: full screen on the screen asked for (or the primary,
            // said on stderr), locked, nothing of last time; one per screen.
            const showWants = new Map()
            const openShow = (spec, url) => {
                const all = screens.all()
                let display = spec ? findScreen(all, spec) : screens.primary()
                const missing = !display
                if (missing) {
                    process.stderr.write(`di.iiii: no screen "${spec}"; screens: ${describeScreens(all).map((d, i) => `${i + 1} ${d.name}${d.label && d.label !== d.name ? ` (${d.label})` : ''} ${d.size}`).join('; ')}. Show mode opens on the primary until it is there.\n`)
                    display = screens.primary()
                }
                const there = diWindows.find((w) => !w.win.isDestroyed() && w.isShow() && screenOfWindow(w).id === display.id)
                if (there) {
                    there.focus()
                    return there
                }
                const w = makeWindow({ show: true, bounds: { ...display.bounds }, tabs: [{ url: safeUrl(url) }] })
                if (missing) showWants.set(w, spec)
                return w
            }
            // the screen asked for comes on later (a projector switched on): the show goes there
            if (!testScreens) {
                electron.screen.on('display-added', () => {
                    for (const [w, spec] of showWants) {
                        if (w.win.isDestroyed() || !w.isShow()) { showWants.delete(w); continue }
                        const found = findScreen(screens.all(), spec)
                        if (!found) continue
                        showWants.delete(w)
                        w.win.setFullScreen(false)
                        w.win.setBounds(found.bounds)
                        w.win.setFullScreen(true)
                    }
                })
            }

            // A normal start: the windows of last time (unless --fresh), else one window.
            const openNormal = ({ clean, url, named }) => {
                normalSeen = true
                const home = safeUrl(url)
                const saved = clean ? { windows: [] } : readSession(sessionFile, WEB_ALLOWED)
                if (!saved.windows.length) {
                    makeWindow({ bounds: placeWindow({ bounds: { x: 0, y: 0, width: 1440, height: 900 } }, screens.all(), screens.primary()).bounds, tabs: [{ url: home }] })
                    return
                }
                for (const w of saved.windows) {
                    const placed = placeWindow(w, screens.all(), screens.primary())
                    makeWindow({ tabs: w.tabs, active: w.active, bounds: placed.bounds, fullScreen: w.fullScreen, folded: w.folded, maximized: w.maximized })
                }
                // an address given on the command line (with a path) opens too, if it is not there yet
                if (named && (new URL(home).pathname !== '/' || new URL(home).origin !== target.origin) && !saved.windows.some((w) => w.tabs.some((t) => t.url === home))) firstDi().openTab(home)
            }

            if (showMode.show) openShow(showMode.screen, target.url)
            else openNormal({ clean: fresh, url: target.url, named: urlNamed || Boolean(target.copy) })

            // Another start of the same profile (see the lock above).
            openFromAnother = (wish) => {
                if (wish.show) {
                    openShow(String(wish.screen || ''), wish.url)
                    return true
                }
                const normal = diWindows.find((w) => !w.win.isDestroyed() && !w.isShow())
                const busy = Boolean(lockedWindow()) || diWindows.some((w) => !w.win.isDestroyed() && w.isShow())
                if (normal) {
                    // an address named by the start (a dev copy, a page): its tab, once
                    const url = safeUrl(wish.url)
                    if (wish.named === true && (new URL(url).pathname !== '/' || new URL(url).origin !== target.origin)) {
                        const there = diWindows.find((w) => !w.win.isDestroyed() && !w.isShow() && w.snapshot().tabs.some((t) => t.url === url))
                        if (!there) normal.openTab(url, { activate: !busy })
                    }
                    // a locked live desk or a show: the tab waits behind, nothing is raised
                    if (!busy) normal.focus()
                    return true
                }
                openNormal({ clean: wish.fresh === true, url: wish.url, named: wish.named === true })
                return true
            }
            // a screen came or went: the lists of screens in every toolbar
            for (const name of ['display-added', 'display-removed', 'display-metrics-changed']) electron.screen.on(name, () => diWindows.forEach((w) => w.resend()))
        }

        protocol.registerSchemesAsPrivileged([
            { scheme: OFFLINE_SCHEME, privileges: { standard: true, secure: true } },
            ...(plain ? [] : [{ scheme: APP_SCHEME, privileges: { standard: true, secure: true } }])
        ])

        app.whenReady().then(() => {
            // Linux and macOS: the system is shutting down or logging out.
            powerMonitor.on('shutdown', () => { shuttingDown = true; endNow() })
            protocol.handle(OFFLINE_SCHEME, (request) => {
                const { status, type, body } = serveOffline(request.url, (name) => fs.readFileSync(path.join(__dirname, name)))
                return new Response(body, { status, headers: { 'content-type': type } })
            })
            if (!plain) protocol.handle(APP_SCHEME, (request) => {
                const { status, type, body, headers } = serveApp(request.url, (name) => fs.readFileSync(path.join(__dirname, 'chrome', name)))
                return new Response(body, { status, headers: { ...headers, 'content-type': type } })
            })
            const permissions = createPermissionHandlers(target.allowed, { mediaStore, askMedia, refuse: refuseMedia })
            const ses = session.defaultSession
            ses.setPermissionRequestHandler(permissions.request)
            ses.setPermissionCheckHandler(permissions.check)
            ses.setDisplayMediaRequestHandler(
                createDisplayMediaHandler({
                    allowed: target.allowed,
                    web: !plain,
                    getSources: (options) => desktopCapturer.getSources(options),
                    choose: chooseSource,
                    route: routeShare
                }),
                // false: on macOS 15+ the system picker skips this handler, and
                // with it the show-screen refusal and the question (review r6)
                { useSystemPicker: false }
            )

            // the menu acts on the di window that has the keys (else the first)
            const actions = plain ? null : (name) => {
                // no trap: "Unlock the live desk" unlocks it in every window
                if (name === 'unlockDesk') return diWindows.forEach((w) => w.run(name))
                const focused = diWindows.find((w) => !w.win.isDestroyed() && w.win.isFocused())
                // a pop-out has the keys: its Ctrl+W is its own (handlers.js), never a tab of a di window behind it
                const other = electron.BaseWindow.getFocusedWindow()
                if (!focused && other && !diWindows.some((w) => w.win === other)) return
                const into = focused || firstDi()
                if (into) into.run(name)
            }
            Menu.setApplicationMenu(Menu.buildFromTemplate(buildMenuTemplate({ isMac: process.platform === 'darwin', onForgetMedia: () => mediaStore.clear(), actions })))

            if (!plain) {
                startDiWindows()
                return
            }

            mainWindow = new BrowserWindow({
                width: 1440,
                height: 900,
                minWidth: 480,
                minHeight: 360,
                title: 'di.iiii',
                backgroundColor: '#000000',
                show: false,
                webPreferences: {
                    contextIsolation: true,
                    sandbox: true,
                    nodeIntegration: false,
                    // a page's frames tell the app of a person's click
                    preload: path.join(__dirname, 'pageInput.js'),
                    nodeIntegrationInSubFrames: true
                }
            })
            mainWindow.once('ready-to-show', () => mainWindow.show())
            // The window is called di.iiii whatever page it shows.
            mainWindow.on('page-title-updated', (event) => event.preventDefault())
            mainWindow.webContents.on('did-fail-load', (event, code, description, url, isMainFrame) => {
                // -3 is a load that was cancelled by a newer one.
                if (isMainFrame && code !== -3) showOffline(mainWindow, code)
            })
            mainWindow.on('closed', () => { mainWindow = null })
            mainWindow.loadURL(target.url)
        })

        app.on('window-all-closed', () => app.quit())
    }
}
