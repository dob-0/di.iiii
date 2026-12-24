import { apiBaseUrl } from '../../../services/apiClient.js'
import { clockBeatMs, clockBeats, isClock } from '../../graph/beatClock.js'
import { signalFired } from '../edge.js'
import { LEVEL, PLACE, cookChannels, cookLamp, cookMerge, darken, universeOf } from './handDmx.js'
import { cookColour, cookLook, cookMix, cookMove, cookPatch, cookStrobe, prepareLook, prepareRig, unpatch } from './lightEngine.js'

// THE LIGHT CHAIN, running half. React says what is wired to what (LightEngineFeed hands over each node's
// resolved inputs; a light wire carries only { kind: 'light-ref', node }). This file cooks the values 40 times
// a second outside React and the card faces read them here, so a board of 200 cards never re-renders for a
// light level. Nothing runs while no light node is on the board.

export const TICK_MS = 25
// the dev server answers this one itself; an installed di answers it under its own base, like every route
const API = `${import.meta.env.DEV ? '' : apiBaseUrl}/api/light-engine`
const ref = (value) => (value?.kind === 'light-ref' ? value.node : null)
const truthy = (value) => value === true || Number(value) > 0 || (typeof value === 'string' && !['', '0', 'false', 'off', 'no'].includes(value.trim().toLowerCase()))

const nodes = new Map()   // id -> { type, inputs }
const memory = new Map()  // id -> what a node keeps between ticks (its beat, its last trigger)
const looks = new Map()   // look id -> prepared look | 'loading' | 'missing'
const heard = new Map()   // universe -> { data, packets, age, mine, rate }
const listeners = new Set()
// No show copy here: DMX made by hand needs none.
const NO_RIG = prepareRig({ fixtures: [], looks: [] })
let missingAt = 0
let network = { allowed: false, note: '' }
let routesSent = ''
let project = ''
let rig = null
let photo = null
let rigState = 'idle'
let version = 0
let results = new Map()
let clockEpoch = 0
let ticker = null
let socket = null
let socketState = 'off'
let lastTick = 0
const stats = { ticks: 0, cookMs: 0, rate: 0, since: 0, count: 0 }

const changed = () => { version += 1; for (const fn of listeners) fn() }
export const subscribeLightEngine = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
export const lightEngineVersion = () => version
export const lightRig = () => rig
export const lightPhoto = () => photo
export const lightRigState = () => rigState
export const lightResult = (id) => results.get(id) || null
export const lightHeard = () => heard
export const lightLineState = () => socketState
export const lightStats = () => stats
/** Whether this computer may send to real lamps, and what the sender says about it. */
export const lightNetwork = () => network
export const allowLightNetwork = async (on) => {
    const res = await fetch(`${API}/network`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on: Boolean(on), project }) })
    const said = await res.json().catch(() => ({}))
    network = res.ok ? { ...network, allowed: Boolean(said.allowed), note: '' } : { ...network, note: said.detail || said.error || 'This computer said no' }
    changed()
}
export const lightLookOptions = () => (rig?.looks || []).map((l, i) => ({ value: l.id, label: `${i + 1} · ${l.name}` }))

const loadRig = async () => {
    if (rigState !== 'idle') return
    rigState = 'loading'
    try {
        const res = await fetch(`${API}/rig`)
        if (!res.ok) throw new Error(String(res.status))
        rig = prepareRig(await res.json())
        rigState = 'ready'
        const img = new Image()
        img.onload = () => { photo = img }
        img.src = `${API}/photo`
    } catch { rig = NO_RIG; rigState = 'missing'; missingAt = Date.now() }
    changed()
}
const lookOf = (id) => {
    if (!id || !rig) return null
    const held = looks.get(id)
    if (held) return typeof held === 'string' ? null : held
    looks.set(id, 'loading')
    fetch(`${API}/look/${encodeURIComponent(id)}`)
        .then((res) => { if (!res.ok) throw new Error(String(res.status)); return res.json() })
        .then((raw) => { looks.set(id, prepareLook(raw, rig)); changed() })
        .catch(() => { looks.set(id, 'missing'); changed() })
    return null
}

