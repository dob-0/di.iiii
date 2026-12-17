import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The rack's live NDI picture (2026-12-11, the studio desk): ONE feed per source
// per page, its frames as bitmaps, kept warm after the clip leaves so switching
// back is instant, and never blank when the stream drops.
const feeds = []
vi.mock('./ndiFeed.js', () => ({
    createNdiFeed: (options) => {
        const feed = { options, rest: vi.fn(), stop: vi.fn(), state: 'starting' }
        feeds.push(feed)
        return feed
    }
}))
const { createMediaRack, MAX_IDLE_FEEDS, rackKeyFor } = await import('./mediaRack.js')

const source = (name) => ({ kind: 'ndi', ref: name })
const frame = { width: 1920, height: 1080 }
const bitmap = (n) => ({ n, width: 1920, height: 1080, close: vi.fn() })

beforeEach(() => { feeds.length = 0; vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

describe('media rack: an NDI picture', () => {
    it('is one feed however many slices and monitors show it', () => {
        const rack = createMediaRack()
        const key = rackKeyFor(source('PONYO (Arena - Composition)'), frame)
        expect(key).toBe('ndi|PONYO (Arena - Composition)')
        rack.acquire(key, source('PONYO (Arena - Composition)'), frame)
        rack.acquire(key, source('PONYO (Arena - Composition)'), { width: 640, height: 360 })
        expect(feeds).toHaveLength(1)
        expect(feeds[0].options.url).toMatch(/in\.mjpg\?name=PONYO\+%28Arena\+-\+Composition%29&w=1920$/)
    })

    it('asks the desk\'s monitors for 30 frames a second and the wall for all of them', () => {
        createMediaRack({ ndiFps: 30 }).acquire('ndi|a', source('a'), frame)
        createMediaRack().acquire('ndi|a', source('a'), frame)
        expect(feeds[0].options.url).toMatch(/&fps=30$/)
        expect(feeds[1].options.url).not.toMatch(/fps=/)
    })

    it('says it has a picture on the first frame, and keeps the last one when the feed drops', () => {
        const rack = createMediaRack()
        const entry = rack.acquire('ndi|a', source('a'), frame)
        expect(entry.ready).toBe(false)
        const first = bitmap(1)
        feeds[0].options.onFrame(first)
        expect(entry.ready).toBe(true)
        expect(entry.bitmap).toBe(first)
        feeds[0].options.onFrame(bitmap(2))
        expect(first.close).toHaveBeenCalled()
        feeds[0].options.onState('lost')
        // the picture stays for whatever shows it; a clip played now waits for a live frame
        expect(entry.bitmap.n).toBe(2)
        expect(entry.ready).toBe(false)
        expect(rack.signal('ndi|a')).toBe('lost')
        feeds[0].options.onFrame(bitmap(3))
        expect(entry.ready).toBe(true)
    })

    it('rests when its clip leaves, wakes when it comes back, and is let go after a minute', () => {
        const rack = createMediaRack()
        rack.acquire('ndi|a', source('a'), frame)
        rack.release('ndi|a')
        expect(feeds[0].rest).toHaveBeenLastCalledWith(true)
        vi.advanceTimersByTime(30000)
        rack.acquire('ndi|a', source('a'), frame)
        expect(feeds[0].rest).toHaveBeenLastCalledWith(false)
        expect(feeds).toHaveLength(1)
        rack.release('ndi|a')
        vi.advanceTimersByTime(60000)
        expect(feeds[0].stop).toHaveBeenCalled()
    })

    it(`keeps at most ${MAX_IDLE_FEEDS} resting feeds`, () => {
        const rack = createMediaRack()
        for (const name of ['a', 'b', 'c']) { rack.acquire(`ndi|${name}`, source(name), frame); rack.release(`ndi|${name}`) }
        expect(feeds[0].stop).toHaveBeenCalled()
        expect(feeds[1].stop).not.toHaveBeenCalled()
        expect(feeds[2].stop).not.toHaveBeenCalled()
    })

    it('is "none" on a server without NDI, so the stage draws it another way', () => {
        const rack = createMediaRack()
        rack.acquire('ndi|a', source('a'), frame)
        feeds[0].options.onState('none')
        expect(rack.status('ndi|a')).toBe('none')
    })
})
