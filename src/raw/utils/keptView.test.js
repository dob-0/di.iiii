import { describe, expect, it } from 'vitest'
import { cutCards, reopenView } from './keptView.js'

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
        const r = (c) => ({ left: c.minX + out.view.panX, right: c.maxX + out.view.panX, top: c.minY + out.view.panY, bottom: c.maxY + out.view.panY })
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
