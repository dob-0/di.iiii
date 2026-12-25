'use strict'
// The tabs of the di window, as plain data: which tabs exist, which one is
// open, which is a dev copy, which is the live desk and whether it is locked,
// what the toolbar shows. No Electron import, so it unit-tests in plain Node.
// The drawn design: agent-reports-2026-11-29/di-window/fable/final.src.html.

const { parseWebUrl, localCopyName } = require('./policy')

const DEV_ORIGIN = 'https://dev.diiii.xyz'
const BRAND_TAIL = /\s+[—–-]\s+di\.iiii\s*$/
const COPY_TAG = 'dev copy'
const COPY_DATA = "your di's data"
// A copy started in scratch mode (di-dev, VITE_DI_MODE=scratch) says so on its
// page tag (src/utils/devTree.js); the toolbar's tag says the same words.
const COPY_SCRATCH = 'SCRATCH data, thrown away'
const copyData = (mode) => (mode === 'scratch' ? COPY_SCRATCH : COPY_DATA)

// A dev copy: <tree>.diiii.localhost next to a local di, or the dev tier
// (dev.diiii.xyz) next to a di that is not the dev tier. Returns its name, or null.
const copyName = (value, mainOrigin) => {
    const url = parseWebUrl(value)
    if (!url || url.origin === mainOrigin) return null
    const local = localCopyName(value, mainOrigin)
    if (local) return local
    if (url.origin === DEV_ORIGIN) return 'dev'
    return null
}

// The live Light desk: /light on the window's own address, never on a copy.
const isLiveDesk = (value, mainOrigin) => {
    const url = parseWebUrl(value)
    if (!url || url.origin !== mainOrigin) return false
    return url.pathname === '/light' || url.pathname.startsWith('/light/')
}

// A tab shows the page's own title without the trailing " — di.iiii"
// (every di title ends in the brand, and this window is di.iiii).
const tabTitle = (title, value) => {
    const text = String(title || '').replace(BRAND_TAIL, '').trim()
    if (text) return text
    const url = parseWebUrl(value)
    return url ? url.host : 'New tab'
}

// The address as drawn: no scheme; the white part is the copy's name on a copy
// and the whole host on your di; the rest is dim.
const addressParts = (value, mainOrigin) => {
    const url = parseWebUrl(value)
    if (!url) return { before: '', bright: '', after: String(value || ''), whole: String(value || '') }
    const rest = `${url.pathname}${url.search}${url.hash}`
    const whole = `${url.host}${rest}`
    const name = copyName(value, mainOrigin)
    if (name && name !== 'dev') return { before: '', bright: name, after: `${url.host.slice(name.length)}${rest}`, whole }
    return { before: '', bright: url.host, after: rest, whole }
}

