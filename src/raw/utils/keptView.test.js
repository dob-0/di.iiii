import { describe, expect, it } from 'vitest'
import { cutCards, reopenView, withPortDots } from './keptView.js'
import { PORT_DOT_RADIUS } from './cardGeometry.js'
import { OPENING_PAD } from './openingView.js'

// A 1000 x 600 canvas whose top bar ends at 80 px and whose foot band starts at 560.
const box = { width: 1000, height: 600, freeLeft: 0, freeRight: 1000, freeTop: 80, freeBottom: 560 }
const card = (id, x, y, w = 200, h = 150, joinedAt = 0) => ({ id, label: id, minX: x, minY: y, maxX: x + w, maxY: y + h, joinedAt })
const cards = [card('A', 0, 0), card('B', 300, 0), card('C', 600, 0), card('D', 0, 300)]

describe('reopenView: a reopen at the kept view (review #5 of #1430, S2)', () => {
    it('a kept view with nothing cut comes back exactly as kept', () => {
        const kept = { zoom: 1, panX: 40, panY: 100, at: 1000 }
        const out = reopenView({ kept, cards, box })
        expect(out.nudged).toBe(false)
        expect(out.view).toEqual({ zoom: 1, panX: 40, panY: 100 })
    })

    it('a card under the grown top bar is nudged out from under it by the least pan, zoom kept', () => {
        // panY 40: the top row starts at 40, under a bar that ends at 80.
        const kept = { zoom: 1, panX: 40, panY: 40, at: 1000 }
        expect(cutCards(cards, kept, box).map((c) => c.by)).toContain('the top bars')
        const out = reopenView({ kept, cards, box })
        expect(out.nudged).toBe(true)
        expect(out.view.zoom).toBe(1)
        expect(cutCards(cards, out.view, box)).toEqual([])
        expect(Math.abs(out.view.panY - 40)).toBeLessThanOrEqual(48)
        expect(out.reason).toMatch(/cut at the kept view: .*the top bars/)
    })

    it('a card cut by the right edge is either brought in or pushed off, whichever pan is smaller', () => {
        const kept = { zoom: 1, panX: 220, panY: 100, at: 1000 }
        const out = reopenView({ kept, cards, box })
        expect(cutCards(cards, out.view, box)).toEqual([])
        expect(out.view.zoom).toBe(1)
    })

    it('a machine that joined since the kept view is brought into view, the newest first', () => {
        const withJoined = [...cards, card('Older', 1400, 0, 200, 150, 2000), card('Newest', 1400, 300, 200, 150, 3000)]
        const kept = { zoom: 1, panX: 40, panY: 100, at: 1500 }
        const out = reopenView({ kept, cards: withJoined, box })
        expect(out.broughtIn[0]).toBe('Newest')
        expect(cutCards(withJoined, out.view, box)).toEqual([])
        const z = out.view.zoom
        const r = (c) => ({ left: c.minX * z + out.view.panX, right: c.maxX * z + out.view.panX, top: c.minY * z + out.view.panY, bottom: c.maxY * z + out.view.panY })
        const n = r(withJoined.find((c) => c.id === 'Newest'))
        expect(n.left >= 0 && n.right <= 1000 && n.top >= 80 && n.bottom <= 560).toBe(true)
    })

    it('a machine that joined BEFORE the view was kept is not pulled in', () => {
        const withOld = [...cards, card('Old', 1400, 0, 200, 150, 500)]
        const out = reopenView({ kept: { zoom: 1, panX: 40, panY: 100, at: 1500 }, cards: withOld, box })
        expect(out.nudged).toBe(false)
    })

    it('when no pan clears it the zoom steps down 5 % at a time, and says so', () => {
        // One card taller than the free band at 2x, the view showing part of it.
        const tall = [card('Tall', 0, 0, 200, 260)]
        const kept = { zoom: 2, panX: 100, panY: 60, at: 1000 }
        const out = reopenView({ kept, cards: tall, box })
        expect(out.nudged).toBe(true)
        expect(out.view.zoom).toBeLessThan(2)
        expect(out.reason).toMatch(/zoom 200 → \d+ %/)
        expect(cutCards(tall, out.view, box)).toEqual([])
        expect(cutCards(tall, out.view, box).length + (out.view.panY + 260 * out.view.zoom <= 560 ? 0 : 1)).toBe(0)
    })

    it('a card behind a solid foot strip is a pan away, not cut: the zoom is kept', () => {
        // A phone: the strip from 560 down is solid, so a card wholly below 560 is not drawn.
        const phone = { width: 390, height: 700, freeLeft: 0, freeRight: 390, freeTop: 160, freeBottom: 552, awayBottom: 560 }
        const column = [card('A', 0, 0, 300, 300), card('B', 0, 320, 300, 700), card('C', 0, 1040, 300, 200)]
        const kept = { zoom: 1, panX: 24, panY: 180, at: 1000 }
        const out = reopenView({ kept, cards: column, box: phone })
        expect(out.view.zoom).toBe(1)
        expect(cutCards(column, out.view, phone)).toEqual([])
    })

    it('a view that showed cards never lands on an empty stretch', () => {
        const kept = { zoom: 1, panX: 900, panY: 100, at: 1000 }
        const out = reopenView({ kept, cards, box })
        expect(cutCards(cards, out.view, box)).toEqual([])
        const shown = cards.filter((c) => c.minX + out.view.panX >= 0 && c.maxX + out.view.panX <= 1000)
        expect(shown.length).toBeGreaterThan(0)
    })
})

