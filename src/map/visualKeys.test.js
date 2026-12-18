import { describe, expect, it, vi } from 'vitest'
import { announceVisualKeys, newKeyPressId, normalizeVisualKeys, subscribeVisualKeys, visualKeysFor } from './visualParams.js'

// A clip's own buttons (Kick, Build (hold), Drop…): announced by the page, kept in memory, never saved.
describe('visual keys (a clip page\'s buttons)', () => {
    it('keeps only short lowercase keys, at most 8, with a label and a hold flag', () => {
        const list = normalizeVisualKeys([
            { key: 'kick', label: 'Kick' },
            { key: 'build', label: 'Build (hold)', hold: true },
            { key: 'Drop!', label: 'bad name' },
            null,
            { key: 'drop' },
            ...Array.from({ length: 10 }, (_, i) => ({ key: `k${i}` }))
        ])
        expect(list.slice(0, 3)).toEqual([
            { key: 'kick', label: 'Kick', hold: false },
            { key: 'build', label: 'Build (hold)', hold: true },
            { key: 'drop', label: 'drop', hold: false }
        ])
        expect(list).toHaveLength(8)
        expect(normalizeVisualKeys('nope')).toEqual([])
    })

    it('tells listeners once per change, per clip page', () => {
        const heard = vi.fn()
        const stop = subscribeVisualKeys(heard)
        announceVisualKeys('/a.html#scene=ridge', [{ key: 'kick', label: 'Kick' }])
        announceVisualKeys('/a.html#scene=ridge', [{ key: 'kick', label: 'Kick' }])
        expect(heard).toHaveBeenCalledTimes(1)
        expect(visualKeysFor('/a.html#scene=ridge')).toEqual([{ key: 'kick', label: 'Kick', hold: false }])
        expect(visualKeysFor('/a.html#scene=folds')).toEqual([])
        announceVisualKeys('/a.html#scene=ridge', [{ key: 'kick', label: 'Kick' }, { key: 'drop', label: 'Drop' }])
        expect(heard).toHaveBeenCalledTimes(2)
        stop()
        announceVisualKeys('/a.html#scene=ridge', [])
        expect(heard).toHaveBeenCalledTimes(2)
    })

    it('gives every press its own id (a page hearing it from the desk and the engine acts once)', () => {
        const ids = new Set(Array.from({ length: 200 }, () => newKeyPressId()))
        expect(ids.size).toBe(200)
    })
})
