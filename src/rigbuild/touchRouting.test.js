import { describe, expect, it } from 'vitest'

import { getTouchLocationState, isTouchLocation, touchDeskPath } from './touchRouting.js'

describe('/{space}/touch/{project}', () => {
    it('is recognised: three segments, "touch" in the middle', () => {
        expect(getTouchLocationState({ pathname: '/molen/touch/molen-hall-known-full' })).toEqual({ isTouch: true, spaceId: 'molen', projectId: 'molen-hall-known-full' })
        expect(isTouchLocation(getTouchLocationState({ pathname: '/molen/touch/x/' }))).toBe(true)
    })
    it('is not a project or another route', () => {
        for (const pathname of ['/molen/touch', '/molen/touch/a/b', '/molen/p/touch', '/touch/molen/x', '/']) {
            expect(isTouchLocation(getTouchLocationState({ pathname }))).toBe(false)
        }
    })
    it('forwards to the desk\'s Touch tab for that project', () => {
        expect(touchDeskPath('molen', 'molen-hall-known-full')).toBe('/light/?space=molen&project=molen-hall-known-full#touch')
    })
})
