// The machines di laid out by itself fill the width of the screen they are
// looked at on, in reading order, a row at a time (round 5 of #1430: six
// machines left a hole under the first, a 390 px empty band on a desk, and on
// a phone cards 2-5 off to the right). Worked out every render from the
// stored order, never written to the project: a phone and a desk on the same
// space each get their own columns. A card a person moved (values.autoPlaced
// false) or placed is the person's layout: then nothing flows and every card
// stands where it is stored.
export const FLOW_LEFT = 40
export const FLOW_MIN_GAP = 150
export const FLOW_ROW_GAP = 60

/** How many columns of `cardWidth` fit `width`, and the gap that spreads them to its right edge. */
export const flowColumns = (width, cardWidth, { left = FLOW_LEFT, minGap = FLOW_MIN_GAP } = {}) => {
    const room = Math.max(0, (Number(width) || 0) - 2 * left)
    const count = Math.max(1, Math.floor((room + minGap) / (cardWidth + minGap)))
    const gap = count > 1 ? Math.max(minGap, Math.floor((room - count * cardWidth) / (count - 1))) : 0
    return { count, gap }
}

export const isFlowingCard = (node) => !node?.parentId && node?.values?.autoPlaced === true

/**
 * @param cards    the cards of one scope as drawn (`graphX`, `graphY`)
 * @param width    the canvas width in graph units at 100 %
 * @param heightOf `(card) => drawn height`; widthOf `(card) => drawn width`
 * @returns the same cards; when every one is placed by di, each in its slot
 */
export const flowInstallation = (cards, { width, heightOf, widthOf, left = FLOW_LEFT, minGap = FLOW_MIN_GAP, rowGap = FLOW_ROW_GAP } = {}) => {
    if (!(width > 0) || cards.length < 2 || !cards.every(isFlowingCard)) return cards
    const order = [...cards].sort((a, b) => (a.graphY ?? 0) - (b.graphY ?? 0) || (a.graphX ?? 0) - (b.graphX ?? 0))
    const cardWidth = Math.max(...order.map(widthOf))
    const { count, gap } = flowColumns(width, cardWidth, { left, minGap })
    const placed = new Map()
    let y = Math.min(...order.map((card) => card.graphY ?? 0))
    for (let start = 0; start < order.length; start += count) {
        const row = order.slice(start, start + count)
        row.forEach((card, column) => placed.set(card.id, { x: left + column * (cardWidth + gap), y }))
        y += Math.max(...row.map(heightOf)) + rowGap
    }
    return cards.map((card) => {
        const at = placed.get(card.id)
        return at.x === card.graphX && at.y === card.graphY ? card : { ...card, graphX: at.x, graphY: at.y }
    })
}
