import { describe, expect, it } from 'vitest'
import sharp from 'sharp'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { EXISTING, LONGEST, cutPhotos, groupWorks, slugOf, storyDocument } from './works-to-spaces.mjs'

const page = (n) => ({ id: `e${n}`, type: 'image', components: { media: { assetId: `a${n}` }, transform: { position: [0, 0, 0] } } })
const doc = { entities: [page(3), page(1), page(2), { id: 't', type: 'text' }], assets: [1, 2, 3].map((n) => ({ id: `a${n}`, name: `${n}.webp`, url: `/api/projects/home/assets/a${n}` })) }

describe('works to spaces (owner N8371/N8372: a story and a space are one thing)', () => {
    it('groups the home pages into works in page order, and links a work that has a space', () => {
        const works = groupWorks(doc, [{ page: 'a1', title: 'One thing' }, { page: 'a3', title: 'Cascade club' }])
        expect(works.map((w) => [w.space, w.existing, w.pages.map((p) => p.asset.name)])).toEqual([
            ['one-thing', false, ['1.webp', '2.webp']],
            [EXISTING['Cascade club'], true, ['3.webp']]
        ])
    })

    it('names a space from its title in plain lowercase', () => {
        expect(['di.ex: no_map', 'bisetka v:2 talk_place', 'immersion: 8.8.8', 'echo/4'].map(slugOf)).toEqual(['di-ex-no-map', 'bisetka-v-2-talk-place', 'immersion-8-8-8', 'echo-4'])
    })

    it('writes the story project as its photos standing in one row, centred, with its name above', () => {
        const [work] = groupWorks(doc, [{ page: 'a1', title: 'One thing' }])
        const out = storyDocument({ version: 3, entities: [] }, work, 'one-thing-story', [{ id: 'p1', name: '1-1.webp', ratio: 1 }, { id: 'p2', name: '1-2.webp', ratio: 2 }])
        const images = out.entities.filter((e) => e.type === 'image')
        expect(images.map((e) => e.components.media.assetId)).toEqual(['p1', 'p2'])
        const xs = images.map((e) => e.components.transform.position[0])
        expect(xs[0] - 1.5 + (xs[1] + 3)).toBeCloseTo(0) // left edge and right edge mirror each other
        expect(out.entities.find((e) => e.type === 'text').components.text.value).toBe('One thing')
        expect(out.assets.map((a) => a.url)).toEqual(['/api/projects/one-thing-story/assets/p1', '/api/projects/one-thing-story/assets/p2'])
    })
})

describe('photos cut from a sharp deck page (owner N8373: better quality)', () => {
    it('cuts each box at the page\'s own size, and keeps no side over LONGEST', async () => {
        const page = await sharp({ create: { width: 6000, height: 3000, channels: 3, background: '#444' } }).png().toBuffer()
        const [big, small] = await cutPhotos(page, [[0, 0, 1, 1], [0, 0, 0.1, 0.1]])
        expect((await sharp(big.data).metadata()).width).toBe(LONGEST)
        expect(big.ratio).toBe(2)
        expect((await sharp(small.data).metadata()).width).toBe(600)
    })

    it('every page in the deck map is a walk page with a deck page and a dpi from 300 to 900', () => {
        const map = JSON.parse(readFileSync(join(__dirname, '../../src/world/deckPages.json'), 'utf8')).pages
        expect(Object.keys(map).length).toBe(67)
        for (const p of Object.values(map)) {
            expect(p.deck).toBeGreaterThan(0)
            expect(p.dpi).toBeGreaterThanOrEqual(300)
            expect(p.dpi).toBeLessThanOrEqual(900)
        }
    })

    it('every hidden photo names a page and a photo and says why', () => {
        const { hidden } = JSON.parse(readFileSync(join(__dirname, '../../src/world/photoFilter.json'), 'utf8'))
        for (const h of hidden) expect(h.page && h.photo && h.reason).toBeTruthy()
    })
})

describe('photos that do not suit (fresh review 12-04)', () => {
    it('leaves out slivers and almost black frames, keeps an ordinary photo', async () => {
        const { unfit } = await import('./works-to-spaces.mjs')
        expect(unfit({ ratio: 5, light: 80 })).toMatch(/sliver/)
        expect(unfit({ ratio: 1 / 4, light: 80 })).toMatch(/sliver/)
        expect(unfit({ ratio: 1.5, light: 6 })).toBe('almost black')
        expect(unfit({ ratio: 1.5, light: 80 })).toBeNull()
    })
    it('knows the same photo, and its mirror, from a different one', async () => {
        const sharp = (await import('sharp')).default
        const { photoHash, samePhoto } = await import('./works-to-spaces.mjs')
        const w = 64, h = 48, raw = Buffer.alloc(w * h * 3)
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = (x * 4 + ((y * 7) % 50)) & 255; raw.set([v, v, v], (y * w + x) * 3) }
        const img = await sharp(raw, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer()
        const a = await photoHash(img)
        const flipped = await photoHash(await sharp(img).flop().png().toBuffer())
        const smaller = await photoHash(await sharp(img).resize(32, 24).png().toBuffer())
        const other = await photoHash(await sharp(img).rotate(90).png().toBuffer())
        expect(samePhoto(a, smaller)).toBe(true)
        expect(samePhoto(a, flipped)).toBe(true)
        expect(samePhoto(a, other)).toBe(false)
    })
})
