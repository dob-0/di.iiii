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
