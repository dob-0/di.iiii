import { describe, expect, it } from 'vitest'
import { FRAME_ALL_FLOOR_PX, OPENING_PAD, frameAllFloor, openingView, readableFloor } from './openingView.js'

const box = (width, height, extra = {}) => ({ freeLeft: 0, freeTop: 0, freeRight: width, freeBottom: height, ...extra })
const bounds = { minX: 120, minY: 60, width: 880, height: 300 }

describe('openingView (audit row 7)', () => {
    it('puts the first card 24px from the top-left, slack at the bottom and right', () => {
        const { zoom, panX, panY } = openingView({ bounds, box: box(1440, 805) })
        expect(120 * zoom + panX).toBeCloseTo(OPENING_PAD, 6)
        expect(60 * zoom + panY).toBeCloseTo(OPENING_PAD, 6)
        // the far corner is inside the box, with room left
        expect((120 + 880) * zoom + panX).toBeLessThan(1440)
        expect((60 + 300) * zoom + panY).toBeLessThan(805)
    })

    it('never magnifies past 100 %', () => {
        expect(openingView({ bounds: { minX: 0, minY: 0, width: 300, height: 100 }, box: box(2560, 1250) }).zoom).toBe(1)
    })

    it('a readable floor holds the opening view, never Fit (review #3 of #1430, S3)', () => {
        const wide = { minX: 0, minY: 0, width: 3000, height: 500 }
        expect(readableFloor(12)).toBeCloseTo(1, 6)
        expect(readableFloor(0)).toBe(0)
        expect(openingView({ bounds: wide, box: box(1440, 805) }).zoom).toBeLessThan(0.5)
        expect(openingView({ bounds: wide, box: box(1440, 805), floorZoom: readableFloor(12) }).zoom).toBeCloseTo(1, 6)
        expect(openingView({ bounds: wide, box: box(390, 760), floorZoom: readableFloor(12) }).zoom).toBeCloseTo(1, 6)
        expect(openingView({ bounds: wide, box: box(1440, 805), everything: true, floorZoom: 1 }).zoom).toBeLessThan(0.5)
    })

    it('opens fit-to-width (§3.7): a tall project keeps a readable zoom and continues below', () => {
        const tall = { minX: 0, minY: 0, width: 1600, height: 4000 }
        const { zoom, panY } = openingView({ bounds: tall, box: box(1440, 805) })
        expect(zoom).toBeCloseTo((1440 - 48) / 1600, 6)
        expect(panY).toBeCloseTo(OPENING_PAD, 6)
    })

    it('Fit (everything) shows it all: the smaller of the width and height fits', () => {
        const tall = { minX: 0, minY: 0, width: 400, height: 4000 }
        const { zoom } = openingView({ bounds: tall, box: box(1440, 805), everything: true })
        expect(zoom).toBeCloseTo((805 - 48) / 4000, 6)
    })

    it('is the same on every call (no hidden state)', () => {
        const zooms = Array.from({ length: 5 }, () => openingView({ bounds, box: box(1440, 805) }).zoom)
        zooms.forEach((z) => expect(Math.abs(z / zooms[0] - 1)).toBeLessThan(0.01))
    })

    it('honours a docked window: the free band, not the window, is the box', () => {
        const { zoom, panX } = openingView({ bounds, box: box(1440, 805, { freeLeft: 320 }) })
        expect(120 * zoom + panX).toBeCloseTo(320 + OPENING_PAD, 6)
    })

    it('opens a phone at the larger of fit-to-width and the 11 px-legible zoom, but Fit (everything) shows it all', () => {
        const wide = { minX: 0, minY: 0, width: 2000, height: 400 }
        expect(openingView({ bounds: wide, box: box(390, 760) }).zoom).toBeCloseTo(11 / 13, 6)
        expect(13 * openingView({ bounds: wide, box: box(390, 760) }).zoom).toBeGreaterThanOrEqual(11 - 1e-9)
        expect(openingView({ bounds: wide, box: box(390, 760), everything: true }).zoom).toBeCloseTo((390 - 48) / 2000, 6)
        const narrowGraph = { minX: 0, minY: 0, width: 600, height: 4000 }
        expect(openingView({ bounds: narrowGraph, box: box(390, 760) }).zoom).toBeCloseTo(11 / 13, 6)
        // a wide surface with a window docked beside the canvas is not a phone
        expect(openingView({ bounds: wide, box: box(1200, 760, { freeLeft: 0, freeRight: 680 }), surfaceWidth: 1200 }).zoom).toBeCloseTo((680 - 48) / 2000, 6)
    })
})

