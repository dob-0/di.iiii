import { describe, expect, it } from 'vitest'
import { darkenPages } from './darkPages.js'

// N8337 "the white backgrounds make them black and text's white"; N8344 "check all readble"
const image = (w, h, paint) => {
    const data = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
        const [r, g, b] = paint(x, y); const k = (y * w + x) * 4
        data[k] = r; data[k + 1] = g; data[k + 2] = b; data[k + 3] = 255
    }
    return data
}
const at = (data, w, x, y) => Array.from(data.slice((y * w + x) * 4, (y * w + x) * 4 + 3))
const WHITE = [255, 255, 255]
// a textured colour photo (not flat): a stand-in for a real picture
const photo = (x, y) => [40 + ((x * 37 + y * 11) % 120), 60 + ((x * 13 + y * 29) % 90), 90 + ((x * 7 + y * 17) % 100)]

describe('darkenPages', () => {
    it('turns white paper black and thin black text white', () => {
        const w = 120; const h = 120
        const data = image(w, h, (x, y) => (x >= 58 && x <= 60 && y >= 30 && y <= 90 ? [0, 0, 0] : WHITE))
        darkenPages(data, w, h)
        expect(at(data, w, 5, 5)).toEqual([0, 0, 0])
        expect(at(data, w, 59, 60)).toEqual(WHITE)
    })

    it('fills a thick stroke white, not hollow (logo letters, bold words)', () => {
        const w = 200; const h = 200
        const data = image(w, h, (x, y) => (x >= 70 && x < 110 && y >= 40 && y < 160 ? [0, 0, 0] : WHITE))
        darkenPages(data, w, h)
        expect(at(data, w, 90, 100)).toEqual(WHITE)
        expect(at(data, w, 71, 41)).toEqual(WHITE)
    })

    it('keeps light cyan text bright', () => {
        const w = 120; const h = 120
        const data = image(w, h, (x, y) => (x >= 50 && x < 70 && y >= 30 && y < 90 ? [128, 255, 255] : WHITE))
        darkenPages(data, w, h)
        expect(at(data, w, 60, 60)).toEqual([128, 255, 255])
        expect(at(data, w, 5, 5)).toEqual([0, 0, 0])
    })

    it('leaves a photo alone, right up to its edge, and leaves no white rim', () => {
        const w = 240; const h = 240
        const inPhoto = (x, y) => x >= 40 && x < 200 && y >= 40 && y < 200
        const data = image(w, h, (x, y) => (inPhoto(x, y) ? photo(x, y) : WHITE))
        darkenPages(data, w, h)
        for (const [x, y] of [[120, 120], [40, 120], [41, 41], [199, 199], [120, 40]]) expect(at(data, w, x, y)).toEqual(photo(x, y))
        expect(at(data, w, 39, 120)).toEqual([0, 0, 0])
        expect(at(data, w, 20, 20)).toEqual([0, 0, 0])
    })

    it('keeps a dark panel with white words as it is (already dark)', () => {
        const w = 300; const h = 300
        const panel = (x, y) => x >= 20 && x < 280 && y >= 20 && y < 280
        const word = (x, y) => x >= 100 && x < 104 && y >= 140 && y < 160
        const data = image(w, h, (x, y) => (word(x, y) ? WHITE : panel(x, y) ? [15, 15, 15] : WHITE))
        darkenPages(data, w, h)
        expect(at(data, w, 150, 60)).toEqual([15, 15, 15])
        expect(at(data, w, 101, 150)).toEqual(WHITE)
    })
})
