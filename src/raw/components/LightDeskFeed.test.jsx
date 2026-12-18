import { act, render, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import LightDeskFeed, { groupIdOf, sceneListOf } from './LightDeskFeed.jsx'
import { createFlashHold, namesByLane } from '../utils/flashHold.js'

const DESK = {
    scenes: [
        { id: 'old-1', name: 'Old look' },
        { id: 'wc-01', name: 'WC 01 Still' },
        { id: 'wc-02', name: 'WC 02 Breathe' },
        { id: 'wc-03', name: 'WC 03 Runner' },
    ],
    banks: [{ id: 'bank-whitecyan', name: 'WHITE CYAN', sceneIds: ['wc-01', 'wc-02', 'wc-03'] }],
    submasters: [{ id: 'sub-bulbs', name: 'Bulbs' }, { id: 'sub-beams', name: 'Beams' }],
}

// A desk at the fetch boundary: GET /state answers DESK, every POST is recorded.
const fakeDesk = () => {
    const posts = []
    const fetchImpl = vi.fn(async (url, init) => {
        if (init?.method === 'POST') {
            posts.push({ path: url.replace('http://desk/api', ''), body: JSON.parse(init.body) })
            return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ ok: true }) }
        }
        return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => DESK }
    })
    return { fetchImpl, posts }
}

const node = (values = {}) => ({ id: 'ld-1', typeId: 'device.light.desk', values: { groups: 'Bulbs, Beams', ...values } })

describe('LightDeskFeed', () => {
    it('sends nothing when it starts: the desk keeps its live levels', async () => {
        const { fetchImpl, posts } = fakeDesk()
        const onLiveOutput = vi.fn()
        render(<LightDeskFeed node={node()} inputs={{ scene: 2, master: 0.3, group1: 0.5, blackout: false }} base="http://desk/api" fetchImpl={fetchImpl} onLiveOutput={onLiveOutput} />)
        await waitFor(() => expect(onLiveOutput).toHaveBeenCalledWith('ld-1', 'status', 'Desk: 4 scenes'))
        expect(posts).toEqual([])
    })

    it('recalls the Nth scene of the container on a new number, and again on Go', async () => {
        const { fetchImpl, posts } = fakeDesk()
        const onLiveOutput = vi.fn()
        const props = { node: node({ container: 'white cyan' }), base: 'http://desk/api', fetchImpl, onLiveOutput }
        const view = render(<LightDeskFeed {...props} inputs={{ scene: 1 }} />)
        await waitFor(() => expect(onLiveOutput).toHaveBeenCalledWith('ld-1', 'status', 'white cyan: 3 scenes'))
        view.rerender(<LightDeskFeed {...props} inputs={{ scene: 3 }} />)
        await waitFor(() => expect(posts).toEqual([{ path: '/scenes/recall', body: { id: 'wc-03' } }]))
        await waitFor(() => expect(onLiveOutput).toHaveBeenCalledWith('ld-1', 'scene', 'WC 03 Runner'))
        view.rerender(<LightDeskFeed {...props} inputs={{ scene: 3, go: true }} />)
        await waitFor(() => expect(posts).toHaveLength(2))
        expect(posts[1]).toEqual({ path: '/scenes/recall', body: { id: 'wc-03' } })
    })

    it('says so instead of recalling a scene the container does not have', async () => {
        const { fetchImpl, posts } = fakeDesk()
        const onLiveOutput = vi.fn()
        const props = { node: node({ container: 'WHITE CYAN' }), base: 'http://desk/api', fetchImpl, onLiveOutput }
        const view = render(<LightDeskFeed {...props} inputs={{ scene: 1 }} />)
        await waitFor(() => expect(onLiveOutput).toHaveBeenCalledWith('ld-1', 'status', 'WHITE CYAN: 3 scenes'))
        view.rerender(<LightDeskFeed {...props} inputs={{ scene: 9 }} />)
        await waitFor(() => expect(onLiveOutput).toHaveBeenCalledWith('ld-1', 'status', 'No scene 9: WHITE CYAN has 3'))
        expect(posts).toEqual([])
    })

    it('moves a group fader by its name on the desk, and the master, only when they change', async () => {
        const { fetchImpl, posts } = fakeDesk()
        const onLiveOutput = vi.fn()
        const props = { node: node(), base: 'http://desk/api', fetchImpl, onLiveOutput }
        const view = render(<LightDeskFeed {...props} inputs={{ master: 1, group2: 1 }} />)
        await waitFor(() => expect(onLiveOutput).toHaveBeenCalledWith('ld-1', 'status', 'Desk: 4 scenes'))
        view.rerender(<LightDeskFeed {...props} inputs={{ master: 0.5, group2: 0.2 }} />)
        await waitFor(() => expect(posts).toHaveLength(2))
        expect(posts).toContainEqual({ path: '/master', body: { master: 128 } })
        expect(posts).toContainEqual({ path: '/submaster', body: { id: 'sub-beams', level: 51 } })
    })

    it('sends blackout on and off as a state', async () => {
        const { fetchImpl, posts } = fakeDesk()
        const props = { node: node(), base: 'http://desk/api', fetchImpl }
        const view = render(<LightDeskFeed {...props} inputs={{ blackout: false }} />)
        view.rerender(<LightDeskFeed {...props} inputs={{ blackout: true }} />)
        view.rerender(<LightDeskFeed {...props} inputs={{ blackout: false }} />)
        await waitFor(() => expect(posts.filter((p) => p.path === '/master')).toEqual([
            { path: '/master', body: { blackout: true } },
            { path: '/master', body: { blackout: false } },
        ]))
    })

    it('holds a master that would flash faster than three times a second', async () => {
        vi.useFakeTimers()
        try {
            const { fetchImpl, posts } = fakeDesk()
            let now = 1000
            const props = { node: node(), base: 'http://desk/api', fetchImpl, clock: () => now }
            const view = render(<LightDeskFeed {...props} inputs={{ master: 0 }} />)
            // 20 full swings in 1 s (a 10 Hz strobe on the master): at most 3 flashes get out
            for (let i = 1; i <= 20; i++) {
                now += 50
                view.rerender(<LightDeskFeed {...props} inputs={{ master: i % 2 }} />)
                await act(async () => { vi.advanceTimersByTime(50) })
            }
            await act(async () => { vi.advanceTimersByTime(500) })
            const levels = posts.filter((p) => p.path === '/master').map((p) => p.body.master)
            let changes = 0
            for (let i = 1; i < levels.length; i++) if (levels[i] !== levels[i - 1]) changes++
            expect(changes + 1).toBeLessThanOrEqual(6)
        } finally {
            vi.useRealTimers()
        }
    })
})

