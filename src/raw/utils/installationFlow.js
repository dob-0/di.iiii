// The machines di laid out by itself fill the width of the screen they are
// looked at on, in reading order, a row at a time (round 5 of #1430: six
// machines left a hole under the first, a 390 px empty band on a desk, and on
// a phone cards 2-5 off to the right). Worked out every render from the
// stored order, never written to the project: a phone and a desk on the same
// space each get their own columns.
// A card a PERSON placed (values.autoPlaced false) is stored once in the
// shared space and stands at that place on every screen, as in a node editor
// (Figma, TouchDesigner, React Flow: one shared canvas coordinate per node).
// The cards di placed keep flowing per screen around it: a person's card is a
// fixed obstacle, and the slot it had in the flow stays held (values.flowFrom,
// its place before the move), so moving one card moves no other card on any
// screen unless it is dropped onto one (round 7b of #1430, review #4 S1).
// The slot stays held only while a canvas stays open at its width: at the
// next open or a resize the cards di placed close it up (`holds`, from
// holdsSince), never during the move itself, so nothing jumps under the hand
// (round 7b of #1430, part 2: the desk showed a hole between Machine A and B).
export const FLOW_LEFT = 40
export const FLOW_MIN_GAP = 150
export const FLOW_ROW_GAP = 60
// The clear space the flowing cards keep round a person's card.
export const FLOW_CLEAR = 24

/** How many columns of `cardWidth` fit `width`, and the gap that spreads them to its right edge. */
export const flowColumns = (width, cardWidth, { left = FLOW_LEFT, minGap = FLOW_MIN_GAP } = {}) => {
    const room = Math.max(0, (Number(width) || 0) - 2 * left)
    const count = Math.max(1, Math.floor((room + minGap) / (cardWidth + minGap)))
    const gap = count > 1 ? Math.max(minGap, Math.floor((room - count * cardWidth) / (count - 1))) : 0
    return { count, gap }
}

export const isFlowingCard = (node) => !node?.parentId && node?.values?.autoPlaced === true

const meet = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
const heldSlot = (card) => {
    const from = card?.values?.flowFrom
    return !card?.parentId && Number.isFinite(from?.x) && Number.isFinite(from?.y) ? from : null
}

/**
 * Which moved cards still hold their old slot on one canvas: those a person
 * placed AFTER it opened (or last changed width). A card already the person's
 * at the open holds none, so the cards di placed close the hole it left.
 * @param cardsAtOpen the cards as stored when the canvas opened at this width
 * @returns `(card) => boolean`, flowInstallation's `holds`
 */
export const holdsSince = (cardsAtOpen) => {
    const settled = new Set((cardsAtOpen || []).filter((card) => !card?.parentId && !isFlowingCard(card)).map((card) => card.id))
    return (card) => !settled.has(card.id)
}

/**
 * @param cards    the cards of one scope as stored (`graphX`, `graphY`)
 * @param width    the canvas width in graph units at 100 %
 * @param heightOf `(card) => drawn height`; widthOf `(card) => drawn width`
 * @param every    flow every card, a person's too (fitLayoutToWidth's wrap)
 * @param holds    `(card) => boolean`: does a moved card still hold its old slot (holdsSince); default yes
 * @param first    the id of a card di placed that takes the first slot (a phone: the machine that
 *                 joined most recently, round 7c of #1430, part 2, S3); the rest keep reading order
 * @returns the same cards; each one di placed in its slot, every other one where it is stored
 */
