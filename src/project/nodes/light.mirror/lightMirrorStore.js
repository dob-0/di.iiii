import { apiBaseUrl } from '../../../services/apiClient.js'
import { useEffect, useSyncExternalStore } from 'react'

// Shared read-only pollers for the live local lighting desk:
//   1. /api/light-mirror/dmx  (~10 fps)  — fast DMX universes + clock for live beams
//   2. /api/light-mirror/desk (~1.25 fps) — APC40 pads, MIDI maps, cues, layers, show summary
// Polls ONLY while at least one lighting node or lighting preview is mounted.
// Deduplicates identical server revisions & repeated offline errors so idle ticks
// cause ZERO React re-renders.

const DMX_POLL_MS = 2000 // show night 12-18: 100 -> 2000 so the look-only test copy barely reads the live desk (his N10711)
const DESK_POLL_MS = 4000 // show night 12-18: 800 -> 4000 (his N10711)
const FETCH_TIMEOUT_MS = 2500

let currentFrame = null
const frameListeners = new Set()
let frameSubscribers = 0
let frameTimer = null
let frameInflight = false

let currentDesk = null
const deskListeners = new Set()
let deskSubscribers = 0
let deskTimer = null
let deskInflight = false

const notifyFrame = () => {
    for (const fn of frameListeners) fn()
}

const notifyDesk = () => {
    for (const fn of deskListeners) fn()
}

const API = `${import.meta.env.DEV ? '' : apiBaseUrl}/api/light-mirror`
const fetchWithTimeout = async (url) => {
    const controller = typeof AbortController === 'function' ? new AbortController() : null
    const timer = controller ? setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS) : null
    try {
        const res = await fetch(url, {
            cache: 'no-store',
            ...(controller ? { signal: controller.signal } : {})
        })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return await res.json()
    } finally {
        if (timer) clearTimeout(timer)
    }
}

const pollDmxOnce = async () => {
    if (frameInflight || typeof fetch !== 'function') return
    frameInflight = true
    try {
        const next = await fetchWithTimeout(`${API}/dmx`)
        // Skip update when server rev and ok status are unchanged (zero idle churn).
        if (currentFrame && Boolean(currentFrame.ok) === Boolean(next.ok)) {
            if (next.ok && next.rev === currentFrame.rev) return
            if (!next.ok && currentFrame.error === next.error) return
        }
        currentFrame = next
        notifyFrame()
    } catch (err) {
        const msg = err?.message || 'Light desk unreachable'
        if (currentFrame && currentFrame.ok === false && currentFrame.error === msg) return
        currentFrame = {
            ok: false,
            readOnly: true,
            rev: currentFrame?.rev || 0,
            fetchedAt: Date.now(),
            error: msg,
            universes: {},
        }
        notifyFrame()
    } finally {
        frameInflight = false
    }
}

const pollDeskOnce = async () => {
    if (deskInflight || typeof fetch !== 'function') return
    deskInflight = true
    try {
        const next = await fetchWithTimeout(`${API}/desk`)
        if (currentDesk && Boolean(currentDesk.ok) === Boolean(next.ok)) {
            if (next.ok && next.rev === currentDesk.rev) return
            if (!next.ok && currentDesk.error === next.error) return
        }
        currentDesk = next
        notifyDesk()
    } catch (err) {
        const msg = err?.message || 'Light desk unreachable'
        if (currentDesk && currentDesk.ok === false && currentDesk.error === msg) return
        currentDesk = {
            ok: false,
            readOnly: true,
            rev: currentDesk?.rev || 0,
            fetchedAt: Date.now(),
            error: msg,
        }
        notifyDesk()
    } finally {
        deskInflight = false
    }
}

export const getLightMirrorFrame = () => currentFrame
export const getLightDeskOverview = () => currentDesk

export const setLightMirrorFrameForTest = (frame) => {
    currentFrame = frame
    notifyFrame()
}

export const setLightDeskOverviewForTest = (desk) => {
    currentDesk = desk
    notifyDesk()
}

export const subscribeLightMirror = (listener) => {
    frameListeners.add(listener)
    return () => { frameListeners.delete(listener) }
}

export const subscribeLightDeskOverview = (listener) => {
    deskListeners.add(listener)
    return () => { deskListeners.delete(listener) }
}

export const useLightMirrorFrame = (enabled = true) => {
    const frame = useSyncExternalStore(subscribeLightMirror, getLightMirrorFrame, () => null)
    useEffect(() => {
        if (!enabled) return undefined
        frameSubscribers += 1
        if (frameSubscribers === 1) {
            pollDmxOnce()
            frameTimer = setInterval(pollDmxOnce, DMX_POLL_MS)
        }
        return () => {
            frameSubscribers = Math.max(0, frameSubscribers - 1)
            if (frameSubscribers === 0 && frameTimer !== null) {
                clearInterval(frameTimer)
                frameTimer = null
            }
        }
    }, [enabled])
    return frame
}

export const useLightDeskOverview = (enabled = true) => {
    const desk = useSyncExternalStore(subscribeLightDeskOverview, getLightDeskOverview, () => null)
    useEffect(() => {
        if (!enabled) return undefined
        deskSubscribers += 1
        if (deskSubscribers === 1) {
            pollDeskOnce()
            deskTimer = setInterval(pollDeskOnce, DESK_POLL_MS)
        }
        return () => {
            deskSubscribers = Math.max(0, deskSubscribers - 1)
            if (deskSubscribers === 0 && deskTimer !== null) {
                clearInterval(deskTimer)
                deskTimer = null
            }
        }
    }, [enabled])
    return desk
}
