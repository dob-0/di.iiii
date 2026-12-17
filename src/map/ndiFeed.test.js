import { describe, expect, it, vi } from 'vitest'
import { createNdiFeed, createPartReader } from './ndiFeed.js'

const ascii = (text) => Uint8Array.from(text, (c) => c.charCodeAt(0))
const join = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; parts.forEach((p) => { out.set(p, at); at += p.length }); return out }
const part = (bytes) => join(ascii(`--di\r\nContent-Type: image/jpeg\r\nContent-Length: ${bytes.length}\r\n\r\n`), bytes, ascii('\r\n'))
const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))

// A server that streams what the test pushes, until the request is aborted.
const streamServer = () => {
    const opened = []
    const fetchImpl = vi.fn((url, { signal }) => new Promise((resolve, reject) => {
        const queue = []
        let wake = null
        const push = (value) => { queue.push(value); wake?.(); wake = null }
        const connection = { url, aborted: false, send: (bytes) => push({ value: bytes }), end: () => push({ done: true }), fail: () => push({ error: true }) }
        signal.addEventListener('abort', () => { connection.aborted = true; push({ error: true }) })
        opened.push(connection)
        const reader = { read: async () => { while (!queue.length) await new Promise((r) => { wake = r }); const next = queue.shift(); if (next.error) throw new Error('dropped'); return { done: Boolean(next.done), value: next.value } } }
        resolve({ ok: true, status: 200, headers: { get: () => 'multipart/x-mixed-replace; boundary=di' }, body: { getReader: () => reader } })
        void reject
    }))
    return { fetchImpl, opened }
}
const bitmapOf = (bytes) => ({ n: bytes[0], close: vi.fn() })

describe('createPartReader', () => {
    it('finds every picture however the bytes are cut', () => {
        const pictures = [Uint8Array.of(1, 13, 10, 13, 10, 2), Uint8Array.of(3), new Uint8Array(300).fill(7)]
        const whole = join(...pictures.map(part))
        for (const size of [1, 2, 7, 64, whole.length]) {
            const got = []
            const push = createPartReader((bytes) => got.push([...bytes]))
            for (let at = 0; at < whole.length; at += size) push(whole.subarray(at, at + size))
            expect(got).toEqual(pictures.map((bytes) => [...bytes]))
        }
    })

    it('refuses a stream that is not pictures instead of collecting it for ever', () => {
        expect(() => createPartReader(() => {})(ascii('x'.repeat(5000)))).toThrow()
        expect(() => createPartReader(() => {})(ascii('--di\r\nContent-Type: image/jpeg\r\n\r\n'))).toThrow()
    })
})

describe('createNdiFeed', () => {
    it('hands over frames, and drops the ones it has no time for', async () => {
        const { fetchImpl, opened } = streamServer()
        const frames = []
        const finish = []
        const decode = vi.fn((bytes) => new Promise((resolve) => finish.push(() => resolve(bitmapOf(bytes)))))
        const feed = createNdiFeed({ url: '/ndi/in.mjpg?name=a', fetchImpl, decode, onFrame: (bitmap) => frames.push(bitmap.n) })
        await tick()
        for (const n of [1, 2, 3, 4, 5]) opened[0].send(part(Uint8Array.of(n)))
        await tick(5)
        expect(decode).toHaveBeenCalledTimes(2) // 1 and 2; 3 and 4 were replaced by 5
        finish[0](); finish[1](); await tick(5)
        finish[2](); await tick(5)
        expect(frames).toEqual([1, 2, 5])
        expect(feed.state).toBe('live')
        feed.stop()
        expect(opened[0].aborted).toBe(true) // the connection is closed, not hoped for
    })

    it('never shows an older frame after a newer one', async () => {
        const { fetchImpl, opened } = streamServer()
        const frames = []
        const finish = []
        const late = []
        const decode = (bytes) => new Promise((resolve) => finish.push(() => { const bitmap = bitmapOf(bytes); late.push(bitmap); resolve(bitmap) }))
        const feed = createNdiFeed({ url: 'u', fetchImpl, decode, onFrame: (bitmap) => frames.push(bitmap.n) })
        await tick()
        opened[0].send(part(Uint8Array.of(1))); opened[0].send(part(Uint8Array.of(2))); await tick(5)
        finish[1](); await tick(5); finish[0](); await tick(5)
        expect(frames).toEqual([2])
        expect(late[1].close).toHaveBeenCalled()
        feed.stop()
    })

    it('asks again when the stream drops, and says so to the desk', async () => {
        const { fetchImpl, opened } = streamServer()
        const states = []
        const feed = createNdiFeed({ url: 'u', fetchImpl, decode: async (b) => bitmapOf(b), onFrame: () => {}, onState: (s) => states.push(s), retryMs: [5] })
        await tick()
        opened[0].send(part(Uint8Array.of(1))); await tick(5)
        opened[0].fail(); await tick(25)
        expect(opened.length).toBe(2)
        opened[1].send(part(Uint8Array.of(2))); await tick(5)
        expect(states).toEqual(['live', 'lost', 'live'])
        feed.stop()
        await tick(20)
        expect(opened.length).toBe(2)
    })

    it('says "quiet" when the sender is off, and keeps the connection', async () => {
        const { fetchImpl, opened } = streamServer()
        const states = []
        const feed = createNdiFeed({ url: 'u', fetchImpl, decode: async (b) => bitmapOf(b), onFrame: () => {}, onState: (s) => states.push(s), quietAfterMs: 40 })
        await tick(120)
        expect(states).toEqual(['quiet'])
        expect(opened[0].aborted).toBe(false)
        opened[0].send(part(Uint8Array.of(1))); await tick(5)
        expect(feed.state).toBe('live')
        feed.stop()
    })

    it('rests: keeps the connection, decodes now and then, and wakes at once', async () => {
        const { fetchImpl, opened } = streamServer()
        const decode = vi.fn(async (b) => bitmapOf(b))
        const feed = createNdiFeed({ url: 'u', fetchImpl, decode, onFrame: () => {}, restingEveryMs: 10000 })
        await tick()
        feed.rest(true)
        for (let n = 0; n < 5; n += 1) { opened[0].send(part(Uint8Array.of(n))); await tick(1) }
        expect(decode).toHaveBeenCalledTimes(1)
        feed.rest(false)
        opened[0].send(part(Uint8Array.of(9))); await tick(3)
        expect(decode).toHaveBeenCalledTimes(2)
        feed.stop()
    })

    it('stops asking a server that has no NDI', async () => {
        const fetchImpl = vi.fn(async () => ({ ok: true, status: 200, headers: { get: () => 'text/html' }, body: {} }))
        const states = []
        createNdiFeed({ url: 'u', fetchImpl, onFrame: () => {}, onState: (s) => states.push(s), retryMs: [1] })
        await tick(20)
        expect(states).toEqual(['none'])
        expect(fetchImpl).toHaveBeenCalledTimes(1)
    })
})
