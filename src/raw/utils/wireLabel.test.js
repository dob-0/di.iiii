import { describe, expect, it } from 'vitest'
import { bundleWires, placeWireLabel, routeWire, sampleWire, twoLines } from './wireLabel.js'

const inside = (box, p) => p.x > box.x && p.x < box.x + box.w && p.y > box.y && p.y < box.y + box.h
const meet = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y

describe('wire status labels', () => {
    it('sit beside a slanted wire, never across it', () => {
        const from = { x: 0, y: 0 }
        const to = { x: 1200, y: 90 }
        const label = placeWireLabel({ from, to, texts: ['starting · waiting for Machine A', 'starting'] })
        expect(label.free).toBe(true)
        expect(label.text).toBe('starting · waiting for Machine A')
        expect(sampleWire(from, to, 400).some((p) => inside(label.box, p))).toBe(false)
    })

    it('step off a card that covers the middle of the wire', () => {
        const from = { x: 0, y: 100 }
        const to = { x: 1000, y: 100 }
        const card = { x: 350, y: 0, w: 300, h: 300 }
        const label = placeWireLabel({ from, to, texts: ['live'], boxes: [card] })
        expect(label.free).toBe(true)
        expect(meet(label.box, card)).toBe(false)
    })

    it('keep only the state when the reason has no room', () => {
        const from = { x: 0, y: 0 }
        const to = { x: 120, y: 0 }
        const label = placeWireLabel({ from, to, texts: ['failed · Webcam is unplugged', 'failed'], boxes: [{ x: -60, y: -40, w: 40, h: 80 }, { x: 140, y: -40, w: 40, h: 80 }] })
        expect(label.text).toBe('failed')
        expect(label.free).toBe(true)
    })
})

describe('bundleWires: wires side by side say their words once (round 6 of #1430)', () => {
    it('two wires routed round the same card share a lane: one bundle, the first leads', () => {
        const card = { x: 590, y: 200, w: 380, h: 320 }
        const one = routeWire({ x: 406, y: 300 }, { x: 1156, y: 440 }, [card])
        const two = routeWire({ x: 406, y: 383 }, { x: 1156, y: 633 }, [card])
        expect(one.routed && two.routed).toBe(true)
        expect(one.lane.y).toBe(two.lane.y)
        const text = 'saved · not running yet'
        const bundles = bundleWires([{ id: 'w1', lane: one.lane, text }, { id: 'w2', lane: two.lane, text }, { id: 'w3', text }])
        expect(bundles.get('w1')).toEqual({ lead: 'w1', count: 2 })
        expect(bundles.get('w2')).toEqual({ lead: 'w1', count: 2 })
        expect(bundles.has('w3')).toBe(false)
    })
    it('other words, or lanes apart: no bundle', () => {
        const lane = { y: 176, x1: 446, x2: 1116 }
        expect(bundleWires([{ id: 'a', lane, text: 'live' }, { id: 'b', lane, text: 'failed · no such thing' }]).size).toBe(0)
        expect(bundleWires([{ id: 'a', lane, text: 'live' }, { id: 'b', lane: { ...lane, y: 600 }, text: 'live' }]).size).toBe(0)
    })
})

// Round 7a of #1430: a phone's one column. Machine A's out port (right edge) to
// Machine C's in port (left edge), Machine B between them.
describe('routeWire: one column', () => {
    const b = { x: 40, y: 334, w: 300, h: 300 }
    it('goes round the card between by the gutters, never under it', () => {
        const route = routeWire({ x: 340, y: 120 }, { x: 40, y: 760 }, [b])
        expect(route.routed).toBe(true)
        const under = route.points.filter((p) => p.x > b.x && p.x < b.x + b.w && p.y > b.y && p.y < b.y + b.h)
        expect(under).toEqual([])
        // across in the gap under B, before C
        expect(route.d).toContain(`H ${40 - 14 + 8} Q ${40 - 14} ${334 + 300 + 24}`)
    })
    it('up the column: the gap under the end card', () => {
        const route = routeWire({ x: 340, y: 760 }, { x: 40, y: 120 }, [b])
        const under = route.points.filter((p) => p.x > b.x && p.x < b.x + b.w && p.y > b.y && p.y < b.y + b.h)
        expect(under).toEqual([])
    })
    it('nothing between: the plain curve', () => {
        expect(routeWire({ x: 340, y: 120 }, { x: 40, y: 400 }, []).routed).toBe(false)
    })
})

