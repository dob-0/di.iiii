'use strict'
// Handlers that wire the policy into Electron. Electron objects come in as
// arguments, so the tests can pass fakes.

const { isAllowedUrl, isPermissionGranted, canOpenExternal, originOf, isWebUrl, ASKED_ON_WEB } = require('./policy')
const { keyAction } = require('./tabs')

// 'media' is camera and microphone (screen share has its own handler below).
// It is asked once per origin and per kind with a native dialog that names the
// origin; the answer is kept in `mediaStore`. The check handler answers only
// from a stored yes. Without a store or a dialog, media is refused.
const MEDIA_KIND = Object.freeze({ video: 'camera', audio: 'microphone' })
const mediaKinds = (types) => {
    const kinds = (types || []).map((type) => MEDIA_KIND[type])
    return kinds.length && kinds.every(Boolean) ? [...new Set(kinds)] : null
}

// `refuse(webContents, why)`: true = a show screen's page (or a page whose
// window cannot be told) asked: camera and microphone are refused with no
// question and no stored answer, even for an address already allowed
// (lead's decision r6: a live show is never stopped by a question box).
// `why` is 'request' or 'check'. A refuse that throws refuses.
const refused = (refuse, webContents, why) => {
    try { return Boolean(refuse(webContents, why)) } catch { return true }
}

// No origin is di: a di page framed by another site gets what any site gets.
const NONE = Object.freeze({ size: 0, copies: null, has: () => false })

const createPermissionHandlers = (allowed, { mediaStore = null, askMedia = null, refuse = () => false } = {}) => {
    // One line per origin: a request waits for the one before it, then asks only
    // for the kinds still unanswered, in ONE dialog that names all of them. So
    // camera + microphone is one dialog, and two calls at once are one dialog.
    const queues = new Map()
    const answer = (origin, kinds, contents) => {
        const run = (queues.get(origin) || Promise.resolve()).then(async () => {
            const todo = kinds.filter((kind) => mediaStore.get(origin, kind) === undefined)
            if (todo.length) {
                // A dialog that throws, or a null (no question could be shown), is a no and is not remembered.
                const yes = await Promise.resolve().then(() => askMedia(origin, todo, contents)).then((v) => (v === null ? null : Boolean(v)), () => null)
                if (yes !== null) for (const kind of todo) mediaStore.set(origin, kind, yes)
            }
            return kinds.every((kind) => mediaStore.get(origin, kind) === true)
        }).catch(() => false)
        queues.set(origin, run)
        run.then(() => { if (queues.get(origin) === run) queues.delete(origin) })
        return run
    }
    return {
        request: (webContents, permission, callback, details) => {
            const requesting = (details && details.requestingUrl) || webContents.getURL()
            const origin = originOf(requesting)
            // di's own powers only when the top page is di too: a di page framed
            // by another site is that site's (review of the full browser)
            const top = webContents && typeof webContents.getURL === 'function' ? webContents.getURL() : ''
            const di = Boolean(origin) && allowed.has(origin) && (!top || isAllowedUrl(top, allowed))
            // another site's frame inside a page (di's or any) asks nothing: refused, as
            // Chromium's own default for camera and MIDI in a frame of another origin
            const framed = Boolean(top) && originOf(top) !== origin
            // MIDI on a site that is not di: one question, like the camera (owner 2026-12-21, no limit)
            const webKind = ASKED_ON_WEB[permission]
            if (webKind && origin && !di) {
                if (framed || refused(refuse, webContents, 'request') || !mediaStore || !askMedia) return callback(false)
                return answer(origin, [webKind], webContents).then(callback, () => callback(false))
            }
            if (permission !== 'media') return callback(di ? isPermissionGranted(permission, requesting, allowed) : isPermissionGranted(permission, requesting, NONE))
            const kinds = mediaKinds(details && details.mediaTypes)
            if (refused(refuse, webContents, 'request')) return callback(false)
            // camera and microphone: di and any other web site ask the same question, naming the site
            if (!mediaStore || !askMedia || !kinds || !origin || (!di && framed)) return callback(false)
            // Whatever goes wrong, the request gets an answer.
            return answer(origin, kinds, webContents).then(callback, () => callback(false))
        },
        check: (webContents, permission, requestingOrigin, details) => {
            const webKind = ASKED_ON_WEB[permission]
            const asking = originOf(requestingOrigin)
            const embedding = details && details.embeddingOrigin ? originOf(details.embeddingOrigin) : null
            const di = Boolean(asking) && allowed.has(asking) && (!embedding || allowed.has(embedding))
            if (webKind && asking && !di) {
                if (!mediaStore || (embedding && embedding !== asking) || refused(refuse, webContents, 'check')) return false
                return mediaStore.get(asking, webKind) === true
            }
            if (permission !== 'media') return isPermissionGranted(permission, requestingOrigin, di ? allowed : NONE)
            const origin = originOf((details && details.securityOrigin) || requestingOrigin)
            if (!mediaStore || !origin) return false
            // a frame inside a page of another site: no stored yes is shown to it
            if (embedding && embedding !== origin) return false
            if (refused(refuse, webContents, 'check')) return false
            const type = details && details.mediaType
            const kinds = type === 'video' || type === 'audio' ? [MEDIA_KIND[type]] : ['camera', 'microphone']
            return kinds.every((kind) => mediaStore.get(origin, kind) === true)
        }
    }
}