// Review #6 of #1430, B1: a reopen left Machine A, D and Found on the network
// ~2 px from the left edge with their port dots half past it. A card's box is
// its box WITH its dots, and a pan in leaves the first open's pad.
describe('reopenView: no card and no port dot past or on an edge (review #6 of #1430, B1)', () => {
    const dotsOf = (c, view) => ({ left: (c.minX - PORT_DOT_RADIUS) * view.zoom + view.panX, right: (c.maxX + PORT_DOT_RADIUS) * view.zoom + view.panX })
    const inViewOrAway = (out) => cards.every((c) => {
        const d = dotsOf(c, out.view)
        return d.right < 0 || d.left > box.width || (d.left > box.freeLeft && d.right < box.freeRight)
    })

    it('a card\'s box includes its port dots on both sides', () => {
        expect(withPortDots(card('A', 100, 0))).toMatchObject({ minX: 100 - PORT_DOT_RADIUS, maxX: 300 + PORT_DOT_RADIUS, minY: 0, maxY: 150 })
    })

    it('a card whose dots are past the left edge is panned in by the first open\'s pad, zoom kept', () => {
        const kept = { zoom: 1, panX: -3, panY: 100, at: 1000 }
        const out = reopenView({ kept, cards, box })
        expect(out.nudged).toBe(true)
        expect(out.view.zoom).toBe(1)
        expect(dotsOf(cards[0], out.view).left).toBe(box.freeLeft + OPENING_PAD)
        expect(inViewOrAway(out)).toBe(true)
    })

    it('a card whole but with its dots ON the edge (flush) counts as cut and is panned in', () => {
        // The card starts at 5 px: its in-dots reach exactly to 0.
        const kept = { zoom: 1, panX: 5, panY: 100, at: 1000 }
        const out = reopenView({ kept, cards, box })
        expect(out.nudged).toBe(true)
        expect(out.reason).toMatch(/cut at the kept view: A \(the left edge\)/)
        expect(dotsOf(cards[0], out.view).left).toBe(box.freeLeft + OPENING_PAD)
        expect(inViewOrAway(out)).toBe(true)
    })

    it('a pan in on the right leaves the same pad, never flush', () => {
        // C ends at 800 + panX; panX 197 puts its out-dots at 1002, past the right edge.
        const kept = { zoom: 1, panX: 197, panY: 100, at: 1000 }
        const out = reopenView({ kept, cards, box })
        expect(inViewOrAway(out)).toBe(true)
        const c = dotsOf(cards[2], out.view)
        if (c.left <= box.width) expect(box.freeRight - c.right).toBeGreaterThanOrEqual(OPENING_PAD)
    })

    it('a nudge never pushes away a card that was whole at the kept view: the zoom steps down instead', () => {
        // A's in-dots are past the left edge; C is whole, its out-dots 3 px from the right.
        // Giving A its pad by a pan would cut C or push it away.
        // A joined since the view was kept, so it is brought in, not pushed away.
        const wide = [card('A', 0, 0, 200, 150, 2000), card('C', 790, 0)]
        const kept = { zoom: 1, panX: 0, panY: 100, at: 1000 }
        const out = reopenView({ kept, cards: wide, box })
        expect(out.nudged).toBe(true)
        expect(out.view.zoom).toBeLessThan(1)
        expect(out.reason).toMatch(/zoom 100 → \d+ %/)
        for (const c of wide) {
            const d = dotsOf(c, out.view)
            expect(d.left).toBeGreaterThan(box.freeLeft)
            expect(d.right).toBeLessThan(box.freeRight)
        }
    })
})

