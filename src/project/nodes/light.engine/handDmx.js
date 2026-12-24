// DMX made by hand: numbers into channels, a lamp by type and address, and two lines joined. Pure: no React, no
// network. A cooked DMX value is { dmx: Map universe -> 512 levels, used: Map universe -> 512 marks, lamps }.
// A mark says who owns the channel: 0 nobody, LEVEL a light level (blackout turns it off), PLACE anything
// blackout must leave alone (a head keeps its place when the light goes out).

export const LEVEL = 1
export const PLACE = 2
export const MAX_CHANNELS = 32
const SIZE = 512

export const num = (value, fallback) => {
    const n = typeof value === 'boolean' ? Number(value) : value === '' || value === null || value === undefined ? NaN : Number(value)
    return Number.isFinite(n) ? n : fallback
}
const whole = (value, fallback, lo, hi) => Math.max(lo, Math.min(hi, Math.round(num(value, fallback))))
const unit = (value, fallback = 0) => Math.max(0, Math.min(1, num(value, fallback)))
const byte = (value) => Math.max(0, Math.min(255, Math.round(value)))

export const universeOf = (value) => whole(value, 0, 0, 32767)
/** The three numbers printed on an Art-Net box, for the one number the graph uses. */
export const netAddress = (u) => `${(u >> 8) & 127}:${(u >> 4) & 15}:${u & 15}`

// --- Lamp types. Generic ones by what they do; any other lamp is a list of channels out of its manual.
export const LAMP_TYPES = [
    { value: 'dimmer', label: 'Dimmer (1)', channels: 'dimmer' },
    { value: 'rgb', label: 'RGB (3)', channels: 'red, green, blue' },
    { value: 'rgbw', label: 'RGBW (4)', channels: 'red, green, blue, white' },
    { value: 'dimmer-rgb', label: 'Dimmer + RGB (4)', channels: 'dimmer, red, green, blue' },
    { value: 'dimmer-rgbw', label: 'Dimmer + RGBW (5)', channels: 'dimmer, red, green, blue, white' },
    { value: 'dimmer-strobe-rgbw', label: 'Dimmer, strobe, RGBW (6)', channels: 'dimmer, strobe, red, green, blue, white' },
    { value: 'head-rgbw', label: 'Moving head RGBW, 16 bit (10)', channels: 'pan, pan fine, tilt, tilt fine, dimmer, strobe, red, green, blue, white' },
    { value: 'custom', label: 'My own channel list', channels: '' }
]
const ROLES = [
    [/^(dim|dimmer|intensity|master)$/, 'dimmer'], [/^(r|red)$/, 'red'], [/^(g|green)$/, 'green'], [/^(b|blue)$/, 'blue'],
    [/^(w|white)$/, 'white'], [/^pan ?fine$/, 'pan fine'], [/^tilt ?fine$/, 'tilt fine'], [/^dimmer ?fine$/, 'dimmer fine'],
    [/^pan$/, 'pan'], [/^tilt$/, 'tilt'], [/^(strobe|shutter)$/, 'strobe']
]
const parsed = new Map()
/** "dimmer, red, -, shutter=255" -> [{ role, name, rest }]. A name we do not know, or "-", holds its rest level. */
export const lampChannels = (type, custom = '') => {
    const known = LAMP_TYPES.find((t) => t.value === type) || LAMP_TYPES[1]
    const text = known.value === 'custom' ? String(custom || '') : known.channels
    if (!parsed.has(text)) {
        if (parsed.size > 200) parsed.clear()
        parsed.set(text, text.split(/[,\n;]+/).map((part) => part.trim()).filter(Boolean).slice(0, SIZE).map((part) => {
            const [name, rest] = part.split('=').map((s) => s.trim())
            const key = name.toLowerCase().replace(/[_-]+/g, ' ').trim()
            return { role: ROLES.find(([re]) => re.test(key))?.[1] || 'rest', name: key || '-', rest: rest === undefined ? null : byte(num(rest, 0)) }
        }))
    }
    return parsed.get(text)
}

