import { useEffect, useSyncExternalStore } from 'react'
import { clampPollMs } from './lightMirrorModel.js'

// Shared read-only polling store for /api/light-mirror/snapshot.
// Only polls while at least one light-mirror node or feed is mounted.

let currentSnapshot = null
const listeners = new Set()
const subscriberIntervals = new Map()
let timerId = null
let inflight = false
let nextToken = 1

const notify = () => {
    for (const fn of listeners) fn()
}

const activePollMs = () => {
    if (!subscriberIntervals.size) return null
    let fastest = 10000
    for (const ms of subscriberIntervals.values()) {
        if (ms < fastest) fastest = ms
    }
    return clampPollMs(fastest)
}

const pollOnce = async () => {
    if (inflight || typeof fetch !== 'function') return
    inflight = true
    try {
        const res = await fetch('/api/light-mirror/snapshot', { cache: 'no-store' })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const data = await res.json()
        currentSnapshot = data
        notify()
    } catch (err) {
        currentSnapshot = {
            ...(currentSnapshot || {}),
            ok: false,
            readOnly: true,
            fetchedAt: Date.now(),
            error: err?.message || 'Light desk mirror unreachable',
        }
        notify()
    } finally {
        inflight = false
    }
}

const reschedule = () => {
    if (timerId !== null) {
        clearInterval(timerId)
        timerId = null
    }
    const ms = activePollMs()
    if (ms === null) return
    timerId = setInterval(pollOnce, ms)
}

export const getLightMirrorSnapshot = () => currentSnapshot

export const setLightMirrorSnapshotForTest = (snap) => {
    currentSnapshot = snap
    notify()
}

export const subscribeLightMirror = (listener) => {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
}

export const useLightMirrorSnapshot = (pollMs = 1000, enabled = true) => {
    const snap = useSyncExternalStore(subscribeLightMirror, getLightMirrorSnapshot, () => null)
    const clamped = clampPollMs(pollMs)
    useEffect(() => {
        if (!enabled) return undefined
        const token = nextToken++
        const wasEmpty = subscriberIntervals.size === 0
        subscriberIntervals.set(token, clamped)
        reschedule()
        if (wasEmpty || !currentSnapshot) pollOnce()
        return () => {
            subscriberIntervals.delete(token)
            reschedule()
        }
    }, [clamped, enabled])
    return snap
}
