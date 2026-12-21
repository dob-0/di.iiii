// Audit 12-21 (N10948): previews and defaults show only what the project holds, never one venue's rig or an invented tempo.
import { describe, it, expect } from 'vitest'
import { deskRigPoints } from './resolvePreview.js'
import { NODE_TYPES } from '../../../project/nodeRegistry.js'
import { computeOutput } from '../../../project/nodes/light.decode/runtime.js'

describe('no made-up values', () => {
    it('the desk card draws only this project\'s patched Fixture Decode nodes, in patch order', () => {
        const nodes = [
            { id: 'a', typeId: 'light.decode', values: { profile: 'MovingBar43', universe: 5, address: 44 } },
            { id: 'b', typeId: 'light.decode', values: { profile: 'MovingBar43', universe: 5, address: 1 } },
            { id: 'c', typeId: 'light.decode', values: { trim: 1 } },
            { id: 'd', typeId: 'geom.cube', values: {} },
        ]
        expect(deskRigPoints(nodes)).toEqual([
            { profile: 'MovingBar43', universe: 5, address: 1 },
            { profile: 'MovingBar43', universe: 5, address: 44 },
        ])
        expect(deskRigPoints([])).toEqual([])
    })

    it('a new Fixture Decode is born unpatched, not with one venue\'s fixture and universe', () => {
        const defaults = NODE_TYPES['light.decode'].defaultValues
        expect(defaults.profile).toBeUndefined()
        expect(defaults.universe).toBeUndefined()
        expect(defaults.address).toBeUndefined()
    })
})

describe('an unpatched Fixture Decode stays dark', () => {
    it('reads no fixture from a live frame until it is patched', () => {
        const frame = { universes: { 4: new Array(512).fill(255) } }
        const input = (id) => (id === 'dmx' ? frame : undefined)
        const unpatched = { id: 'u', typeId: 'light.decode', values: { trim: 1 } }
        expect(computeOutput(unpatched, 'dimmer', { input, context: {} })).toBe(0)
        const patched = { id: 'p', typeId: 'light.decode', values: { profile: 'MovingBar43', universe: 4, address: 1, trim: 1 } }
        expect(computeOutput(patched, 'dimmer', { input, context: {} })).toBeGreaterThan(0)
    })
})

// A 2D context that records the words drawn and the lamp cells filled.
const recordingCtx = () => {
    const texts = []
    const rects = []
    const ctx = new Proxy({ canvas: { width: 184, height: 104 } }, {
        get(target, key) {
            if (key in target) return target[key]
            if (key === 'fillText') return (t) => texts.push(String(t))
            if (key === 'fillRect') return (...a) => rects.push(a)
            if (key === 'measureText') return (t) => ({ width: String(t).length * 6 })
            return () => {}
        },
        set(target, key, value) { target[key] = value; return true },
    })
    return { ctx, texts, rects }
}

describe('the Light Desk card draws only what the project holds', async () => {
    const { drawRigPreview } = await import('./rigPreviewCanvas.js')
    it('an empty project: no lamps drawn, 0/0, no invented tempo', () => {
        const { ctx, texts } = recordingCtx()
        drawRigPreview(ctx, { kind: 'rig', mode: 'desk', dmxFrame: null, rigPoints: [], master: 0, bpm: null })
        expect(texts).toContain('no Fixture Decode patched')
        expect(texts).toContain('0/0 LIT')
        expect(texts.some((t) => t.includes('120'))).toBe(false)
        expect(texts.some((t) => t.startsWith('— BPM'))).toBe(true)
        expect(texts.some((t) => t.includes('/33'))).toBe(false)
    })
    it('two patched lamps, one lit: 1/2 LIT', () => {
        const u = new Array(512).fill(0); for (let i = 0; i < 43; i++) u[i] = 255
        const { ctx, texts } = recordingCtx()
        drawRigPreview(ctx, {
            kind: 'rig', mode: 'desk', master: 1, bpm: 128,
            dmxFrame: { universes: { 4: u } },
            rigPoints: [{ profile: 'MovingBar43', universe: 4, address: 1 }, { profile: 'MovingBar43', universe: 4, address: 200 }],
        })
        expect(texts).toContain('1/2 LIT')
        expect(texts.some((t) => t.startsWith('128 BPM'))).toBe(true)
    })
})

describe('the Fixture Decode inspector', () => {
    it('offers Unpatched first, so a new card shows its true state and every fixture can be picked', () => {
        const profile = NODE_TYPES['light.decode'].configInputs.find((f) => f.id === 'profile')
        expect(profile.options[0]).toEqual({ value: '', label: 'Unpatched' })
        expect(profile.options.length).toBeGreaterThan(1)
    })
})
