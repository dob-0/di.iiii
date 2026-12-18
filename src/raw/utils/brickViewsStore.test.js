import { beforeEach, describe, expect, it } from 'vitest'
import {
    activateView,
    deleteView,
    readBrickViews,
    renameView,
    saveView,
    VIEW_NAME_MAX,
    writeBrickViews
} from './brickViewsStore.js'

const look = (over = {}) => ({
    lens: 'output',
    hiddenPreviews: { 'project:a': true },
    positions: { 'project:a': { x: 10, y: 20 } },
    viewport: { cx: 100, cy: 200, zoom: 0.5 },
    ...over
})

describe('brick saved views', () => {
    beforeEach(() => window.localStorage.clear())

    it('saves a view under a name and makes it the active one', () => {
        const next = saveView({ views: [], activeId: null }, { name: '  Show   night ', ...look() }, 5)
        expect(next.views).toHaveLength(1)
        expect(next.views[0]).toMatchObject({ name: 'Show night', lens: 'output', savedAt: 5, viewport: { cx: 100, cy: 200, zoom: 0.5 } })
        expect(next.activeId).toBe(next.views[0].id)
    })

    it('saving again under the same name replaces that view (case ignored)', () => {
        const first = saveView({ views: [], activeId: null }, { name: 'Wide', ...look() })
        const again = saveView(first, { name: 'wide', ...look({ lens: 'names', positions: {} }) })
        expect(again.views).toHaveLength(1)
        expect(again.views[0].id).toBe(first.views[0].id)
        expect(again.views[0]).toMatchObject({ name: 'wide', lens: 'names', positions: {} })
    })

    it('keeps a copy: changing the live layout later does not change the saved view', () => {
        const positions = { a: { x: 1, y: 1 } }
        const state = saveView({ views: [], activeId: null }, { name: 'A', ...look({ positions }) })
        positions.b = { x: 2, y: 2 }
        expect(state.views[0].positions).toEqual({ a: { x: 1, y: 1 } })
    })

    it('an empty name saves nothing; a long name is cut to the limit', () => {
        const empty = { views: [], activeId: null }
        expect(saveView(empty, { name: '   ', ...look() })).toBe(empty)
        const long = saveView(empty, { name: 'x'.repeat(80), ...look() })
        expect(long.views[0].name).toHaveLength(VIEW_NAME_MAX)
    })

    it('renames, but never to an empty name or to another view\'s name', () => {
        let state = saveView({ views: [], activeId: null }, { name: 'One', ...look() })
        state = saveView(state, { name: 'Two', ...look() })
        const [one, two] = state.views
        expect(renameView(state, one.id, 'Uno').views[0].name).toBe('Uno')
        expect(renameView(state, one.id, ' ')).toBe(state)
        expect(renameView(state, one.id, 'two')).toBe(state)
        expect(renameView(state, two.id, 'TWO').views[1].name).toBe('TWO')
    })

    it('deletes a view; deleting the active one leaves none active', () => {
        let state = saveView({ views: [], activeId: null }, { name: 'One', ...look() })
        state = saveView(state, { name: 'Two', ...look() })
        const [one, two] = state.views
        expect(deleteView(state, one.id)).toEqual({ views: [two], activeId: two.id })
        expect(deleteView(state, two.id).activeId).toBe(null)
        expect(activateView(state, one.id).activeId).toBe(one.id)
        expect(activateView(state, 'gone').activeId).toBe(two.id)
    })

    it('stores per scope and survives a reload; bad stored data reads as no views', () => {
        const state = saveView({ views: [], activeId: null }, { name: 'Mine', ...look() })
        writeBrickViews('space:a', state)
        expect(readBrickViews('space:a')).toEqual(state)
        expect(readBrickViews('space:b')).toEqual({ views: [], activeId: null })
        window.localStorage.setItem('di.brick.views.v1:space:bad', '{not json')
        expect(readBrickViews('space:bad')).toEqual({ views: [], activeId: null })
        window.localStorage.setItem('di.brick.views.v1:space:odd', JSON.stringify({ views: [{ id: 'v', name: 'V', viewport: { cx: 'x' } }, 7], activeId: 'gone' }))
        expect(readBrickViews('space:odd')).toEqual({
            views: [{ id: 'v', name: 'V', lens: 'names', hiddenPreviews: {}, positions: {}, viewport: null, savedAt: 0 }],
            activeId: null
        })
    })
})
