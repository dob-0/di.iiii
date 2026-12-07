import { describe, expect, it } from 'vitest'
import { SQUEEZE_MIN_GAP, fitLayoutToWidth, flowColumns, flowInstallation, holdsSince, pinFlowOps, storedMoveTo } from './installationFlow.js'
import { applyProjectOps, invertProjectOps, normalizeProjectDocument } from '../../shared/projectSchema.js'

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
    it('a phone: the machine that joined most recently takes the first slot, the rest keep reading order (round 7c of #1430, part 2, S3)', () => {
        const out = flowInstallation(six, { width: 390, ...box, first: 'e' })
        const at = Object.fromEntries(out.map((card) => [card.id, card.graphY]))
        expect(at.e).toBe(40)
        expect(['e', 'a', 'b', 'c', 'd', 'f'].map((id) => at[id])).toEqual([...Object.values(at)].sort((p, q) => p - q))
        // a person's card is never moved to the front
        const theirs = six.map((card) => (card.id === 'e' ? { ...card, values: { autoPlaced: false } } : card))
        expect(flowInstallation(theirs, { width: 390, ...box, first: 'e' }).find((card) => card.id === 'e').graphY).toBe(400)
    })
    it('a phone: one column, each card under the one before', () => {
        const out = flowInstallation(six, { width: 390, ...box })
        expect(out.map((card) => card.graphX)).toEqual([40, 40, 40, 40, 40, 40])
        expect(out.map((card) => card.graphY)).toEqual([40, 440, 800, 1160, 1520, 1880])
    })
    it('a card a person placed stands where it is stored; the others flow round it and its old slot stays held', () => {
        const moved = six.map((card) => (card.id === 'e' ? { ...card, graphX: 1250, graphY: 950, values: { autoPlaced: false, flowFrom: { x: 940, y: 400 } } } : card))
        const at = Object.fromEntries(flowInstallation(moved, { width: 1536, ...box }).map((card) => [card.id, [card.graphX, card.graphY]]))
        expect(at).toEqual({ a: [40, 40], b: [618, 40], c: [1196, 40], d: [40, 440], e: [1250, 950], f: [1196, 440] })
        // a whole layout of a person's (every card placed): every card where it is stored
        const theirs = six.map((card) => ({ ...card, values: { autoPlaced: false } }))
        expect(flowInstallation(theirs, { width: 1536, ...box })).toBe(theirs)
        const withOther = [...six.map((card) => ({ ...card, values: {} })), { id: 'look', graphX: 0, graphY: 0, values: {} }]
        expect(flowInstallation(withOther, { width: 1536, ...box })).toBe(withOther)
    })
    it('a card a person put on a slot: the cards that flow skip that slot and keep clear of it', () => {
        const look = { id: 'look', graphX: 600, graphY: 60, values: {} }
        const out = flowInstallation([...six, look], { width: 1536, ...box })
        const at = Object.fromEntries(out.map((card) => [card.id, [card.graphX, card.graphY]]))
        expect(at.look).toEqual([600, 60])
        expect(at).toEqual({ a: [40, 40], b: [1196, 40], c: [40, 440], d: [618, 440], e: [1196, 440], f: [40, 800], look: [600, 60] })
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

const drawnOn = (width, cards) => Object.fromEntries(flowInstallation(cards, { width, ...box }).map((card) => [card.id, [card.graphX, card.graphY]]))
const flowingOf = (cards) => cards.filter((card) => card.values?.autoPlaced === true)

describe('pinFlowOps: a card a person places is stored once, the same place on every screen (review #4 of #1430, S1)', () => {
    it('two screens of different widths: one moves a card; it has the same stored place on both, no other card moves on either', () => {
        const screens = { desk: 1536, laptop: 1280, phone: 390 }
        const before = Object.fromEntries(Object.entries(screens).map(([name, width]) => [name, drawnOn(width, six)]))
        // the desk drags e from where it draws it (618, 440) to (1250, 950)
        expect(before.desk.e).toEqual([618, 440])
        const move = { type: 'updateNode', payload: { nodeId: 'e', patch: { graphX: 1250, graphY: 950 } } }
        const ops = pinFlowOps([move], flowingOf(six))
        // one op: the moved card alone is marked the person's, its old slot held
        expect(ops).toHaveLength(1)
        expect(ops[0].payload.patch).toEqual({ graphX: 1250, graphY: 950, values: { autoPlaced: false, flowFrom: { x: 940, y: 400 } } })
        const stored = apply(six, ops)
        for (const [name, width] of Object.entries(screens)) {
            const after = drawnOn(width, stored)
            expect(after.e, name).toEqual([1250, 950])
            for (const id of ['a', 'b', 'c', 'd', 'f']) expect(after[id], `${name} ${id}`).toEqual(before[name][id])
            // the others stay di's, flowing per screen
            for (const id of ['a', 'b', 'c', 'd', 'f']) expect(stored.find((card) => card.id === id).values.autoPlaced).toBe(true)
        }
        // the laptop moving it on after: stored once more, still the same on the desk
        const laptopMove = pinFlowOps([{ type: 'updateNode', payload: { nodeId: 'e', patch: { graphX: 1300, graphY: 1000 } } }], flowingOf(stored))
        const again = apply(stored, laptopMove)
        expect(drawnOn(1536, again).e).toEqual([1300, 1000])
        expect(again.find((card) => card.id === 'e').values.flowFrom).toEqual({ x: 940, y: 400 })
    })
    it('one undo puts the card back into the flow (the project schema\'s own inverse)', () => {
        const nodes = six.map((card) => ({ id: card.id, typeId: 'machine.node', graphX: card.graphX, graphY: card.graphY, values: { ...card.values } }))
        const doc = applyProjectOps(normalizeProjectDocument({}), nodes.map((node) => ({ type: 'createNode', payload: { node } })))
        const flowing = doc.nodes.filter((node) => node.values?.autoPlaced === true)
        expect(flowing.map((node) => node.id).sort()).toEqual(['a', 'b', 'c', 'd', 'e', 'f'])
        const ops = pinFlowOps([{ type: 'updateNode', payload: { nodeId: 'e', patch: { graphX: 1250, graphY: 950 } } }], flowing)
        const undo = invertProjectOps(doc, ops)
        const moved = applyProjectOps(doc, ops)
        const e = moved.nodes.find((node) => node.id === 'e')
        expect([e.graphX, e.graphY, e.values.autoPlaced, e.values.flowFrom]).toEqual([1250, 950, false, { x: 940, y: 400 }])
        const back = applyProjectOps(moved, undo).nodes.find((node) => node.id === 'e')
        expect([back.graphX, back.graphY, back.values.autoPlaced]).toEqual([940, 400, true])
        expect(back.values.flowFrom ?? null).toBe(null)
        expect(drawnOn(1536, applyProjectOps(moved, undo).nodes)).toEqual(drawnOn(1536, six))
    })
    it('adding a card a person places: nothing else is written', () => {
        const add = [{ type: 'createNode', payload: { node: { id: 'look', graphX: 700, graphY: 1300, values: {} } } }]
        expect(pinFlowOps(add, flowingOf(six))).toBe(add)
        const before = drawnOn(1536, six)
        const after = drawnOn(1536, apply(six, add))
        for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) expect(after[id]).toEqual(before[id])
    })
    it('a batch that places nothing, or nothing flowing: the batch as given', () => {
        const rename = [{ type: 'updateNode', payload: { nodeId: 'a', patch: { label: 'A' } } }]
        expect(pinFlowOps(rename, flowingOf(six))).toBe(rename)
        const move = [{ type: 'updateNode', payload: { nodeId: 'a', patch: { graphX: 1, graphY: 1 } } }]
        expect(pinFlowOps(move, null)).toBe(move)
        expect(pinFlowOps(move, [])).toBe(move)
    })
})

// Round 7a of #1430 (B1): the desk's layout as the person left it (round 6
// run: A and the network node at 0, B and its picture at 578, the visual at
// 915, C at 1155 and the Kind card at 1175), opened on a laptop and a phone.
describe('the slot a moved card leaves: held while the canvas is open, closed at the next open (round 7b of #1430, part 2)', () => {
    it('after a move the hole stays (nothing jumps under the hand); reopened, the cards di placed close it; the moved card is unchanged', () => {
        const stored = apply(six, pinFlowOps([{ type: 'updateNode', payload: { nodeId: 'b', patch: { graphX: 1250, graphY: 1400 } } }], flowingOf(six)))
        const at = (cards) => Object.fromEntries(cards.map((card) => [card.id, [card.graphX, card.graphY]]))
        // the canvas that was open during the move (opened on `six`): b's slot (618, 40) stays empty
        const during = at(flowInstallation(stored, { width: 1536, ...box, holds: holdsSince(six) }))
        expect(during).toEqual({ a: [40, 40], b: [1250, 1400], c: [1196, 40], d: [40, 440], e: [618, 440], f: [1196, 440] })
        // the next open (or a resize): no empty slot in di's flow, in reading order
        const reopened = flowInstallation(stored, { width: 1536, ...box, holds: holdsSince(stored) })
        expect(at(reopened)).toEqual({ a: [40, 40], b: [1250, 1400], c: [618, 40], d: [1196, 40], e: [40, 440], f: [618, 440] })
        // the moved card: the same object, its stored place and values untouched
        const b = stored.find((card) => card.id === 'b')
        expect(reopened.find((card) => card.id === 'b')).toBe(b)
        expect(b.values).toEqual({ autoPlaced: false, flowFrom: { x: 490, y: 40 } })
        // a laptop opened after the move: no hole there either
        const laptop = at(flowInstallation(stored, { width: 1280, ...box, holds: holdsSince(stored) }))
        expect(laptop.c).toEqual([490, 40])
    })
})

describe('fitLayoutToWidth', () => {
    const placed = (id, x, y, w = 300, h = 250) => ({ id, graphX: x, graphY: y, w, h, values: { autoPlaced: false } })
    const desk = [placed('a', 0, 0), placed('found', 0, 520, 261, 97), placed('b', 578, 0), placed('picture', 578, 520, 201, 183), placed('effects', 915, 470, 201, 205), placed('c', 1155, 0), placed('kind', 1175, 460, 300, 163)]
    const measure = { widthOf: (card) => card.w, heightOf: (card) => card.h, pad: 24, floor: 0.93 }
    const span = (cards) => Math.max(...cards.map((card) => card.graphX + card.w)) - Math.min(...cards.map((card) => card.graphX))
    it('a desk that holds the layout draws it as placed', () => {
        expect(fitLayoutToWidth(desk, { width: 1536, ...measure })).toBe(desk)
    })
    it('a laptop: only the empty gaps shrink; every card keeps its row and order; it fits at or above the floor', () => {
        const out = fitLayoutToWidth(desk, { width: 1280, ...measure })
        const at = Object.fromEntries(out.map((card) => [card.id, card]))
        expect(out.map((card) => card.graphY)).toEqual(desk.map((card) => card.graphY))
        expect(span(out)).toBeLessThanOrEqual((1280 - 48) / 0.93)
        // the wide gap left of B shrank to the minimum; the narrow ones stay
        expect(at.b.graphX - (at.a.graphX + 300)).toBe(SQUEEZE_MIN_GAP)
        expect(at.effects.graphX - (at.b.graphX + 300)).toBe(915 - 878)
        expect(at.c.graphX - at.effects.graphX).toBe(1155 - 915)
        expect(at.kind.graphX - at.c.graphX).toBe(20)
        // the stored layout is not touched
        expect(desk.find((card) => card.id === 'c').graphX).toBe(1155)
    })
    it('a phone: too narrow even squeezed, so every card wraps into one column in reading order', () => {
        const out = fitLayoutToWidth(desk, { width: 390, ...measure })
        expect(new Set(out.map((card) => card.graphX)).size).toBe(1)
        const order = [...out].sort((a, b) => a.graphY - b.graphY).map((card) => card.id)
        expect(order).toEqual(['a', 'b', 'c', 'kind', 'effects', 'found', 'picture'])
    })
})

describe('a move on a phone stores the stored place plus the move, never a drawn place (review #5 of #1430, B1)', () => {
    const placed = six.map((card) => (card.id === 'e' ? { ...card, graphX: 1250, graphY: 950, values: { autoPlaced: false, flowFrom: { x: 940, y: 400 } } } : card))
    const nudge = (cards, id, width, dx, dy, drawnShift = 0) => {
        const drawn = flowInstallation(cards, { width, ...box }).find((card) => card.id === id)
        const shown = { ...drawn, graphY: drawn.graphY + drawnShift }
        const stored = cards.find((card) => card.id === id)
        const to = storedMoveTo(stored, shown, shown.graphX + dx, shown.graphY + dy)
        const ops = pinFlowOps([{ type: 'updateNode', payload: { nodeId: id, patch: { graphX: to.x, graphY: to.y } } }], flowingOf(cards))
        return applyProjectOps(normalizeProjectDocument({}), cards.map((node) => ({ type: 'createNode', payload: { node: { typeId: 'machine.node', ...node } } })).concat(ops)).nodes
    }
    it('a 390 px phone draws a person\'s card where it is stored; a 10 px nudge there moves its stored place by exactly 10 px', () => {
        expect(drawnOn(390, placed).e).toEqual([1250, 950])
        const after = nudge(placed, 'e', 390, 10, 0)
        const e = after.find((card) => card.id === 'e')
        expect([e.graphX, e.graphY]).toEqual([1260, 950])
        // desk and laptop draw it there; no other card moves on either
        for (const width of [1536, 1280, 390]) {
            const was = drawnOn(width, placed)
            const now = drawnOn(width, after)
            expect(now.e).toEqual([1260, 950])
            for (const id of ['a', 'b', 'c', 'd', 'f']) expect(now[id]).toEqual(was[id])
        }
    })
    it('drawn away (an opened fold pushed it 200 px down): the nudge still adds 10 px to the STORED place', () => {
        const e = nudge(placed, 'e', 390, 0, 10, 200).find((card) => card.id === 'e')
        expect([e.graphX, e.graphY]).toEqual([1250, 960])
    })
    it('a card di placed is dropped where the person sees it on this screen, and becomes the person\'s', () => {
        const drawnB = drawnOn(390, six).b
        const b = nudge(six, 'b', 390, 10, 0).find((card) => card.id === 'b')
        expect([b.graphX, b.graphY, b.values.autoPlaced]).toEqual([drawnB[0] + 10, drawnB[1], false])
    })
})
