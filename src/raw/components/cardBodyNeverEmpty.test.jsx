import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import RawGraphSurface, { fillTitleLayout, lodTierForZoom } from './RawGraphSurface.jsx'
import { NODE_TYPES, createNode, getNodeCardTitle } from '../../project/nodeRegistry.js'
import { CARD_WIDTH, cardHeight } from '../utils/cardGeometry.js'

// Owner N10089 (2026-12-17), verbatim: "and aslo when i scroll it goes black fix that
// look that fixes permament we fixed it before too". Zoomed out to the header tier
// every card was a full-size EMPTY black box with only its title, and the zoom check
// passed silently because an empty body is not "cut text".
//
// The guard: for EVERY node kind, at a zoom inside EVERY tier, a card's body shows
// something — its rows, its one-line summary, its picture, its name filling the card
// (is-fill), or, when no whole name fits, its family colour (is-swatch). A title in
// the header strip over a blank box does not count. Do not delete or narrow this.

const ZOOMS = [1, 0.7, 0.45, 0.3, 0.2, 0.12, 0.06]
const KINDS = Object.keys(NODE_TYPES)

// what a card's body shows, read from the drawn markup
const bodyShows = (card) => {
    const shows = []
    if (card.classList.contains('is-swatch')) shows.push('colour')
    const label = card.querySelector('.raw-graph-node-label')
    if (label?.classList.contains('is-fill') && label.style.visibility !== 'hidden' && label.textContent.trim()) shows.push('name')
    if ([...card.querySelectorAll('.raw-graph-node-content-line')].some((l) => l.textContent.trim())) shows.push('rows')
    if (card.querySelector('.raw-graph-node-summary')?.textContent.trim()) shows.push('summary')
    if (card.querySelector('canvas')) shows.push('picture')
    // an Image card's picture or a Colour card's colour (CardFace.jsx), or its one muted line
    if (card.querySelector('.raw-card-face, .raw-card-empty-hint')?.textContent?.trim?.() || card.querySelector('.raw-card-face')) shows.push('face')
    if (card.querySelector('.raw-graph-node-edit')) shows.push('editor')
    return shows
}

describe('no card body is ever empty, any kind, any tier (owner N10089)', () => {
    it('knows every kind', () => {
        expect(KINDS.length).toBeGreaterThanOrEqual(150)
    })

    for (const zoom of ZOOMS) {
        it(`every kind shows something in its body at zoom ${zoom} (${lodTierForZoom(zoom)} tier)`, () => {
            const nodes = KINDS.map((typeId, i) => ({
                ...createNode(typeId, { graphX: (i % 12) * (CARD_WIDTH + 80), graphY: Math.floor(i / 12) * 900 }),
                id: `k${i}`
            }))
            const view = render(<RawGraphSurface nodes={nodes} edges={[]} initialZoom={zoom} />)
            const empty = []
            for (const card of view.container.querySelectorAll('.raw-graph-node-card[data-card-id]')) {
                const node = nodes.find((n) => n.id === card.dataset.cardId)
                if (!bodyShows(card).length) empty.push(`${node.typeId} "${getNodeCardTitle(node)}" h=${cardHeight(node)}`)
            }
            view.unmount()
            expect(empty, `${empty.length} empty cards at zoom ${zoom}`).toEqual([])
        })
    }
})

describe('fillTitleLayout: the name as big as fits, whole words', () => {
    it('grows a short name past the 13px title, never past 36px on screen', () => {
        const t = fillTitleLayout(0.4, 300, 'Cube')
        expect(t.fill).toBe(true)
        expect(t.fontSize * 0.4).toBeGreaterThan(13)
        expect(t.fontSize * 0.4).toBeLessThanOrEqual(36.001)
    })

    it('stays inside the room it was given', () => {
        for (const [zoom, room] of [[1, 120], [0.4, 300], [0.2, 90], [0.1, 66]]) {
            const t = fillTitleLayout(zoom, room, 'Laser Trace Output')
            if (!t) continue
            expect(t.lines * t.fontSize * 1.05, `zoom ${zoom} room ${room}`).toBeLessThanOrEqual(room)
        }
    })

    it('gives nothing when no whole name fits at the smallest legible size', () => {
        expect(fillTitleLayout(0.05, 40, 'Supercalifragilistic')).toBeNull()
        expect(fillTitleLayout(0.4, 300, '')).toBeNull()
    })
})

describe('brickCards and objectCards never show an empty dark body at any zoom', () => {
    const sampleBricks = [
        {
            id: 'brick:p1',
            projectId: 'p1',
            label: 'BCCO × Death Bell · 18 Dec',
            category: 'project',
            familyColor: '#f5a623',
            summary: '9 nodes',
            updatedLabel: '2m ago',
            graphX: 0,
            graphY: 0,
            width: 300,
            height: 128,
            doors: [{ key: 'raw', label: 'Nodes', href: '/hayfilm/raw/projects/p1', clientSide: true }]
        },
        {
            id: 'brick:p2',
            projectId: 'p2',
            label: 'Hayfilm Manifesto',
            category: 'page',
            familyColor: '#5ba4cf',
            summary: 'page 41 B',
            updatedLabel: '5m ago',
            graphX: 340,
            graphY: 0,
            width: 300,
            height: 128,
            doors: [{ key: 'open', label: 'Open page', href: '/hayfilm/p/p2', clientSide: false }]
        }
    ]
    const sampleObjects = [
        {
            id: 'obj:1',
            entityId: 'e1',
            label: 'Main Stage Box',
            typeLabel: 'Box',
            familyColor: '#9b7bf7',
            graphX: 0,
            graphY: 220,
            height: 112
        }
    ]

    for (const zoom of ZOOMS) {
        it(`brickCards and objectCards show body, fill title, or swatch at zoom ${zoom}`, () => {
            const view = render(
                <RawGraphSurface
                    nodes={[]}
                    edges={[]}
                    brickCards={sampleBricks}
                    objectCards={sampleObjects}
                    initialZoom={zoom}
                />
            )
            const cards = [...view.container.querySelectorAll('.raw-graph-brick-card, .raw-graph-object-card')]
            expect(cards.length).toBe(3)
            const empty = cards.filter((card) => {
                if (card.classList.contains('is-swatch')) return false
                const label = card.querySelector('.raw-graph-node-label')
                if (label?.classList.contains('is-fill') && label.style.visibility !== 'hidden' && label.textContent.trim()) return false
                if (card.querySelector('.raw-brick-body')) return false
                if (card.querySelector('.raw-graph-node-summary')?.textContent.trim()) return false
                return true
            })
            view.unmount()
            expect(empty.length, `${empty.length} empty brick/object cards at zoom ${zoom}`).toBe(0)
        })
    }
})
