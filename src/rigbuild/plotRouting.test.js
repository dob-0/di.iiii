import { describe, expect, it } from 'vitest'
import { buildPlotPath, getPlotLocationState, isPlotLocation } from './plotRouting.js'
import { RESERVED_APP_SEGMENTS } from '../utils/spaceRouting.js'

describe('/{space}/plot/{project}', () => {
    it('reads exactly three segments with "plot" in the middle', () => {
        expect(getPlotLocationState({ pathname: '/molen/plot/molen-hall' })).toEqual({ isPlot: true, spaceId: 'molen', projectId: 'molen-hall' })
        expect(isPlotLocation(getPlotLocationState({ pathname: '/molen/plot' }))).toBe(false)
        expect(isPlotLocation(getPlotLocationState({ pathname: '/molen/plot/a/b' }))).toBe(false)
        expect(isPlotLocation(getPlotLocationState({ pathname: '/molen/patch/molen-hall' }))).toBe(false)
    })

    it('builds the path and reserves the word', () => {
        expect(buildPlotPath('molen', 'molen-hall')).toMatch(/\/molen\/plot\/molen-hall$/)
        expect(RESERVED_APP_SEGMENTS).toContain('plot')
    })
})
