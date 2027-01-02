'use strict'
// Where the di window's views go, as a pure function of the window's CURRENT
// content size and its mode (diWindow.js calls it on every size, scale, screen
// or state change). The page always reaches the content's bottom and right
// edge: a view that stops short leaves a band of the window's background
// (owner's screen 2026-12-06, Hyprland: the bottom 106 px of a 683x830 window).

const BAR_HEIGHT = 64
const FOLDED_HEIGHT = 3
// Full screen: the see-through strip at the top edge that the pointer touches.
const EDGE_HEIGHT = 2
// Show mode: the short hint after a refused key. It is on the audience's
// screen, so it is small, in the bottom right corner, never over the middle of
// the page, and gone after 2.5 s (review r3, 2026-12-06).
const HINT_HEIGHT = 28
const HINT_WIDTH = 300
const HINT_MARGIN = 12

// content: { width, height } of the window's content now (getContentBounds).
// mode: { htmlFull, appFull, show, corner, overlay, revealed, folded }
//   corner: show mode with a hint or a question in the bottom right corner.
// Returns { bar: { visible, bounds }, page: bounds } in content coordinates.
const layoutOf = (content, mode) => {
    const width = Math.max(0, Math.round(content.width))
    const height = Math.max(0, Math.round(content.height))
    const { htmlFull, appFull, show, corner, overlay, revealed, folded } = mode
    const collapsed = show || appFull || folded
    const pageTop = htmlFull || appFull || show ? 0 : folded ? FOLDED_HEIGHT : BAR_HEIGHT
    let barHeight
    if (htmlFull) barHeight = 0
    // show mode: a see-through edge that does nothing, or the hint's band
    else if (show) barHeight = corner ? HINT_HEIGHT : EDGE_HEIGHT
    else if (overlay) barHeight = height
    else if (collapsed && revealed) barHeight = BAR_HEIGHT
    else if (appFull) barHeight = EDGE_HEIGHT
    else if (folded) barHeight = FOLDED_HEIGHT
    else barHeight = BAR_HEIGHT
    // the show hint (or the corner question): its own small box in the bottom right corner
    const barBounds = show && corner
        ? { x: Math.max(0, width - HINT_WIDTH - HINT_MARGIN), y: Math.max(0, height - HINT_HEIGHT - HINT_MARGIN), width: Math.min(HINT_WIDTH, width), height: HINT_HEIGHT }
        : { x: 0, y: 0, width, height: Math.max(barHeight, 1) }
    const top = Math.min(pageTop, height)
    return {
        bar: { visible: barHeight > 0, bounds: barBounds },
        page: { x: 0, y: top, width, height: height - top }
    }
}

module.exports = { layoutOf, BAR_HEIGHT, FOLDED_HEIGHT, EDGE_HEIGHT, HINT_HEIGHT, HINT_WIDTH, HINT_MARGIN }