const LAMP_PORTS = [
    { id: 'dimmer', type: 'number', label: 'Dimmer', default: 1, needs: null },
    { id: 'colour', type: 'color', label: 'Colour', default: '#ffffff', needs: 'red' },
    { id: 'white', type: 'number', label: 'White', default: 0, needs: 'white' },
    { id: 'pan', type: 'number', label: 'Pan', default: 0.5, needs: 'pan' },
    { id: 'tilt', type: 'number', label: 'Tilt', default: 0.5, needs: 'tilt' },
    { id: 'strobe', type: 'number', label: 'Strobe', default: 0, needs: 'strobe' }
].map(({ needs, ...port }) => ({ needs, port }))
/** A lamp shows a joint only for what it can do. */
export const lampPorts = (values = {}) => {
    const roles = new Set(lampChannels(values.type, values.channels).map((c) => c.role))
    return LAMP_PORTS.filter(({ needs }) => !needs || roles.has(needs)).map(({ port }) => port)
}
export const channelCount = (values = {}) => whole(values.count, 4, 1, MAX_CHANNELS)
export const channelPorts = (values = {}) => {
    const start = whole(values.start, 1, 1, SIZE)
    const wide = values.bits === '16' ? 2 : 1
    return Array.from({ length: channelCount(values) }, (_, i) => ({ id: `v${i + 1}`, type: 'number', label: `Channel ${start + i * wide}`, default: 0 }))
}

const copyOf = (from) => ({
    dmx: new Map([...(from?.dmx || [])].map(([u, d]) => [u, new Uint8Array(d)])),
    used: new Map([...(from?.dmx || [])].map(([u]) => [u, from.used?.get(u) ? new Uint8Array(from.used.get(u)) : new Uint8Array(SIZE).fill(LEVEL)])),
    lamps: [...(from?.lamps || [])],
    clash: null
})
const universeIn = (out, u) => {
    if (!out.dmx.has(u)) { out.dmx.set(u, new Uint8Array(SIZE)); out.used.set(u, new Uint8Array(SIZE)) }
    return { levels: out.dmx.get(u), marks: out.used.get(u) }
}
const put = (out, u, channel, level, mark) => {
    if (channel < 1 || channel > SIZE) return
    const { levels, marks } = universeIn(out, u)
    if (marks[channel - 1] && !out.clash) out.clash = { u, channel }
    levels[channel - 1] = byte(level)
    marks[channel - 1] = mark
}

/** Numbers to channels: 0..1 as every wire here carries, or 0..255 for a person who thinks in DMX. */
export const cookChannels = (inputs, base = null) => {
    const out = copyOf(base)
    const u = universeOf(inputs.universe)
    const start = whole(inputs.start, 1, 1, SIZE)
    const top = inputs.range === '255' ? 255 : 1
    const fine = inputs.bits === '16'
    const rows = []
    for (let i = 0; i < channelCount(inputs); i++) {
        const level = Math.max(0, Math.min(1, num(inputs[`v${i + 1}`], 0) / top))
        const channel = start + i * (fine ? 2 : 1)
        if (fine) {
            const v = Math.round(level * 65535)
            put(out, u, channel, v >> 8, LEVEL); put(out, u, channel + 1, v & 255, LEVEL)
        } else put(out, u, channel, level * 255, LEVEL)
        if (channel <= SIZE) rows.push({ channel, name: '', role: 'rest', level: out.dmx.get(u)[channel - 1] })
    }
    return { ...out, rows, universe: u, over: start + channelCount(inputs) * (fine ? 2 : 1) - 1 > SIZE }
}

const rgbOf = (hex) => {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''))
    const n = m ? parseInt(m[1], 16) : 0xffffff
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
/** A lamp, or a row of the same lamp one after the other. No dimmer channel: the dimmer works on the colour. */
export const cookLamp = (inputs, base = null, name = 'Lamp') => {
    const out = copyOf(base)
    const channels = lampChannels(inputs.type, inputs.channels)
    const u = universeOf(inputs.universe)
    const start = whole(inputs.address, 1, 1, SIZE)
    const copies = whole(inputs.copies, 1, 1, SIZE)
    const roles = new Set(channels.map((c) => c.role))
    const dimmer = unit(inputs.dimmer, 1)
    const k = roles.has('dimmer') ? 1 : dimmer
    const [r, g, b] = Array.isArray(inputs.colour) ? inputs.colour.map((c) => unit(c) * 255) : rgbOf(inputs.colour)
    const white = unit(inputs.white)
    const pan = Math.round(unit(inputs.pan, 0.5) * 65535), tilt = Math.round(unit(inputs.tilt, 0.5) * 65535), dim = Math.round(dimmer * 65535)
    const wide = (role, v) => (roles.has(`${role} fine`) ? v >> 8 : v / 257)
    const level = {
        dimmer: wide('dimmer', dim), 'dimmer fine': dim & 255, red: r * k, green: g * k, blue: b * k, white: white * 255 * k,
        pan: wide('pan', pan), 'pan fine': pan & 255, tilt: wide('tilt', tilt), 'tilt fine': tilt & 255, strobe: unit(inputs.strobe) * 255
    }
    const rows = []
    let made = 0
    for (let n = 0; n < copies && channels.length; n++) {
        const at = start + n * channels.length
        if (at + channels.length - 1 > SIZE) break
        made += 1
        channels.forEach((c, i) => {
            const own = level[c.role]
            const value = c.role === 'rest' || (c.role === 'strobe' && c.rest !== null && !unit(inputs.strobe)) ? c.rest ?? 0 : own
            put(out, u, at + i, value, /^(dimmer|red|green|blue|white)/.test(c.role) ? LEVEL : PLACE)
            if (!n) rows.push({ channel: at + i, name: c.name, role: c.role, level: byte(value) })
        })
        out.lamps.push({ name: copies > 1 ? `${name} ${n + 1}` : name, u, address: at, channels })
    }
    return { ...out, rows, universe: u, over: made < copies, copies: made }
}

