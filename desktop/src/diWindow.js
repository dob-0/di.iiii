'use strict'
// The di window: one BaseWindow, the toolbar on top (a local page in its own
// WebContentsView) and one WebContentsView per tab under it. What the tabs are
// is decided in tabs.js; this file only wires it to Electron. Every tab's page
// has the same webPreferences as the plain window (main.js), and the policy of
// main.js (allow-list, permissions, navigation guard) applies to every
// webContents the app creates.

const { createTabs, addressFromInput, keyAction } = require('./tabs')
const { isAllowedUrl, canOpenExternal } = require('./policy')

const BAR_HEIGHT = 64
const FOLDED_HEIGHT = 3
const PAGE_PREFERENCES = Object.freeze({ contextIsolation: true, sandbox: true, nodeIntegration: false })

const createDiWindow = ({ electron, target, toolbarUrl, preload, openExternalGate, showOffline, isMac = process.platform === 'darwin', onClosed = () => {} }) => {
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
        show: false
    })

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
        case 'quit': app.quit(); break
        case 'navigate': navigate(arg); break
        case 'more': showMore(arg); break
        case 'ready': send(); break
        default: break
        }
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
        contents.on('did-fail-load', (event, code, description, failed, isMainFrame) => {
            // -3 is a load that was cancelled by a newer one.
            if (isMainFrame && code !== -3) showOffline(contents, isAllowedUrl(failed, target.allowed) ? failed : target.url, code)
        })
        contents.on('before-input-event', onKey)
        contents.on('enter-html-full-screen', () => { fullScreenId = id; if (!win.isFullScreen()) win.setFullScreen(true); layout() })
        contents.on('leave-html-full-screen', () => { if (fullScreenId === id) fullScreenId = null; if (win.isFullScreen()) win.setFullScreen(false); layout() })
        // A crashed page comes back by itself, the locked desk too (it cannot be reloaded by hand).
        contents.on('render-process-gone', (event, details) => {
            if (details.reason === 'clean-exit' || contents.isDestroyed()) return
            if (fullScreenId === id) { fullScreenId = null; layout() }
            setTimeout(() => { if (!contents.isDestroyed()) contents.reload() }, 500)
        })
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

    // A locked live desk keeps the window open: the window's close button does nothing.
    win.on('close', (event) => { if (model.anyLocked()) event.preventDefault() })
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

    return { win, toolbar: toolbar.webContents, run, openTab, model, anyLocked: () => model.anyLocked(), focus: () => { if (win.isMinimized()) win.restore(); win.focus() } }
}

module.exports = { createDiWindow, BAR_HEIGHT, FOLDED_HEIGHT, PAGE_PREFERENCES }