// Review #4 of #1430, S4: on the desk the Camera 1 -> TV wire said "saved …"
// with ~280 px between Machine A and Machine B, because the two wires leaving
// Machine A for the lane cross that gap. Geometry of the round 7a desk picture
// (1536 x 864 CSS px, zoom 100 %).
describe('a wire label is whole when there is room for it on two lines', () => {
    const curve = (a, b) => sampleWire(a, b)
    const from = { x: 326, y: 240 }
    const to = { x: 602, y: 240 }
    const otherWires = [curve({ x: 326, y: 240 }, { x: 552, y: 136 }), curve({ x: 326, y: 306 }, { x: 552, y: 136 })]
    const boxes = [{ x: 25, y: 164, w: 301, h: 272 }, { x: 602, y: 164, w: 301, h: 250 }]
    it('breaks at the " · " nearest the middle', () => {
        expect(twoLines('saved · not running yet')).toBe('saved ·\nnot running yet')
        expect(twoLines('saved · not running yet · 2 wires')).toBe('saved · not running yet ·\n2 wires')
        expect(twoLines('live')).toBe(null)
    })
    it('the desk\'s Camera 1 -> TV wire: whole, on two lines, touching no wire and no card', () => {
        const whole = 'saved · not running yet'
        const label = placeWireLabel({ from, to, texts: [whole, twoLines(whole), 'saved …'], boxes, otherWires })
        expect(label.free).toBe(true)
        expect(label.lines).toEqual(['saved ·', 'not running yet'])
        expect(label.box.x).toBeGreaterThanOrEqual(326)
        expect(label.box.x + label.box.w).toBeLessThanOrEqual(602)
        // one line has no room there: the old label was "saved …"
        expect(placeWireLabel({ from, to, texts: [whole, 'saved …'], boxes, otherWires }).text).toBe('saved …')
    })
})

describe("a label inside a view that shows only part of its wire (review #5 of #1430, S1e)", () => {
    const meetsWire = (box, from, to) => sampleWire(from, to).some((p) => inside(box, p))
    it("a wire running down past the view: the label stands on its shown part, wholly inside, clear of the wire", () => {
        const from = { x: 300, y: 100 }
        const to = { x: 320, y: 2400 }
        const view = { x: 0, y: 0, w: 420, h: 700 }
        const label = placeWireLabel({ from, to, texts: ["saved · not running yet", "saved …"], view })
        expect(label).not.toBe(null)
        expect(label.box.x).toBeGreaterThanOrEqual(view.x)
        expect(label.box.y).toBeGreaterThanOrEqual(view.y)
        expect(label.box.x + label.box.w).toBeLessThanOrEqual(view.x + view.w)
        expect(label.box.y + label.box.h).toBeLessThanOrEqual(view.y + view.h)
        expect(meetsWire(label.box, from, to)).toBe(false)
    })
    it("no room on the shown part: null, and the canvas holds it back", () => {
        const view = { x: 0, y: 0, w: 30, h: 30 }
        expect(placeWireLabel({ from: { x: 0, y: 0 }, to: { x: 2000, y: 2000 }, texts: ["saved · not running yet"], view })).toBe(null)
    })
})

describe("a phone framed on two cards: the label finds room beside its wire, off the card (review #5 of #1430, S1e)", () => {
    it("a wire running down beside a card to past the foot: the label stands clear of the card and the wire, wholly in view", () => {
        const card = { x: 0, y: 0, w: 309, h: 704 }
        const from = { x: 309, y: 60 }
        const points = [from, { x: 340, y: 60 }, { x: 340, y: 3000 }]
        const view = { x: 0, y: 0, w: 420, h: 726 }
        const label = placeWireLabel({ from, to: { x: 340, y: 3000 }, texts: ["saved · not running yet", "saved …"], boxes: [card], points, view })
        expect(label).not.toBe(null)
        expect(meet(label.box, card)).toBe(false)
        expect(points.some((p) => inside(label.box, p))).toBe(false)
        expect(label.box.y + label.box.h).toBeLessThanOrEqual(view.y + view.h)
        expect(label.box.x + label.box.w).toBeLessThanOrEqual(view.x + view.w)
    })
})
