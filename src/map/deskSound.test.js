import { afterEach, describe, expect, it } from 'vitest'
import { RELEASE_MS, STALE_MS, hearSound, resetDeskSound, soundLevel } from './deskSound.js'
import { LFO_WAVES, lfoValueAt, readLfo } from './paramLfo.js'

afterEach(() => resetDeskSound())

describe('deskSound', () => {
    it('reads 1 (the setting as set) while no sound is heard', () => {
        expect(soundLevel(1000)).toBe(1)
        hearSound(0.2, 1000)
        expect(soundLevel(1000 + STALE_MS + 1)).toBe(1)
    })

    it('rises at once on a kick and falls over RELEASE_MS', () => {
        hearSound(0, 1000)
        hearSound(1, 1100)
        expect(soundLevel(1100)).toBe(1)
        // a lower reading does not cut the fall short
        hearSound(0.1, 1100 + RELEASE_MS / 2)
        expect(soundLevel(1100 + RELEASE_MS / 2)).toBeCloseTo(0.5, 5)
        expect(soundLevel(1100 + RELEASE_MS)).toBe(0)
    })

    it('is a wave a clip setting can follow, kept by readLfo', () => {
        expect(LFO_WAVES.map(([id]) => id)).toContain('sound')
        expect(readLfo({ on: true, wave: 'sound', beats: 1, depth: 0.6 }).wave).toBe('sound')
        const OPACITY = { key: 'opacity', kind: 'number', min: 0, max: 1 }
        const lfo = { on: true, wave: 'sound', beats: 1, depth: 0.6 }
        hearSound(1, Date.now())
        expect(lfoValueAt(OPACITY, 1, lfo, 0)).toBeCloseTo(1, 1)
        // a kick two releases ago has fallen all the way: the clip sits at Lowest
        resetDeskSound()
        hearSound(1, Date.now() - 2 * RELEASE_MS)
        expect(lfoValueAt(OPACITY, 1, lfo, 0)).toBeCloseTo(0.4, 5)
    })
})
