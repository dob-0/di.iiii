import { describe, expect, it } from 'vitest'
import { defaultWorldState } from '../../shared/projectSchema.js'
import { NEW_LOOK_GROUND, screenGround } from './sceneGround.js'

describe('screenGround — the studio 3D background per look', () => {
    it('draws the default navy black in the new look', () => {
        expect(defaultWorldState.backgroundColor).toBe('#0a1118')
        expect(screenGround('#0a1118', 'new')).toBe(NEW_LOOK_GROUND)
        expect(screenGround('#0A1118', 'new')).toBe(NEW_LOOK_GROUND)
        expect(screenGround(undefined, 'new')).toBe(NEW_LOOK_GROUND)
    })
    it('keeps the navy in classic, exactly', () => {
        expect(screenGround('#0a1118', 'classic')).toBe('#0a1118')
        expect(screenGround(undefined, 'classic')).toBe('#0a1118')
    })
    it('never overrides a colour somebody chose', () => {
        expect(screenGround('#ffffff', 'new')).toBe('#ffffff')
        expect(screenGround('#203040', 'classic')).toBe('#203040')
    })
})
