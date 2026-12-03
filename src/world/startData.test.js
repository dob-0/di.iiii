import { describe, expect, it } from 'vitest'
import cuts from './pageCuts.json'
import checked from './startWorks.json'
import { FILL, fit, cutSize, justify, MAX_PHOTOS, place, shownPhotos, stage, startWorks } from './startData.js'

const page = (n, assetId = `a${n}`) => ({ id: `p${n}`, assetId, url: `/a/${assetId}`, name: `${n}.webp`, index: n })

describe('startWorks', () => {
    const world = { works: [page(1), page(2), page(3), page(4), page(5)] }
    const list = [{ page: 'a2', title: 'one', kind: 'k', line: 'l', source: 'page 2' }, { page: 'a4', title: 'two', kind: 'k', line: 'l', source: 'page 4' }]

    it('a work starts at its page and takes the pages after it until the next work', () => {
        const works = startWorks(world, { a1: [[0, 0, 1, 1]], a2: [[0, 0, 0.5, 1]], a3: [[0, 0, 1, 0.5], [0, 0.5, 1, 1]], a4: [[0, 0, 1, 1]], a5: [] }, list)
        expect(works.map((w) => w.title)).toEqual(['one', 'two'])
        expect(works[0].photos.map((p) => p.url)).toEqual(['/a/a2', '/a/a3', '/a/a3'])
        expect(works[1].photos).toHaveLength(1) // page 5 holds only words
    })

    it('pages before the first work are left out; a page the cut never saw shows whole', () => {
        const works = startWorks(world, {}, list)
        expect(works[0].photos.map((p) => p.box)).toEqual([[0, 0, 1, 1], [0, 0, 1, 1]])
        expect(works.flatMap((w) => w.photos).some((p) => p.url === '/a/a1')).toBe(false)
    })

    it('a work with no photo at all is not a stop', () => {
        expect(startWorks(world, { a2: [], a3: [] }, list).map((w) => w.title)).toEqual(['two'])
    })

    it('the checked list matches the cut room: every work starts on a cut page, every title is set', () => {
        for (const work of checked.works) {
            expect(cuts[work.page], work.source).toBeDefined()
            expect(work.title.trim().length, work.source).toBeGreaterThan(0)
            expect(work.kind, work.source).toBe(work.kind.toLowerCase())
        }
    })

    it('the retired words never reach a visitor (di-brand voice, vocabulary.md)', () => {
        const words = JSON.stringify(checked.works)
        expect(words).not.toMatch(/studio_network/i)
        expect(words).not.toMatch(/\bdi\.i\b(?!i)/)
    })
})

