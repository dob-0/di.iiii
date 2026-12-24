import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { cookColour, cookLook, cookMix, cookMove, cookPatch, cookStrobe, prepareLook, prepareRig, unpatch } from './lightEngine.js'

const require = createRequire(import.meta.url)
const { evalLook } = require('../../../../serverXR/src/lighting/looks.js')

const HEAD = ['pan', 'pan_fine', 'tilt', 'tilt_fine', 'dimmer', 'r1', 'g1', 'b1', 'w1', 'r2', 'g2', 'b2', 'w2']
const BAR = ['tilt', 'dimmer', 'dimmer_fine', 'strobe', 'r1', 'g1', 'b1', 'w1']
const rig = prepareRig({
    fixtures: [
        { id: 'h1', name: 'H1', universe: 2, address: 1, channels: HEAD, tiltTrim: -1.5 },
        { id: 'h2', name: 'H2', universe: 2, address: 20, channels: HEAD, panTrim: 2 },
        { id: 'b1', name: 'B1', universe: 3, address: 500, channels: BAR },
    ],
})
const step = (width, transition, values) => ({ width, transition, values })
const SHOW = {
    fixtures: ['b1', 'h1', 'h2'], measure: 4, phase: 90, spatial: 'patch',
    steps: [
        step(1, 1, { h1: { pan: 100, pan_fine: 200, tilt: 120, dimmer: 255, r1: 255, b1: 110 }, h2: { pan: 30, tilt: 90, dimmer: 40, w1: 255 }, b1: { dimmer: 200, dimmer_fine: 9, strobe: 60, r1: 255, b1: 110 } }),
        step(2, 0.5, { h1: { pan: 140, pan_fine: 0, tilt: 60, dimmer: 0, r1: 0, b1: 0 }, h2: { pan: 90, tilt: 10, dimmer: 255, w1: 0, r2: 90 }, b1: { dimmer: 0, strobe: 0, r1: 40, b1: 200 } }),
        step(1, 0, { h1: { pan: 10, tilt: 200, dimmer: 128, g2: 77 }, h2: { dimmer: 3 }, b1: { dimmer: 255, w1: 33 } }),
    ],
}
const packed = (look) => {
    const data = new Int16Array(rig.size * look.steps.length).fill(-1)
    look.steps.forEach((s, i) => {
        for (const f of rig.fixtures) for (const [role, v] of Object.entries(s.values[f.id] || {})) data[i * rig.size + f.at[role]] = v
    })
    const bytes = String.fromCharCode(...new Uint8Array(data.buffer))
    return prepareLook({ id: 'x', name: 'x', measure: look.measure, phase: look.phase, blend: look.blend, order: look.fixtures.map((id) => rig.fixtures.findIndex((f) => f.id === id)), widths: look.steps.map((s) => s.width), transitions: look.steps.map((s) => s.transition), data: btoa(bytes) }, rig)
}
const at = (frame, id, role) => { const f = rig.fixtures.find((x) => x.id === id); return frame.v[f.at[role]] }

describe('the light chain', () => {
    it('plays a look exactly as the desk does, at every beat, for both eases and a spread start', () => {
        for (const look of [SHOW, { ...SHOW, phase: 0 }, { ...SHOW, blend: 'linear' }]) {
            const mine = packed(look)
            for (let beat = 0; beat < 9; beat += 0.137) {
                const theirs = evalLook(look, rig.fixtures, beat * 500)
                const frame = cookLook(rig, mine, beat)
                expect(theirs.size).toBe(3)
                for (const f of rig.fixtures) for (const [role, v] of Object.entries(theirs.get(f.id))) expect([beat, f.id, role, at(frame, f.id, role)]).toEqual([beat, f.id, role, Math.max(0, Math.min(255, Math.round(v)))])
            }
        }
    })
    it('changes nothing while every node stands at neutral', () => {
        const from = cookLook(rig, packed(SHOW), 1.3)
        const out = cookMix(rig, cookStrobe(rig, cookMove(rig, cookColour(rig, from, { colour: '', white: '', mix: 1 }), { size: 1 }), { on: false, own: true }), null, { mix: 0, level: 1 })
        expect(out.v).toEqual(from.v)
    })
    it('repaints the colour and keeps the white', () => {
        const from = cookLook(rig, packed({ ...SHOW, phase: 0 }), 0)
        const out = cookColour(rig, from, { colour: '#00ff00', white: '' })
        expect([at(out, 'h1', 'r1'), at(out, 'h1', 'g1'), at(out, 'h1', 'b1')]).toEqual([0, 255, 0])
        expect(at(out, 'h2', 'w1')).toBe(at(from, 'h2', 'w1'))
        const half = cookColour(rig, from, { colour: '#00ff00', mix: 0.5 })
        expect(at(half, 'h1', 'r1')).toBe(128)
    })
    it('size 0 holds every head at the middle of its own path', () => {
        const look = packed(SHOW)
        const a = cookMove(rig, cookLook(rig, look, 0.2), { size: 0 })
        const b = cookMove(rig, cookLook(rig, look, 2.7), { size: 0 })
        for (const id of ['h1', 'h2']) for (const role of ['pan', 'pan_fine', 'tilt', 'tilt_fine']) expect(at(a, id, role)).toBe(at(b, id, role))
        expect(cookMove(rig, cookLook(rig, look, 0.2), { size: 9 }).v).toEqual(cookLook(rig, look, 0.2).v)
    })
    it('strobes by the dimmer, never faster than the lamps can, and leaves a shutter it does not know alone', () => {
        const from = cookLook(rig, packed({ ...SHOW, phase: 0 }), 0)
        expect(at(cookStrobe(rig, from, { on: true, rate: 2, length: 0.5 }, 0.1, 120), 'h1', 'dimmer')).toBe(255)
        expect(at(cookStrobe(rig, from, { on: true, rate: 2, length: 0.5 }, 0.3, 120), 'h1', 'dimmer')).toBe(0)
        let flips = 0
        let was = null
        for (let i = 0; i < 4000; i++) { const v = at(cookStrobe(rig, from, { on: true, rate: 999 }, i / 2000, 120), 'h1', 'dimmer') > 0; if (v && was === false) flips++; was = v }
        expect(flips).toBeLessThanOrEqual(20)
        expect(at(cookStrobe(rig, from, { own: false }), 'b1', 'strobe')).toBe(0)
    })
    it('patches to the right channels with each head trimmed, and back again', () => {
        const from = cookLook(rig, packed({ ...SHOW, phase: 0 }), 0)
        const dmx = cookPatch(rig, from)
        expect([...dmx.keys()]).toEqual([2, 3])
        expect(dmx.get(2)[4]).toBe(255)
        expect(dmx.get(2)[2] * 256 + dmx.get(2)[3]).toBe(at(from, 'h1', 'tilt') * 256 + at(from, 'h1', 'tilt_fine') - 384)
        expect(dmx.get(3)[500]).toBe(200)
        expect(unpatch(rig, dmx).v).toEqual(from.v)
    })
    it('fades two looks and pulls a level down smoothly', () => {
        const a = cookLook(rig, packed({ ...SHOW, phase: 0 }), 0)
        const b = cookLook(rig, packed({ ...SHOW, phase: 0 }), 1)
        const mid = cookMix(rig, a, b, { mix: 0.5 })
        const p = (f) => at(f, 'h1', 'pan') * 256 + at(f, 'h1', 'pan_fine')
        expect(p(mid)).toBe(Math.round((p(a) + p(b)) / 2))
        expect(at(cookMix(rig, a, null, { level: 0.5 }), 'h1', 'dimmer')).toBe(127)
    })
})