// Screen share. `getSources` is desktopCapturer.getSources; `choose` asks the
// person (null = cancelled). It ALWAYS asks, even for one source: a screen is
// never shared without a question (review r5).
// `route(request)`: 'ask' = a normal window asked; anything else ('refuse':
// a show screen asked, or the window that asked cannot be told) is refused
// with no question. A route that throws refuses.
// Any web site may ask (owner 2026-12-21, no limit); `allowed` is kept for the
// --plain window, which stays on di only.
const createDisplayMediaHandler = ({ allowed, web = false, getSources, choose, route = () => 'ask' }) => async (request, callback) => {
    if (!isAllowedUrl(request.securityOrigin, allowed) && !(web && isWebUrl(request.securityOrigin))) return callback(null)
    let way
    try { way = route(request) } catch { way = 'refuse' }
    if (way !== 'ask') return callback(null)
    try {
        const sources = await getSources({ types: ['screen', 'window'] })
        if (!sources.length) return callback(null)
        const picked = await choose(sources, request)
        return callback(picked ? { video: picked } : null)
    } catch {
        // For example the person closed the PipeWire picker on Linux.
        return callback(null)
    }
}

// Where a screen-share request goes, from the di window that asked (`from`:
// null when it cannot be told). Fails closed: only a known normal window (or
// the --plain window) is asked; a show screen or an unknown window is refused.
const shareRoute = ({ plain = false, from = null } = {}) => {
    if (plain) return 'ask'
    if (!from || typeof from.isShow !== 'function') return 'refuse'
    try { return from.isShow() ? 'refuse' : 'ask' } catch { return 'refuse' }
}

// The system browser opens only for a person, not for a script: an open needs
// an input event in this webContents within INPUT_WINDOW_MS (the input is used
// up by the open), and at most 1 per second and 5 per minute. A refused open
// is logged once per host.
const INPUT_WINDOW_MS = 2000
const GESTURE_INPUTS = new Set(['mouseDown', 'mouseUp', 'rawKeyDown', 'keyDown', 'char', 'touchStart', 'touchEnd'])

// The input counts from any frame of the window: the window-open details name
// no frame, so frames cannot be told apart. The main frame's input comes as
// Electron's `input-event`; a frame in a process of its own (every code page)
// is not in it and sends `di-page-input` (pageInput.js).
const createExternalGate = ({ openExternal, now = Date.now, log = (line) => process.stderr.write(`${line}\n`) }) => {
    let lastInput = -Infinity
    const opened = []
    const logged = new Set()
    const refuse = (url, why) => {
        let host = 'invalid'
        try { host = new URL(String(url)).host || new URL(String(url)).protocol } catch { /* keep "invalid" */ }
        if (logged.has(host)) return
        if (logged.size < 50) logged.add(host)
        log(`di.iiii: refused to open ${host} in the system browser (${why})`)
    }
    return {
        noteInput: (input) => { if (input && GESTURE_INPUTS.has(input.type)) lastInput = now() },
        // A new window or tab of another site inside the app: like a browser's
        // popup blocker, only for a person's click or key, one per press.
        take: () => {
            if (now() - lastInput > INPUT_WINDOW_MS) return false
            lastInput = -Infinity
            return true
        },
        open: (url) => {
            const t = now()
            if (t - lastInput > INPUT_WINDOW_MS) return refuse(url, 'no recent click or key')
            while (opened.length && t - opened[0] >= 60000) opened.shift()
            if (opened.length && t - opened[opened.length - 1] < 1000) return refuse(url, 'more than 1 per second')
            if (opened.length >= 5) return refuse(url, 'more than 5 per minute')
            opened.push(t)
            lastInput = -Infinity
            openExternal(url)
        }
    }
}

// The main frame and every window opened from it stay on di origins; the rest
// goes to the system browser (or is dropped when its scheme is not web or
// mail). A subframe is not touched: it loads as in a browser tab, and the
// page's own CSP governs what it may embed.
// Electron 45 passes one details event: details.url, details.isMainFrame
// (WebContentsWillNavigateEventParams / WebContentsWillRedirectEventParams).
// `openTab(url)`, when given, takes a di address that a page opens as a plain
// new tab (the toolbar window shows it as a tab); pop-outs stay windows.
// A window the app creates never shows the File Edit View row (owner,
// 2026-12-05: "soooo ugly never done like this things again"), on Linux and
// Windows; not even with Alt (autoHideMenuBar off). The application menu
// stays for its keys. macOS has no row in the window: nothing to do there.
const hideMenuRow = (win) => {
    if (!win || (typeof win.isDestroyed === 'function' && win.isDestroyed())) return false
    if (typeof win.setMenuBarVisibility !== 'function') return false
    win.autoHideMenuBar = false
    win.setMenuBarVisibility(false)
    return true
}