// Round 7a of #1430: no card across the band's foot at the open.
describe('openingView: whole cards at the foot', () => {
    // a phone: 390 wide, band from 162 to 753 (the zoom bar's strip)
    const box = { freeLeft: 0, freeRight: 390, freeTop: 162, freeBottom: 753 }
    const bounds = { minX: 40, minY: 0, width: 300, height: 1200 }
    it('a card across the foot comes in whole by a smaller zoom, not under the floor', () => {
        const cards = [{ top: 0, bottom: 274 }, { top: 334, bottom: 585 }, { top: 645, bottom: 900 }]
        const view = openingView({ bounds, box, surfaceWidth: 390, floorZoom: 0.93, cards })
        expect(view.zoom).toBeGreaterThanOrEqual(0.93)
        expect(view.zoom).toBeLessThan(1)
        const top = 162 + OPENING_PAD
        expect(top + 585 * view.zoom).toBeLessThanOrEqual(753)
        expect(top + 645 * view.zoom).toBeGreaterThanOrEqual(753)
    })
    it('no room above the floor: the zoom stays and the card is a pan down away', () => {
        const cards = [{ top: 0, bottom: 700 }]
        expect(openingView({ bounds, box, surfaceWidth: 390, floorZoom: 0.93, cards }).zoom).toBe(1)
    })
    it('frameAll (the first open of an installation on a desk or laptop): every card whole, under the floor if it must (round 7b of #1430, part 3)', () => {
        const band = (width, height) => ({ freeLeft: 0, freeTop: 0, freeRight: width, freeBottom: height })
        const tall = { minX: 0, minY: 0, width: 1100, height: 720 }
        // width alone opens at 100 % with the lowest card past the foot; Frame All brings it in
        expect(openingView({ bounds: tall, box: band(1280, 740) }).zoom).toBe(1)
        const framed = openingView({ bounds: tall, box: band(1280, 740), frameAll: true, floorZoom: 0.93 })
        expect(framed.zoom).toBeCloseTo((740 - 2 * OPENING_PAD) / 720, 6)
        expect(framed.panY + 720 * framed.zoom).toBeLessThanOrEqual(740 - OPENING_PAD + 1e-6)
        // too tall for the floor: the first frame goes under it, every card whole (N8642)
        expect(openingView({ bounds: { ...tall, height: 1400 }, box: band(1280, 740), frameAll: true, floorZoom: 0.93 }).zoom).toBeCloseTo((740 - 2 * OPENING_PAD) / 1400, 6)
        // centred across the band when the height bounds it: no empty band on one side only
        const tallest = openingView({ bounds: { ...tall, height: 1400 }, box: band(1280, 740), frameAll: true })
        const left = tallest.panX
        const right = 1280 - (tallest.panX + 1100 * tallest.zoom)
        expect(Math.abs(left - right)).toBeLessThan(1e-6)
        // a phone keeps its own rule
        expect(openingView({ bounds: tall, box: band(390, 700), frameAll: true }).zoom).toBe(openingView({ bounds: tall, box: band(390, 700) }).zoom)
    })
    it('Fit (everything) is not snapped', () => {
        const cards = [{ top: 0, bottom: 274 }, { top: 334, bottom: 585 }]
        const fit = openingView({ bounds, box, surfaceWidth: 390, everything: true, cards })
        expect(fit.zoom).toBe(openingView({ bounds, box, surfaceWidth: 390, everything: true }).zoom)
    })
})

describe('the first open\'s Frame All floor (round 7c of #1430, part 2, S1c)', () => {
    const card = (id, x, y, w = 300, h = 300) => ({ id, minX: x, minY: y, maxX: x + w, maxY: y + h })
    it('9 px is the floor: 13 px text gives a 0.7 zoom', () => {
        expect(FRAME_ALL_FLOOR_PX).toBe(9)
        expect(frameAllFloor(13)).toBe(0.7)
        expect(frameAllFloor(NaN)).toBe(0)
    })
    it('frames every card when it can stay at or over the floor', () => {
        const cards = [card('a', 0, 0), card('b', 400, 0)]
        const view = openingView({ bounds: { minX: 0, minY: 0, width: 700, height: 300 }, box: box(1280, 720), frameAll: true, surfaceWidth: 1280, frameFloor: 0.7, frameCards: cards })
        expect(view.framed).toBeUndefined()
        expect(view.zoom).toBe(1)
    })
    it('under the floor it frames the cards it can, in the order given, and names the rest a pan away', () => {
        // Four rows of three: the whole needs about 0.35, the floor is 0.7.
        const cards = []
        for (let row = 0; row < 4; row += 1) for (let col = 0; col < 3; col += 1) cards.push(card(`r${row}c${col}`, col * 450, row * 450))
        const joined = cards.find((c) => c.id === 'r3c2')
        const ordered = [joined, ...cards.filter((c) => c !== joined)]
        const view = openingView({ bounds: { minX: 0, minY: 0, width: 1200, height: 1650 }, box: box(1280, 720), frameAll: true, surfaceWidth: 1280, frameFloor: 0.7, frameCards: ordered })
        expect(view.zoom).toBeGreaterThanOrEqual(0.7)
        expect(view.framed[0]).toBe('r3c2')
        expect(view.framed.length + view.panAway.length).toBe(12)
        expect(view.panAway.length).toBeGreaterThan(0)
        // every framed card is whole in the box
        for (const id of view.framed) {
            const c = cards.find((x) => x.id === id)
            expect(c.minX * view.zoom + view.panX).toBeGreaterThanOrEqual(0)
            expect(c.maxX * view.zoom + view.panX).toBeLessThanOrEqual(1280)
            expect(c.minY * view.zoom + view.panY).toBeGreaterThanOrEqual(0)
            expect(c.maxY * view.zoom + view.panY).toBeLessThanOrEqual(720)
        }
    })
    it('a phone never takes this path', () => {
        const view = openingView({ bounds: { minX: 0, minY: 0, width: 1200, height: 1650 }, box: box(390, 700), frameAll: true, surfaceWidth: 390, frameFloor: 0.7, frameCards: [card('a', 0, 0)] })
        expect(view.framed).toBeUndefined()
    })
})
