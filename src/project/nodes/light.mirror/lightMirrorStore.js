import { useEffect, useSyncExternalStore } from 'react'

// Shared read-only pollers for the live local lighting desk:
//   1. /api/light-mirror/dmx  (~10 fps)  — fast DMX universes + clock for live beams
//   2. /api/light-mirror/desk (~1.25 fps) — APC40 pads, MIDI maps, cues, layers, show summary
// Polls ONLY while at least one lighting node or lighting preview is mounted.

const DMX_POLL_MS = 100
const DESK_POLL_MS = 800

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

const pollDmxOnce = async () => {
    if (frameInflight || typeof fetch !== 'function') return
    frameInflight = true
    try {
        const res = await fetch('/api/light-mirror/dmx', { cache: 'no-store' })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        currentFrame = await res.json()
        notifyFrame()
    } catch (err) {
        currentFrame = {
            ...(currentFrame || {}),
            ok: false,
            readOnly: true,
            fetchedAt: Date.now(),
            error: err?.message || 'Light desk unreachable',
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
        const res = await fetch('/api/light-mirror/desk', { cache: 'no-store' })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        currentDesk = await res.json()
        notifyDesk()
    } catch (err) {
        currentDesk = {
            ...(currentDesk || {}),
            ok: false,
            readOnly: true,
            fetchedAt: Date.now(),
            error: err?.message || 'Light desk unreachable',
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
