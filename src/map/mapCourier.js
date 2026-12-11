import { useCallback, useEffect, useRef } from 'react'
import { apiBaseUrl, isLoopbackPage } from '../services/apiClient.js'
import { generateId } from '../shared/projectSchema.js'

// THE COURIER between windows on one machine.
//
// The op layer already syncs the output window, but it round-trips through the
// server and coalesces at 50ms, and dragging a corner — or taking a cue —
// while watching the wall is the interaction where that delay is the whole
// experience. So an edit also goes the short way, two of them:
//
//   the channel   a BroadcastChannel: same browser, same address, at once.
//   the lane      POST /api/projects/:id/courier, which the server hands to
//                 every page that listens BEFORE anything is saved. A show runs
//                 its output in a browser of its own (no extensions, no desk
//                 tabs, its own connections), where no channel reaches; the
//                 wall there waited for the save, 200 ms on a good click and
//                 4 s on a bad one (2026-12-11, measured on the studio desk).
//                 Only to a server on this very machine.
//
// The op layer still carries every edit to disk, and to any window that is not
// on this machine. The courier is never the record — an output window that
// never hears it is late, not wrong. Each edit carries its opId on every way,
// so a page knows it again when the op stream brings it and neither shows it
// twice nor lets the late copy undo a newer one (useProjectDocumentSync.js,
// receiveCourierOps).
//
// It lives in its own file because the mapper is no longer the only tool that
// writes to a mapping: the 3D scene fires cues too, and a cue taken there has
// to reach the wall as fast as one taken at the mapper's own desk.
export const mapChannelName = (projectId) => `di-map-${projectId}`

// What the lane carries: edits to the mapping, nothing else.
const isMappingOp = (op) => /^(set|create|delete|reorder)Mapping[A-Z]/.test(String(op?.type || ''))

// Of several waiting edits of the same thing only the newest matters: a drag
// makes one per pointer move, and the wall wants where the hand IS.
const targetOf = (op) => {
    if (!/^setMapping/.test(op.type)) return null
    const payload = op.payload || {}
    const id = payload.visualId || payload.surfaceId || payload.cueId || ''
    return `${op.type}|${id}|${Object.keys(payload.patch || {}).sort().join(',')}`
}
export const newestOfEach = (ops = []) => {
    const last = new Map()
    ops.forEach((op, index) => { const key = targetOf(op); if (key) last.set(key, index) })
    return ops.filter((op, index) => { const key = targetOf(op); return !key || last.get(key) === index })
}

const LANE_PAUSE_MS = [200, 400, 800, 1600, 3200]

export function createCourierLane({
    projectId, baseUrl = apiBaseUrl, enabled = isLoopbackPage(), fetchImpl = typeof fetch === 'function' ? (...args) => fetch(...args) : null, now = () => Date.now()
} = {}) {
    let waiting = []
    let busy = false
    let closed = !enabled || !fetchImpl || !projectId
    let failures = 0
    let pausedUntil = 0
    const url = `${baseUrl}/api/projects/${encodeURIComponent(projectId || '')}/courier`
    // One on the way at a time: a burst becomes "the newest of each" of
    // whatever gathered meanwhile, never a queue of old positions.
    const flush = async () => {
        if (busy || closed || !waiting.length) return
        busy = true
        const ops = newestOfEach(waiting)
        waiting = []
        try {
            const response = await fetchImpl(url, {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ops })
            })
            // A server without the lane, or not on this machine: the op layer
            // alone, as it always was.
            if ([403, 404, 405].includes(response?.status)) closed = true
            else if (!response?.ok) throw new Error(`courier ${response?.status}`)
            failures = 0
        } catch {
            pausedUntil = now() + LANE_PAUSE_MS[Math.min(failures, LANE_PAUSE_MS.length - 1)]
            failures += 1
            waiting = []
        }
        busy = false
        if (waiting.length) void flush()
    }
    return {
        send(ops) {
            if (closed || now() < pausedUntil) return
            const carried = ops.filter(isMappingOp)
            if (!carried.length) return
            waiting.push(...carried)
            void flush()
        },
        close() { closed = true; waiting = [] }
    }
}

export function useMapOpCourier(projectId, applyLocalOps) {
    const channelRef = useRef(null)
    const laneRef = useRef(null)

    useEffect(() => {
        if (!projectId) return undefined
        const lane = createCourierLane({ projectId })
        laneRef.current = lane
        const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(mapChannelName(projectId))
        channelRef.current = channel
        return () => {
            laneRef.current = null
            channelRef.current = null
            lane.close()
            channel?.close()
        }
    }, [projectId])

    return useCallback((ops) => {
        const list = (Array.isArray(ops) ? ops : [ops]).filter(Boolean)
            .map((op) => (op.opId ? op : { ...op, opId: generateId('map-op') }))
        if (!list.length) return
        applyLocalOps(list)
        channelRef.current?.postMessage({ kind: 'ops', ops: list })
        laneRef.current?.send(list)
    }, [applyLocalOps])
}
