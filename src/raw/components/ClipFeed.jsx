import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createThrottledSender } from '../utils/dmxRigClient.js'
import { signalFired } from '../../project/nodes/edge.js'
import { createFlashHold, namesByLane } from '../utils/flashHold.js'

// The graph's hand on this project's mapping desk — no window, one per Clip
// node (2026-12-17, beside LightDeskFeed: one graph playing the screen and the
// light together). It writes the same ops the desk's own clip grid writes.
//
// - Clip N = the Nth clip of the desk, in the desk's order; 0 = black. A new N
//   plays it, Go plays it again (from black, or after someone played another).
//   At most one change every 340 ms (the latest wins).
// - Setting A–D (0..1) drive the settings named in Settings — a setting's label
//   or key ("Pattern, Colours, Lit, Level") — of clip N, or of the clip playing
//   when N is 0. A number setting is swept across its range (on its step), a
//   choice across its choices, a toggle at one half. A setting keeps its value
//   on the clip, as a hand on the desk would leave it.
// - Sends only what CHANGES after it starts, at most every 100 ms a lane, and
//   never faster than Flash Limit flashes a second (flashHold.js).
const SEND_MS = 100
const PENDING_MS = 3000
// A clip change is a cut of the whole screen: at most one every 340 ms (the latest wins),
// so a dragged Look slider never flickers the screen through clips.
export const CLIP_MS = 340
export const SETTING_PORTS = ['settingA', 'settingB', 'settingC', 'settingD']

// A clip's setting by key or label (case and spaces ignored).
export const findSetting = (paramSpec, name) => {
    const want = String(name ?? '').trim().toLowerCase()
    if (!want) return null
    const list = Array.isArray(paramSpec) ? paramSpec : []
    return list.find((p) => String(p?.key ?? '').toLowerCase() === want)
        || list.find((p) => String(p?.label ?? '').trim().toLowerCase() === want)
        || null
}

// 0..1 → the value that setting takes. undefined = not a kind a wire can move.
export const settingValueOf = (spec, value) => {
    const t = Math.min(1, Math.max(0, Number(value) || 0))
    if (spec?.type === 'choice') {
        const options = Array.isArray(spec.options) ? spec.options : []
        if (!options.length) return undefined
        const option = options[Math.round(t * (options.length - 1))]
        return Array.isArray(option) ? option[0] : (option?.value ?? option)
    }
    if (spec?.type === 'toggle') return t >= 0.5
    if (spec?.type === 'number') {
        const min = Number.isFinite(Number(spec.min)) ? Number(spec.min) : 0
        const max = Number.isFinite(Number(spec.max)) ? Number(spec.max) : 1
        let x = min + t * (max - min)
        const step = Number(spec.step)
        if (step > 0) x = min + Math.round((x - min) / step) * step
        return Math.round(x * 1e6) / 1e6
    }
    return undefined
}

const clipAt = (mappingState, n) => {
    const list = Array.isArray(mappingState?.visuals) ? mappingState.visuals : []
    const k = Math.round(Number(n))
    if (Number.isFinite(k) && k >= 1) return list[k - 1] || null
    const playing = mappingState?.playing
    return playing ? list.find((v) => v?.id === playing) || null : null
}

