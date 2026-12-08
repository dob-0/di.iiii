import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import RawGraphSurface, { LOD_TIERS, farTitleLayout, lodTierForZoom } from './RawGraphSurface.jsx'
import { CARD_BODY_FONT_PX, CARD_CONTENT_LINE_HEIGHT, CARD_WIDTH, cardHeight, cardMinHeight, summaryPreviewLayout } from '../utils/cardGeometry.js'
import { createNode, getNodeCardLines, getNodeType } from '../../project/nodeRegistry.js'

// THE invariant behind semantic zoom.
//
// Wire endpoints are computed from CARD_WIDTH / HEADER_HEIGHT / PORT_ROW_HEIGHT
// and the port index. Level-of-detail rendering is only allowed to change what
// is drawn INSIDE a card's box — never the box, never a port's position. A tier
// that shifted either would detach every wire on that node, and it would read
// as a rendering glitch rather than a bug, which is exactly why it needs a test
// rather than care.
//
// Three independent judges named this as the single highest risk of the
// semantic-zoom work. Do not delete this file.

const makeNode = (typeId, overrides = {}) => ({
    ...createNode(typeId, { graphX: overrides.graphX ?? 0, graphY: overrides.graphY ?? 0 }),
    ...overrides
})

// A zoom comfortably inside each tier, so the assertions do not sit on a
// hysteresis boundary.
const ZOOM_IN_TIER = { block: 0.1, header: 0.3, summary: 0.65, full: 1 }

const geometryAtZoom = (nodes, edges, zoom) => {
    const { container, unmount } = render(
        <RawGraphSurface nodes={nodes} edges={edges} initialZoom={zoom} />
    )
    const cards = [...container.querySelectorAll('.raw-graph-node-card')].map((el) => ({
        left: el.style.left,
        top: el.style.top,
        width: el.style.width,
        height: el.style.height
    }))
    // The `d` attribute of every wire encodes both endpoints, so comparing the
    // path strings compares the port centres exactly.
    const wires = [...container.querySelectorAll('svg path')].map((p) => p.getAttribute('d'))
    unmount()
    return { cards, wires }
}

describe('graph geometry is invariant across detail tiers', () => {
    const colorNode = makeNode('value.color', { id: 'color-1', graphX: 0, graphY: 0 })
    const cubeNode = makeNode('geom.cube', { id: 'cube-1', graphX: 320, graphY: 40 })
    const sinNode = makeNode('math.op', { id: 'sin-1', graphX: 660, graphY: 200, values: { operation: 'sin' } })
    // A List and a Text: the summary tier draws their rows (N8725), their box must not move either.
    const listNode = makeNode('view.list', { id: 'list-1', graphX: 1000, graphY: 0, values: { groups: ['Bar'], items: [{ text: 'ice', group: 'Bar' }, { text: 'limes', group: 'Bar' }] } })
    const textNode = makeNode('view.text', { id: 'text-1', graphX: 1000, graphY: 300, values: { content: 'one\ntwo' } })
    const nodes = [colorNode, cubeNode, sinNode, listNode, textNode]
    const edges = [
        { id: 'e1', fromNodeId: 'color-1', fromPort: 'out', toNodeId: 'cube-1', toPort: 'color' }
    ]

    it('renders every tier for this fixture (so the comparison is meaningful)', () => {
        for (const tier of LOD_TIERS) {
            expect(lodTierForZoom(ZOOM_IN_TIER[tier])).toBe(tier)
        }
    })

    it('keeps card boxes byte-identical at every tier', () => {
        const reference = geometryAtZoom(nodes, edges, ZOOM_IN_TIER.full).cards
        expect(reference.length).toBe(nodes.length)
        for (const tier of LOD_TIERS) {
            const { cards } = geometryAtZoom(nodes, edges, ZOOM_IN_TIER[tier])
            expect(cards, `card boxes changed at tier "${tier}"`).toEqual(reference)
        }
    })

    it('keeps wire endpoints byte-identical at every tier', () => {
        const reference = geometryAtZoom(nodes, edges, ZOOM_IN_TIER.full).wires
        expect(reference.length).toBeGreaterThan(0)
        for (const tier of LOD_TIERS) {
            const { wires } = geometryAtZoom(nodes, edges, ZOOM_IN_TIER[tier])
            expect(wires, `wire endpoints moved at tier "${tier}"`).toEqual(reference)
        }
    })
})

