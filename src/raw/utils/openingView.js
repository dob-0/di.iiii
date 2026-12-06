// The view a canvas opens in (audit 2026-10-05 §3.7, row 7): FIT-TO-WIDTH,
// top-left aligned with a 24px pad, never magnified past 100%. The slack goes
// at the bottom — never above the first card; a project taller than the window
// continues below it (pan or scroll), its cards at a size that can be read.
// Fit (H, `everything`) is the overview: every card in view, width and height. One pure
// function, so the same cards in the same box give the same view on every
// load, and a test can say so.
//
// Fit (everything) is the person asking to see it all: no floor, the card
// answers with fewer words (semantic zoom, `lodTierForZoom`). The OPENING view
// may be given a readable floor (`floorZoom`): the zoom at which the canvas's
// body text is OPENING_READABLE_PX on screen (review #3 of #1430, S3: six
// machines opened under 12 px). What does not fit is a pan or scroll away.
export const OPENING_READABLE_PX = 12
/** The zoom where text of `bodyPx` CSS px reads OPENING_READABLE_PX; 0 when unknown. */
export const readableFloor = (bodyPx) => (Number.isFinite(bodyPx) && bodyPx > 0 ? OPENING_READABLE_PX / bodyPx : 0)

export const OPENING_PAD = 24
// The first open's Frame All may go under the 12 px floor, but only down to
// this (review #5 of #1430, S1c): under it the frame holds the cards it can,
// in reading order with the machine that joined most recently first, and
// names the rest as a pan away (round 7c of #1430, part 2).
export const FRAME_ALL_FLOOR_PX = 9
/** The zoom where text of `bodyPx` CSS px reads FRAME_ALL_FLOOR_PX, up to the next whole percent; 0 when unknown. */
export const frameAllFloor = (bodyPx) => (Number.isFinite(bodyPx) && bodyPx > 0 ? Math.ceil((FRAME_ALL_FLOOR_PX / bodyPx) * 100) / 100 : 0)
// The smallest text on an installation card at 100 % (eyebrow and thing rows,
// measured: run1.log of round 6, "smallest text 13 px"). The flow draws a
// layout that fits the canvas at OPENING_TEXT_FLOOR (round 7a of #1430).
export const CARD_SMALLEST_TEXT_PX = 13
export const OPENING_TEXT_FLOOR = Math.ceil(readableFloor(CARD_SMALLEST_TEXT_PX) * 100) / 100
export const OPENING_MAX_ZOOM = 1
// Under this width the box is a phone's: fit to the WIDTH (a finger scrolls
// down), but never below the summary tier, so a long project does not open
// as a smear.
export const OPENING_NARROW_WIDTH = 700
export const OPENING_SUMMARY_FLOOR = 0.5
// Measured choice (2026-10-07, 390x844): at 50 % a card's body text is
// 13 * 0.5 = 6.5 px and the card is a tall, mostly empty box (summary tier).
// At 11/13 (= 0.846, the zoom where the full tier starts) the text is the
// 11 px the token scale allows as its smallest, a card is ~170 px wide, so one
// card reads whole with the next peeking in — a finger pans to the rest.
// `OPENING_PHONE_FLOOR` is what a phone opens at; set it back to
// OPENING_SUMMARY_FLOOR for the 50 % opening.
export const OPENING_PHONE_FLOOR = 11 / 13

/**
 * @param bounds `{minX, minY, width, height}` of everything to show, graph units
 * @param box    the visible band: `{freeLeft, freeTop, freeRight, freeBottom}`, px
 * @returns `{ zoom, panX, panY }`
 */
