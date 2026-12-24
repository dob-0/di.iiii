import { motionLevel } from '../../../rigbuild/lookMotion.js'

// THE LIGHT CHAIN, pure half. A light frame is one flat list of channel values, one slot per channel of
// every light in the rig, in patch order. Look makes a frame; Colour, Move, Strobe and Mix each take one
// and give one; Patch lays it out as DMX universes. No React, no network, no clock of its own: the store
// (lightEngineStore.js) cooks this 40 times a second, a test cooks it at any beat it likes.
//
// Look playback is the desk's own rule (serverXR/src/lighting/looks.js evalLook), checked against it in
// lightEngine.test.js: same steps, same ease, same rounding.

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const byte = (v) => clamp(Math.round(v), 0, 255)
export const MAX_FLASH_HZ = 20 // what the pixel bars' own shutter does at its fastest

// rig: { fixtures: [{ id, name, universe, address, channels: [role], defaults: {role: n}, panTrim, tiltTrim }] }
export const prepareRig = (raw) => {
    let size = 0
    const fixtures = (raw?.fixtures || []).map((f) => {
        const at = {}
        f.channels.forEach((role, i) => { at[role] = size + i })
        const cells = []
        for (let k = 1; at[`r${k}`] !== undefined; k++) cells.push([at[`r${k}`], at[`g${k}`], at[`b${k}`], at[`w${k}`] ?? -1])
        const out = { ...f, start: size, at, cells }
        size += f.channels.length
        return out
    })
    const rest = new Uint8Array(size)
    for (const f of fixtures) f.channels.forEach((role, i) => { rest[f.start + i] = f.defaults?.[role] ?? 0 })
    return { ...raw, fixtures, size, rest, universes: [...new Set(fixtures.map((f) => f.universe))].sort((a, b) => a - b) }
}

// look on the wire: { id, name, measure, bpm, blend, phase, order: [fixture index], widths, transitions, motion,
// data: base64 of Int16 steps x size } where -1 = "this step does not set it".
export const prepareLook = (raw, rig) => {
    const bytes = Uint8Array.from(atob(raw.data), (c) => c.charCodeAt(0))
    const data = new Int16Array(bytes.buffer)
    const total = raw.widths.reduce((a, b) => a + b, 0)
    // where each head sits on average over the loop: Move scales around it
    const centre = new Map()
    for (const f of rig.fixtures) for (const axis of ['pan', 'tilt']) {
        const i = f.at[axis]
        if (i === undefined) continue
        const fine = f.at[`${axis}_fine`]
        let sum = 0
        let weight = 0
        raw.widths.forEach((w, s) => {
            const v = data[s * rig.size + i]
            if (v < 0) return
            sum += w * (v * 256 + Math.max(0, fine === undefined ? 0 : data[s * rig.size + fine]))
            weight += w
        })
        if (weight) centre.set(i, sum / weight)
    }
    return { ...raw, data, total, centre }
}

const ease = (t) => (1 - Math.cos(clamp(t, 0, 1) * Math.PI)) / 2
const stepAt = (look, pos) => {
    const n = look.widths.length
    if (n === 1) return [0, 0, 0]
    let acc = 0
    for (let i = 0; i < n; i++) {
        const w = look.widths[i] / look.total
        if (pos < acc + w || i === n - 1) {
            const tr = look.transitions[i]
            if (tr <= 0) return [i, i, 0]
            const u = w > 0 ? (pos - acc) / w : 0
            const raw = (u - (1 - tr)) / tr
            return [i, (i + 1) % n, u <= 1 - tr ? 0 : look.blend === 'linear' ? clamp(raw, 0, 1) : ease(raw)]
        }
        acc += w
    }
    return [0, 0, 0]
}

export const emptyFrame = (rig) => ({ v: Uint8Array.from(rig.rest), centre: new Map() })

export const cookLook = (rig, look, beats, ms = 0) => {
    const out = emptyFrame(rig)
    if (!look) return out
    out.centre = look.centre
    const loop = beats / look.measure
    let held = null
    look.order.forEach((index, k) => {
        const f = rig.fixtures[index]
        if (!f) return
        if (!held || look.phase) {
            const p = (loop + (look.order.length > 1 ? k / look.order.length : 0) * (look.phase / 360)) % 1
            held = stepAt(look, p < 0 ? p + 1 : p)
        }
        const [a, b, t] = held
        for (let i = f.start; i < f.start + f.channels.length; i++) {
            const va = look.data[a * rig.size + i]
            const vb = look.data[b * rig.size + i]
            if (va < 0 && vb < 0) continue
            const from = va < 0 ? vb : va
            out.v[i] = byte(from + ((vb < 0 ? va : vb) - from) * t)
        }
    })
    if (look.motion?.depth > 0) {
        const byId = new Map(rig.fixtures.map((f) => [f.id, f]))
        look.motion.units.forEach((u, i) => {
            const f = byId.get(u.id)
            if (f) scaleLevel(out.v, f, motionLevel({ ...look.motion, enabled: true, exclude: [], epoch: 0 }, u, i, look.motion.units.length, ms) / 255)
        })
    }
    return out
}

