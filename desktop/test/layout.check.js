'use strict'
// layout.js: the page reaches the content's bottom and right edge at every
// size and in every mode; the toolbar stays inside the content.

const test = require('node:test')
const assert = require('node:assert/strict')
const { layoutOf, BAR_HEIGHT, FOLDED_HEIGHT, EDGE_HEIGHT, HINT_HEIGHT, HINT_WIDTH, HINT_MARGIN } = require('../src/layout')

const plain = { htmlFull: false, appFull: false, show: false, corner: false, overlay: false, revealed: false, folded: false }
const MODES = {
    shown: {},
    folded: { folded: true },
    foldedRevealed: { folded: true, revealed: true },
    appFull: { appFull: true },
    appFullRevealed: { appFull: true, revealed: true },
    htmlFull: { htmlFull: true },
    overlay: { overlay: true },
    show: { show: true },
    showCorner: { show: true, corner: true }
}
// the owner's 683x830 (Hyprland, 2026-12-06), the size the app thought it had
// (1440x864), the minimum, the design's laptop and turned sizes, odd sizes
const SIZES = [[683, 830], [1440, 864], [480, 360], [1536, 832], [864, 1504], [511.8, 622.4], [300, 40], [0, 0]]

test('the page fills the content to its bottom and right edge, every size and mode', () => {
    for (const [w, h] of SIZES) {
        for (const [name, m] of Object.entries(MODES)) {
            const { bar, page } = layoutOf({ width: w, height: h }, { ...plain, ...m })
            const W = Math.round(w)
            const H = Math.round(h)
            const at = `${name} ${w}x${h}`
            assert.equal(page.x, 0, at)
            assert.equal(page.width, W, at)
            assert.equal(page.y + page.height, H, `${at}: page bottom`)
            assert.ok(page.height >= 0 && page.y >= 0, at)
            assert.ok(bar.bounds.x >= 0 && bar.bounds.y >= 0 && bar.bounds.x + bar.bounds.width <= Math.max(W, 1), `${at}: bar inside`)
        }
    }
})

test('the page starts under the bar, the folded line, or at the top', () => {
    const at = (m) => layoutOf({ width: 683, height: 830 }, { ...plain, ...m })
    assert.deepEqual(at({}).page, { x: 0, y: BAR_HEIGHT, width: 683, height: 830 - BAR_HEIGHT })
    assert.deepEqual(at({ folded: true }).page, { x: 0, y: FOLDED_HEIGHT, width: 683, height: 830 - FOLDED_HEIGHT })
    for (const m of [{ appFull: true }, { htmlFull: true }, { show: true }, { folded: true, show: true }]) assert.equal(at(m).page.y, 0)
    // a revealed bar lies over the page: the page does not move
    assert.equal(at({ folded: true, revealed: true }).page.y, FOLDED_HEIGHT)
    assert.equal(at({ folded: true, revealed: true }).bar.bounds.height, BAR_HEIGHT)
})

test('the toolbar: its height in each mode, the show hint in the bottom right corner', () => {
    const at = (m) => layoutOf({ width: 1536, height: 832 }, { ...plain, ...m }).bar
    assert.deepEqual(at({}), { visible: true, bounds: { x: 0, y: 0, width: 1536, height: BAR_HEIGHT } })
    assert.equal(at({ htmlFull: true }).visible, false)
    assert.equal(at({ appFull: true }).bounds.height, EDGE_HEIGHT)
    assert.equal(at({ show: true }).bounds.height, EDGE_HEIGHT)
    assert.equal(at({ overlay: true }).bounds.height, 832)
    assert.deepEqual(at({ show: true, corner: true }).bounds, { x: 1536 - HINT_WIDTH - HINT_MARGIN, y: 832 - HINT_HEIGHT - HINT_MARGIN, width: HINT_WIDTH, height: HINT_HEIGHT })
})
