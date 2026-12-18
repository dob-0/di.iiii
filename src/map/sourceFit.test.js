import { describe, expect, it } from 'vitest'
import { sourceFit } from './sourceFit.js'

const WIDE = { width: 2400, height: 1000 }

describe('sourceFit', () => {
    it('fits a portrait video whole into a wide frame, black either side (no crop)', () => {
        const fit = sourceFit(WIDE, { kind: 'video', element: { videoWidth: 1080, videoHeight: 1350 } })
        expect(fit.shownH).toBe(1000)
        expect(fit.shownW).toBe(800)
        expect(fit.offX).toBe(800)
        expect(fit.offY).toBe(0)
    })

    it('fits a picture by its natural size', () => {
        const fit = sourceFit(WIDE, { kind: 'image', element: { naturalWidth: 1920, naturalHeight: 1080 } })
        expect(fit.shownW).toBeCloseTo(1777.78, 1)
        expect(fit.shownH).toBe(1000)
    })

    it('keeps the cover-fit for a camera, as before', () => {
        const fit = sourceFit(WIDE, { kind: 'camera', element: { videoWidth: 1920, videoHeight: 1080 } })
        expect(fit.shownW).toBe(2400)
        expect(fit.shownH).toBe(1350)
        expect(fit.offY).toBe(-175)
    })

    it('leaves a page (laid out at the frame size) exactly on the frame', () => {
        expect(sourceFit(WIDE, { kind: 'html', element: {} })).toEqual({ shownW: 2400, shownH: 1000, offX: 0, offY: 0 })
        expect(sourceFit(WIDE, null)).toEqual({ shownW: 2400, shownH: 1000, offX: 0, offY: 0 })
    })

    it('fills the frame before the file has told its size', () => {
        expect(sourceFit(WIDE, { kind: 'video', element: { videoWidth: 0, videoHeight: 0 } })).toEqual({ shownW: 2400, shownH: 1000, offX: 0, offY: 0 })
    })
})
