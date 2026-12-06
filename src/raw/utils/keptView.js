// A reopen at this screen's kept view (review #5 of #1430, S2; N8642 "desk is
// desk look is look"). The kept view comes back as it was left; it is then
// nudged only as much as needed so that, at the size and bars this open has:
//   - no card is cut by an edge or sits under a bar (each card is whole in the
//     free band, or wholly off the canvas: a pan away);
//   - a machine that joined since this screen last kept its view is whole in
//     view, the newest first (older ones that do not fit stay a pan away).
// The smallest pan does it if one can; only then the zoom steps down, 5 % at a
// time, about the band's middle. The person's zoom is kept whenever a pan does.
// A card is its box WITH its port dots (withPortDots): no dot is past or on
// an edge either (review #6 of #1430, B1).
// Pure: cards in graph units, the box in canvas pixels (RawGraphSurface's
// visibleBox plus the canvas's own width and height).

import { PORT_DOT_RADIUS } from './cardGeometry.js'
import { OPENING_PAD } from './openingView.js'

const EPS = 0.5
const ZOOM_STEP = 0.95
const ZOOM_STEPS = 14
// A pan that brings a card in leaves it the same pad from the edge as the first
// open does (openingView.js), never flush on it (review #6 of #1430, B1).
const PAD = OPENING_PAD
// A card pushed off is pushed 2 px past the edge, never left on it (a card whose
// top sits ON the foot line still counts as cut by it). A card in view is at
// least this far inside every edge of the band: flush on an edge counts as cut.
const GAP = 2

/** A card's box with its port dots, which sit over its left and right edges (graph units). */
export const withPortDots = (card, radius = PORT_DOT_RADIUS) => ({ ...card, minX: card.minX - radius, maxX: card.maxX + radius })

const rectOf = (card, view) => ({
    left: card.minX * view.zoom + view.panX,
    top: card.minY * view.zoom + view.panY,
    right: card.maxX * view.zoom + view.panX,
    bottom: card.maxY * view.zoom + view.panY
})

// Whole in the free band: below the bars, above the foot, clear of docks.
const isWhole = (r, box) => r.left >= box.freeLeft + GAP - EPS && r.right <= box.freeRight - GAP + EPS
    && r.top >= box.freeTop + GAP - EPS && r.bottom <= box.freeBottom - GAP + EPS
// Wholly off the canvas: no part of it drawn, not even under a bar. At the foot
// the canvas ends at `awayBottom` when a solid strip covers the rest (a phone's
// foot strip), else at its own bottom.
const footOf = (box) => (Number.isFinite(box.awayBottom) ? box.awayBottom : box.height)
const isAway = (r, box) => r.right < 0 || r.left > box.width || r.bottom < 0 || r.top > footOf(box)

/** Cards neither whole in view nor wholly off the canvas, with the edge or bar that cuts each. */
export const cutCards = (cards, view, box) => cards.flatMap((card) => {
    const r = rectOf(card, view)
    if (isWhole(r, box) || isAway(r, box)) return []
    const by = r.top < box.freeTop + GAP - EPS ? 'the top bars' : r.bottom > box.freeBottom - GAP + EPS ? 'the bottom edge' : r.left < box.freeLeft + GAP - EPS ? 'the left edge' : 'the right edge'
    return [{ id: card.id, label: card.label || card.id, by }]
})

// The smallest pan (dx, dy) that leaves no card cut and every `keep` card
// whole. The answer's coordinates are each 0 or an edge of some card's
// "whole" or "away" range, so those are the only candidates to try.
const smallestPan = (cards, view, box, keep, needOne) => {
    const xs = new Set([0])
    const ys = new Set([0])
    for (const card of cards) {
        const r = rectOf(card, view)
        // In: PAD from the edge, as the first open, never flush (review #6, B1). Away: GAP past it.
        for (const dx of [box.freeLeft + PAD - r.left, box.freeRight - PAD - r.right, -r.right - GAP, box.width - r.left + GAP]) xs.add(dx)
        for (const dy of [box.freeTop + PAD - r.top, box.freeBottom - PAD - r.bottom, -r.bottom - GAP, footOf(box) - r.top + GAP]) ys.add(dy)
    }
    const pairs = []
    for (const dx of xs) for (const dy of ys) pairs.push([dx, dy, Math.hypot(dx, dy)])
    pairs.sort((a, b) => a[2] - b[2])
    for (const [dx, dy] of pairs) {
        const moved = { zoom: view.zoom, panX: view.panX + dx, panY: view.panY + dy }
        if (!keep.every((card) => isWhole(rectOf(card, moved), box)) || cutCards(cards, moved, box).length) continue
        // A view that showed cards never lands on an empty stretch of canvas.
        if (needOne && !cards.some((card) => isWhole(rectOf(card, moved), box))) continue
        return moved
    }
    return null
}

