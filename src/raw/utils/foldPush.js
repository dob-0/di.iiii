// A card whose fold opens grows downward; the cards stacked under it in the
// same column are pushed down so it never covers them (round 3c of #1430).
// Worked out every render from the drawn heights, never written to the
// project: opening a fold on this page must not move anybody's layout, and
// folding it again puts every card back where it is stored.
export const FOLD_PUSH_GAP = 24

const overlapX = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width

/**
 * @param cards    the cards as drawn (`graphX`, `graphY`)
 * @param boxOf    `(card) => ({ width, height, storedHeight })`: drawn width and
 *                 height, and the height the stored layout was made for (a
 *                 card whose fold is closed: both heights are the same)
 * @returns the same cards, those under a grown card with a new `graphY`
 */
export const pushBelowOpenFolds = (cards, boxOf, { gap = FOLD_PUSH_GAP } = {}) => {
    const boxes = cards.map((card) => {
        const { width, height, storedHeight = height } = boxOf(card)
        const y = card.graphY ?? 0
        return { card, x: card.graphX ?? 0, width, height, storedHeight, storedY: y, y }
    })
    if (!boxes.some((box) => box.height > box.storedHeight)) return cards
    const order = [...boxes].sort((a, b) => a.storedY - b.storedY)
    order.forEach((box, index) => {
        for (const above of order.slice(0, index)) {
            if (!overlapX(above, box)) continue
            // Only a card that sat wholly under `above` is pushed; cards a
            // person laid over each other stay as they are.
            const storedGap = box.storedY - (above.storedY + above.storedHeight)
            if (storedGap < 0) continue
            const lowest = above.y + above.height + Math.min(storedGap, gap)
            if (box.y < lowest) box.y = lowest
        }
    })
    return boxes.map((box) => (box.y === box.storedY ? box.card : { ...box.card, graphY: box.y }))
}
