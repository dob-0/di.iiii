import { describe, expect, it } from 'vitest'
import { readView, viewStoreKey, writeView } from './canvasView.js'

const memoryStorage = () => {
    const map = new Map()
    return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k), keys: () => [...map.keys()] }
}

describe('a screen keeps its own view (desk is desk, look is look, N8642)', () => {
    it('a view saved on viewer 1 never reaches viewer 2 or the shared space', () => {
        // One shared space (as the server holds it) and two screens, each with its own storage.
        const space = { id: 'space-1', nodes: [{ id: 'machine-a', graphX: 40, graphY: 40, values: { autoPlaced: true } }], edges: [] }
        const before = JSON.stringify(space)
        const viewer1 = memoryStorage()
        const viewer2 = memoryStorage()
        const key = viewStoreKey(space.id, null)
        writeView(key, { zoom: 0.62, panX: -310.04, panY: 18 }, viewer1)
        expect(readView(key, viewer1)).toEqual({ zoom: 0.62, panX: -310, panY: 18, at: expect.any(Number) })
        expect(readView(key, viewer2)).toBeNull()
        expect(viewer2.keys()).toEqual([])
        expect(JSON.stringify(space)).toBe(before)
        // viewer 2 zooms its own way; viewer 1 keeps its view
        writeView(key, { zoom: 1, panX: 24, panY: 24 }, viewer2)
        expect(readView(key, viewer1).zoom).toBe(0.62)
    })
    it('Fit forgets the kept view, so the next open frames every card again', () => {
        const store = memoryStorage()
        const key = viewStoreKey('space-1', 'scope-2')
        expect(key).toBe('dii.raw.view.space-1.scope-2')
        writeView(key, { zoom: 0.5, panX: 0, panY: 0 }, store)
        writeView(key, null, store)
        expect(readView(key, store)).toBeNull()
    })
    it('a broken or missing entry reads as no view', () => {
        const store = memoryStorage()
        store.setItem('dii.raw.view.s.root', '{"zoom":0}')
        expect(readView('dii.raw.view.s.root', store)).toBeNull()
        store.setItem('dii.raw.view.s.root', 'not json')
        expect(readView('dii.raw.view.s.root', store)).toBeNull()
        expect(viewStoreKey(null, null)).toBeNull()
    })
})
