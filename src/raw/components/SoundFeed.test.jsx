import { act, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import SoundFeed, { RELEASE_MS, STALE_MS, lookKey, nextLook } from './SoundFeed.jsx'

// A stand-in for the engine's stream: the test says what the engine sends.
const streams = []
class FakeEventSource {
    constructor(url) { this.url = url; this.closed = false; streams.push(this) }
    send(message) { act(() => this.onmessage?.({ data: JSON.stringify(message) })) }
    close() { this.closed = true }
}
const memory = () => {
    const kept = new Map()
    return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), kept }
}
const node = (values = {}) => ({ id: 'snd-1', typeId: 'source.sound', values: { looks: 3, lowest: 0.4, ...values } })
const last = (spy, port) => {
    const calls = spy.mock.calls.filter(([, p]) => p === port)
    return calls.length ? calls[calls.length - 1][2] : undefined
}

afterEach(() => { streams.length = 0; vi.useRealTimers() })

describe('SoundFeed', () => {
    it('listens read-only, and gives no Look until the engine is heard', () => {
        const out = vi.fn()
        render(<SoundFeed node={node()} onLiveOutput={out} engine="http://127.0.0.1:4790" EventSourceImpl={FakeEventSource} storage={memory()} />)
        expect(streams[0].url).toBe('http://127.0.0.1:4790/events?role=deck')
        expect(last(out, 'sound')).toEqual({ band: 'bass', lowest: 0.4 })
        expect(last(out, 'look')).toBeUndefined()
        streams[0].send({ type: 'hello', clock: { bpm: 127.96 } })
        expect(last(out, 'look')).toBe(1)
        expect(last(out, 'bpm')).toBe(128)
        expect(last(out, 'status')).toBe('Listening · 128 BPM · look 1 · 0 drops')
    })

    it('moves to the next look at each drop, round to the first, and remembers it', () => {
        const out = vi.fn()
        const storage = memory()
        const view = render(<SoundFeed node={node()} onLiveOutput={out} EventSourceImpl={FakeEventSource} storage={storage} />)
        streams[0].send({ type: 'hello', clock: { bpm: 120 } })
        streams[0].send({ type: 'drop', at: 1 })
        streams[0].send({ type: 'drop', at: 2 })
        expect(last(out, 'look')).toBe(3)
        streams[0].send({ type: 'drop', at: 3 })
        expect(last(out, 'look')).toBe(1)
        expect(last(out, 'drops')).toBe(3)
        expect(storage.kept.get(lookKey('snd-1'))).toBe('1')
        streams[0].send({ type: 'drop', at: 4 })
        view.unmount()
        expect(streams[0].closed).toBe(true)
        // a new deck starts where the last one was
        render(<SoundFeed node={node()} onLiveOutput={out} EventSourceImpl={FakeEventSource} storage={storage} />)
        streams[1].send({ type: 'hello', clock: { bpm: 120 } })
        expect(last(out, 'look')).toBe(2)
    })

    it('follows the bass between Lowest and 1: up at once, down over a quarter second', () => {
        const out = vi.fn()
        let now = 10000
        render(<SoundFeed node={node()} onLiveOutput={out} EventSourceImpl={FakeEventSource} storage={memory()} clock={() => now} />)
        streams[0].send({ type: 'hello', clock: { bpm: 120 } })
        streams[0].send({ type: 'audio', level: 0.2, bands: { bass: 0 } })
        expect(last(out, 'bass')).toBe(0.4)
        now += 33
        streams[0].send({ type: 'audio', level: 0.9, bands: { bass: 1 } })
        expect(last(out, 'bass')).toBe(1)
        now += RELEASE_MS / 2
        streams[0].send({ type: 'audio', level: 0.3, bands: { bass: 0.1 } })
        expect(last(out, 'bass')).toBeCloseTo(0.7, 2)
    })

    it('gives the bass back as 1 when the sound stops', () => {
        vi.useFakeTimers()
        const out = vi.fn()
        let now = 10000
        render(<SoundFeed node={node()} onLiveOutput={out} EventSourceImpl={FakeEventSource} storage={memory()} clock={() => now} />)
        streams[0].send({ type: 'hello', clock: { bpm: 120 } })
        streams[0].send({ type: 'audio', bands: { bass: 0 } })
        expect(last(out, 'bass')).toBe(0.4)
        now += STALE_MS + 100
        act(() => { vi.advanceTimersByTime(600) })
        expect(last(out, 'bass')).toBe(1)
        expect(last(out, 'status')).toBe('No sound heard · look 1')
    })

    it('counts looks round', () => {
        expect(nextLook(1, 8)).toBe(2)
        expect(nextLook(8, 8)).toBe(1)
    })
})
