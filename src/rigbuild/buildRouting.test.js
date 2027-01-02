import { describe, expect, it } from 'vitest'
import { buildBuildPath, buildCrewPath, getBuildLocationState, isBuildLocation } from './buildRouting.js'
import { RESERVED_APP_SEGMENTS } from '../utils/spaceRouting.js'

describe('/{space}/build/{project} and /{space}/crew/{project}', () => {
    it('reads exactly three segments with "build" or "crew" in the middle', () => {
        expect(getBuildLocationState({ pathname: '/molen/build/molen-hall' })).toEqual({ isBuild: true, crew: false, spaceId: 'molen', projectId: 'molen-hall' })
        expect(getBuildLocationState({ pathname: '/molen/crew/molen-hall/' })).toEqual({ isBuild: true, crew: true, spaceId: 'molen', projectId: 'molen-hall' })
        expect(isBuildLocation(getBuildLocationState({ pathname: '/molen/build' }))).toBe(false)
        expect(isBuildLocation(getBuildLocationState({ pathname: '/molen/build/a/b' }))).toBe(false)
        expect(isBuildLocation(getBuildLocationState({ pathname: '/molen/plot/molen-hall' }))).toBe(false)
    })

    it('builds both paths and reserves both words', () => {
        expect(buildBuildPath('molen', 'molen-hall')).toMatch(/\/molen\/build\/molen-hall$/)
        expect(buildCrewPath('molen', 'molen-hall')).toMatch(/\/molen\/crew\/molen-hall$/)
        expect(RESERVED_APP_SEGMENTS).toContain('build')
        expect(RESERVED_APP_SEGMENTS).toContain('crew')
    })
})