describe('lodTierForZoom', () => {
    it('drops detail monotonically as zoom falls', () => {
        const order = [1.5, 1, 0.7, 0.5, 0.4, 0.3, 0.2, 0.1, 0.05]
        const ranks = order.map((z) => LOD_TIERS.indexOf(lodTierForZoom(z)))
        for (let i = 1; i < ranks.length; i += 1) {
            expect(ranks[i]).toBeLessThanOrEqual(ranks[i - 1])
        }
    })

    it('holds the current tier through a small wobble on a threshold', () => {
        // Pinching to exactly the boundary and jittering must not flicker the
        // markup back and forth.
        const justBelow = LOD_LABELS_BOUNDARY - 0.01
        expect(lodTierForZoom(justBelow, 'full')).toBe('full')
        // …but a decisive move past the band does change tier.
        expect(lodTierForZoom(LOD_LABELS_BOUNDARY - 0.05, 'full')).toBe('summary')
    })
})

// The full tier starts where the 13-unit card body is 11 screen px (11 / 13).
// Kept local so the test fails loudly if the production threshold moves without
// the test being reconsidered.
const LOD_LABELS_BOUNDARY = 11 / 13

// A card's height is Math.max(inputs, outputs, 1) rows. Containers gained
// outputs in 2026-08-19's "a wire can start from a container" change, and every
// one of them still has outputs <= inputs — so no card grew, no port centre
// moved, and no wire on any saved document detached.
//
// This is not decoration. A third output on universe.world would push every
// World card one row taller, shift every port centre below it, and the wires on
// every existing document would visibly detach — which reads as a rendering
// glitch rather than as a bug, and would be found late.
describe('containers did not change shape when they gained outputs', () => {
    it.each([
        // 3 / 3 since 2026-10-02: Objects in, Picture out (owner, nodes audit).
        // Both APPENDED, so Title and Sky keep their rows and their wires.
        ['universe.world', 3, 3],
        ['universe.desk.3d', 5, 3],
        ['universe.space', 1, 0],
        ['studio', 1, 1]
    ])('%s keeps outputs (%i) at or under inputs (%i)', (typeId, inputs, outputs) => {
        const type = getNodeType(typeId)
        expect(type.inputs.length).toBe(inputs)
        expect(type.outputs.length).toBe(outputs)
        expect(type.outputs.length).toBeLessThanOrEqual(type.inputs.length)
    })

    it('renders a World card at the same height it did with no outputs at all', () => {
        const world = createNode('universe.world', { id: 'w' })
        const { container } = render(
            <RawGraphSurface nodes={[world]} edges={[]} initialZoom={1} />
        )
        // 44 header + 3 rows of 22 + 8. The third row is the Objects INPUT
        // (2026-10-02); Picture shares it, because three outputs cannot exceed
        // three inputs — outputs still never grow the card.
        expect(container.querySelector('.raw-graph-node-card').style.height).toBe('118px')
    })
})

describe('a Scene gaining Objects and Picture moved no existing joint', () => {
    it('Title and Sky keep rows 0 and 1 on both sides', () => {
        const type = getNodeType('universe.world')
        expect(type.inputs.slice(0, 2).map((port) => port.id)).toEqual(['title', 'bgColor'])
        expect(type.outputs.slice(0, 2).map((port) => port.id)).toEqual(['title', 'bgColor'])
    })
})

