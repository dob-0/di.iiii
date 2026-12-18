import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createThrottledSender } from '../utils/dmxRigClient.js'
import { signalFired } from '../../project/nodes/edge.js'
import { createFlashHold, namesByLane } from '../utils/flashHold.js'
import { readLfo, withLfo } from '../../map/paramLfo.js'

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
// - Sound (a Sound node's): every clip's opacity follows the bass, from Lowest
//   up to the clip's own opacity — an opacity LFO with the wave 'sound', run by
//   the page that draws (paramLfo.js), so the picture pumps with the kick and
//   the document is written once, not 30 times a second. Any clip, Flat or a
//   video. Unwired again: the sound LFOs come off.
// - Blackout held: the screen is black (and a new Clip waits); let go: the clip
//   comes back — Clip N, or what was playing before.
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

// The opacity LFO a Sound wire asks for: down to `lowest`, top on a kick.
export const soundLfoOf = (lowest) => ({ on: true, wave: 'sound', beats: 1, depth: Math.round((1 - lowest) * 1000) / 1000 })
const isSoundLfo = (raw) => readLfo(raw)?.wave === 'sound'
const sameLfo = (raw, want) => {
    const lfo = readLfo(raw)
    return Boolean(lfo?.on) && lfo.wave === want.wave && Math.abs(lfo.depth - want.depth) < 1e-3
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

    // Blackout held (kept in an effect below; read by play).
    const blackRef = useRef(false)

    // ---- play: a new number, Go, or back from a blackout ({ restore: id })
    const play = useCallback((n) => {
        const ms = msRef.current
        if (n && typeof n === 'object') {
            const id = String(n.restore || '')
            if (blackRef.current) return
            if (ms?.playing !== id) applyOps?.([{ type: 'setMappingState', payload: { patch: { playing: id } } }])
            setNote(id ? 'Back from black' : 'Black')
            return
        }
        const k = Math.round(Number(n))
        if (!Number.isFinite(k) || k < 0) return
        if (blackRef.current && k !== 0) { setNote(`Black (held): clip ${k} waits`); return }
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
        // While black is held a new clip waits for the let-go (which plays it).
        if (blackRef.current) return
        if (changed || signalFired(goWas, go)) clipSender.current?.(clip)
    }, [clip, go])

    // ---- blackout: held = black, let go = Clip N, or what played before
    const black = Boolean(inputs?.blackout)
    const lastBlack = useRef(black)
    const beforeBlack = useRef('')
    useEffect(() => {
        const was = lastBlack.current
        lastBlack.current = black
        if (black === was) return
        if (black) {
            beforeBlack.current = msRef.current?.playing || ''
            clipSender.current?.(0)
            blackRef.current = true
            return
        }
        blackRef.current = false
        const k = Math.round(Number(clip))
        clipSender.current?.(Number.isFinite(k) && k >= 1 ? k : { restore: beforeBlack.current })
    }, [black, clip])

    // ---- sound: every clip's opacity follows the bass (written once a clip)
    const sound = inputs?.sound
    const lowest = sound && typeof sound === 'object' && Number.isFinite(Number(sound.lowest))
        ? Math.min(1, Math.max(0, Number(sound.lowest))) : null
    const following = useRef(false)
    const asked = useRef(new Map()) // visualId → when its LFO was last sent
    const visuals = mappingState?.visuals
    useEffect(() => {
        const list = Array.isArray(visuals) ? visuals : []
        if (lowest === null) {
            if (!following.current) return
            following.current = false
            asked.current.clear()
            const off = list.filter((v) => v?.id && isSoundLfo(v.lfo?.opacity))
                .map((v) => ({ type: 'setMappingVisual', payload: { visualId: v.id, patch: { lfo: withLfo(v.lfo, 'opacity', null) } } }))
            if (off.length) applyOps?.(off)
            return
        }
        following.current = true
        const want = soundLfoOf(lowest)
        const now = Date.now()
        const on = list.filter((v) => v?.id && !sameLfo(v.lfo?.opacity, want)
            && now - (asked.current.get(v.id) ?? -Infinity) > PENDING_MS)
        on.forEach((v) => asked.current.set(v.id, now))
        if (on.length) {
            applyOps?.(on.map((v) => ({ type: 'setMappingVisual', payload: { visualId: v.id, patch: { lfo: withLfo(v.lfo, 'opacity', want) } } })))
        }
    }, [lowest, visuals, applyOps])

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
