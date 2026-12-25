'use strict'
// The di window: one BaseWindow, the toolbar on top (a local page in its own
// WebContentsView) and one WebContentsView per tab under it. What the tabs are
// is decided in tabs.js; this file only wires it to Electron. Every tab's page
// has the same webPreferences as the plain window (main.js), and the policy of
// main.js (allow-list, permissions, navigation guard) applies to every
// webContents the app creates. The app may hold several of these windows (a
// tab moved to another screen); main.js keeps the list, the quit guard
// (quitGuard.js) and the remembered tabs (session.js).
//
// Modes of the toolbar (drawn in src/chrome/):
// - shown: the 64 px bar, the page under it;
// - folded (Ctrl+Shift+B): a 3 px line, the page under it;
// - full screen (F11): no bar and no line; the page fills the screen;
// - revealed: folded or full screen, the pointer at the top edge (or Ctrl+L)
//   brings the bar back OVER the page (the page does not move) until the
//   pointer leaves it;
// - a drawn list open ("N more", a tab's menu): the toolbar's view covers the
//   window, see-through outside the list, the page does not move;
// - show mode (--show): full screen, no bar, no reveal, locked.

const { createTabs, addressFromInput, searchUrlFor, keyAction, showAllows } = require('./tabs')
const { isAllowedUrl, canOpenExternal, isWebUrl } = require('./policy')
const { createCrashRetry, CRASH_DELAYS_MS } = require('./crashRetry')
const { hasUnsaved, createLeaveAsk } = require('./unsaved')
const { rowsFor, printRows } = require('./pageMenu')
const path = require('node:path')
const { stepZoom, zoomLabel } = require('./zoom')
const { QUIT_AGAIN_MS } = require('./quitGuard')
const { ESC_TAP_LEAVES_FULL_SCREEN, ESC_HOLD_MS, createEscTracker, escLeavesFullScreen, toolbarEscLeavesFullScreen } = require('./escRule')

const { layoutOf, BAR_HEIGHT, FOLDED_HEIGHT, EDGE_HEIGHT, HINT_HEIGHT, HINT_WIDTH, HINT_MARGIN } = require('./layout')
const HINT_MS = 2500
// the second layout after a size change (see relayout)
const RELAYOUT_MS = 150
const PAGE_PREFERENCES = Object.freeze({ contextIsolation: true, sandbox: true, nodeIntegration: false })
// A page's frames tell the app of a person's click (pageInput.js). The toolbar keeps its own preload.
const pagePreferences = () => ({ ...PAGE_PREFERENCES, preload: path.join(__dirname, 'pageInput.js'), nodeIntegrationInSubFrames: true })
// The world the app reads a copy's page tag in: not the page's own scripts' world.
const READ_WORLD = 1001
const READ_MODE = "(() => { const chip = document.querySelector('.tree-chip[data-mode]'); return chip ? String(chip.dataset.mode) : '' })()"