const scaleLevel = (v, f, k) => {
    const d = f.at.dimmer
    if (d === undefined) return
    const exact = clamp((v[d] + (f.at.dimmer_fine === undefined ? 0 : v[f.at.dimmer_fine] / 256)) * k, 0, 255)
    v[d] = Math.floor(exact)
    if (f.at.dimmer_fine !== undefined) v[f.at.dimmer_fine] = Math.floor((exact - v[d]) * 256)
}

const HEX = /^#?([0-9a-f]{6})$/i
export const hexRgb = (hex) => {
    const m = HEX.exec(String(hex || '').trim())
    return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : null
}

// Every cell is a colour part plus a white part. Colour repaints the first, White the second; an empty one
// leaves its part exactly as it was made, so a Colour node with nothing picked changes nothing.
export const cookColour = (rig, input, { colour, white, mix = 1 }) => {
    const c = hexRgb(colour)
    const w = hexRgb(white)
    const m = clamp(Number(mix), 0, 1)
    if ((!c && !w) || !(m > 0)) return input
    const out = { ...input, v: Uint8Array.from(input.v) }
    // A light with no colour in it at all takes the colour as a whole; picking pink on a white look makes it pink.
    const allWhite = Boolean(c) && !w && !rig.fixtures.some((f) => f.cells.some(([ri, gi, bi]) => Math.max(input.v[ri], input.v[gi], input.v[bi]) - Math.min(input.v[ri], input.v[gi], input.v[bi]) > 2))
    for (const f of rig.fixtures) for (const [ri, gi, bi, wi] of f.cells) {
        const r = input.v[ri], g = input.v[gi], b = input.v[bi], ww = wi < 0 ? 0 : input.v[wi]
        if (!(r || g || b || ww)) continue
        if (allWhite) {
            const level = Math.max(r, g, b, ww) / 255
            ;[ri, gi, bi].forEach((at, i) => { out.v[at] = byte(input.v[at] + (c[i] * level - input.v[at]) * m) })
            if (wi >= 0) out.v[wi] = byte(ww * (1 - m))
            continue
        }
        const low = Math.min(r, g, b)
        const rgb = [r - low, g - low, b - low]
        const level = Math.max(...rgb) / 255
        const tint = c ? c.map((x) => x * level) : rgb
        const pale = w ? w.map((x) => x * Math.max(low, ww) / 255) : [low, low, low]
        const to = tint.map((x, i) => x + pale[i])
        out.v[ri] = byte(r + (to[0] - r) * m)
        out.v[gi] = byte(g + (to[1] - g) * m)
        out.v[bi] = byte(b + (to[2] - b) * m)
        if (wi >= 0 && w) out.v[wi] = byte(ww * (1 - m))
    }
    return out
}

// Size 1 = as made, 0 = every head stands still at the middle of its own path. Never above 1: the path of a
// look is tested in the room, a bigger one is not.
export const cookMove = (rig, input, { size = 1 }) => {
    const k = clamp(Number(size), 0, 1)
    if (k === 1 || !input.centre.size) return input
    const out = { ...input, v: Uint8Array.from(input.v) }
    for (const f of rig.fixtures) for (const axis of ['pan', 'tilt']) {
        const i = f.at[axis]
        const mid = input.centre.get(i)
        if (mid === undefined) continue
        const fine = f.at[`${axis}_fine`]
        const p = clamp(Math.round(mid + (input.v[i] * 256 + (fine === undefined ? 0 : input.v[fine]) - mid) * k), 0, 65535)
        out.v[i] = p >> 8
        if (fine !== undefined) out.v[fine] = p & 255
    }
    return out
}

export const flashesPerBeat = (rate, bpm) => Math.min(Math.max(0, Number(rate) || 0), MAX_FLASH_HZ * 60 / Math.max(1, bpm))
export const cookStrobe = (rig, input, { on = false, rate = 4, length = 0.5, own = true }, beats = 0, bpm = 120) => {
    const cut = own === false
    if (!on && !cut) return input
    const out = { ...input, v: Uint8Array.from(input.v) }
    const n = flashesPerBeat(rate, bpm)
    const open = !on || !n || (((beats * n) % 1) + 1) % 1 < clamp(Number(length), 0.05, 0.95)
    for (const f of rig.fixtures) {
        if (cut && f.at.strobe !== undefined) out.v[f.at.strobe] = 0
        if (!open) scaleLevel(out.v, f, 0)
    }
    return out
}