/** Two to four lines into one: the highest level wins, a later input lies on top, or the last to change wins. */
export const cookMerge = (list, mode = 'high', memory = {}) => {
    const lines = list.filter((l) => l?.dmx)
    if (!lines.length) return { out: null, memory: {} }
    const out = { dmx: new Map(), used: new Map(), lamps: lines.flatMap((l) => l.lamps || []), clash: null }
    const next = { was: new Map(), who: new Map() }
    lines.forEach((line, at) => {
        for (const [u, levels] of line.dmx) {
            const { levels: to, marks } = universeIn(out, u)
            const mine = line.used?.get(u)
            const was = memory.was?.get(`${at}:${u}`)
            if (mode === 'last') next.was.set(`${at}:${u}`, new Uint8Array(levels))
            if (mode === 'last' && !next.who.has(u)) next.who.set(u, memory.who?.get(u) || new Uint8Array(SIZE))
            const who = next.who.get(u)
            for (let i = 0; i < SIZE; i++) {
                const mark = mine ? mine[i] : LEVEL
                if (!mark) continue
                if (mode === 'last') {
                    if (was && was[i] !== levels[i]) who[i] = at + 1
                    if (marks[i] && who[i] !== at + 1) continue
                    to[i] = levels[i]
                } else if (mode === 'top' || !marks[i]) to[i] = levels[i]
                else if (levels[i] > to[i]) to[i] = levels[i]
                marks[i] = Math.max(marks[i], mark)
            }
        }
    })
    return { out, memory: next }
}

/** Light off, places kept. */
export const darken = (from) => {
    const dmx = new Map()
    for (const [u, levels] of from.dmx) {
        const marks = from.used?.get(u)
        dmx.set(u, levels.map((v, i) => (marks?.[i] === PLACE ? v : 0)))
    }
    return dmx
}

/** What a lamp shows, read back from the universe it sits in: { rgb, pan, tilt }. */
export const lampSeen = (lamp, dmx) => {
    const levels = dmx?.get(lamp.u)
    const get = (role) => { const i = lamp.channels.findIndex((c) => c.role === role); return i < 0 || !levels ? null : levels[lamp.address - 1 + i] }
    const k = (get('dimmer') ?? 255) / 255
    const white = get('white') || 0
    const coloured = get('red') !== null
    const rgb = coloured ? ['red', 'green', 'blue'].map((c) => Math.min(255, (get(c) || 0) + white) * k) : [255, 255, 255].map((c) => c * (get('dimmer') === null ? 0 : k))
    return { rgb: levels ? rgb : [0, 0, 0], pan: get('pan'), tilt: get('tilt') }
}

/** The first address with room for this many channels, after what these nodes already use. */
const span = (node) => {
    const v = node?.values || {}
    if (node?.typeId === 'dmx.fixture') return { u: universeOf(v.universe), from: whole(v.address, 1, 1, SIZE), size: lampChannels(v.type, v.channels).length * whole(v.copies, 1, 1, SIZE) }
    if (node?.typeId === 'dmx.channels') return { u: universeOf(v.universe), from: whole(v.start, 1, 1, SIZE), size: channelCount(v) * (v.bits === '16' ? 2 : 1) }
    return null
}
export const nextFree = (nodes, universe = 0) => nodes.reduce((free, node) => {
    const at = span(node)
    return at?.u === universe ? Math.max(free, at.from + at.size) : free
}, 1)
/** Where a copied lamp goes: { address } (or { start }) when its channels are taken and there is room, else {}. */
export const freeStart = (node, nodes) => {
    const at = span(node)
    if (!at || !nodes.some((n) => { const o = span(n); return o && o.u === at.u && o.from < at.from + at.size && at.from < o.from + o.size })) return {}
    const free = nextFree(nodes, at.u)
    return free + at.size - 1 > SIZE ? {} : { [node.typeId === 'dmx.fixture' ? 'address' : 'start']: free }
}
