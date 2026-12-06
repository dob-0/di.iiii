import { describe, expect, it, vi } from 'vitest'
import { buildMapOutputPath, buildMapPath, getMapLocationState, isMapLocation, openMapOutput } from './mapRouting.js'

const at = (pathname) => getMapLocationState({ pathname })

describe('map lane routing', () => {
    it('builds the desk and output addresses', () => {
        expect(buildMapPath('camp', 'wall')).toBe('/camp/map/wall')
        expect(buildMapOutputPath('camp', 'wall')).toBe('/camp/map/wall/out')
    })

    it('opens the stage window by name WITHOUT noopener (which would ignore the name) and cuts the opener by hand', () => {
        const win = { opener: {} }
        const open = vi.fn(() => win)
        openMapOutput('camp', 'wall', open)
        expect(open).toHaveBeenCalledWith('/camp/map/wall/out', 'di-map-out-wall')
        expect(win.opener).toBeNull()
    })

    it('reads the desk address', () => {
        expect(at('/camp/map/wall')).toEqual({ isMap: true, isOutput: false, spaceId: 'camp', projectId: 'wall' })
    })

    it('reads the output address', () => {
        expect(at('/camp/map/wall/out')).toEqual({ isMap: true, isOutput: true, spaceId: 'camp', projectId: 'wall' })
    })

    it('tolerates a trailing slash', () => {
        expect(at('/camp/map/wall/')).toMatchObject({ isMap: true, isOutput: false })
    })

    it('is not the lane for other shapes', () => {
        expect(isMapLocation(at('/camp/map'))).toBe(false)
        expect(isMapLocation(at('/camp/raw/projects/wall'))).toBe(false)
        expect(isMapLocation(at('/camp/make/wall'))).toBe(false)
        expect(isMapLocation(at('/camp'))).toBe(false)
    })

    it('refuses a fourth segment that is not the output word', () => {
        // Otherwise /{space}/map/{id}/anything silently opens the desk, and a
        // link somebody meant as a deeper address lands on an editor.
        expect(isMapLocation(at('/camp/map/wall/edit'))).toBe(false)
        expect(isMapLocation(at('/camp/map/wall/out/more'))).toBe(false)
    })

    it('is not the lane when a segment is empty', () => {
        expect(isMapLocation(at('//map/wall'))).toBe(false)
    })
})
