'use strict'

const path = require('node:path')
const fs = require('node:fs')
const electron = require('electron')
const { app, BrowserWindow, Menu, session, shell, desktopCapturer, dialog, protocol, powerMonitor } = electron
const { resolveTarget, resolveCdpPort, refuseCdp, resolvePlain } = require('./policy')
const { createPermissionHandlers, createDisplayMediaHandler, attachNavigationGuards, createExternalGate } = require('./handlers')
const { buildMenuTemplate, mediaDialogDetail } = require('./menu')
const { createMediaStore } = require('./mediaStore')
const { SCHEME: OFFLINE_SCHEME, offlineUrl, serveOffline } = require('./offlineProtocol')
const { SCHEME: APP_SCHEME, TOOLBAR_URL, serveApp } = require('./appProtocol')
const { createDiWindow } = require('./diWindow')
const { crashDelaysFrom } = require('./crashRetry')

const argv = process.argv.slice(app.isPackaged ? 1 : 2)
const target = resolveTarget(argv, process.env)
const cdp = resolveCdpPort(process.env)
// --plain (or DI_DESKTOP_PLAIN=1): the window as it was before the toolbar,
// one page and no tabs. Default: the di window with the toolbar.
const plain = resolvePlain(argv, process.env)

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
} else {
    // One profile per channel: prod, dev, local and each custom address keep
    // their own sign-ins and storage.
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

    const lock = app.requestSingleInstanceLock()
    if (!lock) {
        app.quit()
    } else {
        let mainWindow = null
        let diWindow = null
        app.on('second-instance', () => {
            if (diWindow) return diWindow.focus()
            if (!mainWindow) return
            if (mainWindow.isMinimized()) mainWindow.restore()
            mainWindow.focus()
        })

        // Every webContents gets the guard: the plain window, each tab, the toolbar.
        // In the di window a di address opened as a new window becomes a tab.
        app.on('web-contents-created', (event, contents) => {
            attachNavigationGuards(contents, { allowed: target.allowed, openExternal, openTab: plain ? null : (url) => diWindow && diWindow.openTab(url) })
        })

        const showOffline = (win, code) => {
            win.loadURL(offlineUrl(target.url, code))
        }

        // A live desk that is locked keeps the app open against one stray Ctrl+Q;
        // a second within 2 s, or "Quit" in the question, quits. A quit from
        // outside (kill signal, log out, shut down) always passes (diWindow.js).
        app.on('before-quit', (event) => {
            if (diWindow && !diWindow.beforeQuit()) event.preventDefault()
        })
        const endNow = () => {
            if (diWindow) diWindow.letGo()
            app.quit()
        }

        // The question when a quit or close meets the locked desk. A test double:
        // DI_DESKTOP_CONFIRM_ANSWER=keep|quit answers it (and DI_DESKTOP_CONFIRM_LOG
        // records it) without a dialog.
        const confirmQuit = async (win) => {
            const canned = process.env.DI_DESKTOP_CONFIRM_ANSWER
            if (canned === 'keep' || canned === 'quit') {
                if (process.env.DI_DESKTOP_CONFIRM_LOG) fs.appendFileSync(process.env.DI_DESKTOP_CONFIRM_LOG, `quit-locked ${canned}\n`)
                return canned === 'quit'
            }
            const { response } = await dialog.showMessageBox(win, {
                type: 'question',
                title: 'di.iiii',
                message: 'The live desk is locked.',
                detail: 'Quit anyway? The Light desk closes with di.iiii.',
                buttons: ['Keep it open', 'Quit'],
                cancelId: 0,
                defaultId: 0
            })
            return response === 1
        }

        const chooseSource = async (sources) => {
            const shown = sources.slice(0, 8)
            const { response } = await dialog.showMessageBox(mainWindow, {
                type: 'question',
                title: 'di.iiii',
                message: 'Share a screen or window',
                buttons: [...shown.map((source) => source.name.slice(0, 60)), 'Cancel'],
                cancelId: shown.length,
                defaultId: 0
            })
            return response < shown.length ? shown[response] : null
        }

        // Camera and microphone: asked once per address and kind, answers kept
        // in one small file in this channel's profile; the File menu forgets them.
        const mediaStore = createMediaStore({ file: path.join(app.getPath('userData'), 'media-permissions.json') })
        const askMedia = async (origin, kinds) => {
            const { response } = await dialog.showMessageBox(mainWindow, {
                type: 'question',
                title: 'di.iiii',
                message: `${origin} wants to use your ${kinds.join(' and ')}.`,
                detail: mediaDialogDetail(process.platform === 'darwin'),
                buttons: ['Allow', 'Do not allow'],
                cancelId: 1,
                defaultId: 1
            })
            return response === 0
        }

        protocol.registerSchemesAsPrivileged([
            { scheme: OFFLINE_SCHEME, privileges: { standard: true, secure: true } },
            ...(plain ? [] : [{ scheme: APP_SCHEME, privileges: { standard: true, secure: true } }])
        ])

        app.whenReady().then(() => {
            // Linux and macOS: the system is shutting down or logging out.
            powerMonitor.on('shutdown', endNow)
            protocol.handle(OFFLINE_SCHEME, (request) => {
                const { status, type, body } = serveOffline(request.url, (name) => fs.readFileSync(path.join(__dirname, name)))
                return new Response(body, { status, headers: { 'content-type': type } })
            })
            if (!plain) protocol.handle(APP_SCHEME, (request) => {
                const { status, type, body, headers } = serveApp(request.url, (name) => fs.readFileSync(path.join(__dirname, 'chrome', name)))
                return new Response(body, { status, headers: { ...headers, 'content-type': type } })
            })
            const permissions = createPermissionHandlers(target.allowed, { mediaStore, askMedia })
            const ses = session.defaultSession
            ses.setPermissionRequestHandler(permissions.request)
            ses.setPermissionCheckHandler(permissions.check)
            ses.setDisplayMediaRequestHandler(
                createDisplayMediaHandler({
                    allowed: target.allowed,
                    getSources: (options) => desktopCapturer.getSources(options),
                    choose: chooseSource
                }),
                { useSystemPicker: true }
            )

            const actions = plain ? null : (name) => diWindow && diWindow.run(name)
            Menu.setApplicationMenu(Menu.buildFromTemplate(buildMenuTemplate({ isMac: process.platform === 'darwin', onForgetMedia: () => mediaStore.clear(), actions })))

            if (!plain) {
                // The toolbar's own key or Enter is a person's input: the system
                // browser opens under the same gate as a link in a page.
                const gate = createExternalGate({ openExternal })
                diWindow = createDiWindow({
                    electron,
                    target,
                    toolbarUrl: TOOLBAR_URL,
                    preload: path.join(__dirname, 'chrome', 'preload.js'),
                    openExternalGate: gate,
                    showOffline: (contents, url, code) => contents.loadURL(offlineUrl(url, code)),
                    confirmQuit,
                    crashDelays: crashDelaysFrom(process.env),
                    onClosed: () => { diWindow = null }
                })
                mainWindow = diWindow.win
                diWindow.toolbar.on('input-event', (event, input) => gate.noteInput(input))
                diWindow.win.on('closed', () => { mainWindow = null })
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
                    nodeIntegration: false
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
