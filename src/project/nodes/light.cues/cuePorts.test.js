import { describe, expect, it } from 'vitest'
import { getNodeInputs, getNodeOutputs } from '../../nodeRegistry.js'
import { computeOutput } from './runtime.js'

const desk = (index) => ({
    kind: 'desk-bus',
    cues: { index, n: 3, running: true, list: [{ name: 'A', lookId: 'a' }, { name: 'B', lookId: 'b' }, { name: 'C', lookId: 'c' }] },
    onair: { lookId: ['a', 'b', 'c'][index - 1] },
    layers: [{ id: 'l1', lookId: ['a', 'b', 'c'][index - 1], firedBy: 'cue' }],
})
const cues = { id: 'n-cues', typeId: 'light.cues', values: { cuePorts: [{ index: 1, label: '1 · A', lookId: 'a' }, { index: 2, label: '2 · B', lookId: 'b' }, { index: 0, label: 'bad' }] } }

describe('a port per cue on the Cue Stack', () => {
    it('grows one boolean output per listed cue, after the fixed six, and skips a bad index', () => {
        const outs = getNodeOutputs(cues)
        expect(outs.slice(0, 6).map((p) => p.id)).toEqual(['index', 'count', 'name', 'look', 'layer', 'progress'])
        expect(outs.slice(6)).toEqual([
            { id: 'cue:1', type: 'boolean', label: '1 · A' },
            { id: 'cue:2', type: 'boolean', label: '2 · B' },
        ])
        expect(getNodeOutputs(cues)).toBe(outs) // same array while the values do not change
    })
    it('a Cue Stack with no cue list keeps exactly its six ports', () => {
        expect(getNodeOutputs({ id: 'x', typeId: 'light.cues', values: {} }).length).toBe(6)
    })
    it('a cue port is true only while its cue is on air, false when the desk is gone', () => {
        const at = (index, port) => computeOutput(cues, port, { input: () => desk(index), context: { outputCache: new Map() } })
        expect(at(2, 'cue:2')).toBe(true)
        expect(at(2, 'cue:1')).toBe(false)
        expect(computeOutput(cues, 'cue:1', { input: () => null, context: { outputCache: new Map() } })).toBe(false)
        // a look fired by hand (APC40 pad) while the stack is stopped still lights its cue's port
        const byHand = { ...desk(2), cues: { ...desk(2).cues, running: false }, layers: [{ id: 'l1', lookId: 'b', firedBy: 'manual' }] }
        expect(computeOutput(cues, 'cue:2', { input: () => byHand, context: { outputCache: new Map() } })).toBe(true)
        // the show lead reorders the stack: the port follows the look, not the position
        const reordered = { ...desk(1), cues: { ...desk(1).cues, index: 1, list: [{ name: 'B', lookId: 'b' }, { name: 'A', lookId: 'a' }] }, onair: { lookId: 'b' }, layers: [{ id: 'l1', lookId: 'b', firedBy: 'cue' }] }
        expect(computeOutput(cues, 'cue:2', { input: () => reordered, context: { outputCache: new Map() } })).toBe(true)
        expect(computeOutput(cues, 'cue:1', { input: () => reordered, context: { outputCache: new Map() } })).toBe(false)
        expect(computeOutput(cues, 'nope', { input: () => desk(1) })).toBeUndefined()
    })
})

describe('the On air input on a look card', () => {
    it('only a look card grows it; a plain note keeps one row', () => {
        expect(getNodeInputs({ id: 't', typeId: 'view.text', values: { content: 'note' } }).map((p) => p.id)).toEqual(['content'])
        expect(getNodeInputs({ id: 'l', typeId: 'view.text', values: { content: 'look', cueInput: true } }).map((p) => p.id)).toEqual(['content', 'cue'])
    })
})
