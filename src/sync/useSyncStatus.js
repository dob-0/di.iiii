import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { readSyncStatus } from './syncApi.js'
import { notAnsweringMachines } from './answering.js'

// How often the light asks while it is on, while the invite is open (the host
// is waiting to see the other machine arrive), and when the answer was "not
// for you" — a visitor to a hosted space, or an install that shares nothing.
const EVERY_MS = 5000
const EVERY_FAST_MS = 2000
const EVERY_IF_NOT_ALLOWED_MS = 10 * 60_000
const EVERY_IF_UNREACHABLE_MS = 30_000

/*
 * ONE answer and ONE clock per space (round 7h of #1430, review #8 S1): the
 * sync light in the bar and the installation's machine cards and count read
 * the same store, so they say "not answering" at the same moment. Each space's
 * store polls while anyone listens and stops when the last one leaves.
 */
const stores = new Map()
const EMPTY = Object.freeze({ status: null, fetchedAt: 0, clock: 0 })

const storeFor = (space) => {
    let store = stores.get(space)
    if (store) return store
    store = { listeners: new Set(), snapshot: EMPTY, fast: 0, timer: null, ticker: null, controller: null, stopped: false, quiet: { key: '', ids: new Set() } }
    const emit = (patch) => {
        store.snapshot = { ...store.snapshot, ...patch }
        // The words count seconds, so something has to turn the clock — but
        // only while there is a light to show.
        const status = store.snapshot.status
        const shown = Boolean(status && (status.follows || status.followers?.length || status.code))
        if (shown && !store.ticker && !store.stopped) store.ticker = setInterval(() => emit({ clock: Date.now() }), 1000)
        if (!shown && store.ticker) { clearInterval(store.ticker); store.ticker = null }
        for (const listener of [...store.listeners]) listener()
    }
    const schedule = (ms) => { if (!store.stopped) store.timer = setTimeout(run, ms) }
    async function run() {
        clearTimeout(store.timer)
        if (typeof document !== 'undefined' && document.hidden) return schedule(EVERY_MS)
        store.controller = new AbortController()
        const result = await readSyncStatus(space, { signal: store.controller.signal })
        if (store.stopped) return undefined
        const at = Date.now()
        emit({ status: result.status, fetchedAt: at, clock: at })
        if (result.status) return schedule(store.fast > 0 ? EVERY_FAST_MS : EVERY_MS)
        return schedule(result.retryable ? EVERY_IF_UNREACHABLE_MS : EVERY_IF_NOT_ALLOWED_MS)
    }
    store.refresh = () => { clearTimeout(store.timer); run() }
    store.start = () => {
        // Not at the very first paint of a surface: it has other things to load.
        store.timer = setTimeout(run, 800)
    }
    store.stop = () => {
        store.stopped = true
        clearTimeout(store.timer)
        clearInterval(store.ticker)
        store.controller?.abort()
        stores.delete(space)
    }
    stores.set(space, store)
    return store
}

const subscribeTo = (space, listener) => {
    if (!space) return () => {}
    const store = storeFor(space)
    store.listeners.add(listener)
    if (store.listeners.size === 1 && !store.timer) store.start()
    return () => {
        store.listeners.delete(listener)
        if (store.listeners.size === 0) store.stop()
    }
}
const snapshotOf = (space) => (space && stores.get(space)?.snapshot) || EMPTY
// `now` is the SERVER's clock advanced by the time since its answer arrived,
// so a browser whose clock is wrong still counts "2 MIN" from the server's own times.
const nowOf = ({ status, fetchedAt, clock }) => (status ? status.now + Math.max(0, clock - fetchedAt) : clock)

/**
 * The sync status of one space, kept fresh: { status, now, refresh }.
 */
export default function useSyncStatus(space, { fast = false } = {}) {
    const subscribe = useCallback((listener) => subscribeTo(space, listener), [space])
    const snapshot = useSyncExternalStore(subscribe, () => snapshotOf(space), () => EMPTY)
    useEffect(() => {
        const store = space && fast ? stores.get(space) : null
        if (!store) return undefined
        store.fast += 1
        return () => { store.fast -= 1 }
    }, [space, fast])
    const refresh = useCallback(() => stores.get(space)?.refresh(), [space])
    return { status: snapshot.status, now: nowOf(snapshot), refresh }
}

/**
 * The machine ids of this space that are not answering, by the light's own
 * rule (answering.js) from the light's own answer and clock. The same Set comes
 * back until the set itself changes, so a canvas is not drawn again each second.
 */
export function useNotAnswering(space) {
    const subscribe = useCallback((listener) => subscribeTo(space, listener), [space])
    const read = () => {
        const store = space ? stores.get(space) : null
        if (!store) return EMPTY_IDS
        const ids = [...notAnsweringMachines(store.snapshot.status, nowOf(store.snapshot)).keys()].sort()
        const key = ids.join('\n')
        if (store.quiet.key !== key) store.quiet = { key, ids: new Set(ids) }
        return store.quiet.ids
    }
    return useSyncExternalStore(subscribe, read, () => EMPTY_IDS)
}
const EMPTY_IDS = new Set()