const openLine = () => {
    if (socket || typeof WebSocket === 'undefined') return
    socketState = 'opening'
    const ws = new WebSocket(new URL(`${API}/line`, window.location.href).href.replace(/^http/, 'ws'))
    ws.binaryType = 'arraybuffer'
    socket = ws
    ws.onopen = () => { socketState = 'open'; routesSent = ''; changed() }
    ws.onclose = () => { if (socket === ws) { socket = null; socketState = 'closed'; memory.set('line', { retry: performance.now() + 1500 }); changed() } }
    ws.onmessage = (event) => {
        if (typeof event.data === 'string') {
            try { network = { ...network, ...JSON.parse(event.data) }; changed() } catch { /* not for us */ }
            return
        }
        const view = new DataView(event.data)
        for (let i = 0; i + 521 <= view.byteLength; i += 521) {
            const universe = view.getUint16(i)
            const was = heard.get(universe)
            const packets = view.getUint32(i + 2)
            const now = performance.now()
            const next = { data: new Uint8Array(event.data, i + 9, 512), packets, age: view.getUint16(i + 6), mine: view.getUint8(i + 8) === 1, rate: was?.rate || 0, from: was?.from ?? packets, fromAt: was?.fromAt ?? now }
            if (now - next.fromAt > 1000) { next.rate = Math.round((packets - next.from) / (now - next.fromAt) * 1000); next.from = packets; next.fromAt = now }
            heard.set(universe, next)
        }
    }
}

const documentNow = () => (clockEpoch > 0 ? Date.now() - clockEpoch : performance.now())

// A node's own beat count: it follows the clock, times its Speed, so turning Speed never makes the look jump.
const beatOf = (id, clock, bpm, speed, restart, now) => {
    const at = isClock(clock) ? clockBeats(clock, now) : now / (60000 / bpm)
    const m = memory.get(id)
    const fired = m && signalFired(m.restart, restart)
    const step = m ? at - m.at : 0
    const next = { at, restart, beats: !m || step < 0 || step > 4 ? at * speed : m.beats + step * speed, ms: m ? m.ms + Math.max(0, Math.min(1000, now - m.now)) * speed : now, now }
    if (fired) { next.beats = 0; next.ms = 0 }
    memory.set(id, next)
    return next
}

// Which channels the show copy's own lights hold; a head keeps its place in a blackout.
let marksFor = null, marks = null
const rigMarks = () => {
    if (marksFor === rig) return marks
    marksFor = rig
    marks = new Map(rig.universes.map((u) => [u, new Uint8Array(512)]))
    for (const f of rig.fixtures) f.channels.forEach((role, i) => { marks.get(f.universe)[f.address - 1 + i] = /^(dimmer|[rgbw]\d*$)/.test(role) ? LEVEL : PLACE })
    return marks
}
// every lamp on the board, for a view whose DMX came over the network and carries no names
const handLamps = (now, busy) => {
    const all = new Map()
    for (const [id, node] of nodes) if (node.type === 'dmx.fixture') for (const lamp of cookNode(id, now, busy)?.lamps || []) all.set(`${lamp.u}:${lamp.address}`, lamp)
    return all.size ? [...all.values()] : null
}

