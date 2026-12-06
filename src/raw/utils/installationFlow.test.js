import { describe, expect, it } from 'vitest'
import { flowColumns, flowInstallation, pinFlowOps } from './installationFlow.js'

const machine = (id, x, y, extra = {}) => ({ id, graphX: x, graphY: y, values: { autoPlaced: true }, ...extra })
const six = [machine('a', 40, 40), machine('b', 490, 40), machine('c', 940, 40), machine('d', 490, 400), machine('e', 940, 400), machine('f', 40, 900)]
const box = { widthOf: () => 300, heightOf: (card) => (card.id === 'a' ? 340 : 300) }

describe('flowInstallation', () => {
    it('a desk: three columns spread to the right edge, in reading order, no hole under the first', () => {
        const out = flowInstallation(six, { width: 1536, ...box })
        const at = Object.fromEntries(out.map((card) => [card.id, [card.graphX, card.graphY]]))
        expect(at).toEqual({ a: [40, 40], b: [618, 40], c: [1196, 40], d: [40, 440], e: [618, 440], f: [1196, 440] })
        // the right card ends 40 from the right edge: no empty band
        expect(at.c[0] + 300).toBe(1536 - 40)
    })
    it('a phone: one column, each card under the one before', () => {
        const out = flowInstallation(six, { width: 390, ...box })
        expect(out.map((card) => card.graphX)).toEqual([40, 40, 40, 40, 40, 40])
        expect(out.map((card) => card.graphY)).toEqual([40, 440, 800, 1160, 1520, 1880])
    })
    it('a card a person moved or placed keeps every card where it is stored', () => {
        const moved = six.map((card) => (card.id === 'b' ? { ...card, values: { autoPlaced: false } } : card))
        expect(flowInstallation(moved, { width: 1536, ...box })).toBe(moved)
        const withOther = [...six, { id: 'look', graphX: 0, graphY: 0, values: {} }]
        expect(flowInstallation(withOther, { width: 1536, ...box })).toBe(withOther)
    })
    it('columns: as many as fit with at least the minimum gap', () => {
        expect(flowColumns(1536, 300)).toEqual({ count: 3, gap: 278 })
        expect(flowColumns(1280, 300)).toEqual({ count: 3, gap: 150 })
        expect(flowColumns(390, 300)).toEqual({ count: 1, gap: 0 })
    })
})

// Apply updateNode/createNode the way the project schema does (values merge).
const apply = (cards, ops) => {
    let out = cards.map((card) => ({ ...card, values: { ...card.values } }))
    for (const op of ops) {
        if (op.type === 'createNode') out = [...out, op.payload.node]
        if (op.type === 'updateNode') {
            out = out.map((card) => {
                if (card.id !== op.payload.nodeId) return card
                const { values, ...rest } = op.payload.patch
                return { ...card, ...rest, values: { ...card.values, ...(values || {}) } }
            })
        }
    }
    return out
}
const drawnAt = (cards) => Object.fromEntries(flowInstallation(cards, { width: 1536, ...box }).map((card) => [card.id, [card.graphX, card.graphY]]))

describe('pinFlowOps: a card a person places, the others stay where they are drawn', () => {
    it('moving one card: every other card keeps its drawn place, the moved one goes where it was put', () => {
        const before = drawnAt(six)
        const flowed = flowInstallation(six, { width: 1536, ...box })
        const move = { type: 'updateNode', payload: { nodeId: 'e', patch: { graphX: 1200, graphY: 900 } } }
        const ops = pinFlowOps([move], flowed)
        const after = drawnAt(apply(six, ops))
        for (const id of ['a', 'b', 'c', 'd', 'f']) expect(after[id]).toEqual(before[id])
        expect(after.e).toEqual([1200, 900])
        // f is stored at (40, 900) but drawn at (1196, 440): the old code jumped it there
        expect(six.find((card) => card.id === 'f').graphX).not.toBe(before.f[0])
        // one batch: the pins lead, the move is last and the moved card leaves the flow
        expect(ops).toHaveLength(6)
        expect(ops[5].payload.patch).toEqual({ graphX: 1200, graphY: 900, values: { autoPlaced: false } })
    })
    it('adding a card a person places: nothing else moves', () => {
        const before = drawnAt(six)
        const flowed = flowInstallation(six, { width: 1536, ...box })
        const add = { type: 'createNode', payload: { node: { id: 'look', graphX: 700, graphY: 1300, values: {} } } }
        const after = drawnAt(apply(six, pinFlowOps([add], flowed)))
        for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) expect(after[id]).toEqual(before[id])
    })
    it('a batch that places nothing, or nothing flowing: the batch as given', () => {
        const flowed = flowInstallation(six, { width: 1536, ...box })
        const rename = [{ type: 'updateNode', payload: { nodeId: 'a', patch: { label: 'A' } } }]
        expect(pinFlowOps(rename, flowed)).toBe(rename)
        const joined = [{ type: 'createNode', payload: { node: { id: 'g', graphX: 0, graphY: 0, values: { autoPlaced: true } } } }]
        expect(pinFlowOps(joined, flowed)).toBe(joined)
        const move = [{ type: 'updateNode', payload: { nodeId: 'a', patch: { graphX: 1, graphY: 1 } } }]
        expect(pinFlowOps(move, null)).toBe(move)
        expect(pinFlowOps(move, [])).toBe(move)
    })
})
