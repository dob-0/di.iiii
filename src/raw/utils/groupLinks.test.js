import { describe, expect, it } from 'vitest'
import { buildGroupLinks } from './groupLinks.js'

describe('group links: real wires between two groups, counted', () => {
    const nodes = [
        { id: 'u2' }, { id: 'room' }, { id: 'desk' },
        { id: 'dec1', parentId: 'u2' }, { id: 'dec2', parentId: 'u2' },
        { id: 'lamp1', parentId: 'room' }, { id: 'lamp2', parentId: 'room' },
    ]
    const cards = new Set(['u2', 'room', 'desk'])
    it('lifts both ends to the cards that hold them and counts', () => {
        const edges = [
            { fromNodeId: 'dec1', toNodeId: 'lamp1' }, { fromNodeId: 'dec1', toNodeId: 'lamp1' },
            { fromNodeId: 'dec2', toNodeId: 'lamp2' },
            { fromNodeId: 'desk', toNodeId: 'u2' }, // drawn port to port already
            { fromNodeId: 'dec1', toNodeId: 'dec2' }, // inside one group: not a link
        ]
        expect(buildGroupLinks(edges, nodes, cards)).toEqual([{ id: 'group-link:u2>room', fromId: 'u2', toId: 'room', count: 3 }])
    })
    it('no link when an end is outside this canvas', () => {
        expect(buildGroupLinks([{ fromNodeId: 'dec1', toNodeId: 'nowhere' }], nodes, cards)).toEqual([])
    })
})