const cookNode = (id, now, busy) => {
    if (results.has(id)) return results.get(id)
    const node = nodes.get(id)
    if (!node || busy.has(id)) return null // a loop of wires gives nothing rather than hanging the page
    busy.add(id)
    const { type, inputs } = node
    const light = (value) => { const from = ref(value); return from ? cookNode(from, now, busy)?.light || null : null }
    const line = (value) => { const from = ref(value); const got = from ? cookNode(from, now, busy) : null; return got?.dmx ? got : null }
    let out = null
    if (type === 'light.look') {
        const number = Math.round(Number(inputs.number) || 0)
        const lookId = number > 0 ? rig.looks[Math.min(number, rig.looks.length) - 1]?.id : inputs.look || rig.looks[0]?.id
        const look = lookOf(lookId)
        const speed = Math.max(0, Math.min(4, Number(inputs.speed ?? 1)))
        const bpm = isClock(inputs.clock) ? 60000 / clockBeatMs(inputs.clock) : look?.bpm || rig.bpm || 120
        const beat = beatOf(id, inputs.clock, bpm, Number.isFinite(speed) ? speed : 1, inputs.restart, now)
        out = { light: look ? cookLook(rig, look, beat.beats, beat.ms) : null, look: look || null, state: looks.get(lookId) === 'missing' ? 'missing' : look ? 'ready' : 'loading', beats: beat.beats, bpm: bpm * speed }
    } else if (type === 'light.colour') {
        const from = light(inputs.light)
        out = { light: from && cookColour(rig, from, { colour: inputs.colour, white: inputs.white, mix: inputs.mix ?? 1 }) }
    } else if (type === 'light.move') {
        const from = light(inputs.light)
        out = { light: from && cookMove(rig, from, { size: inputs.size ?? 1 }) }
    } else if (type === 'light.strobe') {
        const from = light(inputs.light)
        const bpm = isClock(inputs.clock) ? 60000 / clockBeatMs(inputs.clock) : 120
        const beats = isClock(inputs.clock) ? clockBeats(inputs.clock, now) : now / 500
        out = { light: from && cookStrobe(rig, from, { on: truthy(inputs.on), rate: inputs.rate ?? 4, length: inputs.length ?? 0.5, own: inputs.own !== false }, beats, bpm), on: truthy(inputs.on) }
    } else if (type === 'light.mix') {
        const a = light(inputs.a)
        const b = light(inputs.b)
        out = { light: a || b ? cookMix(rig, a, b, { mix: inputs.mix ?? 0, level: inputs.level ?? 1 }) : null }
    } else if (type === 'light.patch') {
        const from = light(inputs.light)
        out = { light: from, dmx: from && cookPatch(rig, from), used: rigMarks() }
    } else if (type === 'dmx.channels') {
        out = cookChannels(inputs, line(inputs.more))
    } else if (type === 'dmx.fixture') {
        out = cookLamp(inputs, line(inputs.more), node.name || 'Lamp')
    } else if (type === 'dmx.merge') {
        const made = cookMerge([inputs.a, inputs.b, inputs.c, inputs.d].map(line), inputs.mode, memory.get(id))
        memory.set(id, made.memory)
        out = made.out || { dmx: null }
    } else if (type === 'device.dmx.universe.out') {
        const from = line(inputs.dmx)
        const on = truthy(inputs.on) && !inputs.bypassed
        const m = memory.get(id) || {}
        const offAt = on ? 0 : m.on ? now : m.offAt || 0
        memory.set(id, { on, offAt })
        // turned off: the lamps are told to go dark for half a second, then the line goes quiet
        const leaving = !on && inputs.stop !== 'hold' && offAt && now - offAt < 500
        const dark = truthy(inputs.blackout) || leaving
        out = { dmx: from && (dark ? darken(from) : from.dmx), used: from?.used, lamps: from?.lamps, on: on || leaving, dark, hold: inputs.stop === 'hold', bypassed: Boolean(inputs.bypassed), universe: universeOf(inputs.universe), by: inputs.by || 'test', to: String(inputs.to || '').trim(), rate: inputs.rate ?? 40 }
    } else if (type === 'device.dmx.universe.in') {
        const only = Math.round(Number(inputs.universe) || 0)
        const got = new Map()
        for (const [u, h] of heard) if (!only || u === only) got.set(u, h.data)
        out = { dmx: got.size ? got : null, universe: only, alive: [...heard].some(([u, h]) => (!only || u === only) && h.age < 1000) }
    } else if (type === 'light.view') {
        const from = line(inputs.dmx)
        out = { light: from ? unpatch(rig, from.dmx) : light(inputs.dmx), dmx: from?.dmx || null, lamps: from?.lamps?.length ? from.lamps : rig.view ? null : handLamps(now, busy) }
    }
    busy.delete(id)
    results.set(id, out)
    return out
}