export default function ClipFeed({ node, inputs, mappingState, applyOps, onLiveOutput, clock = Date.now }) {
    const settingNames = useMemo(() => namesByLane(node.values?.settings, SETTING_PORTS.length), [node.values?.settings])
    const flashLimit = node.values?.flashLimit
    const [note, setNote] = useState('')
    // The latest document and callbacks, for the paced senders (kept in effects, never in render).
    const msRef = useRef(mappingState)
    useEffect(() => { msRef.current = mappingState }, [mappingState])

    // ---- play: a new number, or Go
    const play = useCallback((n) => {
        const k = Math.round(Number(n))
        if (!Number.isFinite(k) || k < 0) return
        const ms = msRef.current
        if (k === 0) {
            if (ms?.playing) applyOps?.([{ type: 'setMappingState', payload: { patch: { playing: '' } } }])
            setNote('Black')
            return
        }
        const clip = clipAt(ms, k)
        const count = Array.isArray(ms?.visuals) ? ms.visuals.length : 0
        if (!clip) { setNote(`No clip ${k}: the desk has ${count}`); return }
        if (ms?.playing !== clip.id) applyOps?.([{ type: 'setMappingState', payload: { patch: { playing: clip.id } } }])
        setNote(`Clip ${k} · ${clip.name || clip.id}`)
    }, [applyOps])

    const playRef = useRef(play)
    useEffect(() => { playRef.current = play }, [play])
    const clipSender = useRef(null)
    useEffect(() => {
        const send = createThrottledSender((n) => playRef.current(n), CLIP_MS)
        clipSender.current = send
        return () => { send.cancel(); clipSender.current = null }
    }, [])

    const clip = inputs?.clip
    const go = inputs?.go
    const lastClip = useRef(clip)
    const lastGo = useRef(go)
    useEffect(() => {
        const clipWas = lastClip.current
        const goWas = lastGo.current
        lastClip.current = clip
        lastGo.current = go
        const changed = clip !== clipWas && clip !== undefined && clip !== null
        if (changed || signalFired(goWas, go)) clipSender.current?.(clip)
    }, [clip, go])

    // ---- settings. A write carries the clip's whole params (the document
    // replaces them whole), so the values this feed sent and the document has
    // not shown yet ride along — two lanes moving at once never undo each other.
    const pending = useRef(new Map()) // visualId → Map(key → { value, at })
    const sendParams = useCallback((visualId) => {
        const visual = (msRef.current?.visuals || []).find((v) => v?.id === visualId)
        if (!visual) return
        const mine = pending.current.get(visualId)
        const params = { ...(visual.params || {}) }
        const now = Date.now()
        if (mine) {
            for (const [key, entry] of mine) {
                if (now - entry.at > PENDING_MS) mine.delete(key)
                else params[key] = entry.value
            }
        }
        applyOps?.([{ type: 'setMappingVisual', payload: { visualId, patch: { params } } }])
    }, [applyOps])
    const sendParamsRef = useRef(sendParams)
    useEffect(() => { sendParamsRef.current = sendParams }, [sendParams])
    const senders = useRef([])
    useEffect(() => {
        const list = SETTING_PORTS.map(() => createThrottledSender((visualId) => sendParamsRef.current(visualId), SEND_MS))
        senders.current = list
        return () => { list.forEach((send) => send.cancel()); senders.current = [] }
    }, [])

    const settingValues = SETTING_PORTS.map((port) => inputs?.[port])
    const lastSettings = useRef(settingValues)
    const holds = useRef(SETTING_PORTS.map(() => createFlashHold()))
    const settingKey = settingValues.map((v) => String(v)).join('|')
    useEffect(() => {
        const was = lastSettings.current
        lastSettings.current = settingValues
        settingValues.forEach((value, i) => {
            if (value === was[i] || value === undefined || value === null || !Number.isFinite(Number(value))) return
            const name = settingNames[i]
            if (!name) return
            const target = clipAt(msRef.current, clip)
            if (!target) { setNote('No clip to set: pick a Clip number or play one'); return }
            const spec = findSetting(target.paramSpec, name)
            if (!spec) { setNote(`${target.name || target.id} has no setting "${name}"`); return }
            const next = settingValueOf(spec, value)
            if (next === undefined) return
            if (!holds.current[i].accept(Math.min(1, Math.max(0, Number(value))), clock(), flashLimit)) {
                setNote(`${spec.label || spec.key} held: it would flash faster than the limit`)
                return
            }
            const mine = pending.current.get(target.id) || new Map()
            mine.set(spec.key, { value: next, at: Date.now() })
            pending.current.set(target.id, mine)
            if (target.params?.[spec.key] === next) return
            senders.current[i]?.(target.id)
        })
        // settingKey stands for the four values (a new array every render)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [settingKey, settingNames, clip, flashLimit, clock])

    // ---- what the node says
    const count = Array.isArray(mappingState?.visuals) ? mappingState.visuals.length : 0
    const status = note || (count ? `Mapping desk: ${count} clips` : 'The mapping desk has no clips yet')
    useEffect(() => {
        onLiveOutput?.(node.id, 'status', status)
    }, [node.id, status, onLiveOutput])
    useEffect(() => () => onLiveOutput?.(node.id, 'status', null), [node.id, onLiveOutput])

    return null
}
