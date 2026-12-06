import { describe, expect, it } from 'vitest'
import { flowColumns, flowInstallation } from './installationFlow.js'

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
