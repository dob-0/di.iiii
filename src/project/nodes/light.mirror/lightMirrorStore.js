import { useEffect, useSyncExternalStore } from 'react'

// Shared read-only DMX frame poller for /api/light-mirror/dmx (~10 fps).
// Polls ONLY while at least one light.desk node is mounted.

const POLL_MS = 100

let currentFrame = null
const listeners = new Set()
let subscriberCount = 0
let timerId = null
let inflight = false

const notify = () => {
    for (const fn of listeners) fn()
}

const pollOnce = async () => {
    if (inflight || typeof fetch !== 'function') return
    inflight = true
    try {
        const res = await fetch('/api/light-mirror/dmx', { cache: 'no-store' })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const data = await res.json()
        currentFrame = data
        notify()
    } catch (err) {
        currentFrame = {
            ...(currentFrame || {}),
            ok: false,
            readOnly: true,
            fetchedAt: Date.now(),
            error: err?.message || 'Light desk unreachable',
            universes: {},
        }
        notify()
    } finally {
        inflight = false
    }
}

export const getLightMirrorFrame = () => currentFrame

export const setLightMirrorFrameForTest = (frame) => {
    currentFrame = frame
    notify()
}

export const subscribeLightMirror = (listener) => {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
}

export const useLightMirrorFrame = (enabled = true) => {
    const frame = useSyncExternalStore(subscribeLightMirror, getLightMirrorFrame, () => null)
    useEffect(() => {
        if (!enabled) return undefined
        subscriberCount += 1
        if (subscriberCount === 1) {
            pollOnce()
            timerId = setInterval(pollOnce, POLL_MS)
        }
        return () => {
            subscriberCount = Math.max(0, subscriberCount - 1)
            if (subscriberCount === 0 && timerId !== null) {
                clearInterval(timerId)
                timerId = null
            }
        }
    }, [enabled])
    return frame
}