export const flowInstallation = (cards, { width, heightOf, widthOf, left = FLOW_LEFT, minGap = FLOW_MIN_GAP, rowGap = FLOW_ROW_GAP, clear = FLOW_CLEAR, every = false, holds = () => true, first = null } = {}) => {
    if (!(width > 0) || cards.length < 2) return cards
    const flows = every ? () => true : isFlowingCard
    if (!cards.some(flows)) return cards
    const fixed = cards.filter((card) => !flows(card))
    // In reading order of the stored places; a person's card that left the
    // flow keeps holding its old slot (drawn where it is stored, not there).
    const order = [
        ...cards.filter(flows).map((card) => ({ card, x: card.graphX ?? 0, y: card.graphY ?? 0 })),
        ...fixed.filter((card) => heldSlot(card) && holds(card)).map((card) => ({ card, x: heldSlot(card).x, y: heldSlot(card).y, held: true }))
    ].sort((a, b) => a.y - b.y || a.x - b.x)
    const lead = first ? order.findIndex((entry) => entry.card.id === first && !entry.held) : -1
    if (lead > 0) order.unshift(...order.splice(lead, 1))
    const cardWidth = Math.max(...order.map((entry) => widthOf(entry.card)))
    const { count, gap } = flowColumns(width, cardWidth, { left, minGap })
    const obstacles = fixed.map((card) => ({ x: (card.graphX ?? 0) - clear, y: (card.graphY ?? 0) - clear, w: widthOf(card) + 2 * clear, h: heightOf(card) + 2 * clear }))
    const placed = new Map()
    let y = Math.min(...order.map((entry) => entry.y))
    let next = 0
    while (next < order.length) {
        let rowHeight = 0
        let used = false
        let blockedTo = y + 1
        for (let column = 0; column < count && next < order.length; column += 1) {
            const entry = order[next]
            if (!entry.held) {
                const x = left + column * (cardWidth + gap)
                const box = { x, y, w: widthOf(entry.card), h: heightOf(entry.card) }
                const hits = obstacles.filter((obstacle) => meet(obstacle, box))
                // A person's card stands here: the slot is skipped, the card takes the next.
                if (hits.length) {
                    blockedTo = Math.max(blockedTo, ...hits.map((obstacle) => obstacle.y + obstacle.h))
                    continue
                }
                placed.set(entry.card.id, { x, y })
            }
            rowHeight = Math.max(rowHeight, heightOf(entry.card))
            used = true
            next += 1
        }
        y = used ? y + rowHeight + rowGap : blockedTo
    }
    return cards.map((card) => {
        const at = placed.get(card.id)
        return !at || (at.x === card.graphX && at.y === card.graphY) ? card : { ...card, graphX: at.x, graphY: at.y }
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
 * A person places a card while the flow is drawing it (round 7b of #1430,
 * review #4 S1): only that card becomes the person's. Its new place is stored
 * once in the shared space; it leaves the flow (autoPlaced false) and keeps
 * its old slot held (values.flowFrom, its stored place before the move), so
 * the cards still flowing stay where they are on this screen and on every
 * other. Before (round 6) the batch also stored the placing screen's drawn
 * place of EVERY other card, so a phone move turned every screen into one
 * column. One op, so one undo puts the card back into the flow (autoPlaced
 * true, flowFrom null).
 *
 * @param ops      the batch about to be applied (an op or an array of ops)
 * @param flowing  the cards di placed, as STORED (not as drawn), or null/[]
 * @returns the batch, each move of a flowing card marked as the person's; else as given
 */
export const pinFlowOps = (ops, flowing) => {
    if (!flowing?.length) return ops
    const stored = new Map(flowing.map((card) => [card.id, card]))
    const list = Array.isArray(ops) ? ops : [ops]
    let marks = false
    const out = list.map((op) => {
        const payload = op?.payload || {}
        const card = op?.type === 'updateNode' ? stored.get(payload.nodeId) : null
        if (!card || (payload.patch?.graphX === undefined && payload.patch?.graphY === undefined)) return op
        marks = true
        const values = { ...(payload.patch.values || {}), autoPlaced: false, flowFrom: { x: card.graphX ?? 0, y: card.graphY ?? 0 } }
        return { ...op, payload: { ...payload, patch: { ...payload.patch, values } } }
    })
    return marks ? out : ops
}

/**
 * Where a move of a card is stored (review #5 of #1430, B1): a card a person
 * placed is stored at its STORED place plus the move (the drawn place may be
 * another screen's look or an opened fold's push, drawn only), so a 10 px
 * nudge on a phone moves it 10 px on every screen. A card di placed is drawn
 * in this screen's flow; the person drops it where they see it: the drawn
 * place plus the move, which pinFlowOps then makes the person's.
 *
 * @param stored the card as stored in the space; drawn the card as drawn here
 * @param x, y   where the move put the card on this screen (drawn + delta)
 * @returns `{ x, y }` to store
 */
export const storedMoveTo = (stored, drawn, x, y) => {
    if (!stored || isFlowingCard(stored)) return { x, y }
    const at = (value) => Number(value) || 0
    return {
        x: at(stored.graphX) + (x - at(drawn?.graphX ?? stored.graphX)),
        y: at(stored.graphY) + (y - at(drawn?.graphY ?? stored.graphY))
    }
}