const BAR_EDITS = Object.freeze(['cut', 'copy', 'paste', 'selectAll'])
const createDiWindow = ({
    electron, target, toolbarUrl, preload, openExternalGate, showOffline, guard,
    zoomStore = null, crashDelays = CRASH_DELAYS_MS, isMac = process.platform === 'darwin',
    start = {}, holdHint = false, escTapLeaves = ESC_TAP_LEAVES_FULL_SCREEN, screensOf = () => [], displayOf = () => null,
    onMoveTab = () => {}, onChange = () => {}, onClosing = () => {}, onClosed = () => {}, onForgetMedia = () => {},
    askUnsaved = async () => true, onQuit = () => guard.quitByPerson(),
    // the right-click lines that reach outside this window (pageActions.js, main.js)
    pageActions = null, openOutside = () => {}, onOpenOnScreen = () => {}, onShowFull = () => {},
    // tabs closed lately, in any di window: { url, title, entries, index }
    closedTabs = []
}) => {
    const { BaseWindow, WebContentsView, ipcMain } = electron
    const model = createTabs({ mainOrigin: target.origin, homeUrl: target.url })
    const views = new Map()
    const unwires = new Map()
    // per tab: the question before a page that is not saved is left (unsaved.js)
    const leaves = new Map()
    const going = (id, go) => { const leave = leaves.get(id); if (leave) leave.doing(go); else go() }
    // restored tabs load when first opened (the live desk holds ~255 MB)
    const pending = new Map()
    let focusAddress = false
    // A page in HTML full screen (an output, the stage) fills the window: no toolbar.
    let fullScreenId = null
    let appFull = false
    let revealed = false
    let overlay = false
    let show = Boolean(start.show)
    let hint = null
    let hintTimer = null
    // the page's right-click list while it is drawn: { menu, id, contents, params, works, x, y }
    let pageMenu = null
    let pageMenus = 0
    // find on this page: { id, text, at, matches }, for the open tab
    let find = null
    // show mode, no di window to ask in: the quit or close question in the hint's corner
    let question = null
    let answerQuestion = null
    const esc = createEscTracker()
    // A show screen never goes dark, whatever its page asks for.
    let awake = null
    const keepAwake = (on) => {
        const { powerSaveBlocker } = electron
        if (!powerSaveBlocker) return
        if (on && awake === null) awake = powerSaveBlocker.start('prevent-display-sleep')
        if (!on && awake !== null) { powerSaveBlocker.stop(awake); awake = null }
    }
    keepAwake(show)

    const bounds = start.bounds || { width: 1440, height: 900 }
    const win = new BaseWindow({
        ...bounds,
        minWidth: 480,
        minHeight: 360,
        title: 'di.iiii',
        // the design's black: a gap between the views can never show white
        backgroundColor: '#000000',
        // Headless as drawn: never a File Edit View row, not even with Alt
        // (owner, 2026-12-05: "soooo ugly never done like this things again").
        // The menu stays for its keys, which the window takes first anyway.
        autoHideMenuBar: false,
        show: false
    })
    if (typeof win.setMenuBarVisibility === 'function') win.setMenuBarVisibility(false)
    // the content view too: under Wayland the window's own colour may not reach it
    if (typeof win.contentView.setBackgroundColor === 'function') win.contentView.setBackgroundColor('#000000')
    // the size asked for, exactly (measured on X11: a new window came 3 px taller)
    if (start.bounds && Number.isFinite(start.bounds.x)) win.setBounds(start.bounds)
    if (start.maximized) win.maximize()
    // what main.js holds of this window; filled in at the end
    const api = { win }

    const toolbar = new WebContentsView({
        webPreferences: { ...PAGE_PREFERENCES, preload }
    })
    // see-through: outside the drawn bar and lists the page shows (reveal, lists)
    toolbar.setBackgroundColor('#00000000')
    win.contentView.addChildView(toolbar)

    const activeView = () => views.get(model.activeId())
    const htmlFull = () => fullScreenId !== null && fullScreenId === model.activeId()
    const collapsed = () => show || appFull || model.isFolded()
    // The open tab's zoom: the site's, as kept (getZoomFactor lags a set by a moment: measured).
    const zoomNow = () => {
        const tab = model.get(model.activeId())
        if (zoomStore && tab) return zoomStore.get(tab.url)
        const view = activeView()
        return view && !view.webContents.isDestroyed() ? view.webContents.getZoomFactor() : 1
    }

    const send = () => {
        if (toolbar.webContents.isDestroyed()) return
        toolbar.webContents.send('di-bar-state', {
            ...model.view(),
            focusAddress,
            mode: { folded: model.isFolded(), fullScreen: appFull, revealed: revealed && collapsed(), show, hint, question },
            zoom: zoomLabel(zoomNow()),
            tabCount: model.count(),
            screens: screensOf(api),
            canReopen: closedTabs.length > 0,
            find: find ? { text: find.text, at: find.at, matches: find.matches, focus: find.focus } : null
        })
        focusAddress = false
        if (find) find.focus = false
    }

    const raiseToolbar = () => {
        const kids = win.contentView.children
        if (kids[kids.length - 1] !== toolbar) win.contentView.addChildView(toolbar)
    }

    const layout = () => {
        if (win.isDestroyed()) return
        // the content size NOW, never one kept from before (layout.js)
        const { bar, page } = layoutOf(win.getContentBounds(), {
            htmlFull: htmlFull(), appFull, show, corner: Boolean(hint || question), overlay, revealed, folded: model.isFolded()
        })
        toolbar.setVisible(bar.visible)
        toolbar.setBounds(bar.bounds)
        for (const [id, view] of views) {
            const open = id === model.activeId()
            view.setVisible(open)
            if (open) view.setBounds(page)
        }
        raiseToolbar()
    }
    // Every size, scale, screen or state change lays the views out again, and
    // once more a moment later: on Linux (X11 and Wayland) the content size a
    // window manager gives can settle after the event that announced it, and a
    // maximize, a tiling or a move to a screen of another scale may come with
    // no resize at all (owner's screen 2026-12-06, Hyprland).
    let relayoutTimer = null
    const relayout = () => {
        layout()
        clearTimeout(relayoutTimer)
        relayoutTimer = setTimeout(() => { relayoutTimer = null; layout() }, RELAYOUT_MS)
    }

    const historyOf = (contents) => ({
        canBack: contents.navigationHistory.canGoBack(),
        canForward: contents.navigationHistory.canGoForward()
    })

    const focusPage = () => {
        const view = activeView()
        if (view) view.webContents.focus()
    }

    const loadPending = (id) => {
        const view = views.get(id)
        if (!view || !pending.has(id)) return
        const url = pending.get(id)
        pending.delete(id)
        view.webContents.loadURL(url)
    }

    const setFull = (on) => {
        if (win.isDestroyed()) return
        closePageMenu()
        endFind(false)
        appFull = Boolean(on)
        revealed = false
        overlay = false
        if (win.isFullScreen() !== appFull && !htmlFull()) win.setFullScreen(appFull)
        layout()
        send()
        onChange()
    }

    const setRevealed = (on) => {
        const next = Boolean(on) && collapsed() && !show
        if (next === revealed) return
        revealed = next
        layout()
        send()
    }

    const flashHint = () => {
        hint = `${isMac ? 'Cmd' : 'Ctrl'}+Shift+F11 leaves show mode`
        clearTimeout(hintTimer)
        // a test (unpacked app only) may hold it until it lets go: its picture is no race
        if (!holdHint) hintTimer = setTimeout(dropHint, HINT_MS)
        layout()
        send()
    }
    const dropHint = () => { hint = null; layout(); send() }
    // The smallest question a show window may show: only when no di window
    // can ask (main.js), for a quit or close. Keep (or Esc) and End.
    const askInCorner = (text) => new Promise((resolve) => {
        if (answerQuestion) answerQuestion(false)
        question = String(text)
        answerQuestion = (yes) => {
            answerQuestion = null
            question = null
            layout()
            send()
            // Keep (or Esc): the show page has the keys again (review r5)
            if (yes !== true) focusPage()
            resolve(yes === true)
        }
        layout()
        send()
        if (!toolbar.webContents.isDestroyed()) toolbar.webContents.focus()
    })

    const applyZoom = (contents, url) => {
        if (!zoomStore || contents.isDestroyed()) return
        const factor = zoomStore.get(url)
        if (Math.abs(contents.getZoomFactor() - factor) > 0.001) contents.setZoomFactor(factor)
    }
    const zoomBy = (direction) => {
        const view = activeView()
        const tab = model.get(model.activeId())
        if (!view || !tab || view.webContents.isDestroyed()) return
        const next = direction === 0 ? 1 : stepZoom(zoomNow(), direction)
        view.webContents.setZoomFactor(next)
        if (zoomStore) zoomStore.set(tab.url, next)
        send()
    }

    // ---- find on this page ----
    const openFind = () => {
        const id = model.activeId()
        const view = activeView()
        if (!view || !model.allows('find')) return
        if (!find) find = { id, text: '', at: 0, matches: null, focus: true }
        find.focus = true
        if (collapsed()) { revealed = true; layout() }
        send()
        toolbar.webContents.focus()
    }
    const findText = (text) => {
        const view = find && views.get(find.id)
        if (!view || view.webContents.isDestroyed()) return
        find.text = String(text || '').slice(0, 500)
        find.at = 0
        find.matches = null
        if (find.text) view.webContents.findInPage(find.text, { findNext: true })
        else view.webContents.stopFindInPage('clearSelection')
        send()
    }
    const findStep = (step) => {
        const view = find && find.text && views.get(find.id)
        if (view && !view.webContents.isDestroyed()) view.webContents.findInPage(find.text, { forward: step !== -1, findNext: false })
    }
    // The found words stay chosen in the page, as in every browser: Ctrl+C copies them.
    const endFind = (back = true) => {
        if (!find) return
        const view = views.get(find.id)
        find = null
        if (view && !view.webContents.isDestroyed()) view.webContents.stopFindInPage('keepSelection')
        if (collapsed()) { revealed = false; layout() }
        send()
        if (back) focusPage()
    }

    // ---- a right click on the page (pageMenu.js says which lines) ----
    const drawPageMenu = (list) => { if (!toolbar.webContents.isDestroyed()) toolbar.webContents.send('di-bar-page-menu', list) }
    // A press on the drawn list takes the keys from the page, and a field that
    // ends its edit when it loses them (a name being changed) would be gone
    // before "Paste" reaches it. While the list is open over a field, the page
    // is told it still has them, as with a system menu (Emulation.setFocusEmulationEnabled).
    const holdField = (contents) => {
        const tools = contents.debugger
        if (!tools || tools.isAttached()) return () => {}
        try { tools.attach('1.3') } catch { return () => {} }
        tools.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})
        return () => { setTimeout(() => { try { if (!contents.isDestroyed() && tools.isAttached()) tools.detach() } catch { /* gone */ } }, 150) }
    }
    const openPageMenu = (contents, id, params, rows, works = [], title = '') => {
        const letGo = pageMenu ? pageMenu.letGo : params.isEditable ? holdField(contents) : () => {}
        pageMenu = { menu: ++pageMenus, id, contents, params, works, letGo }
        drawPageMenu({ menu: pageMenu.menu, x: params.atX, y: params.atY, rows, title })
    }
    const closePageMenu = () => {
        if (!pageMenu) return
        pageMenu.letGo()
        pageMenu = null
        drawPageMenu(null)
    }
    const rightClick = async (contents, id, params) => {
        if (show || htmlFull() || id !== model.activeId() || !pageActions) return
        const kinds = [params.mediaType === 'image', params.linkURL, !params.isEditable && String(params.selectionText || '').trim()].filter(Boolean)
        const works = kinds.length ? await pageActions.works(contents) : []
        if (win.isDestroyed() || contents.isDestroyed() || show || htmlFull() || id !== model.activeId()) return
        const tab = model.get(id)
        const page = views.get(id).getBounds()
        const rows = rowsFor(params, {
            isMac,
            canBack: tab.canBack,
            locked: model.isLocked(id),
            url: tab.url,
            screens: screensOf(api),
            works: works.map(({ key, title, takes }) => ({ key, title, takes }))
        })
        openPageMenu(contents, id, { ...params, atX: page.x + params.x, atY: page.y + params.y }, rows, works)
    }
    const openPrint = async (at = null) => {
        const id = model.activeId()
        const view = activeView()
        if (!view || !pageActions || !model.allows('print')) return
        const contents = view.webContents
        const printers = await pageActions.printers(contents)
        if (win.isDestroyed() || contents.isDestroyed() || id !== model.activeId()) return
        const page = view.getBounds()
        const where = at || { atX: page.x + Math.max(8, Math.round(page.width / 2) - 110), atY: page.y + 8 }
        openPageMenu(contents, id, { atX: where.atX, atY: where.atY }, printRows(printers), [], 'Print or save as PDF')
    }
    // The person picked a line. What it acts on is what the app kept, never what the toolbar says.
    const pick = (choice) => {
        if (!pageMenu || !choice || choice.menu !== pageMenu.menu) return
        const { contents, params, works, letGo, id } = pageMenu
        pageMenu = null
        letGo()
        if (contents.isDestroyed() || id !== model.activeId()) return
        const tab = model.get(id)
        const work = () => works.find((w) => w.key === choice.arg)
        const web = (url) => isAllowedUrl(url, target.allowed) || isWebUrl(url)
        // the page has the keys again before anything is done in it
        if (choice.id !== 'find') contents.focus()
        switch (choice.id) {
        case 'spell': if ((params.dictionarySuggestions || []).includes(choice.arg)) contents.replaceMisspelling(choice.arg); break
        case 'cut': contents.cut(); break
        case 'copy': contents.copy(); break
        case 'paste': contents.paste(); break
        case 'pasteWords': contents.pasteAndMatchStyle(); break
        case 'chooseAll': contents.selectAll(); break
        case 'copyPicture': pageActions.copyPicture(win, contents, params); break
        case 'savePicture': pageActions.savePicture(win, contents, params); break
        case 'openPicture': if (web(params.srcURL)) openTab(params.srcURL); break
        case 'copyPictureAddress': pageActions.copyWords(params.srcURL); break
        case 'openLink': if (web(params.linkURL)) openTab(params.linkURL); break
        case 'linkOnScreen': if (web(params.linkURL)) onOpenOnScreen(api, params.linkURL, choice.arg); break
        case 'copyLink': pageActions.copyWords(String(params.linkURL).replace(/^mailto:/i, '')); break
        case 'linkOutside': if (canOpenExternal(params.linkURL)) openOutside(params.linkURL); break
        case 'search': { const url = searchUrlFor(params.selectionText); if (url) openTab(url); break }
        case 'workPicture': if (work()) pageActions.putInWork(win, work(), 'picture', contents, params); break
        case 'workLink': if (work()) pageActions.putInWork(win, work(), 'link', contents, params); break
        case 'workWords': if (work()) pageActions.putInWork(win, work(), 'words', contents, params); break
        case 'back': run('back'); break
        case 'reload': run('reload'); break
        case 'find': openFind(); break
        case 'print': openPrint(params); break
        case 'copyAddress': pageActions.copyWords(tab.url); break
        case 'pageOutside': if (canOpenExternal(tab.url)) openOutside(tab.url); break
        case 'savePdf': pageActions.savePdf(win, contents, tab.title); break
        case 'printPaper': pageActions.printPaper(win, contents); break
        default: break
        }
    }

    // ---- a tab's own list ----
    const reloadTab = async (id) => {
        const view = views.get(id)
        if (!view || !model.allows('reload', id)) return
        if (pending.has(id)) { loadPending(id); return }
        // a page behind that is not saved comes forward, so its question is about what the person sees
        if (id !== model.activeId() && await hasUnsaved(view.webContents)) run('activate', id)
        if (views.get(id) === view && !view.webContents.isDestroyed() && model.allows('reload', id)) going(id, () => view.webContents.reload())
    }
    const closeOthers = async (id) => {
        if (!views.has(id)) return
        for (const other of model.ids()) {
            if (win.isDestroyed() || !views.has(id)) return
            if (other === id || model.isLocked(other)) continue
            // "Stay" on a page that is not saved ends it: nothing more closes
            if (await closeTab(other) === false) return
        }
        if (!win.isDestroyed() && views.has(id) && id !== model.activeId()) run('activate', id)
    }
    // The tab closed last, with its way back (its history, where it was read to).
    const reopenTab = () => {
        const last = closedTabs.pop()
        if (!last) return
        const id = openTab(last.url, { title: last.title, load: false })
        pending.delete(id)
        const contents = views.get(id).webContents
        const load = () => { if (!contents.isDestroyed()) contents.loadURL(last.url) }
        if (last.entries.length) contents.navigationHistory.restore({ entries: last.entries, index: last.index }).catch((error) => { if (error && error.code !== 'ERR_ABORTED' && !contents.getURL()) load() })
        else load()
        focusPage()
    }

    // An action from the toolbar, a key or the menu. The model says no for a
    // locked live desk, show mode for anything a stray key could do; then
    // nothing happens and nothing takes focus.
    const run = (action, arg) => {
        // the corner question's answer; a test letting go of the hint: never refused
        if (action === 'answer') { if (answerQuestion) answerQuestion(arg === true); return }
        if (action === 'releaseHint') {
            if (holdHint) { holdHint = false; clearTimeout(hintTimer); if (hint) hintTimer = setTimeout(dropHint, HINT_MS) }
            return
        }
        if (show && !showAllows(action)) {
            if (action !== 'reveal' && action !== 'overlay') flashHint()
            return
        }
        const id = model.activeId()
        const view = views.get(id)
        const contents = view && view.webContents
        switch (action) {
        case 'back': if (contents && model.allows('back') && contents.navigationHistory.canGoBack()) going(id, () => contents.navigationHistory.goBack()); break
        case 'forward': if (contents && model.allows('forward') && contents.navigationHistory.canGoForward()) going(id, () => contents.navigationHistory.goForward()); break
        case 'reload': if (contents && model.allows('reload')) going(id, () => contents.reload()); break
        case 'forceReload': if (contents && model.allows('reload')) going(id, () => contents.reloadIgnoringCache()); break
        case 'newTab': openTab(target.url); break
        case 'find': openFind(); break
        case 'findText': findText(arg); break
        case 'findStep': findStep(arg); break
        case 'findClose': endFind(); break
        case 'print': openPrint(); break
        // the bar's own fields (the address, the find words)
        case 'barEdit': if (BAR_EDITS.includes(arg)) toolbar.webContents[arg](); break
        case 'pick': pick(arg); break
        // the list closed with no pick: the page has the keys again
        case 'pageMenuClosed': if (pageMenu && arg === pageMenu.menu) { pageMenu.letGo(); pageMenu = null; focusPage() } break
        case 'reopenTab': reopenTab(); break
        case 'reloadTab': reloadTab(arg); break
        case 'twice': if (model.get(arg)) openTab(model.get(arg).url); break
        case 'closeOthers': closeOthers(arg); break
        case 'showFull': if (arg && model.get(arg.id) && Number.isFinite(arg.screen)) onShowFull(model.get(arg.id).url, arg.screen); break
        case 'closeTab': closeTab(typeof arg === 'number' ? arg : id); break
        case 'activate':
            if (typeof arg === 'number' && model.activate(arg)) { closePageMenu(); if (find && find.id !== arg) endFind(false); loadPending(arg); layout(); send(); focusPage(); onChange() }
            break
        case 'unlock': if (model.unlock(id)) send(); break
        case 'unlockDesk': if (model.unlockAll()) send(); break
        case 'toggleBar': model.setFolded(!model.isFolded()); revealed = false; layout(); send(); onChange(); break
        case 'focusAddress':
            // the live desk's address does not take focus while locked
            if (!model.allows('focusAddress')) break
            // folded or full screen: the bar comes in over the page while the address is edited
            if (collapsed()) { revealed = true; layout() }
            focusAddress = true
            send()
            toolbar.webContents.focus()
            break
        case 'focusPage': focusPage(); break
        case 'quit': onQuit(); break
        case 'navigate': navigate(arg); break
        case 'fullScreen': setFull(!appFull); break
        case 'leaveFullScreen': if (appFull) setFull(false); break
        // Esc from the toolbar when it had nothing of its own to close
        // same rule as the page: never on the live desk, in the page's own full screen or in show mode (review)
        case 'escape':
            if (toolbarEscLeavesFullScreen({ appFull, show, htmlFull: htmlFull(), live: model.isLive(), tapLeaves: escTapLeaves })) setFull(false)
            break
        case 'leaveShow':
            if (!show) break
            show = false
            keepAwake(false)
            hint = null
            clearTimeout(hintTimer)
            if (answerQuestion) answerQuestion(false)
            setFull(false)
            break
        case 'zoomIn': zoomBy(1); break
        case 'zoomOut': zoomBy(-1); break
        case 'zoomReset': zoomBy(0); break
        case 'reveal': setRevealed(arg === true); break
        case 'overlay': overlay = arg === true; layout(); break
        case 'moveToScreen':
            if (arg && typeof arg.id === 'number' && views.has(arg.id) && Number.isFinite(arg.screen)) onMoveTab(api, arg.id, arg.screen)
            break
        // a tab's drawn menu: forget the camera and microphone answers (the menu row is hidden)
        case 'forgetMedia': onForgetMedia(); break
        case 'ready': send(); break
        default: break
        }
    }

    const navigate = (text) => {
        const id = model.activeId()
        const view = views.get(id)
        // words that are not an address are a search (owner 2026-12-21: a full browser)
        const url = addressFromInput(text, target.origin) || (show ? null : searchUrlFor(text))
        if (!url || !view) return
        if (isAllowedUrl(url, target.allowed) || (!show && isWebUrl(url))) {
            if (!model.allows('navigate', id)) return
            pending.delete(id)
            going(id, () => view.webContents.loadURL(url))
            focusPage()
        } else if (canOpenExternal(url)) {
            // An address that is not di goes to the system browser, under the
            // same gate as a link: a person's key, at most 1 a second, 5 a minute.
            openExternalGate.open(url)
        }
    }

    // Esc in full screen: the rule and its one switch are in escRule.js.
    const onPageKey = (event, input) => {
        // the page's right-click list is open: the keys are the list's
        if (pageMenu) {
            event.preventDefault()
            if (input.type === 'keyDown' || input.type === 'rawKeyDown') toolbar.webContents.send('di-bar-menu-key', input.key)
            return
        }
        const heldMs = esc.feed(input)
        const action = keyAction(input, isMac)
        if (!action) return
        if (action === 'escape') {
            if (!escLeavesFullScreen({ appFull, show, htmlFull: htmlFull(), live: model.isLive(), revealed, heldMs, tapLeaves: escTapLeaves })) return
            event.preventDefault()
            esc.reset()
            setFull(false)
            return
        }
        // The key is the window's, never the page's; a refused key does nothing.
        event.preventDefault()
        run(action)
    }
    // The toolbar's own Esc closes its list or its address edit first (toolbar.js).
    const onBarKey = (event, input) => {
        const action = keyAction(input, isMac)
        if (!action || action === 'escape') return
        event.preventDefault()
        run(action)
    }

    // Everything a tab's page tells the window. Returned: the way to take it
    // all off again, when the tab moves to another window.
    const wire = (view, id) => {
        const contents = view.webContents
        const on = []
        const listen = (name, fn) => { contents.on(name, fn); on.push([name, fn]) }
        // A page that is not saved holds back a reload, a link, a new address:
        // the person is asked, and a yes goes on (unsaved.js). Only for the open
        // tab, after a click or a key of theirs, and never on a show screen or the
        // locked desk: there the page just stays, as before.
        let under = ''
        const leave = createLeaveAsk({
            ask: (again) => askUnsaved(api, 1, again),
            linkUnder: () => {
                const url = under
                // a "#" link moves inside the page; its script was going elsewhere
                const inside = url.split('#')[0] === String(contents.getURL()).split('#')[0]
                const ok = url && !inside && model.allows('navigate', id) && (isAllowedUrl(url, target.allowed) || isWebUrl(url))
                // the page itself goes there, so the guards and cookies are those of a click on a link
                const code = `location.assign(${JSON.stringify(url)})`
                return ok ? () => { if (!contents.isDestroyed()) contents.executeJavaScriptInIsolatedWorld(READ_WORLD, [{ code }], true).catch(() => {}) } : null
            }
        })
        leaves.set(id, leave)
        listen('update-target-url', (event, url) => { under = String(url || '') })
        listen('input-event', (event, input) => { if (input.type === 'mouseUp' || input.type === 'mouseDown' || input.type === 'gestureTap') leave.acted(true) })
        listen('before-input-event', (event, input) => { if (input.type === 'keyDown' && input.key === 'Enter') leave.acted(false) })
        listen('will-prevent-unload', (event) => { if (!show && id === model.activeId() && !model.isLocked(id)) leave.held(event) })
        listen('did-navigate', () => { under = ''; leave.left() })
        listen('did-navigate-in-page', (event, next, isMainFrame) => { if (isMainFrame) leave.moved() })
        const update = (next) => {
            if (String(next).startsWith('di-offline:')) return
            if (pageMenu && pageMenu.id === id) closePageMenu()
            model.navigated(id, next, historyOf(contents))
            applyZoom(contents, next)
            send()
            onChange()
        }
        listen('did-navigate', (event, next) => { if (find && find.id === id) endFind(false); update(next) })
        // `frame` does not come along in a copy of the params ({ ...params })
        listen('context-menu', (event, params) => { rightClick(contents, id, { ...params, frame: params.frame }) })
        listen('found-in-page', (event, result) => {
            if (!find || find.id !== id) return
            find.at = result.activeMatchOrdinal
            find.matches = result.matches
            send()
        })
        listen('did-navigate-in-page', (event, next, isMainFrame) => { if (isMainFrame) update(next) })
        // The offline and crash pages (di-offline:) never name the tab: it keeps
        // its last real title, and the session keeper saves that (review r5).
        listen('page-title-updated', (event, title) => {
            if (String(contents.getURL()).startsWith('di-offline:')) return
            model.titled(id, title)
            send()
            onChange()
        })
        // A copy's own page tag says whether its data is the real di's or scratch.
        const readMode = () => {
            if (contents.isDestroyed() || !model.isCopy(id)) return
            contents.executeJavaScriptInIsolatedWorld(READ_WORLD, [{ code: READ_MODE }])
                .then((mode) => { if (model.setCopyMode(id, mode)) send() }, () => {})
        }
        const crash = createCrashRetry({ delays: crashDelays })
        let crashTimer = null
        let crashedOut = false
        listen('did-finish-load', () => {
            if (String(contents.getURL()).startsWith('di-offline:')) return
            crash.loaded()
            readMode()
            // the tag is drawn by the page's script after the load
            setTimeout(readMode, 1500)
        })
        listen('did-start-navigation', (details) => {
            // A person's Try again (or a new address) after the offline page: a fresh count.
            if (crashedOut && details.isMainFrame && !String(details.url).startsWith('di-offline:')) { crashedOut = false; crash.reset() }
        })
        listen('did-fail-load', (event, code, description, failed, isMainFrame) => {
            // -3 is a load that was cancelled by a newer one.
            if (isMainFrame && code !== -3) showOffline(contents, isAllowedUrl(failed, target.allowed) || (!show && isWebUrl(failed)) ? failed : target.url, code)
        })
        listen('before-input-event', onPageKey)
        // Ctrl+wheel (and a pinch) on a page that does not use it itself
        listen('zoom-changed', (event, direction) => run(direction === 'in' ? 'zoomIn' : 'zoomOut'))
        listen('enter-html-full-screen', () => { closePageMenu(); fullScreenId = id; revealed = false; overlay = false; if (!win.isFullScreen()) win.setFullScreen(true); layout() })
        listen('leave-html-full-screen', () => {
            if (fullScreenId === id) fullScreenId = null
            // the window stays full screen when the person had it so (F11, show mode)
            if (win.isFullScreen() && !appFull && !show) win.setFullScreen(false)
            layout()
        })
        // A crashed page comes back by itself, the locked desk too (it cannot be
        // reloaded by hand), at most 3 times with backoff (crashRetry.js); then
        // the offline page with "Try again". Never a reload loop of the live desk.
        listen('render-process-gone', (event, details) => {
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
        const stop = () => clearTimeout(crashTimer)
        contents.once('destroyed', stop)
        return () => {
            stop()
            leaves.delete(id)
            if (contents.isDestroyed()) return
            contents.removeListener('destroyed', stop)
            for (const [name, fn] of on) contents.removeListener(name, fn)
        }
    }

    const addView = (view, id) => {
        views.set(id, view)
        win.contentView.addChildView(view)
        unwires.set(id, wire(view, id))
    }

    const openTab = (url, { activate = true, title = '', load = true } = {}) => {
        // the found words and the open list are about the tab before
        if (activate) { closePageMenu(); endFind(false) }
        const view = new WebContentsView({ webPreferences: pagePreferences() })
        view.setBackgroundColor('#000000')
        const id = model.open(url, { activate })
        if (title) model.titled(id, title)
        addView(view, id)
        if (!load) pending.set(id, url)
        else view.webContents.loadURL(url)
        layout()
        send()
        onChange()
        return id
    }

    // Move to screen: the tab leaves this window with its page (no reload)...
    const release = (id) => {
        const view = views.get(id)
        if (!view) return null
        if (pageMenu && pageMenu.id === id) closePageMenu()
        if (find && find.id === id) endFind(false)
        const tab = model.get(id)
        const url = pending.get(id) || null
        pending.delete(id)
        const unwire = unwires.get(id)
        if (unwire) unwire()
        unwires.delete(id)
        views.delete(id)
        if (fullScreenId === id) fullScreenId = null
        model.remove(id)
        win.contentView.removeChildView(view)
        if (model.count() === 0) {
            closeForGood()
        } else {
            layout()
            send()
            onChange()
        }
        return { view, tab, pendingUrl: url }
    }
    // ...and comes into this one, open.
    const adopt = ({ view, tab, pendingUrl = null }) => {
        closePageMenu()
        endFind(false)
        const id = model.adopt(tab)
        addView(view, id)
        if (pendingUrl) view.webContents.loadURL(pendingUrl)
        applyZoom(view.webContents, tab.url)
        layout()
        send()
        onChange()
        return id
    }

    // A tab whose page is not saved asks first; every other tab closes at once.
    const closing = new Set()
    const closeTab = async (id) => {
        const asked = views.get(id)
        if (!asked || closing.has(id) || !model.allows('closeTab', id)) return false
        closing.add(id)
        try {
            if (!pending.has(id) && await hasUnsaved(asked.webContents)) {
                if (win.isDestroyed() || views.get(id) !== asked) return false
                // the question is about a page the person sees
                if (id !== model.activeId()) run('activate', id)
                if (!await askUnsaved(api, 1)) return false
            }
        } finally {
            closing.delete(id)
        }
        // the window or the tab may be gone (moved, closed) since the question
        if (win.isDestroyed() || views.get(id) !== asked) return false
        dropTab(id)
        return true
    }
    // "Reopen closed tab": the last 25, never the app's own offline page.
    const rememberClosed = (tab, contents) => {
        if (show || !tab || !(isAllowedUrl(tab.url, target.allowed) || isWebUrl(tab.url))) return
        let entries = []
        let index = 0
        try {
            const history = contents.navigationHistory
            const at = history.getActiveIndex()
            const all = history.getAllEntries()
            const own = (entry) => isAllowedUrl(entry.url, target.allowed) || isWebUrl(entry.url)
            if (all[at] && own(all[at])) { entries = all.filter(own); index = entries.indexOf(all[at]) }
        } catch { /* its address is enough */ }
        closedTabs.push({ url: tab.url, title: tab.title, entries, index })
        if (closedTabs.length > 25) closedTabs.shift()
    }
    const dropTab = (id) => {
        const view = views.get(id)
        if (!view) return
        const was = model.get(id)
        const next = model.close(id)
        if (next === false) return
        if (pageMenu && pageMenu.id === id) closePageMenu()
        if (find && find.id === id) endFind(false)
        rememberClosed(was, view.webContents)
        const unwire = unwires.get(id)
        if (unwire) unwire()
        unwires.delete(id)
        pending.delete(id)
        views.delete(id)
        win.contentView.removeChildView(view)
        view.webContents.close()
        if (next === null) {
            // its page was asked about already, and nothing else is left in the window
            closeForGood()
            return
        }
        loadPending(next)
        layout()
        send()
        focusPage()
        onChange()
    }

    const onBar = (event, message) => {
        // Only the toolbar page, and only while it shows the app's own toolbar file, may drive the window.
        if (event.sender !== toolbar.webContents) return
        if (!event.senderFrame || !String(event.senderFrame.url).startsWith(toolbarUrl)) return
        if (!message || typeof message.action !== 'string') return
        run(message.action, message.arg)
    }
    ipcMain.on('di-bar', onBar)
    toolbar.webContents.on('before-input-event', onBarKey)
    // The toolbar never zooms: zoom keys act on the open tab (onBarKey).
    toolbar.webContents.setVisualZoomLevelLimits(1, 1).catch(() => {})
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

    // A locked live desk or a show screen keeps the window open against one
    // stray click (quitGuard.js). A window emptied by a move closes for good.
    let forGood = false
    // a quit asked about every page already (main.js); a refused quit takes it back
    let unsavedSettled = false
    const closeForGood = () => { forGood = true; if (!win.isDestroyed()) win.close() }
    const locked = () => show || model.anyLocked()
    // The tabs whose page is not saved, the open one first. A show screen is never asked about.
    const unsavedTabs = async () => {
        if (show || win.isDestroyed()) return []
        const ids = [...views.keys()].filter((id) => !pending.has(id)).sort((a, b) => (b === model.activeId()) - (a === model.activeId()))
        const held = await Promise.all(ids.map((id) => hasUnsaved(views.get(id).webContents)))
        return ids.filter((id, i) => held[i])
    }
    const showTab = (id) => { if (views.has(id) && id !== model.activeId()) run('activate', id) }
    let checking = false
    const closeAfterCheck = async () => {
        if (checking) return
        checking = true
        const tabsBefore = model.ids().join()
        const lockedBefore = locked()
        let again = false
        try {
            const ids = await unsavedTabs()
            if (ids.length) {
                showTab(ids[0])
                if (!await askUnsaved(api, ids.length)) return
            }
            // A tab came in while the question was open (it can be the locked
            // desk, moved from another window), or a page became the desk: the
            // yes was not about that, so the close starts again.
            again = model.ids().join() !== tabsBefore || (locked() && !lockedBefore)
        } finally {
            checking = false
        }
        if (!again) closeForGood()
        else if (!win.isDestroyed()) win.close()
    }
    win.on('close', (event) => {
        if (!forGood && !guard.mayClose(locked(), win, show ? 'show' : 'desk', closeAfterCheck)) {
            event.preventDefault()
            return
        }
        // A person closes the window: its pages are asked first. A quit from
        // outside (log out, shut down, a kill signal) never waits for a page.
        if (!forGood && !unsavedSettled && !show && !guard.isLeaving()) {
            event.preventDefault()
            closeAfterCheck()
            return
        }
        onClosing(api)
    })
    // Windows: the session ends (log off, restart): the desk lets go.
    win.on('query-session-end', () => guard.letGo())
    win.on('session-end', () => guard.letGo())
    win.on('resize', () => { relayout(); onChange() })
    for (const name of ['resized', 'maximize', 'unmaximize', 'restore', 'enter-full-screen', 'show']) win.on(name, () => { relayout(); onChange() })
    // a move may cross to a screen of another scale: the content size can change with it
    win.on('move', () => { relayout(); onChange() })
    win.on('moved', () => { relayout(); onChange() })
    const SCREEN_EVENTS = ['display-metrics-changed', 'display-added', 'display-removed']
    const onScreens = () => relayout()
    for (const name of SCREEN_EVENTS) electron.screen.on(name, onScreens)
    // The system or the window manager left full screen (not the page's own).
    win.on('leave-full-screen', () => {
        if (appFull && fullScreenId === null && !show) { appFull = false; revealed = false; layout(); send(); onChange() }
    })
    win.on('closed', () => {
        clearTimeout(relayoutTimer)
        pageMenu = null
        find = null
        for (const name of SCREEN_EVENTS) electron.screen.removeListener(name, onScreens)
        ipcMain.removeListener('di-bar', onBar)
        keepAwake(false)
        clearTimeout(hintTimer)
        if (answerQuestion) answerQuestion(false)
        for (const unwire of unwires.values()) unwire()
        for (const view of views.values()) if (!view.webContents.isDestroyed()) view.webContents.close()
        if (!toolbar.webContents.isDestroyed()) toolbar.webContents.close()
        views.clear()
        onClosed(api)
    })

    if (start.folded) model.setFolded(true)
    if (start.adopt) {
        adopt(start.adopt)
    } else {
        const tabs = Array.isArray(start.tabs) && start.tabs.length ? start.tabs : [{ url: target.url }]
        const active = Number.isInteger(start.active) && start.active >= 0 && start.active < tabs.length ? start.active : 0
        tabs.forEach((tab, i) => openTab(tab.url, { activate: i === active, title: tab.title || '', load: i === active }))
    }
    let shown = false
    const showNow = () => {
        if (shown || win.isDestroyed()) return
        shown = true
        layout()
        win.show()
        if (start.fullScreen || show) setFull(true)
    }
    toolbar.webContents.once('did-finish-load', showNow)
    // the window appears even when the toolbar is slow or fails
    setTimeout(showNow, 5000)

    // What session.js keeps of this window.
    const snapshot = () => {
        const normal = typeof win.getNormalBounds === 'function' && (win.isFullScreen() || win.isMaximized()) ? win.getNormalBounds() : win.getBounds()
        const display = displayOf(normal)
        const ids = model.ids()
        return {
            bounds: normal,
            display: display ? { id: display.id, label: display.label || '', bounds: display.bounds } : null,
            maximized: win.isMaximized(),
            fullScreen: appFull,
            folded: model.isFolded(),
            tabs: ids.map((id) => { const t = model.get(id); return { url: t.url, title: t.title } }),
            active: Math.max(0, ids.indexOf(model.activeId()))
        }
    }

    Object.assign(api, {
        toolbar: toolbar.webContents,
        run,
        openTab,
        release,
        adopt,
        model,
        snapshot,
        owns: (contents) => [...views.values()].some((v) => v.webContents === contents) || contents === toolbar.webContents,
        // a locked live desk tab never leaves di by a link or a redirect (review of the full browser, rule A9)
        lockedFor: (contents) => [...views.entries()].some(([id, v]) => v.webContents === contents && model.isLocked(id)),
        isShow: () => show,
        askInCorner,
        isFullScreen: () => appFull,
        anyLocked: () => locked(),
        resend: send,
        closeForGood,
        unsavedTabs,
        contentsOf: (id) => (views.has(id) ? views.get(id).webContents : null),
        showTab,
        // main.js asked about every window's pages before a quit (or the quit was refused)
        settleUnsaved: (value) => { unsavedSettled = Boolean(value) },
        focus: () => { if (win.isMinimized()) win.restore(); win.focus() }
    })
    return api
}

module.exports = { createDiWindow, BAR_HEIGHT, FOLDED_HEIGHT, EDGE_HEIGHT, HINT_HEIGHT, HINT_WIDTH, HINT_MARGIN, HINT_MS, ESC_HOLD_MS, PAGE_PREFERENCES, QUIT_AGAIN_MS }
