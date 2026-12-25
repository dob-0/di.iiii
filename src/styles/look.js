// The look switch (2026-11-29, N8230): the new look is the default; the old one
// stays as a mode, "classic" — kept per device, never wiped.
//
//   <html data-look="classic">  ← src/styles/look-classic.css holds the old values
//
// Who sets it: the inline script in src/index.html before the first paint (so the
// page never flashes the wrong look), and setLookPreference() below for the
// "Look: New · Classic" row (src/components/LookSwitch.jsx). The script and this
// file read the same two inputs, in the same order:
//   1. ?look=classic / ?look=new in the address — and remember it
//   2. localStorage['di.look']
// Every storage touch is in try/catch (the pattern of studio/navigation/preference.js):
// a private window or blocked storage still gets a look, the default one.
import { useCallback, useEffect, useState } from 'react'

export const LOOK_STORAGE_KEY = 'di.look'
export const LOOK_CHANGE_EVENT = 'di:look-change'
export const DEFAULT_LOOK = 'new'
export const LOOKS = [
    { id: 'new', label: 'New' },
    { id: 'classic', label: 'Classic' },
]
export const LOOK_LABEL = 'Look'

export function normalizeLook(value) {
    return value === 'classic' ? 'classic' : DEFAULT_LOOK
}

function storage() {
    try {
        return typeof window !== 'undefined' ? window.localStorage : null
    } catch {
        return null
    }
}

// What the address asks for, or null when it names no look.
export function lookFromSearch(search) {
    try {
        const value = new URLSearchParams(search || '').get('look')
        return value === 'classic' || value === 'new' ? value : null
    } catch {
        return null
    }
}

// This page's own copy, for when storage throws.
let memory = null

export function getLookPreference() {
    if (memory) return memory
    try {
        return normalizeLook(storage()?.getItem(LOOK_STORAGE_KEY))
    } catch {
        return DEFAULT_LOOK
    }
}

// The attribute on <html>. The new look is the absence of it, so a page that
// never ran this script (an old cached HTML) is simply the new look.
export function applyLook(look, root = typeof document !== 'undefined' ? document.documentElement : null) {
    if (!root) return
    if (normalizeLook(look) === 'classic') root.dataset.look = 'classic'
    else delete root.dataset.look
}

// Returns the look actually in effect (junk -> 'new'). Live: no reload.
export function setLookPreference(value) {
    const next = normalizeLook(value)
    try {
        storage()?.setItem(LOOK_STORAGE_KEY, next)
    } catch {
        // storage blocked — the choice holds for this page only
    }
    memory = next
    applyLook(next)
    try {
        window.dispatchEvent(new Event(LOOK_CHANGE_EVENT))
    } catch {
        // no window (tests/SSR)
    }
    return next
}

// The look in effect on this page: the attribute on <html> (what the CSS shows).
export function lookInEffect(root = typeof document !== 'undefined' ? document.documentElement : null) {
    return root?.dataset?.look === 'classic' ? 'classic' : DEFAULT_LOOK
}

// The bundle's start (src/styles/lookBoot.js). Review-1, 2026-11-29:
// - SHOULD-6: ?look= is remembered in this page's memory too, so with storage
//   blocked the Look row lights the look that is on screen;
// - SHOULD-7: ?look= is dropped from the address once read, so a bookmark with
//   ?look=classic does not overrule a later choice on every reload;
// - NIT-9: a choice made in another tab reaches this one at once, on every page.
export function bootLook(win = typeof window !== 'undefined' ? window : null) {
    if (!win) return DEFAULT_LOOK
    const asked = lookFromSearch(win.location?.search)
    if (asked) {
        try {
            storage()?.setItem(LOOK_STORAGE_KEY, asked)
        } catch {
            // blocked storage: memory below holds it for this page
        }
        memory = asked
    }
    const look = asked ?? getLookPreference()
    applyLook(look)
    if (asked) {
        try {
            const url = new URL(win.location.href)
            url.searchParams.delete('look')
            win.history.replaceState(win.history.state, '', url.pathname + url.search + url.hash)
        } catch {
            // no history API: the address keeps it, harmless
        }
    }
    try {
        win.addEventListener('storage', (event) => {
            if (event?.key && event.key !== LOOK_STORAGE_KEY) return
            memory = null
            applyLook(getLookPreference())
            win.dispatchEvent(new Event(LOOK_CHANGE_EVENT))
        })
    } catch {
        // no window events (tests)
    }
    return look
}

// The look in effect, as React state: follows the Look row and other tabs live.
export function useLookInEffect() {
    const [look, setLook] = useState(() => lookInEffect())
    useEffect(() => {
        const sync = () => setLook(lookInEffect())
        sync()
        window.addEventListener(LOOK_CHANGE_EVENT, sync)
        return () => window.removeEventListener(LOOK_CHANGE_EVENT, sync)
    }, [])
    return look
}

// Tests only.
export function resetLookMemory() {
    memory = null
}

export function useLookPreference() {
    const [look, setLook] = useState(getLookPreference)
    useEffect(() => {
        const sync = () => setLook(getLookPreference())
        const syncFromStorage = (event) => {
            if (event?.key && event.key !== LOOK_STORAGE_KEY) return
            memory = null
            const next = getLookPreference()
            applyLook(next)
            setLook(next)
        }
        window.addEventListener(LOOK_CHANGE_EVENT, sync)
        window.addEventListener('storage', syncFromStorage)
        return () => {
            window.removeEventListener(LOOK_CHANGE_EVENT, sync)
            window.removeEventListener('storage', syncFromStorage)
        }
    }, [])
    const choose = useCallback((value) => setLookPreference(value), [])
    return { look, setLook: choose }
}
