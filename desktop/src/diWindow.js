'use strict'
// The di window: one BaseWindow, the toolbar on top (a local page in its own
// WebContentsView) and one WebContentsView per tab under it. What the tabs are
// is decided in tabs.js; this file only wires it to Electron. Every tab's page
// has the same webPreferences as the plain window (main.js), and the policy of
// main.js (allow-list, permissions, navigation guard) applies to every
// webContents the app creates.

const { createTabs, addressFromInput, keyAction } = require('./tabs')
const { isAllowedUrl, canOpenExternal } = require('./policy')
const { createCrashRetry, CRASH_DELAYS_MS } = require('./crashRetry')

const BAR_HEIGHT = 64
const FOLDED_HEIGHT = 3
const PAGE_PREFERENCES = Object.freeze({ contextIsolation: true, sandbox: true, nodeIntegration: false })
// A second quit or close within this time quits even with the desk locked.
const QUIT_AGAIN_MS = 2000
// The world the app reads a copy's page tag in: not the page's own scripts' world.
const READ_WORLD = 1001
const READ_MODE = "(() => { const chip = document.querySelector('.tree-chip[data-mode]'); return chip ? String(chip.dataset.mode) : '' })()"

const createDiWindow = ({ electron, target, toolbarUrl, preload, openExternalGate, showOffline, confirmQuit = null, crashDelays = CRASH_DELAYS_MS, isMac = process.platform === 'darwin', onClosed = () => {} }) => {
    const { BaseWindow, WebContentsView, Menu, ipcMain, app } = electron
    const model = createTabs({ mainOrigin: target.origin, homeUrl: target.url })
    const views = new Map()
    let focusAddress = false
    // A page in HTML full screen (an output, the stage) fills the window: no toolbar.
    let fullScreenId = null

    const win = new BaseWindow({
        width: 1440,
        height: 900,
        minWidth: 480,
        minHeight: 360,
        title: 'di.iiii',
        backgroundColor: '#000000',
        // Headless as drawn: no File Edit View row over the toolbar. The menu
        // stays for its keys and shows for a moment with Alt (Linux, Windows).
        autoHideMenuBar: true,
        show: false
    })
    if (typeof win.setMenuBarVisibility === 'function') win.setMenuBarVisibility(false)

    const toolbar = new WebContentsView({
        webPreferences: { ...PAGE_PREFERENCES, preload }
    })
    toolbar.setBackgroundColor('#000000')
    win.contentView.addChildView(toolbar)

    const send = () => {
        if (toolbar.webContents.isDestroyed()) return
        toolbar.webContents.send('di-bar-state', { ...model.view(), focusAddress })
        focusAddress = false
    }

    const layout = () => {
        const { width, height } = win.getContentBounds()
        const full = fullScreenId !== null && fullScreenId === model.activeId()
        const top = full ? 0 : model.isFolded() ? FOLDED_HEIGHT : BAR_HEIGHT
        toolbar.setVisible(!full)
        toolbar.setBounds({ x: 0, y: 0, width, height: Math.max(top, 1) })
        for (const [id, view] of views) {
            const open = id === model.activeId()
            view.setVisible(open)
            if (open) view.setBounds({ x: 0, y: top, width, height: Math.max(0, height - top) })
        }
    }

    const historyOf = (contents) => ({
        canBack: contents.navigationHistory.canGoBack(),
        canForward: contents.navigationHistory.canGoForward()
    })

    const focusPage = () => {
        const view = views.get(model.activeId())
        if (view) view.webContents.focus()
    }

    // An action from the toolbar, a key or the menu. The model says no for a
    // locked live desk; then nothing happens and nothing takes focus.
    const run = (action, arg) => {
        const id = model.activeId()
        const view = views.get(id)
        const contents = view && view.webContents
        switch (action) {
        case 'back': if (contents && model.allows('back') && contents.navigationHistory.canGoBack()) contents.navigationHistory.goBack(); break
        case 'forward': if (contents && model.allows('forward') && contents.navigationHistory.canGoForward()) contents.navigationHistory.goForward(); break
        case 'reload': if (contents && model.allows('reload')) contents.reload(); break
        case 'forceReload': if (contents && model.allows('reload')) contents.reloadIgnoringCache(); break
        case 'newTab': openTab(target.url); break
        case 'closeTab': closeTab(typeof arg === 'number' ? arg : id); break
        case 'activate': if (typeof arg === 'number' && model.activate(arg)) { layout(); send(); focusPage() } break
        case 'unlock': if (model.unlock(id)) send(); break
        case 'unlockDesk': if (model.unlockAll()) send(); break
        case 'toggleBar': model.setFolded(!model.isFolded()); layout(); send(); break
        case 'focusAddress':
            // the live desk's address does not take focus while locked
            if (!model.allows('focusAddress')) break
            if (model.isFolded()) { model.setFolded(false); layout() }
            focusAddress = true
            send()
            toolbar.webContents.focus()
            break
        case 'focusPage': focusPage(); break
        case 'quit': quitByPerson(); break
        case 'navigate': navigate(arg); break
        case 'more': showMore(arg); break
        case 'ready': send(); break
        default: break
        }
    }

    // The locked live desk keeps the window open against one stray Ctrl+Q or
    // click, never against the person or the system: the question's "Quit", a
    // second try within 2 s, the menu's "Unlock the live desk", the "locked"
    // button, or the system ending the session (letGo) all let it go.
    let leaving = false
    let refusedAt = -Infinity
    let asking = false
    const mayQuit = () => {
        if (leaving || !model.anyLocked()) return true
        const now = Date.now()
        if (now - refusedAt <= QUIT_AGAIN_MS) { leaving = true; return true }
        refusedAt = now
        if (confirmQuit && !asking) {
            asking = true
            Promise.resolve(confirmQuit(win)).then((yes) => {
                asking = false
                if (yes) { leaving = true; app.quit() }
            }, () => { asking = false })
        }
        return false
    }
    const letGo = () => { leaving = true }
    // A quit the app asked for itself (Ctrl+Q, File > Quit) goes through mayQuit.
    // Any other quit comes from outside the window: a kill signal (Electron turns
    // SIGTERM, SIGINT and SIGHUP into a quit; process.on never sees them), a log
    // out, the dock, the system. That one always passes.
    let ownQuit = false
    const quitByPerson = () => {
        ownQuit = true
        try { app.quit() } finally { ownQuit = false }
    }
    const beforeQuit = () => {
        if (!ownQuit) { leaving = true; return true }
        return mayQuit()
    }

    const navigate = (text) => {
        const id = model.activeId()
        const view = views.get(id)
        const url = addressFromInput(text, target.origin)
        if (!url || !view) return
        if (isAllowedUrl(url, target.allowed)) {
            if (!model.allows('navigate', id)) return
            view.webContents.loadURL(url)
            focusPage()
        } else if (canOpenExternal(url)) {
            // An address that is not di goes to the system browser, under the
            // same gate as a link: a person's key, at most 1 a second, 5 a minute.
            openExternalGate.open(url)
        }
    }

    const showMore = (arg) => {
        const ids = arg && Array.isArray(arg.ids) ? arg.ids.filter((id) => typeof id === 'number') : []
        if (!ids.length) return
        const tabs = model.view().tabs
        const template = ids.map((id) => tabs.find((tab) => tab.id === id)).filter(Boolean).map((tab) => ({
            label: `${tab.copy ? 'copy  ' : ''}${tab.title}`.slice(0, 80),
            click: () => run('activate', tab.id)
        }))
        Menu.buildFromTemplate(template).popup({ window: win, x: Number(arg.x) || 0, y: Number(arg.y) || 0 })
    }

    const onKey = (event, input) => {
        const action = keyAction(input, isMac)
        if (!action) return
        // The key is the window's, never the page's; a refused key does nothing.
        event.preventDefault()
        run(action)
    }

    const openTab = (url) => {
        const view = new WebContentsView({ webPreferences: { ...PAGE_PREFERENCES } })
        view.setBackgroundColor('#000000')
        const id = model.open(url)
        views.set(id, view)
        win.contentView.addChildView(view)
        const contents = view.webContents
        const update = (next) => {
            if (String(next).startsWith('di-offline:')) return
            model.navigated(id, next, historyOf(contents))
            send()
        }
        contents.on('did-navigate', (event, next) => update(next))
        contents.on('did-navigate-in-page', (event, next, isMainFrame) => { if (isMainFrame) update(next) })
        contents.on('page-title-updated', (event, title) => { model.titled(id, title); send() })
        // A copy's own page tag says whether its data is the real di's or scratch.
        const readMode = () => {
            if (contents.isDestroyed() || !model.isCopy(id)) return
            contents.executeJavaScriptInIsolatedWorld(READ_WORLD, [{ code: READ_MODE }])
                .then((mode) => { if (model.setCopyMode(id, mode)) send() }, () => {})
        }
        const crash = createCrashRetry({ delays: crashDelays })
        let crashTimer = null
        let crashedOut = false
        contents.on('did-finish-load', () => {
            if (String(contents.getURL()).startsWith('di-offline:')) return
            crash.loaded()
            readMode()
            // the tag is drawn by the page's script after the load
            setTimeout(readMode, 1500)
        })
        contents.on('did-start-navigation', (details) => {
            // A person's Try again (or a new address) after the offline page: a fresh count.
            if (crashedOut && details.isMainFrame && !String(details.url).startsWith('di-offline:')) { crashedOut = false; crash.reset() }
        })
        contents.on('did-fail-load', (event, code, description, failed, isMainFrame) => {
            // -3 is a load that was cancelled by a newer one.
            if (isMainFrame && code !== -3) showOffline(contents, isAllowedUrl(failed, target.allowed) ? failed : target.url, code)
        })
        contents.on('before-input-event', onKey)
        contents.on('enter-html-full-screen', () => { fullScreenId = id; if (!win.isFullScreen()) win.setFullScreen(true); layout() })
        contents.on('leave-html-full-screen', () => { if (fullScreenId === id) fullScreenId = null; if (win.isFullScreen()) win.setFullScreen(false); layout() })
        // A crashed page comes back by itself, the locked desk too (it cannot be
        // reloaded by hand), at most 3 times with backoff (crashRetry.js); then
        // the offline page with "Try again". Never a reload loop of the live desk.
        contents.on('render-process-gone', (event, details) => {
            if (details.reason === 'clean-exit' || contents.isDestroyed()) return
            if (fullScreenId === id) { fullScreenId = null; layout() }
            clearTimeout(crashTimer)
            const next = crash.crashed()
            if (next.offline) {
                crashedOut = true
                const tab = model.get(id)
                showOffline(contents, tab ? tab.url : target.url, 'crashed')
                return
            }
            crashTimer = setTimeout(() => { if (!contents.isDestroyed()) contents.reload() }, next.reload)
        })
        contents.once('destroyed', () => clearTimeout(crashTimer))
        contents.loadURL(url)
        layout()
        send()
        return id
    }

    const closeTab = (id) => {
        const view = views.get(id)
        if (!view) return
        const next = model.close(id)
        if (next === false) return
        views.delete(id)
        win.contentView.removeChildView(view)
        view.webContents.close()
        if (next === null) {
            win.close()
            return
        }
        layout()
        send()
        focusPage()
    }

    const onBar = (event, message) => {
        // Only the toolbar page, and only while it shows the app's own toolbar file, may drive the window.
        if (event.sender !== toolbar.webContents) return
        if (!event.senderFrame || !String(event.senderFrame.url).startsWith(toolbarUrl)) return
        if (!message || typeof message.action !== 'string') return
        run(message.action, message.arg)
    }
    ipcMain.on('di-bar', onBar)
    toolbar.webContents.on('before-input-event', onKey)
    // The toolbar never leaves its own page and opens nothing.
    toolbar.webContents.on('will-navigate', (event) => event.preventDefault())
    toolbar.webContents.on('will-redirect', (event) => event.preventDefault())
    toolbar.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    // A crashed or failed toolbar is loaded again: it holds the only "locked" button.
    let toolbarRetries = 0
    const reloadToolbar = () => { if (toolbarRetries++ < 20 && !toolbar.webContents.isDestroyed()) setTimeout(() => toolbar.webContents.loadURL(toolbarUrl), 300) }
    toolbar.webContents.on('render-process-gone', (event, details) => { if (details.reason !== 'clean-exit') reloadToolbar() })
    toolbar.webContents.on('did-fail-load', (event, code, description, failed, isMainFrame) => { if (isMainFrame && code !== -3) reloadToolbar() })
    toolbar.webContents.on('did-finish-load', () => { toolbarRetries = 0; send() })
    toolbar.webContents.loadURL(toolbarUrl)

    // A locked live desk keeps the window open against one stray click (mayQuit).
    win.on('close', (event) => { if (!mayQuit()) event.preventDefault() })
    // Windows: the session ends (log off, restart): the desk lets go.
    win.on('query-session-end', letGo)
    win.on('session-end', letGo)
    win.on('resize', layout)
    win.on('closed', () => {
        ipcMain.removeListener('di-bar', onBar)
        for (const view of views.values()) if (!view.webContents.isDestroyed()) view.webContents.close()
        if (!toolbar.webContents.isDestroyed()) toolbar.webContents.close()
        views.clear()
        onClosed()
    })

    openTab(target.url)
    const show = () => { if (!win.isDestroyed() && !win.isVisible()) { layout(); win.show() } }
    toolbar.webContents.once('did-finish-load', show)
    // the window appears even when the toolbar is slow or fails
    setTimeout(show, 5000)

    return { win, toolbar: toolbar.webContents, run, openTab, model, beforeQuit, letGo, anyLocked: () => model.anyLocked(), focus: () => { if (win.isMinimized()) win.restore(); win.focus() } }
}

module.exports = { createDiWindow, BAR_HEIGHT, FOLDED_HEIGHT, PAGE_PREFERENCES, QUIT_AGAIN_MS }
