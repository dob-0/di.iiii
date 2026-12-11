import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
    createProjectSyncService,
    LOCAL_RECONNECT_MS,
    RECONNECT_COOLDOWN_MS,
    RECONNECT_ERRORS_BEFORE_COOLDOWN
} from './projectSyncService.js'

class FakeEventSource {
    constructor(url) {
        this.url = url
        this.listeners = new Map()
    }

    addEventListener(type, handler) {
        this.listeners.set(type, handler)
    }

    removeEventListener(type) {
        this.listeners.delete(type)
    }

    close() {
        this.closed = true
    }

    emit(type, data) {
        this.listeners.get(type)?.({ data: JSON.stringify(data) })
    }
}

describe('createProjectSyncService', () => {
    beforeEach(() => {
        globalThis.EventSource = FakeEventSource
    })

    afterEach(() => {
        delete globalThis.EventSource
    })

    // Regression test for audit batch 3: a rejected onReady (the post-connect
    // catch-up) was dropped by an empty .catch(), so a stream already marked
    // 'connected' silently stayed behind the server with nothing reported.
    it('reports a failed post-connect catch-up instead of swallowing it', async () => {
        const service = createProjectSyncService({ local: false })
        const onReadyError = vi.fn()
        service.connect({
            eventsUrl: '/api/projects/p1/events',
            onReady: async () => {
                throw new Error('Catch-up unreachable')
            },
            onReadyError
        })

        service.currentSource.emit('ready', { ok: true })
        await vi.waitFor(() => {
            expect(onReadyError).toHaveBeenCalledTimes(1)
        })
        expect(onReadyError.mock.calls[0][0].message).toBe('Catch-up unreachable')

        service.disconnect()
    })

    // Reconnect drip: EventSource auto-retries every ~3s forever, so a
    // stopped local server (di down) got a permanent request drip from every
    // open tab. After a few straight failures the stream must close and wait
    // out the shared 15s cooldown before trying again.
    it('closes the stream after repeated errors and reconnects only after the cooldown', () => {
        vi.useFakeTimers()
        try {
            const service = createProjectSyncService({ local: false })
            service.connect({ eventsUrl: '/api/projects/p1/events' })
            const first = service.currentSource

            for (let i = 0; i < RECONNECT_ERRORS_BEFORE_COOLDOWN; i += 1) {
                first.onerror()
            }

            // stream is closed, nothing new opened yet
            expect(first.closed).toBe(true)
            expect(service.currentSource).toBe(null)

            vi.advanceTimersByTime(RECONNECT_COOLDOWN_MS - 1)
            expect(service.currentSource).toBe(null)

            vi.advanceTimersByTime(1)
            expect(service.currentSource).not.toBe(null)
            expect(service.currentSource).not.toBe(first)

            service.disconnect()
        } finally {
            vi.useRealTimers()
        }
    })

    it('a successful open resets the error count', () => {
        vi.useFakeTimers()
        try {
            const service = createProjectSyncService({ local: false })
            service.connect({ eventsUrl: '/api/projects/p1/events' })
            const source = service.currentSource

            source.onerror()
            source.onerror()
            source.onopen()
            source.onerror()
            source.onerror()

            // never reached the threshold in a row — still the same stream
            expect(service.currentSource).toBe(source)
            expect(source.closed).not.toBe(true)

            service.disconnect()
        } finally {
            vi.useRealTimers()
        }
    })

    it('an explicit disconnect cancels a pending cooldown reconnect', () => {
        vi.useFakeTimers()
        try {
            const service = createProjectSyncService({ local: false })
            service.connect({ eventsUrl: '/api/projects/p1/events' })
            for (let i = 0; i < RECONNECT_ERRORS_BEFORE_COOLDOWN; i += 1) {
                service.currentSource.onerror()
            }
            service.disconnect()

            vi.advanceTimersByTime(RECONNECT_COOLDOWN_MS * 2)
            expect(service.currentSource).toBe(null)
        } finally {
            vi.useRealTimers()
        }
    })

    // The show laptop (2026-12-11): the server is on this machine. Its window
    // restarted mid-show left the wall deaf for up to 15 s after it was back.
    it('is listening again within a second when the server is on this machine', () => {
        vi.useFakeTimers()
        try {
            const service = createProjectSyncService({ local: true })
            service.connect({ eventsUrl: '/api/projects/p1/events' })
            const first = service.currentSource
            first.onerror()
            expect(first.closed).toBe(true)
            vi.advanceTimersByTime(LOCAL_RECONNECT_MS)
            expect(LOCAL_RECONNECT_MS).toBeLessThanOrEqual(1000)
            expect(service.currentSource).not.toBe(null)
            expect(service.currentSource).not.toBe(first)
            service.disconnect()
        } finally {
            vi.useRealTimers()
        }
    })

    it('hands over an edit another window made before it is saved', () => {
        const service = createProjectSyncService({ local: true })
        const onCourierOps = vi.fn()
        service.connect({ eventsUrl: '/api/projects/p1/events', onCourierOps })
        service.currentSource.emit('project-courier', { ops: [{ opId: 'a', type: 'setMappingState' }] })
        expect(onCourierOps).toHaveBeenCalledWith({ ops: [{ opId: 'a', type: 'setMappingState' }] })
        service.disconnect()
    })
})
