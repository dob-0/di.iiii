import { describe, expect, it } from 'vitest'
import { routeWire } from './wireLabel.js'

const holds = (box, p) => p.x > box.x && p.x < box.x + box.w && p.y > box.y && p.y < box.y + box.h

describe('a wire back to the left goes round its own cards (round 7b of #1430, part 3)', () => {
    it('Machine A over Machine B in one column: the wire never passes behind either card', () => {
        const a = { x: 36, y: 36, w: 308, h: 280 }
        const b = { x: 36, y: 400, w: 308, h: 260 }
        const from = { x: 340, y: 100 }
        const to = { x: 40, y: 460 }
        const route = routeWire(from, to, [], [a, b])
        expect(route.routed).toBe(true)
        const inside = route.points.filter((p) => Math.hypot(p.x - from.x, p.y - from.y) > 24 && Math.hypot(p.x - to.x, p.y - to.y) > 24)
            .filter((p) => holds(a, p) || holds(b, p))
        expect(inside).toEqual([])
    })
    it('a wire forward to the right is drawn as before', () => {
        const route = routeWire({ x: 340, y: 100 }, { x: 618, y: 100 }, [], [{ x: 36, y: 36, w: 308, h: 280 }, { x: 614, y: 36, w: 308, h: 280 }])
        expect(route.routed).toBe(false)
    })
})
