import { describe, expect, it } from 'vitest'
import { bundleWires, placeWireLabel, routeWire, sampleWire } from './wireLabel.js'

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
