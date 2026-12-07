import { describe, expect, it } from 'vitest'
import { cutCards, reopenView, withPortDots } from './keptView.js'

// Review #7 of #1430, B1: the reopen nudge took text under 12 px ("zoom 94 -> 89 %",
// 11.6 px). The nudge never zooms under the readable zoom, or under the kept zoom
// if the person was already lower; a machine that cannot come in above it stays a
// pan away and the reason names it.
const box = { width: 1000, height: 600, freeLeft: 0, freeRight: 1000, freeTop: 80, freeBottom: 560 }
const card = (id, x, y, w = 200, h = 150, joinedAt = 0) => ({ id, label: id, minX: x, minY: y, maxX: x + w, maxY: y + h, joinedAt })
// Smallest text 13 px at 100 %: 12 px at 92.3 %, up to the next whole percent.
const FLOOR = 0.93
const textPx = (zoom) => 13 * zoom
const whole = (cards, view) => {
    const isCut = new Set(cutCards(cards.map((c) => withPortDots(c)), view, box).map((c) => c.id))
    return cards.filter((c) => !isCut.has(c.id) && c.minY * view.zoom + view.panY >= box.freeTop && c.maxY * view.zoom + view.panY <= box.freeBottom
        && c.minX * view.zoom + view.panX >= 0 && c.maxX * view.zoom + view.panX <= box.width).map((c) => c.id)
}

describe('reopenView: the nudge keeps text readable (review #7 of #1430, B1)', () => {
    // A row of three that fills the band at 100 %, and D, joined since, under it:
    // all four fit only at about 86 %, under the floor.
    const row = [card('A', 0, 0), card('B', 300, 0), card('C', 600, 0)]
    const joinedD = card('D', 0, 400, 200, 150, 2000)

    it('without a floor the old nudge zooms under 12 px to bring the joined machine in (the bug, kept as a witness)', () => {
        const out = reopenView({ kept: { zoom: 1, panX: 40, panY: 100, at: 1000 }, cards: [...row, joinedD], box })
        expect(out.broughtIn).toEqual(['D'])
        expect(textPx(out.view.zoom)).toBeLessThan(12)
    })

    it('with the floor the zoom stays at or above it; D stays a pan away and the reason names it', () => {
        const out = reopenView({ kept: { zoom: 1, panX: 40, panY: 100, at: 1000 }, cards: [...row, joinedD], box, floorZoom: FLOOR })
        expect(out.refit).toBe(false)
        expect(out.view.zoom).toBeGreaterThanOrEqual(FLOOR)
        expect(textPx(out.view.zoom)).toBeGreaterThanOrEqual(12)
        // Nothing gained by a zoom down: the person's zoom is kept.
        expect(out.view.zoom).toBe(1)
        expect(out.panAway).toEqual(['D'])
        expect(out.broughtIn).toEqual([])
        expect(out.reason).toMatch(/joined since, a pan away: D \(not whole above the floor zoom 93 %\)/)
        expect(cutCards([...row, joinedD].map((c) => withPortDots(c)), out.view, box)).toEqual([])
        // What was whole at the kept view is whole after it (S2).
        expect(whole(row, out.view)).toEqual(['A', 'B', 'C'])
    })

    it('a joined machine that fits above the floor is still brought in, the zoom not under the floor', () => {
        // D a little lower than the band: a zoom step to 95 % brings it in.
        const near = card('D', 0, 330, 200, 150, 2000)
        const out = reopenView({ kept: { zoom: 1, panX: 40, panY: 100, at: 1000 }, cards: [...row, near], box, floorZoom: FLOOR })
        expect(out.broughtIn).toEqual(['D'])
        expect(out.view.zoom).toBeGreaterThanOrEqual(FLOOR)
        expect(out.view.zoom).toBeLessThan(1)
    })

    it('a person already under the floor is never zoomed lower than their own zoom', () => {
        const kept = { zoom: 0.85, panX: 40, panY: 100, at: 1000 }
        const out = reopenView({ kept, cards: [...row, card('D', 0, 520, 200, 150, 2000)], box, floorZoom: FLOOR })
        expect(out.view.zoom).toBeGreaterThanOrEqual(0.85)
        expect(out.floor).toBe(0.85)
        expect(out.panAway).toEqual(['D'])
    })

    it('a cut card is still cleared at the floor; the zoom never goes under it', () => {
        // Kept at 96 %: B cut by the right edge, C further right.
        const wide = [card('A', 0, 0), card('B', 700, 0), card('C', 0, 200)]
        const out = reopenView({ kept: { zoom: 0.96, panX: 40, panY: 100, at: 1000 }, cards: wide, box, floorZoom: FLOOR })
        expect(out.view.zoom).toBeGreaterThanOrEqual(FLOOR)
        expect(cutCards(wide.map((c) => withPortDots(c)), out.view, box)).toEqual([])
    })

    it('a card the person left cut, that no pan at the floor clears without pushing a whole card off, stays as left and is named', () => {
        // A half off the left edge; B..E fill the rest of the width: bringing A in
        // pushes E off the right, pushing A away cuts B; only under the floor fits.
        const tight = [card('A', 0, 0, 140), card('B', 150, 0), card('C', 380, 0), card('D', 610, 0), card('E', 840, 0, 200)]
        const kept = { zoom: 1, panX: -100, panY: 100, at: 1000 }
        expect(cutCards(tight.map((c) => withPortDots(c)), kept, box).map((c) => c.id)).toEqual(['A'])
        const without = reopenView({ kept, cards: tight, box })
        expect(textPx(without.view.zoom)).toBeLessThan(12)
        const out = reopenView({ kept, cards: tight, box, floorZoom: FLOOR })
        expect(out.refit).toBe(false)
        expect(out.view.zoom).toBeGreaterThanOrEqual(FLOOR)
        expect(out.leftCut).toEqual(['A'])
        expect(out.reason).toMatch(/left as kept: A \(the left edge\)/)
        expect(whole(tight.slice(1), out.view)).toEqual(['B', 'C', 'D', 'E'])
    })
})