// A page asks for camera or microphone: refused with no question when it is in
// a show window or in a window that is not a di window (a pop-out such as a
// projector output, or unknown: fails closed). `from` is the di window of the
// asking page, or null. With --plain there is one window and its question.
const mediaRefusedFor = (from, { plain = false } = {}) => {
    if (plain) return false
    return !from || from.isShow() === true
}

// window.open's features, read as the HTML standard tokenizes them: name[=value]
// pairs split on commas and spaces. noopener and noreferrer only cut the opener
// and the referrer; a page that opens a file with them (di's own pages do:
// SelectableObject.jsx, ViewPanel.jsx, StudioEditor.jsx) gets a new tab, as in
// every browser. Any other feature (a size, a place, popup) makes a pop-out.
const TAB_FEATURES = new Set(['noopener', 'noreferrer'])
const featureNames = (features) => String(features || '').toLowerCase().split(/[\s,]+/).map((token) => token.split('=')[0]).filter(Boolean)
// A plain new tab: a target=_blank link, or window.open with no name and at most noopener/noreferrer.
const opensAsTab = ({ disposition, frameName, features } = {}) =>
    (disposition === 'foreground-tab' || disposition === 'background-tab') && !frameName && featureNames(features).every((name) => TAB_FEATURES.has(name))

// A pop-out has no toolbar and, on a desktop with no title bars, no close of
// its own: Ctrl+W (Cmd+W, Ctrl+F4) closes it, as a browser closes a popup. The
// key is kept from the menu, so it never closes a tab of a di window behind it.
const closeKeyFor = (child, isMac = process.platform === 'darwin') => (event, input) => {
    if (keyAction(input, isMac) !== 'closeTab') return
    event.preventDefault()
    if (!child.isDestroyed()) child.close()
}

// `webOk()`, when it says true, lets this webContents open any web page inside
// (a tab of a normal di window, or a window a page there opened): the app is a
// full browser (owner 2026-12-21). A show window, the toolbar, --plain and any
// webContents not known keep the di-only rule above (webOk false).
const attachNavigationGuards = (webContents, { allowed, openExternal, now, log, openTab = null, webOk = () => false }) => {
    const gate = createExternalGate({ openExternal, now, log })
    const openWeb = () => { try { return webOk() === true } catch { return false } }
    // a pop-out (a name or size features, below) is its own window: no menu row there either. Ctrl+W closes an
    // unnamed one; a NAMED window is an output (projector, perform screen) and a stray key never closes it
    // mid-show: it closes from the page that opened it (review of #1426).
    webContents.on('did-create-window', (child, details = {}) => {
        hideMenuRow(child)
        if (details && details.frameName) return
        if (child && child.webContents && typeof child.webContents.on === 'function') child.webContents.on('before-input-event', closeKeyFor(child))
    })
    webContents.on('input-event', (event, input) => gate.noteInput(input))
    // `input-event` is the main frame only; the frames inside say it themselves (pageInput.js)
    if (webContents.ipc) webContents.ipc.on('di-page-input', () => gate.noteInput({ type: 'mouseDown' }))
    const guard = (details) => {
        if (!details.isMainFrame) return
        if (isAllowedUrl(details.url, allowed)) return
        if (isWebUrl(details.url) && openWeb()) return
        details.preventDefault()
        if (canOpenExternal(details.url)) gate.open(details.url)
    }
    webContents.on('will-navigate', guard)
    webContents.on('will-redirect', guard)
    webContents.setWindowOpenHandler(({ url, disposition, frameName, features }) => {
        const di = isAllowedUrl(url, allowed)
        if (!di && isWebUrl(url) && openWeb() && !gate.take()) {
            if (log) log(`di.iiii: a window of ${originOf(url)} was not opened (no click or key: a popup blocker)`)
            return { action: 'deny' }
        }
        if (di || (isWebUrl(url) && openWeb())) {
            // Only a plain new tab (opensAsTab) becomes a tab. Pop-outs and
            // outputs (a name, size features, a popup) stay their own window, as
            // before, so they can go to a projector or a second screen.
            if (!openTab || !opensAsTab({ disposition, frameName, features })) return { action: 'allow' }
            openTab(url)
            return { action: 'deny' }
        }
        if (canOpenExternal(url)) gate.open(url)
        return { action: 'deny' }
    })
}

module.exports = { opensAsTab, closeKeyFor, createExternalGate, createPermissionHandlers, createDisplayMediaHandler, shareRoute, attachNavigationGuards, hideMenuRow, mediaRefusedFor }
