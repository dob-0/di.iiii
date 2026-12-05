import { describe, expect, it } from 'vitest'
import { pushBelowOpenFolds } from './foldPush.js'

const card = (id, graphX, graphY, height, storedHeight = height, width = 300) => ({ id, graphX, graphY, height, storedHeight, width })
const boxOf = (c) => ({ width: c.width, height: c.height, storedHeight: c.storedHeight })
const ys = (cards) => Object.fromEntries(cards.map((c) => [c.id, c.graphY]))

describe('pushBelowOpenFolds', () => {
    it('leaves every card where it is stored while no fold is open', () => {
        const cards = [card('a', 0, 0, 200), card('b', 0, 260, 100)]
        expect(pushBelowOpenFolds(cards, boxOf)).toBe(cards)
    })

    it('pushes the card under an opened fold below it, and the one under that', () => {
        // a grew from 200 to 400: b (60 under a) and c (60 under b) move down.
        const cards = [card('a', 0, 0, 400, 200), card('b', 0, 260, 100), card('c', 0, 420, 50)]
        const out = pushBelowOpenFolds(cards, boxOf)
        expect(ys(out)).toEqual({ a: 0, b: 424, c: 548 })
    })

    it('does not move a card in another column, one above, or one far enough below', () => {
        const cards = [card('a', 0, 100, 400, 200), card('side', 450, 300, 100), card('up', 0, 0, 60), card('far', 0, 900, 50)]
        expect(ys(pushBelowOpenFolds(cards, boxOf))).toEqual({ a: 100, side: 300, up: 0, far: 900 })
    })

    it('keeps cards a person laid over each other as they are', () => {
        const cards = [card('a', 0, 0, 400, 200), card('over', 100, 150, 100)]
        expect(ys(pushBelowOpenFolds(cards, boxOf))).toEqual({ a: 0, over: 150 })
    })
})