// `everything`: the person asked to see it all (Fit, H) — the narrow rule is for
// the OPENING view only.
// `cards` (`[{top, bottom}]`, graph units): a card that would stand across the
// band's foot (cut by the canvas's bottom edge or under the zoom bar) is
// brought whole into view by a smaller zoom, never under the floor; the next
// card then starts below the foot (round 7a of #1430). Without room above the
// floor the zoom stays and the card is cut by the bottom edge: a pan down away.
// `frameAll` (an installation's FIRST open on a desk or laptop screen, round 7b
// of #1430, part 3): every card whole, width and height, as a node editor's
// Frame All. Under the 12 px floor if it must: only this first frame may go
// there (the run log names the zoom); after it the screen keeps its own view
// (canvasView.js). The person's cards are never moved for it.
// `frameFloor` (zoom, frameAllFloor) and `frameCards` (`[{id, minX, minY, maxX, maxY}]`,
// graph units, in the order to keep: the machine that joined most recently,
// then reading order): a Frame All that would go under the floor frames the
// cards that fit at it instead; `framed` and `panAway` name both sets.
export const openingView = ({ bounds, box, everything = false, frameAll = false, surfaceWidth, minZoom = 0.1, maxZoom = 4, floorZoom = 0, cards = [], frameFloor = 0, frameCards = [] }) => {
    const bandWidth = Math.max(1, (box.freeRight - box.freeLeft) - OPENING_PAD * 2)
    const bandHeight = Math.max(1, (box.freeBottom - box.freeTop) - OPENING_PAD * 2)
    const widthFit = bandWidth / Math.max(1, bounds.width)
    const heightFit = bandHeight / Math.max(1, bounds.height)
    // A phone is a narrow SURFACE; a wide one with a window docked beside the
    // canvas has a narrow free band but is not a phone.
    const narrow = (surfaceWidth ?? (box.freeRight - box.freeLeft)) < OPENING_NARROW_WIDTH
    const widthView = Math.min(widthFit, OPENING_MAX_ZOOM)
    const wanted = everything
        ? Math.min(widthFit, heightFit, OPENING_MAX_ZOOM)
        : frameAll && !narrow
            ? Math.min(widthFit, heightFit, OPENING_MAX_ZOOM)
            : Math.max(narrow ? Math.max(widthView, OPENING_PHONE_FLOOR) : widthView, floorZoom)
    let zoom = Math.min(Math.max(wanted, minZoom), maxZoom)
    let framed = null
    let panAway = []
    if (!everything && frameAll && !narrow && frameFloor > 0 && zoom < frameFloor && frameCards.length) {
        const fitOf = (b) => Math.min(bandWidth / Math.max(1, b.maxX - b.minX), bandHeight / Math.max(1, b.maxY - b.minY), OPENING_MAX_ZOOM)
        let held = { minX: frameCards[0].minX, minY: frameCards[0].minY, maxX: frameCards[0].maxX, maxY: frameCards[0].maxY }
        framed = [frameCards[0].id]
        for (const card of frameCards.slice(1)) {
            const grown = { minX: Math.min(held.minX, card.minX), minY: Math.min(held.minY, card.minY), maxX: Math.max(held.maxX, card.maxX), maxY: Math.max(held.maxY, card.maxY) }
            if (fitOf(grown) >= frameFloor) { held = grown; framed.push(card.id) } else panAway.push(card.id)
        }
        bounds = { minX: held.minX, minY: held.minY, width: held.maxX - held.minX, height: held.maxY - held.minY }
        zoom = Math.min(Math.max(fitOf(held), frameFloor, minZoom), maxZoom)
    }
    if (!everything && !(frameAll && !narrow) && cards.length) {
        const lowest = Math.max(floorZoom, minZoom, narrow ? OPENING_PHONE_FLOOR : 0)
        const top = box.freeTop + OPENING_PAD
        for (let guard = 0; guard < cards.length; guard += 1) {
            const across = cards.find((card) => top + (card.top - bounds.minY) * zoom < box.freeBottom - 0.5 && top + (card.bottom - bounds.minY) * zoom > box.freeBottom + 0.5)
            if (!across) break
            const whole = Math.floor(((box.freeBottom - top) / Math.max(1, across.bottom - bounds.minY)) * 1000) / 1000
            if (whole < lowest || whole >= zoom) break
            zoom = whole
        }
    }
    // Frame All centres what it frames across the band (Blender, Nuke, React
    // Flow fitView): a layout the height bounds leaves no empty band on one side
    // only (round 7b of #1430, part 3: six machines on a laptop, 87 px on the right).
    const spare = frameAll && (everything || !narrow) ? Math.max(0, (bandWidth - bounds.width * zoom) / 2) : 0
    return {
        zoom,
        panX: box.freeLeft + OPENING_PAD + spare - bounds.minX * zoom,
        panY: box.freeTop + OPENING_PAD - bounds.minY * zoom,
        ...(framed ? { framed, panAway } : {})
    }
}