const pct = (zoom) => Math.round(zoom * 100)

/**
 * @param {object} args
 * @param {{zoom:number,panX:number,panY:number,at?:number}} args.kept  this screen's kept view (`at`: when it was kept)
 * @param {Array<{id,label,minX,minY,maxX,maxY,joinedAt?:number}>} args.cards  the cards drawn, graph units
 * @param {{width,height,freeLeft,freeRight,freeTop,freeBottom}} args.box  the canvas and its free band, px
 * @param {number} [args.minZoom]
 * @returns {{ view, nudged:boolean, cut:Array, joined:string[], broughtIn:string[], panAway:string[], reason:string, refit:boolean }}
 *   `refit`: no pan or zoom down to half the kept zoom clears it; the caller frames all.
 */
export const reopenView = ({ kept, cards: given, box, minZoom = 0.1 }) => {
    const cards = given.map((card) => withPortDots(card))
    const start = { zoom: kept.zoom, panX: kept.panX, panY: kept.panY }
    const keptAt = Number(kept.at) || 0
    // Joined since this screen kept its view; without a kept time nothing counts.
    const joined = keptAt ? cards.filter((card) => Number(card.joinedAt) > keptAt).sort((a, b) => b.joinedAt - a.joinedAt) : []
    const cutAtStart = cutCards(cards, start, box)
    const joinedAway = joined.filter((card) => !isWhole(rectOf(card, start), box))
    if (!cutAtStart.length && !joinedAway.length) {
        return { view: start, nudged: false, cut: [], joined: joined.map((c) => c.label), broughtIn: [], panAway: [], reason: '', refit: false }
    }
    const showedAny = cards.some((card) => !isAway(rectOf(card, start), box))
    // What the person was looking at stays: a card whole at the kept view is
    // whole after the nudge too. A pan that would push it away to make room
    // for a cut one is no nudge (round 7d of #1430: a pan of 881 px pushed
    // three whole cards off the desk to give Machine A its pad); the zoom
    // steps down instead.
    const shown = cards.filter((card) => isWhole(rectOf(card, start), box))
    const midX = (box.freeLeft + box.freeRight) / 2
    const midY = (box.freeTop + box.freeBottom) / 2
    for (let step = 0; step <= ZOOM_STEPS; step += 1) {
        const zoom = Math.max(minZoom, start.zoom * ZOOM_STEP ** step)
        // Zoom about the band's middle: the graph point there stays there.
        const scaled = { zoom, panX: midX - (midX - start.panX) * (zoom / start.zoom), panY: midY - (midY - start.panY) * (zoom / start.zoom) }
        // Newest joined first: drop the oldest until the rest fit at this zoom.
        for (let keepCount = joined.length; keepCount >= Math.min(1, joined.length); keepCount -= 1) {
            const keep = [...joined.slice(0, keepCount), ...shown.filter((card) => !joined.includes(card))]
            const view = smallestPan(cards, scaled, box, keep, showedAny)
            if (!view) continue
            const broughtIn = joinedAway.filter((card) => joined.slice(0, keepCount).includes(card)).map((card) => card.label)
            const panAway = joined.slice(keepCount).map((card) => card.label)
            const parts = [`pan ${Math.round(view.panX - start.panX)},${Math.round(view.panY - start.panY)} px`]
            if (step) parts.push(`zoom ${pct(start.zoom)} → ${pct(zoom)} %`)
            if (cutAtStart.length) parts.push(`cut at the kept view: ${cutAtStart.map((c) => `${c.label} (${c.by})`).join(', ')}`)
            if (broughtIn.length) parts.push(`joined since: ${broughtIn.join(', ')} brought into view`)
            if (panAway.length) parts.push(`joined since, a pan away: ${panAway.join(', ')}`)
            return { view, nudged: true, cut: cutAtStart, joined: joined.map((c) => c.label), broughtIn, panAway, reason: parts.join('; '), refit: false }
        }
        if (zoom <= minZoom) break
    }
    return { view: start, nudged: true, cut: cutAtStart, joined: joined.map((c) => c.label), broughtIn: [], panAway: [], reason: `no pan or zoom down to ${pct(start.zoom * ZOOM_STEP ** ZOOM_STEPS)} % clears it: framed all`, refit: true }
}
