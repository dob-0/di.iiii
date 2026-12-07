import { describe, it, expect } from 'vitest'
import { portalHref } from './PortalObject.jsx'

describe('portalHref', () => {
    // The reference component has always carried a projectId, but the jump used
    // only the space — so a hub whose doors pointed at rooms inside ONE space
    // sent every visitor back to the room they were already standing in.
    it('routes to the project when the reference names one', () => {
        expect(portalHref('camp', 'room-3')).toBe('/camp/room-3')
    })

    it('still routes to the space when no project is named', () => {
        expect(portalHref('camp', '')).toBe('/camp')
        expect(portalHref('camp', undefined)).toBe('/camp')
    })

    it('lands on a part of the page when the door names an anchor (N1248), and drops a junk one', () => {
        expect(portalHref('camp', '', 'works')).toBe('/camp#works')
        expect(portalHref('camp', 'the-yard', '#top')).toBe('/camp/the-yard#top')
        expect(portalHref('camp', '', '"><script>')).toBe('/camp')
        expect(portalHref('', '', 'works')).toBeNull()
    })

    it('refuses to navigate without a space', () => {
        expect(portalHref('', 'room-3')).toBeNull()
        expect(portalHref(undefined, undefined)).toBeNull()
    })

    it('ignores surrounding whitespace rather than building a broken path', () => {
        expect(portalHref('  camp  ', '  room-1  ')).toBe('/camp/room-1')
        expect(portalHref('camp', '   ')).toBe('/camp')
    })
})