// What the person typed into the address box, as an address, or null.
const addressFromInput = (text, mainOrigin) => {
    const raw = String(text || '').trim()
    if (!raw || /\s/.test(raw)) return null
    if (raw.startsWith('/')) return parseWebUrl(`${mainOrigin}${raw}`)?.href || null
    const direct = parseWebUrl(raw)
    if (direct) return direct.href
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^[^:/]+:\d+(\/|$)/.test(raw)) return null
    const host = raw.split(/[/?#]/)[0].split(':')[0].toLowerCase()
    if (!host.includes('.') && host !== 'localhost') return null
    const local = host === 'localhost' || host.endsWith('.localhost') || /^127\.\d+\.\d+\.\d+$/.test(host)
    return parseWebUrl(`${local ? 'http' : 'https'}://${raw}`)?.href || null
}

// Words typed in the address field that are not an address: a web search, as
// in every browser (owner 2026-12-21, a full browser). Google, the search most
// people know; at most 2000 characters.
const SEARCH_URL = 'https://www.google.com/search?q='
const searchUrlFor = (text) => {
    const words = String(text || '').trim()
    if (!words || words.length > 2000) return null
    return `${SEARCH_URL}${encodeURIComponent(words)}`
}

// Keys of the window. Electron's before-input-event `input` (key, control, meta,
// alt, shift, type). Returns the action, or null for a key the page keeps.
// Ctrl+Shift+B (Cmd+Shift+B on macOS) folds the toolbar: browsers use it for
// their bookmarks bar, and no di page uses it (checked: src/, BoxSelect's B is
// B alone, with no Ctrl or Shift).
// F11 (Ctrl+Cmd+F on macOS) is full screen, as in every browser; Ctrl+Shift+F11
// leaves show mode. Zoom: Ctrl+= (or +), Ctrl+-, Ctrl+0, as in every browser.
// Escape is 'escape': the window decides whether it is the page's (diWindow.js).
const keyAction = (input, isMac = false) => {
    if (!input || (input.type !== 'keyDown' && input.type !== 'rawKeyDown')) return null
    const mod = isMac ? input.meta : input.control
    const key = String(input.key || '')
    const lower = key.toLowerCase()
    if (key === 'Escape' && !input.control && !input.meta && !input.alt && !input.shift) return 'escape'
    if (key === 'F11' && mod && input.shift && !input.alt) return 'leaveShow'
    if (key === 'F11' && !input.control && !input.meta && !input.alt && !input.shift) return 'fullScreen'
    if (isMac && input.meta && input.control && !input.alt && lower === 'f') return 'fullScreen'
    if (mod && !input.alt && (key === '=' || key === '+')) return 'zoomIn'
    if (mod && !input.alt && (key === '-' || key === '_')) return 'zoomOut'
    if (mod && !input.alt && !input.shift && key === '0') return 'zoomReset'
    if (mod && input.shift && !input.alt && lower === 'b') return 'toggleBar'
    if (key === 'F5' || (mod && !input.alt && lower === 'r')) return 'reload'
    if (!isMac && input.alt && !input.control && key === 'ArrowLeft') return 'back'
    if (!isMac && input.alt && !input.control && key === 'ArrowRight') return 'forward'
    if (isMac && input.meta && key === '[') return 'back'
    if (isMac && input.meta && key === ']') return 'forward'
    if (mod && !input.alt && !input.shift && lower === 'w') return 'closeTab'
    if (!isMac && input.control && key === 'F4') return 'closeTab'
    if (mod && !input.alt && !input.shift && lower === 't') return 'newTab'
    if (mod && !input.alt && input.shift && lower === 't') return 'reopenTab'
    if (mod && !input.alt && !input.shift && lower === 'l') return 'focusAddress'
    if (mod && !input.alt && !input.shift && lower === 'q') return 'quit'
    return null
}

// Show mode (a show screen): nothing a stray key or click can do to the page
// or the window. Quit and close ask (the window's guard); the leave key works.
const SHOW_REFUSES = Object.freeze(['reload', 'forceReload', 'back', 'forward', 'closeTab', 'newTab', 'navigate', 'focusAddress', 'toggleBar', 'fullScreen', 'zoomIn', 'zoomOut', 'zoomReset', 'activate', 'more', 'tabMenu', 'moveToScreen', 'reveal', 'overlay', 'unlock',
    'find', 'print', 'reopenTab', 'reloadTab', 'twice', 'closeOthers', 'showFull', 'pick'])
const showAllows = (action) => !SHOW_REFUSES.includes(action)

// What a locked live desk refuses: everything that would leave, reload or close it.
// Find would take the keys from the desk, and a print would hold its page.
const LOCKED_REFUSES = Object.freeze(['reload', 'back', 'forward', 'closeTab', 'quit', 'navigate', 'focusAddress', 'find', 'print'])

const createTabs = ({ mainOrigin, homeUrl }) => {
    let nextId = 1
    const tabs = []
    let activeId = null
    let folded = false

    const find = (id) => tabs.find((tab) => tab.id === id) || null
    const active = () => find(activeId)
    const flags = (tab) => {
        const live = isLiveDesk(tab.url, mainOrigin)
        return { live, locked: live && !tab.unlocked, copy: copyName(tab.url, mainOrigin) }
    }

    const api = {
        open: (url = homeUrl, { activate = true } = {}) => {
            const tab = { id: nextId++, url, title: '', unlocked: false, canBack: false, canForward: false, mode: '' }
            tabs.push(tab)
            if (activate || activeId === null) activeId = tab.id
            return tab.id
        },
        // A tab moved in from another window (Move to screen): same page, same lock.
        adopt: ({ url, title = '', unlocked = false, canBack = false, canForward = false, mode = '' } = {}) => {
            const tab = { id: nextId++, url: String(url || homeUrl), title: String(title || ''), unlocked: Boolean(unlocked), canBack: Boolean(canBack), canForward: Boolean(canForward), mode: String(mode || '') }
            tabs.push(tab)
            activeId = tab.id
            return tab.id
        },
        // A tab that moves out to another window: gone from here whatever its
        // lock (the page itself is not closed). Returns the next open id or null.
        remove: (id) => {
            const index = tabs.findIndex((tab) => tab.id === id)
            if (index === -1) return false
            tabs.splice(index, 1)
            if (activeId === id) {
                const next = tabs[Math.min(index, tabs.length - 1)]
                activeId = next ? next.id : null
            }
            return activeId
        },
        count: () => tabs.length,
        isLive: (id = activeId) => {
            const tab = find(id)
            return Boolean(tab && flags(tab).live)
        },
        activate: (id) => {
            if (!find(id)) return false
            activeId = id
            return true
        },
        // A tab that leaves the live desk locks again when it comes back.
        navigated: (id, url, { canBack = false, canForward = false } = {}) => {
            const tab = find(id)
            if (!tab) return
            if (!isLiveDesk(url, mainOrigin)) tab.unlocked = false
            if (parseWebUrl(url)?.origin !== parseWebUrl(tab.url)?.origin) tab.mode = ''
            tab.url = url
            tab.canBack = canBack
            tab.canForward = canForward
        },
        titled: (id, title) => {
            const tab = find(id)
            if (tab) tab.title = String(title || '')
        },
        unlock: (id) => {
            const tab = find(id)
            if (!tab || !flags(tab).locked) return false
            tab.unlocked = true
            return true
        },
        // The menu's "Unlock the live desk": every locked tab, open or not.
        unlockAll: () => {
            let n = 0
            for (const tab of tabs) if (flags(tab).locked) { tab.unlocked = true; n += 1 }
            return n
        },
        // What a copy's own page tag says about its data: 'scratch' or 'frontend'.
        // Returns true when it changed what the toolbar shows.
        setCopyMode: (id, mode) => {
            const tab = find(id)
            const next = mode === 'scratch' || mode === 'frontend' ? mode : ''
            if (!tab || !flags(tab).copy || tab.mode === next) return false
            tab.mode = next
            return true
        },
        isCopy: (id) => {
            const tab = find(id)
            return Boolean(tab && flags(tab).copy)
        },
        isLocked: (id) => {
            const tab = find(id)
            return Boolean(tab && flags(tab).locked)
        },
        anyLocked: () => tabs.some((tab) => flags(tab).locked),
        // May this action run on this tab? quit asks about every tab.
        allows: (action, id = activeId) => {
            if (action === 'quit') return !api.anyLocked()
            if (!LOCKED_REFUSES.includes(action)) return true
            return !api.isLocked(id)
        },
        // Closes a tab; returns the id to show next (null when none is left), or
        // false when the tab may not close.
        close: (id) => {
            const index = tabs.findIndex((tab) => tab.id === id)
            if (index === -1 || !api.allows('closeTab', id)) return false
            tabs.splice(index, 1)
            if (activeId === id) {
                const next = tabs[Math.min(index, tabs.length - 1)]
                activeId = next ? next.id : null
            }
            return activeId
        },
        setFolded: (value) => { folded = Boolean(value) },
        isFolded: () => folded,
        ids: () => tabs.map((tab) => tab.id),
        activeId: () => activeId,
        get: (id) => {
            const tab = find(id)
            return tab ? { ...tab } : null
        },
        // What the toolbar page draws. The live desk is first in the row.
        view: () => {
            const ordered = [...tabs.filter((tab) => flags(tab).live), ...tabs.filter((tab) => !flags(tab).live)]
            const open = active()
            const openFlags = open ? flags(open) : { live: false, locked: false, copy: null }
            const hoverOf = (tab) => {
                const f = flags(tab)
                const page = tab.title || tabTitle('', tab.url)
                if (f.locked) return `${page} · your di, the live desk · locked`
                if (f.copy) return `${page} · ${COPY_TAG} · ${f.copy} · ${copyData(tab.mode)}`
                return `${page} · your di`
            }
            return {
                folded,
                tabs: ordered.map((tab) => {
                    const f = flags(tab)
                    return { id: tab.id, title: tabTitle(tab.title, tab.url), hover: hoverOf(tab), copy: Boolean(f.copy), live: f.live, locked: f.locked, active: tab.id === activeId }
                }),
                open: open
                    ? {
                        id: open.id,
                        url: open.url,
                        address: addressParts(open.url, mainOrigin),
                        copy: openFlags.copy,
                        tag: openFlags.copy ? { short: COPY_TAG, rest: ` · ${copyData(open.mode)}`, hover: `${COPY_TAG} · ${openFlags.copy} · ${copyData(open.mode)}` } : null,
                        locked: openFlags.locked,
                        canBack: open.canBack && !openFlags.locked,
                        canForward: open.canForward && !openFlags.locked,
                        canReload: !openFlags.locked
                    }
                    : null
            }
        }
    }
    return api
}

module.exports = { createTabs, copyName, isLiveDesk, tabTitle, addressParts, addressFromInput, searchUrlFor, SEARCH_URL, keyAction, LOCKED_REFUSES, SHOW_REFUSES, showAllows, COPY_TAG, COPY_DATA, COPY_SCRATCH }