// the channels that are not light (a head's place), as bits: the sender leaves them alone when it goes dark
const keepBits = (marks) => {
    const bits = new Uint8Array(64)
    marks?.forEach((m, i) => { if (m === PLACE) bits[i >> 3] |= 1 << (i & 7) })
    return Array.from(bits, (b) => b.toString(16).padStart(2, '0')).join('')
}

const packets = () => {
    const send = new Map()
    const routes = []
    const lines = []
    for (const [id, node] of nodes) {
        if (node.type !== 'device.dmx.universe.out') continue
        const r = results.get(id)
        if (!r?.on || !r.dmx) continue
        const mine = []
        for (const [u, data] of r.dmx) {
            if (r.universe && u !== r.universe) continue
            // one node drives a universe: a second one is told so on its card and does not send it
            if (send.has(u)) { r.taken = u; continue }
            send.set(u, data)
            mine.push(u)
            lines.push({ u, hold: r.hold, keep: keepBits(r.used?.get(u)) })
        }
        if (r.by !== 'test' && mine.length) routes.push({ universes: mine, by: r.by, to: r.to, rate: r.rate })
    }
    return { send, routes: JSON.stringify({ project, routes, lines }) }
}

export const tickLightEngine = (now = documentNow()) => {
    if (!rig) return
    const t = performance.now()
    results = new Map()
    for (const id of nodes.keys()) cookNode(id, now, new Set())
    const { send, routes } = packets()
    const onLine = [...nodes.values()].some((n) => n.type.startsWith('device.dmx.universe.'))
    if (onLine && !socket && !(memory.get('line')?.retry > t)) openLine()
    if (socket?.readyState === 1 && routes !== routesSent) { socket.send(routes); routesSent = routes }
    if (send.size && socket?.readyState === 1 && socket.bufferedAmount < 128 * 1024) {
        const buf = new Uint8Array(send.size * 514)
        let i = 0
        for (const [u, data] of send) { buf[i] = u >> 8; buf[i + 1] = u & 255; buf.set(data, i + 2); i += 514 }
        socket.send(buf)
    }
    // a packet's age keeps growing here when the line goes quiet, so In can say "no signal"
    for (const h of heard.values()) h.age += lastTick ? t - lastTick : 0
    lastTick = t
    stats.ticks += 1
    stats.count += 1
    stats.cookMs += (performance.now() - t - stats.cookMs) * 0.1
    if (t - stats.since > 1000) { stats.rate = Math.round(stats.count / (t - stats.since) * 1000); stats.count = 0; stats.since = t }
}

// A worker's timer keeps its pace when the window is hidden; a page's own timer drops to once a second.
const startTicker = () => {
    if (ticker || typeof window === 'undefined') return
    let worker = null
    let timer = null
    try {
        const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${TICK_MS})`], { type: 'text/javascript' }))
        worker = new Worker(url)
        worker.onmessage = () => tickLightEngine()
        worker.onerror = () => { worker = null; timer ??= setInterval(() => tickLightEngine(), TICK_MS) }
        URL.revokeObjectURL(url)
    } catch { timer = setInterval(() => tickLightEngine(), TICK_MS) }
    ticker = () => { worker?.terminate(); clearInterval(timer) }
}
const stopTicker = () => {
    ticker?.(); ticker = null; lastTick = 0
    const ws = socket; socket = null; socketState = 'off'; ws?.close()
    heard.clear(); memory.clear(); results = new Map()
}

/** What the graph is now: [{ id, type, inputs }]. An empty list stops everything, the line included. */
export const setLightGraph = (list, { epoch = 0, projectId = '' } = {}) => {
    clockEpoch = epoch
    project = projectId || ''
    const keep = new Set(list.map((n) => n.id))
    for (const id of nodes.keys()) if (!keep.has(id)) { nodes.delete(id); memory.delete(id) }
    for (const { id, type, inputs, name } of list) nodes.set(id, { type, inputs, name })
    if (!list.length) return stopTicker()
    if (rigState === 'missing' && Date.now() - missingAt > 10000) rigState = 'idle'
    if (rigState === 'idle') loadRig()
    startTicker()
    return undefined
}
export const lightNode = (id) => nodes.get(id) || null