// Levels and colours fade; heads and every other wheel fade as one 16-bit place, so a crossfade never jumps.
export const cookMix = (rig, a, b, { mix = 0, level = 1 }) => {
    const k = b ? clamp(Number(mix), 0, 1) : 0
    const master = clamp(Number(level), 0, 1)
    const from = a || b || emptyFrame(rig)
    if ((k === 0 || !b) && master === 1) return from
    const to = b || from
    const out = { v: Uint8Array.from(from.v), centre: new Map(from.centre) }
    if (k > 0) {
        for (let i = 0; i < rig.size; i++) out.v[i] = byte(from.v[i] + (to.v[i] - from.v[i]) * k)
        for (const [i, mid] of to.centre) out.centre.set(i, (from.centre.get(i) ?? mid) * (1 - k) + mid * k)
        for (const f of rig.fixtures) {
            for (const role of ['pan', 'tilt', 'dimmer']) {
                const i = f.at[role], j = f.at[`${role}_fine`]
                if (i === undefined || j === undefined) continue
                const p = Math.round((from.v[i] * 256 + from.v[j]) * (1 - k) + (to.v[i] * 256 + to.v[j]) * k)
                out.v[i] = p >> 8
                out.v[j] = p & 255
            }
            // a shutter does not fade: it belongs to whichever look is stronger
            for (const role of ['strobe', 'shutter']) if (f.at[role] !== undefined) out.v[f.at[role]] = (k < 0.5 ? from : to).v[f.at[role]]
        }
    }
    if (master < 1) for (const f of rig.fixtures) scaleLevel(out.v, f, master)
    return out
}

const trimmed = (v, i, j, trim) => {
    const fine = j === undefined ? 0 : v[j]
    const whole = Math.trunc(trim)
    const base = clamp(v[i] + whole, 0, 255) * 256 + fine
    return clamp(base + Math.round((trim - whole) * 256), fine, 255 * 256 + fine)
}
export const cookPatch = (rig, input) => {
    const out = new Map(rig.universes.map((u) => [u, new Uint8Array(512)]))
    for (const f of rig.fixtures) {
        const u = out.get(f.universe)
        u.set(input.v.subarray(f.start, f.start + f.channels.length), f.address - 1)
        for (const axis of ['pan', 'tilt']) {
            const trim = Number(f[`${axis}Trim`]) || 0
            const i = f.at[axis], j = f.at[`${axis}_fine`]
            if (!trim || i === undefined) continue
            const p = trimmed(input.v, i, j, trim)
            u[f.address - 1 + i - f.start] = p >> 8
            if (j !== undefined) u[f.address - 1 + j - f.start] = p & 255
        }
    }
    return out
}

// The other way: what arrived on the wire, back to lights, with each head's own correction taken off again.
export const unpatch = (rig, dmx) => {
    const out = emptyFrame(rig)
    for (const f of rig.fixtures) {
        const u = dmx.get(f.universe)
        if (!u) continue
        out.v.set(u.subarray(f.address - 1, f.address - 1 + f.channels.length), f.start)
        for (const axis of ['pan', 'tilt']) {
            const trim = Number(f[`${axis}Trim`]) || 0
            const i = f.at[axis], j = f.at[`${axis}_fine`]
            if (!trim || i === undefined) continue
            const p = clamp(out.v[i] * 256 + (j === undefined ? 0 : out.v[j]) - Math.round(trim * 256), 0, 65535)
            out.v[i] = p >> 8
            if (j !== undefined) out.v[j] = p & 255
        }
    }
    return out
}

// The colour an eye sees in each cell now, 0..255 rgb, with the lamp's own dimmer and its own shutter flashing.
export const shutterOpen = (value, ms) => {
    if (!(value > 3)) return true
    const hz = 1 + (Math.min(103, value) - 4) / 99 * 19
    return (ms / 1000 * hz) % 1 < 0.5
}
export const seenCells = (f, v, ms) => {
    const d = f.at.dimmer === undefined ? 1 : v[f.at.dimmer] / 255
    const k = f.at.strobe !== undefined && !shutterOpen(v[f.at.strobe], ms) ? 0 : d
    return f.cells.map(([r, g, b, w]) => {
        const white = w < 0 ? 0 : v[w]
        return [Math.min(255, v[r] + white) * k, Math.min(255, v[g] + white) * k, Math.min(255, v[b] + white) * k]
    })
}