describe('the Light Desk helpers', () => {
    it('counts scenes through a container by name or id, or the whole desk', () => {
        expect(sceneListOf(DESK, '').map((s) => s.id)).toEqual(['old-1', 'wc-01', 'wc-02', 'wc-03'])
        expect(sceneListOf(DESK, 'bank-whitecyan').map((s) => s.id)).toEqual(['wc-01', 'wc-02', 'wc-03'])
        expect(sceneListOf(DESK, 'no such')).toBeNull()
    })

    it('finds a group fader by id or name', () => {
        expect(groupIdOf(DESK, 'bulbs')).toBe('sub-bulbs')
        expect(groupIdOf(DESK, 'sub-beams')).toBe('sub-beams')
        expect(groupIdOf(DESK, 'Strobe')).toBeNull()
    })

    it('names lanes by position', () => {
        expect(namesByLane('Bulbs, , LED')).toEqual(['Bulbs', '', 'LED', ''])
    })

    it('lets a slow fade through whole and stops the fourth flash in a second', () => {
        const hold = createFlashHold()
        for (let t = 0; t <= 1000; t += 20) expect(hold.accept(t / 1000, t, 3)).toBe(true)
        // a 10 Hz on/off inside one second: what gets out changes at most 6 times (3 flashes)
        const fast = createFlashHold()
        const out = []
        for (let i = 0; i < 20; i++) if (fast.accept(i % 2, i * 50, 3)) out.push(i % 2)
        const changes = out.filter((v, i) => i > 0 && v !== out[i - 1]).length
        expect(changes).toBeLessThanOrEqual(6)
        expect(changes).toBeGreaterThan(0)
        // and a second later it moves freely again
        expect(fast.accept(out[out.length - 1] ? 0 : 1, 5000, 3)).toBe(true)
    })
})

it('recalls a scene asked for before the desk first answered, once it does', async () => {
    // A Sound node hears the engine in the first second after the deck opens, before the
    // desk's /state has come back: the look must not be lost (scratch run 2026-12-18).
    const posts = []
    let answer
    const firstRead = new Promise((resolve) => { answer = resolve })
    const fetchImpl = vi.fn(async (url, init) => {
        if (init?.method === 'POST') {
            posts.push({ path: url.replace('http://desk/api', ''), body: JSON.parse(init.body) })
            return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ ok: true }) }
        }
        await firstRead
        return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => DESK }
    })
    const props = { node: node({ container: 'WHITE CYAN' }), base: 'http://desk/api', fetchImpl, onLiveOutput: vi.fn() }
    const view = render(<LightDeskFeed {...props} inputs={{ scene: null }} />)
    view.rerender(<LightDeskFeed {...props} inputs={{ scene: 2 }} />)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(posts).toEqual([])
    await act(async () => { answer() })
    await waitFor(() => expect(posts).toEqual([{ path: '/scenes/recall', body: { id: 'wc-02' } }]))
})
