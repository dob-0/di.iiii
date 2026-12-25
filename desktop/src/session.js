'use strict'
// After a restart the di window comes back as it was: the same tabs, the open
// tab, size, place, screen, folded or full screen; one file per channel
// profile (session.json). Show mode is never in it: a show screen is started
// with --show each time (main.js), so it cannot come back by accident.
// No Electron import, so it unit-tests in plain Node.

const fs = require('node:fs')
const path = require('node:path')
const { isAllowedUrl } = require('./policy')

const VERSION = 1
const MAX_WINDOWS = 8
const MAX_TABS = 50

const num = (v) => (Number.isFinite(v) ? Math.round(v) : null)
const cleanBounds = (b) => {
    if (!b || typeof b !== 'object') return null
    const out = { x: num(b.x), y: num(b.y), width: num(b.width), height: num(b.height) }
    return Object.values(out).every((v) => v !== null) && out.width > 0 && out.height > 0 ? out : null
}

// Only what the window may open: tabs on its own allowed addresses, never an
// offline or app page, never show mode. A broken file is an empty session.
const cleanSession = (data, allowed) => {
    if (!data || data.v !== VERSION || !Array.isArray(data.windows)) return { v: VERSION, windows: [] }
    const windows = []
    for (const w of data.windows.slice(0, MAX_WINDOWS)) {
        if (!w || !Array.isArray(w.tabs)) continue
        const given = w.tabs.slice(0, MAX_TABS)
        const all = given.map((t) => (t && typeof t.url === 'string' ? t.url : ''))
        const tabs = given.filter((t, i) => isAllowedUrl(all[i], allowed)).map((t) => ({ url: t.url, title: typeof t.title === 'string' ? t.title.slice(0, 200) : '' }))
        if (!tabs.length) continue
        // the open tab, counted among the tabs that stayed
        const wanted = Number.isInteger(w.active) && w.active >= 0 && w.active < all.length ? w.active : 0
        const keptBefore = all.slice(0, wanted).filter((url) => isAllowedUrl(url, allowed)).length
        const active = isAllowedUrl(all[wanted], allowed) ? keptBefore : Math.min(keptBefore, tabs.length - 1)
        const display = w.display && typeof w.display === 'object'
            ? { id: Number.isFinite(w.display.id) ? w.display.id : null, label: typeof w.display.label === 'string' ? w.display.label.slice(0, 120) : '', bounds: cleanBounds(w.display.bounds) }
            : null
        windows.push({
            bounds: cleanBounds(w.bounds),
            display,
            maximized: w.maximized === true,
            fullScreen: w.fullScreen === true,
            folded: w.folded === true,
            tabs,
            active
        })
    }
    return { v: VERSION, windows }
}

const readSession = (file, allowed) => {
    try {
        return cleanSession(JSON.parse(fs.readFileSync(file, 'utf8')), allowed)
    } catch {
        return { v: VERSION, windows: [] }
    }
}

const writeSession = (file, session) => {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = `${file}.tmp`
    fs.writeFileSync(tmp, JSON.stringify({ v: VERSION, windows: session.windows }, null, 1))
    fs.renameSync(tmp, file)
}

// The keeper: windows report changes, the file is written at most once a
// second, and once for good when the app quits (then it stops, so windows
// closing during the quit do not empty it).
const createSessionKeeper = ({ file, snapshot, delayMs = 1000, enabled = true }) => {
    let timer = null
    let done = false
    // `enabled` may be a function: on once a normal di window is open (show mode alone keeps nothing)
    const on = () => (typeof enabled === 'function' ? Boolean(enabled()) : Boolean(enabled))
    const save = () => {
        clearTimeout(timer)
        timer = null
        if (!on() || done) return false
        const windows = snapshot()
        if (!windows.length) return false
        writeSession(file, { windows })
        return true
    }
    return {
        changed: () => {
            if (!on() || done || timer) return
            timer = setTimeout(save, delayMs)
        },
        save,
        // the last write: the app is quitting or its last window is closing
        final: () => {
            const wrote = save()
            done = true
            return wrote
        },
        isDone: () => done
    }
}

module.exports = { cleanSession, readSession, writeSession, createSessionKeeper, VERSION, MAX_WINDOWS, MAX_TABS }
