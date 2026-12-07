import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import { MapEffectsPanel } from './MapDeskDock.jsx'

// A look saved as Shape Mask before 2026-12-04 keeps its own six controls in
// the dock, and nothing there writes a key of the new Shape into it.
const old = { id: 'fx1', type: 'shapeMask', on: true, params: { shape: 'diamond', size: 0.5, soft: 0.3, x: 0.1, y: -0.2, keep: 'outside' } }
const visual = { id: 'v1', name: 'Clip', source: { kind: 'colour' }, effects: [old] }

const panel = (onVisualChange) => render(
    <MapEffectsPanel tab="clip" onTab={() => {}} visual={visual} playing={null} compEffects={[]}
        sourceEditor={null} browser={null} onVisualChange={onVisualChange}
        onCompEffects={() => {}} onAddEffect={() => {}} onPlay={() => {}} onTempo={() => {}} />
)
const NEW_ONLY = ['area', 'count', 'move', 'every', 'turn', 'line']

describe('the dock card of an old Shape Mask look', () => {
    it('shows the old controls: Softness up to 0.5, no new-only setting', () => {
        const { getByRole, queryByRole, getByText } = panel(() => {})
        expect(getByText('Shape Mask (old)')).toBeTruthy()
        expect(getByRole('slider', { name: 'Softness' }).getAttribute('aria-valuemax')).toBe('0.5')
        expect(getByRole('slider', { name: 'Softness' }).getAttribute('aria-valuenow')).toBe('0.3')
        for (const label of ['Screen shape', 'How many', 'Turn', 'Outline']) expect(queryByRole('slider', { name: label })).toBeNull()
    })

    it('reset writes the old defaults only, so the look stays old', () => {
        const onVisualChange = vi.fn()
        const { container } = panel(onVisualChange)
        fireEvent.click(container.querySelector('.map-fx-reset'))
        const [, change] = onVisualChange.mock.calls.at(-1)
        const params = change.effects[0].params
        expect(Object.keys(params).sort()).toEqual(['keep', 'shape', 'size', 'soft', 'x', 'y'])
        expect(params.soft).toBe(0.01)
        expect(NEW_ONLY.some((key) => key in params)).toBe(false)
    })
})
