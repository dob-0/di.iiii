import { describe, expect, it } from 'vitest'
import { isShortened, placeWireLabel, twoLines, wholeTexts } from './wireLabel.js'

// Round 7f of #1430: a phone showed "saved …"; a wire's words are never shortened.
describe('a wire label inside a view is whole or held back', () => {
    const whole = 'saved · not running yet'
    const texts = [whole, twoLines(whole), 'saved …']
    it('drops only the shortened texts', () => {
        expect(isShortened('saved …')).toBe(true)
        expect(isShortened(whole)).toBe(false)
        expect(wholeTexts(texts)).toEqual([whole, twoLines(whole)])
    })
    it('holds the words back where only a shortened text would fit', () => {
        const view = { x: 0, y: 0, w: 90, h: 400 }
        const args = { from: { x: 10, y: 100 }, to: { x: 80, y: 300 }, view }
        expect(placeWireLabel({ ...args, texts })?.text).toBe('saved …')
        expect(placeWireLabel({ ...args, texts: wholeTexts(texts) })).toBeNull()
    })
})
