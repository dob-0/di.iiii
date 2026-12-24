// ONE ear on MIDI for the whole page. The browser is asked once; every MIDI In and MIDI Control reads the same
// messages, so ten nodes hear one controller and a node hears it with its window closed. The hub also remembers
// every control it has heard (value, how often, when), which is what the cards draw and what Learn picks from.

export const MIDI_STATE = { OFF: 'off', ASKING: 'asking', READY: 'ready', EMPTY: 'empty', DENIED: 'denied', INSECURE: 'insecure', UNSUPPORTED: 'unsupported', ERROR: 'error' }
export const MIDI_STATE_TEXT = {
    off: 'not listening',
    asking: 'asking the browser for MIDI',
    ready: '',
    empty: 'no controller plugged in',
    denied: 'MIDI refused: allow it in the site settings',
    insecure: 'MIDI needs https or localhost here',
    unsupported: 'no MIDI here: use Chrome, Edge, Firefox or the di app',
    error: 'MIDI did not answer',
}

// { kind: note | cc | bend | pressure | program, channel 1..16, number, value 0..1, raw, on } or null
export const readMidi = (data) => {
    if (!data?.length) return null
    const status = data[0]
    if (status < 0x80 || status >= 0xf0 || data.length < 2) return null
    const channel = (status & 15) + 1
    const a = data[1] & 127
    const b = (data[2] ?? 0) & 127
    switch (status >> 4) {
        case 0x8: return { kind: 'note', channel, number: a, raw: 0, value: 0, on: false }
        case 0x9: return { kind: 'note', channel, number: a, raw: b, value: b / 127, on: b > 0 }
        case 0xa: return { kind: 'pressure', channel, number: a, raw: b, value: b / 127, on: b > 0 }
        case 0xb: return { kind: 'cc', channel, number: a, raw: b, value: b / 127, on: b >= 64 }
        case 0xc: return { kind: 'program', channel, number: a, raw: a, value: a / 127, on: true }
        case 0xd: return { kind: 'pressure', channel, number: -1, raw: a, value: a / 127, on: a > 0 }
        case 0xe: { const raw = a | (b << 7); return { kind: 'bend', channel, number: 0, raw, value: Math.max(-1, (raw - 8192) / 8191), on: raw !== 8192 } }
        default: return null
    }
}

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
export const controlName = (c) => {
    if (!c) return ''
    if (c.kind === 'note') return `Note ${NAMES[c.number % 12]}${Math.floor(c.number / 12) - 1}`
    if (c.kind === 'cc') return `CC ${c.number}`
    return { bend: 'Pitch bend', pressure: 'Pressure', program: 'Program' }[c.kind] || c.kind
}

export const createMidiHub = ({ nav = globalThis.navigator, secure = () => globalThis.isSecureContext !== false, now = () => performance.now() } = {}) => {
    const users = new Set()     // who needs MIDI (a mounted node); the browser is asked at the first one
    const watchers = new Set()  // fn(message)
    const changes = new Set()   // fn() on state, devices or learn
    const controls = new Map()  // `${device}|${kind}|${channel}|${number}` -> the last message, plus count
    const learning = new Map()  // node id -> fn(message)
    const inputs = new Map()    // port id -> { port, off }
    let access = null
    let state = MIDI_STATE.OFF
    let last = null
    const say = (next) => { state = next; for (const fn of changes) fn() }
    const hear = (port, data) => {
        const m = readMidi(data)
        if (!m) return
        const key = `${port.id}|${m.kind}|${m.channel}|${m.number}`
        const was = controls.get(key)
        const message = { ...m, device: port.id, deviceName: port.name || port.id, at: now(), count: (was?.count || 0) + (m.on && !was?.on ? 1 : 0) }
        controls.set(key, message)
        last = message
        // Learn takes a press or a moved control, never the release of the button that was held before it
        if (learning.size && (m.kind === 'cc' || m.on)) { const waiting = [...learning]; learning.clear(); for (const [, done] of waiting) done(message); for (const fn of changes) fn() }
        for (const fn of watchers) fn(message)
    }
    const attach = () => {
        const live = new Map([...access.inputs.values()].filter((p) => p.state !== 'disconnected').map((p) => [p.id, p]))
        for (const [id, held] of inputs) if (live.get(id) !== held.port) {
            held.off(); inputs.delete(id)
            // a pulled cable lets go of what was held, so no key stays down for ever
            for (const [key, c] of controls) if (c.device === id && c.kind === 'note' && c.on) { const up = { ...c, on: false, raw: 0, value: 0 }; controls.set(key, up); for (const fn of watchers) fn(up) }
        }
        for (const [id, port] of live) if (!inputs.has(id)) {
            const on = (event) => hear(port, event.data)
            port.addEventListener('midimessage', on)
            port.open?.()?.catch?.(() => {})
            inputs.set(id, { port, off: () => port.removeEventListener('midimessage', on) })
        }
        say(inputs.size ? MIDI_STATE.READY : MIDI_STATE.EMPTY)
    }
    const ask = async () => {
        if (access || state === MIDI_STATE.ASKING) return
        if (typeof nav?.requestMIDIAccess !== 'function') return say(secure() ? MIDI_STATE.UNSUPPORTED : MIDI_STATE.INSECURE)
        say(MIDI_STATE.ASKING)
        try {
            const got = await nav.requestMIDIAccess({ sysex: false })
            if (!users.size) return say(MIDI_STATE.OFF)
            access = got
            access.onstatechange = attach
            attach()
        } catch (error) { say(['SecurityError', 'NotAllowedError'].includes(error?.name) ? MIDI_STATE.DENIED : MIDI_STATE.ERROR) }
        return undefined
    }
    return {
        use: (id) => {
            users.add(id); ask()
            return () => {
                users.delete(id); learning.delete(id)
                if (users.size) return
                for (const held of inputs.values()) held.off()
                inputs.clear(); controls.clear(); last = null
                if (access) access.onstatechange = null
                access = null
                say(MIDI_STATE.OFF)
            }
        },
        onMessage: (fn) => { watchers.add(fn); return () => watchers.delete(fn) },
        onChange: (fn) => { changes.add(fn); return () => changes.delete(fn) },
        learn: (id, done) => { if (done) learning.set(id, done); else learning.delete(id); for (const fn of changes) fn() },
        isLearning: (id) => learning.has(id),
        state: () => state,
        last: () => last,
        devices: () => [...inputs.values()].map(({ port }) => ({ id: port.id, name: port.name || port.id })),
        controls: () => controls,
    }
}

// A device is meant by its name when its id is gone: the same controller has another id on another computer.
export const isDevice = (message, { deviceId = '', deviceName = '' } = {}) => (!deviceId && !deviceName) || message.device === deviceId || Boolean(deviceName && message.deviceName === deviceName)
export const fromWanted = (message, values = {}) => isDevice(message, values) && (!(Number(values.channel) > 0) || message.channel === Number(values.channel))
export const isControl = (message, control) => Boolean(control && message.kind === control.kind && message.channel === control.channel && message.number === control.number && isDevice(message, control))

export const midiHub = createMidiHub()
