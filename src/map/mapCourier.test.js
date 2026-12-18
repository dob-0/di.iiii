import { describe, expect, it, vi } from 'vitest'
import { createCourierLane, newestOfEach } from './mapCourier.js'

const opacity = (opId, value, visualId = 'v1') => ({ opId, type: 'setMappingVisual', payload: { visualId, patch: { opacity: value } } })
const ok = { ok: true, status: 204 }
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('newestOfEach', () => {
    it('keeps the last of many edits of one thing, and everything else in order', () => {
        const play = { opId: 'p', type: 'setMappingState', payload: { patch: { playing: 'x' } } }
        const made = { opId: 'm', type: 'createMappingVisual', payload: { visual: { id: 'n' } } }
        expect(newestOfEach([opacity('a', 0.1), made, opacity('b', 0.2), play, opacity('c', 0.3), opacity('d', 1, 'v2')]).map((op) => op.opId)).toEqual(['m', 'p', 'c', 'd'])
    })
})

describe('the courier lane', () => {
    it('sends at once, one request at a time, and only the newest of a drag', async () => {
        const answers = []
        const fetchImpl = vi.fn(() => new Promise((resolve) => answers.push(resolve)))
        const lane = createCourierLane({ projectId: 'p', baseUrl: '/api-base', enabled: true, fetchImpl })
        lane.send([opacity('a', 0.1)])
        lane.send([opacity('b', 0.2)])
        lane.send([opacity('c', 0.3)])
        expect(fetchImpl).toHaveBeenCalledTimes(1)
        expect(fetchImpl.mock.calls[0][0]).toBe('/api-base/api/projects/p/courier')
        expect(JSON.parse(fetchImpl.mock.calls[0][1].body).ops.map((op) => op.opId)).toEqual(['a'])
        answers[0](ok); await settle()
        expect(fetchImpl).toHaveBeenCalledTimes(2)
        expect(JSON.parse(fetchImpl.mock.calls[1][1].body).ops.map((op) => op.opId)).toEqual(['c'])
    })

    it('stays quiet for good where the server has no lane, and for a moment after a failure', async () => {
        const none = vi.fn(async () => ({ ok: false, status: 404 }))
        const hosted = createCourierLane({ projectId: 'p', enabled: true, fetchImpl: none })
        hosted.send([opacity('a', 1)]); await settle(); hosted.send([opacity('b', 1)]); await settle()
        expect(none).toHaveBeenCalledTimes(1)

        let clock = 1000
        const down = vi.fn(async () => { throw new TypeError('Failed to fetch') })
        const lane = createCourierLane({ projectId: 'p', enabled: true, fetchImpl: down, now: () => clock })
        lane.send([opacity('a', 1)]); await settle(); lane.send([opacity('b', 1)]); await settle()
        expect(down).toHaveBeenCalledTimes(1)
        clock += 250; lane.send([opacity('c', 1)]); await settle()
        expect(down).toHaveBeenCalledTimes(2)
    })

    it('carries mapping edits only, and nothing at all off this machine', async () => {
        const fetchImpl = vi.fn(async () => ok)
        createCourierLane({ projectId: 'p', enabled: true, fetchImpl }).send([{ opId: 'x', type: 'upsertAsset', payload: {} }])
        createCourierLane({ projectId: 'p', enabled: false, fetchImpl }).send([opacity('a', 1)])
        await settle()
        expect(fetchImpl).not.toHaveBeenCalled()
    })
})