// Audit 2026-10-05 row 7: semantic zoom keyed to ON-SCREEN size.
describe('semantic zoom by on-screen size', () => {
    it('shows the full card while the 13-unit body is at least 11px on screen, and not below', () => {
        expect(CARD_BODY_FONT_PX).toBe(13)
        expect(lodTierForZoom(11 / 13 + 0.001)).toBe('full')
        expect(lodTierForZoom(11 / 13 - 0.05)).toBe('summary')
        for (const zoom of [0.85, 1, 1.5, 2]) expect(CARD_BODY_FONT_PX * zoom).toBeGreaterThanOrEqual(11)
    })

    it('is the summary from 50 % up to the full tier, then the title alone', () => {
        expect(lodTierForZoom(0.5)).toBe('summary')
        expect(lodTierForZoom(0.7)).toBe('summary')
        expect(lodTierForZoom(0.45)).toBe('header')
        expect(lodTierForZoom(0.2)).toBe('header')
    })

    it('keeps the card 200 wide while its body text is 13 on an 18 line', () => {
        expect(CARD_WIDTH).toBe(200)
        expect(CARD_CONTENT_LINE_HEIGHT).toBe(18)
    })

    // Owner 2026-12-07 N8725: zoomed out, every card showed only "HOLDS · 5"
    // and no text. The summary now keeps the rows, one line each, legible.
    const lines = [
        { kind: 'group', text: 'Bar' }, { kind: 'row', text: 'ice' }, { kind: 'row', text: 'limes' },
        { kind: 'group', text: 'Studio' }, { kind: 'row', text: 'cables' }
    ]
    const roomFor = (rows) => rows.length * 22 + 8

    it('keeps a List\'s rows in the summary, headings carrying their counts', () => {
        const preview = summaryPreviewLayout({ lines, more: 0 }, 1, roomFor(lines))
        expect(preview.lines.map((line) => line.text)).toEqual(['Bar · 2', 'ice', 'limes', 'Studio · 1', 'cables'])
        expect(preview.more).toBe(0)
        const text = summaryPreviewLayout({ lines: [{ kind: 'line', text: 'a' }, { kind: 'line', text: 'b' }], more: 0 }, 1, 2 * 22 + 8)
        expect(text.lines.map((line) => line.text)).toEqual(['a', 'b'])
    })

    it('counts what did not fit on the last line, never on a line of its own', () => {
        const preview = summaryPreviewLayout({ lines, more: 2 }, 1.5, roomFor(lines))
        const shown = preview.lines.filter((line) => line.kind !== 'group').length
        expect(shown).toBeGreaterThan(0)
        expect(shown + preview.more).toBe(5)
        expect(preview.lines[preview.lines.length - 1].more).toBe(preview.more)
        // review R2-1: a heading that fits ends the list with its own count, not the row above's
        const profiles = [{ kind: 'group', text: 'Mine' }, { kind: 'row', text: 'stays' }, { kind: 'group', text: 'Yours' }, { kind: 'row', text: '…' }]
        const cut = summaryPreviewLayout({ lines: profiles, more: 0 }, 1, 3 * 18 + 4 - 8)
        expect(cut.lines.map((line) => line.text)).toEqual(['Mine · 1', 'stays', 'Yours · 1'])
        expect(cut.lines[2].more).toBe(1)
        expect(summaryPreviewLayout({ lines, more: 0 }, 0.5, roomFor(lines)).scale).toBe(1)
        expect(summaryPreviewLayout(null, 1)).toBeNull()
    })

    // Review 2026-12-07 M1/M2: a SMALL card must show text too, at every zoom of
    // the summary tier, and never draw past its own edge. Real cards, real boxes.
    const smallCards = {
        'List, one group, one row': createNode('view.list', { values: { groups: ['Bar'], items: [{ text: 'ice', group: 'Bar' }] } }),
        'List, two rows, no group': createNode('view.list', { values: { items: [{ text: 'ice' }, { text: 'limes' }] } }),
        'Text, one line': createNode('view.text', { values: { text: 'one line' } }),
        'Text, two lines': createNode('view.text', { values: { text: 'one\ntwo' } }),
        'List resized to its smallest': (() => {
            const node = createNode('view.list', { values: { groups: ['Bar'], items: [{ text: 'ice', group: 'Bar' }, { text: 'limes', group: 'Bar' }] } })
            return { ...node, values: { ...node.values, cardSize: { w: 200, h: 1 } } }
        })()
    }
    for (const [name, node] of Object.entries(smallCards)) {
        it(`shows text on a small card at every summary zoom: ${name}`, () => {
            const content = getNodeCardLines(node, { unlimited: true })
            expect(content).toBeTruthy()
            const room = cardHeight(node) - cardMinHeight(node)
            const rows = content.lines.filter((line) => line.kind !== 'group').length + (content.more || 0)
            for (let zoom = 0.48; zoom < 11 / 13; zoom += 0.01) {
                const preview = summaryPreviewLayout(content, 11 / (CARD_BODY_FONT_PX * zoom), room)
                const shown = preview.lines.filter((line) => line.kind !== 'group')
                // a card resized to its smallest has no box for text at any zoom
                if (room - 4 + 8 >= CARD_BODY_FONT_PX * preview.scale) expect(shown.length, `${name} at ${zoom.toFixed(2)}`).toBeGreaterThan(0)
                else expect(preview.lines).toEqual([])
                expect(shown.length + preview.more).toBe(rows)
                const used = preview.lines.reduce((sum, line) => sum + line.height, 0)
                // inside the card: the list's 4 inset, down to the card's edge
                expect(used, `${name} at ${zoom.toFixed(2)}`).toBeLessThanOrEqual(room - 4 + 8 + 0.001)
            }
        })
    }

    // Owner 2026-12-07 N8813: further out (the title tier, under 1/2) the cards went
    // empty. The rows stay while the card is wide enough on screen to read a line.
    it('keeps the rows below 1/2 while the card is at least 40px wide on screen', () => {
        const list = { ...createNode('view.list', { graphX: 0, graphY: 0, values: { groups: ['Bar'], items: [{ text: 'ice', group: 'Bar' }, { text: 'limes', group: 'Bar' }] } }), id: 'l2' }
        const wide = render(<RawGraphSurface nodes={[list]} edges={[]} initialZoom={0.45} />)
        expect(wide.container.querySelector('.raw-graph-node-card.is-lod-header')).toBeTruthy()
        const rows = [...wide.container.querySelectorAll('.raw-graph-node-content.is-summary .raw-graph-node-content-line.is-row')]
        // a 200-wide card at 0.45: the rows start under the title, every row shown or counted
        const texts = rows.map((row) => row.querySelector('.raw-graph-node-content-text').textContent)
        expect(texts[0]).toBe('ice')
        const counted = Number(rows[rows.length - 1].querySelector('.raw-graph-node-content-count')?.textContent?.slice(1) || 0)
        expect(texts.length + counted).toBe(2)
        expect(parseFloat(rows[0].style.fontSize) * 0.45).toBeCloseTo(11, 0)
        wide.unmount()
        const narrow = render(<RawGraphSurface nodes={[list]} edges={[]} initialZoom={0.19} />)  // 38px wide
        expect(narrow.container.querySelector('.raw-graph-node-content.is-summary')).toBeNull()
        narrow.unmount()
        const sized = { ...list, id: 'l3', values: { ...list.values, cardSize: { w: 420, h: 300 } } }
        const far = render(<RawGraphSurface nodes={[sized]} edges={[]} initialZoom={0.3} />)
        expect(far.container.querySelectorAll('.raw-graph-node-content.is-summary .raw-graph-node-content-line.is-row').length).toBeGreaterThan(0)
        far.unmount()
    })

    // Owner 2026-12-07 N8821: at the farthest zoom the cards were blank boxes.
    it('keeps every card titled at 11px on screen, far out too, inside the card', () => {
        for (const zoom of [0.6, 0.4, 0.25, 0.15, 0.1]) {
            const t = farTitleLayout(zoom, 400)
            expect(t.fontSize * zoom, `title at ${zoom}`).toBeCloseTo(11)
            expect(t.fontSize * 1.15 + 2).toBeLessThanOrEqual(400)
        }
        expect(farTitleLayout(0.4, 400).far).toBe(false)
        expect(farTitleLayout(0.2, 400).overflow).toBeGreaterThan(0)
        // a card too short on screen for an 11px line: the title fits the card instead
        const short = farTitleLayout(0.05, 74)
        expect(short.fontSize * 1.15).toBeLessThanOrEqual(70.001)
        const list = { ...createNode('view.list', { graphX: 0, graphY: 0, values: { groups: ['Bar'], items: [{ text: 'ice', group: 'Bar' }] } }), id: 'l4', label: 'Shopping' }
        const block = render(<RawGraphSurface nodes={[list]} edges={[]} initialZoom={0.12} />)
        const label = block.container.querySelector('.raw-graph-node-card.is-lod-block .raw-graph-node-label.is-far')
        expect(label).toBeTruthy()
        expect(label.textContent.trim().length).toBeGreaterThan(0)
        block.unmount()
        // a thing in the room (an object card) is titled the same way (review N8821 M3)
        const thing = { id: 'obj-1', entityId: 'e1', label: 'Chair', typeLabel: 'Cube', graphX: 0, graphY: 0, height: 120 }
        const far = render(<RawGraphSurface nodes={[]} edges={[]} objectCards={[thing]} initialZoom={0.12} />)
        const objLabel = far.container.querySelector('.raw-graph-object-card .raw-graph-node-label')
        expect(objLabel?.textContent).toBe('Chair')
        expect(parseFloat(objLabel.style.fontSize) * 0.12).toBeCloseTo(11, 0)
        far.unmount()
    })

    it('draws the summary tier with the rows, counter-scaled', () => {
        const list = { ...createNode('view.list', { graphX: 0, graphY: 0, values: { groups: ['Bar'], items: [{ text: 'ice', group: 'Bar' }, { text: 'limes', group: 'Bar' }] } }), id: 'l1' }
        const full = render(<RawGraphSurface nodes={[list]} edges={[]} initialZoom={1} />)
        expect(full.container.querySelectorAll('.raw-graph-node-content-line.is-row').length).toBeGreaterThan(0)
        full.unmount()
        const summary = render(<RawGraphSurface nodes={[list]} edges={[]} initialZoom={0.65} />)
        expect(summary.container.querySelector('.raw-graph-node-content.is-summary')).toBeTruthy()
        const rows = [...summary.container.querySelectorAll('.raw-graph-node-content.is-summary .raw-graph-node-content-line.is-row')]
        expect(rows.length).toBeGreaterThan(0)
        expect(rows[0].textContent).toBe('ice')
        expect(parseFloat(rows[0].style.fontSize) * 0.65).toBeCloseTo(11, 0)
    })
})
