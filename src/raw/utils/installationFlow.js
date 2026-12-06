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
export const flowInstallation = (cards, { width, heightOf, widthOf, left = FLOW_LEFT, minGap = FLOW_MIN_GAP, rowGap = FLOW_ROW_GAP, every = false } = {}) => {
    if (!(width > 0) || cards.length < 2 || (!every && !cards.every(isFlowingCard))) return cards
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

// A layout wider than the canvas it is opened on (round 7a of #1430, B1: the
// desk's layout opened on a laptop cut the machine that just joined, or went
// under 12 px to frame it). Drawn only, never written: the stored places stay
// the person's, and a wide screen still draws them as placed. Two steps, the
// gentle one first:
// 1. SQUEEZE (one-dimensional layout compaction, the compaction step of graph
//    layout): the cards fall into column blocks by their x spans; only the
//    empty gaps between blocks shrink, never under SQUEEZE_MIN_GAP (room for a
//    wire's bend and its words). Every card keeps its row, its column and who is left of whom.
// 2. WRAP: when even the squeezed layout needs a zoom under the text floor
//    (`floor`), every card goes into the columns the width holds, in reading
//    order (a phone: one column), as the machines di placed already do.
// Node editors (Blender, Nuke, Unreal, React Flow fitView) never move a
// person's nodes; they Frame All and let the text shrink. Here the 12 px
// floor and "nothing cut" both hold, so the drawing gives instead.
// 120: a wire's bend and its status words ("saved …") between two columns;
// at 60 the laptop's label sat across a wire and on a card (round 7a try 1).
export const SQUEEZE_MIN_GAP = 120

/**
 * @param cards  the cards of one scope as stored (`graphX`, `graphY`)
 * @param width  the canvas width in CSS px (graph units at 100 %)
 * @param pad    the open view's pad on each side
 * @param floor  the lowest zoom the open may use (12 px text)
 * @returns the same cards when they fit at 100 %; else squeezed; else wrapped
 */
export const fitLayoutToWidth = (cards, { width, widthOf, heightOf, pad = 24, floor = 1, minGap = SQUEEZE_MIN_GAP } = {}) => {
    const room = (Number(width) || 0) - 2 * pad
    if (!(room > 0) || cards.length < 2) return cards
    const spans = cards.map((card) => ({ x: card.graphX ?? 0, right: (card.graphX ?? 0) + widthOf(card) }))
    const minX = Math.min(...spans.map((span) => span.x))
    const wide = Math.max(...spans.map((span) => span.right)) - minX
    if (wide <= room) return cards
    const blocks = []
    for (const span of [...spans].sort((a, b) => a.x - b.x)) {
        const last = blocks[blocks.length - 1]
        if (last && span.x < last.right) last.right = Math.max(last.right, span.right)
        else blocks.push({ left: span.x, right: span.right })
    }
    const spare = blocks.slice(1).map((block, i) => Math.max(0, block.left - blocks[i].right - minGap))
    const total = spare.reduce((sum, value) => sum + value, 0)
    if (wide - total <= room / floor) {
        const take = total > 0 ? Math.min(1, (wide - room) / total) : 0
        let shift = 0
        const shifts = blocks.map((block, i) => {
            if (i > 0) shift += Math.round(spare[i - 1] * take)
            return { left: block.left, shift }
        })
        return cards.map((card) => {
            const x = card.graphX ?? 0
            const by = (shifts.filter((s) => s.left <= x).pop() || { shift: 0 }).shift
            return by ? { ...card, graphX: x - by } : card
        })
    }
    return flowInstallation(cards, { width, widthOf, heightOf, every: true })
}

/**
 * A person places a card while the flow is drawing them (round 6 of #1430):
 * before, the flow stopped and EVERY card jumped to its stored place. Now the
 * batch first stores where each other flowing card is DRAWN at that moment
 * (and takes it out of the flow), so nothing but the placed card moves. One
 * batch, so one undo puts everything back.
 *
 * A batch places a card when it moves a flowing card (updateNode with graphX
 * or graphY) or creates a top-level card di did not place (createNode
 * without values.autoPlaced).
 *
 * @param ops     the batch about to be applied (an op or an array of ops)
 * @param flowed  the cards as the flow draws them now, or null/[] when nothing flows
 * @returns the batch, led by the pins when it places a card; else as given
 */
export const pinFlowOps = (ops, flowed) => {
    const list = Array.isArray(ops) ? ops : [ops]
    if (!flowed?.length) return ops
    const flowing = new Map(flowed.map((card) => [card.id, card]))
    const moved = new Set()
    let places = false
    for (const op of list) {
        const payload = op?.payload || {}
        if (op?.type === 'updateNode' && flowing.has(payload.nodeId) && (payload.patch?.graphX !== undefined || payload.patch?.graphY !== undefined)) {
            moved.add(payload.nodeId)
            places = true
        } else if (op?.type === 'createNode' && payload.node && !payload.node.parentId && payload.node.values?.autoPlaced !== true) {
            places = true
        }
    }
    if (!places) return ops
    const pins = flowed.filter((card) => !moved.has(card.id)).map((card) => ({
        type: 'updateNode',
        payload: { nodeId: card.id, patch: { graphX: card.graphX, graphY: card.graphY, values: { autoPlaced: false } } }
    }))
    // A moved flowing card is the person's from now on.
    const placed = list.map((op) => (op?.type === 'updateNode' && moved.has(op.payload?.nodeId)
        ? { ...op, payload: { ...op.payload, patch: { ...op.payload.patch, values: { ...(op.payload.patch?.values || {}), autoPlaced: false } } } }
        : op))
    return [...pins, ...placed]
}