describe('justify', () => {
    const frame = { w: 900, h: 600 }

    it('fills the frame width with one row of wide photos', () => {
        const g = justify([{ ratio: 3, pixels: 4000 }, { ratio: 3, pixels: 4000 }], { w: 900, h: 200 })
        expect(g.width).toBeCloseTo(900, 0)
        expect(g.items[1].x).toBeCloseTo(458, 0)
    })

    it('stacks tall photos side by side, never past the frame height', () => {
        const g = justify([{ ratio: 0.7, pixels: 4000 }, { ratio: 0.7, pixels: 4000 }, { ratio: 0.7, pixels: 4000 }], frame)
        expect(g.height).toBeLessThanOrEqual(600.01)
        expect(new Set(g.items.map((i) => i.y)).size).toBe(1)
    })

    it('never draws a photo bigger than its own pixels', () => {
        const g = justify([{ ratio: 1.5, pixels: 300 }], frame)
        expect(g.items[0].w).toBeLessThanOrEqual(300.01)
    })

    it('rows shrunk to fit the height still line up at both edges', () => {
        const g = justify([{ ratio: 1.5, pixels: 4000 }, { ratio: 0.8, pixels: 4000 }, { ratio: 1.2, pixels: 4000 }, { ratio: 1, pixels: 4000 }, { ratio: 0.7, pixels: 4000 }], { w: 900, h: 400 })
        const rights = new Map()
        for (const i of g.items) rights.set(Math.round(i.y), Math.max(rights.get(Math.round(i.y)) || 0, i.x + i.w))
        for (const right of rights.values()) expect(right).toBeCloseTo(g.width, 5)
        expect(g.height).toBeLessThanOrEqual(400.01)
    })

    it('avoids a sliver: no photo smaller than minSide when another arrangement allows it', () => {
        const photos = [1.5, 1.5, 3, 1.7, 1.7, 0.6].map((ratio) => ({ ratio, pixels: 5000 }))
        const g = justify(photos, { w: 1100, h: 700 }, 16, 3, 88)
        for (const i of g.items) expect(Math.min(i.w, i.h)).toBeGreaterThanOrEqual(88 - 0.01)
    })

    it('fit: thin photos step out of a narrow stop while that widens it, at least 3 stay', () => {
        const s = stage(1920, 1080)
        const sizes = [0.7, 0.6, 0.5, 0.26, 0.23, 0.65].map((ratio) => ({ ratio, pixels: 5000 }))
        const before = justify(sizes, s.frame, s.gap, s.maxRows, s.minSide)
        expect(before.width).toBeLessThan(FILL * s.frame.w) // the case: a narrow, height-bound stop
        const { group, keep } = fit(sizes, s)
        expect(keep.length).toBeGreaterThanOrEqual(3)
        expect(keep).not.toContain(4) // the narrowest went first
        expect(group.items).toHaveLength(keep.length)
        expect(group.width).toBeGreaterThan(before.width)
    })

    it('fit: a stop that already fills its room keeps every photo', () => {
        const s = stage(1920, 1080)
        const sizes = [1.5, 1.4, 1.6].map((ratio) => ({ ratio, pixels: 5000 }))
        expect(fit(sizes, s).keep).toEqual([0, 1, 2])
    })

    it('picks more rows when that shows the photos bigger', () => {
        const g = justify([{ ratio: 1.5, pixels: 4000 }, { ratio: 1.5, pixels: 4000 }, { ratio: 1.5, pixels: 4000 }, { ratio: 1.5, pixels: 4000 }], { w: 900, h: 700 })
        expect(new Set(g.items.map((i) => Math.round(i.y))).size).toBe(2)
    })
})

describe('the stage', () => {
    it('a desk sets photos right of the caption, both centred and inside the screen', () => {
        const s = stage(1536, 864)
        const g = justify([{ ratio: 1.6, pixels: 1500 }], s.frame)
        const at = place(1536, 864, s, g)
        expect(at.caption.left).toBeGreaterThanOrEqual(s.margin - 0.5)
        expect(at.left + g.width).toBeLessThanOrEqual(1536 - s.margin + 0.5)
        expect(at.caption.left).toBe(s.margin)
        expect(at.left - (at.caption.left + s.caption)).toBeGreaterThanOrEqual(s.gutter - 0.01)
    })

    it('a phone sets photos above the caption, in from the margin', () => {
        const s = stage(390, 844)
        const g = justify([{ ratio: 1.6, pixels: 1500 }, { ratio: 1.6, pixels: 1500 }], s.frame, s.gap, s.maxRows)
        const at = place(390, 844, s, g)
        expect(at.left).toBe(s.margin)
        expect(at.caption.top).toBeCloseTo(at.top + g.height + 24, 5)
        expect(at.top + g.height).toBeLessThan(844 - 56)
    })

    it('shows at most six photos per stop, the biggest, in page order', () => {
        const photos = Array.from({ length: 9 }, (_, i) => ({ i, a: i % 3 }))
        const shown = shownPhotos(photos, (p) => p.a)
        expect(shown).toHaveLength(MAX_PHOTOS)
        expect(shown.map((p) => p.i)).toEqual([...shown.map((p) => p.i)].sort((a, b) => a - b))
    })

    it('a cut knows its own shape and pixels', () => {
        expect(cutSize([0, 0, 0.5, 0.25], { w: 1500, h: 1500 })).toEqual({ ratio: 2, pixels: 750 })
    })
})
