import { render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { followFloatBar } from './floatBarFollow.js'
import RawGraphSurface from '../components/RawGraphSurface.jsx'

// Review #7 of #1430, S1: a bar that mounts after the canvas is followed, and a
// replaced bar never leaves the size observer on a detached node.
class FakeResizeObserver {
    static all = []
    constructor(callback) { this.callback = callback; this.targets = new Set(); FakeResizeObserver.all.push(this) }
    observe(el) { this.targets.add(el) }
    unobserve(el) { this.targets.delete(el) }
    disconnect() { this.targets.clear() }
    static watching(el) { return FakeResizeObserver.all.filter((o) => o.targets.has(el)) }
    static resize(el) { for (const o of FakeResizeObserver.watching(el)) o.callback([{ target: el }]) }
}

const makeBar = (height) => {
    const bar = document.createElement('div')
    bar.className = 'sbar sbar--float'
    bar.getBoundingClientRect = () => ({ top: 0, left: 0, right: 800, bottom: height, width: 800, height })
    bar.setHeight = (h) => { height = h }
    return bar
}
// MutationObserver callbacks run as a microtask.
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('followFloatBar (review #7 of #1430, S1)', () => {
    let saved
    beforeEach(() => { saved = globalThis.ResizeObserver; globalThis.ResizeObserver = FakeResizeObserver; FakeResizeObserver.all = [] })
    afterEach(() => { globalThis.ResizeObserver = saved; document.body.innerHTML = '' })

    it('a bar mounted AFTER the canvas is found and followed', async () => {
        const canvas = document.createElement('div')
        canvas.className = 'raw-graph-surface'
        document.body.appendChild(canvas)
        const heights = []
        const stop = followFloatBar({ onHeight: (px, { sync }) => heights.push([px, sync]) })
        // No bar yet: nothing to say (the height state starts at 0).
        expect(heights).toEqual([])
        const bar = makeBar(64)
        document.body.appendChild(bar)
        await settle()
        expect(heights.at(-1)).toEqual([64, false])
        expect(FakeResizeObserver.watching(bar)).toHaveLength(1)
        bar.setHeight(163)
        FakeResizeObserver.resize(bar)
        expect(heights.at(-1)).toEqual([163, true])
        stop()
        expect(FakeResizeObserver.watching(bar)).toHaveLength(0)
    })

    it('a REPLACED bar: the old one is let go, the new one followed, its height given', async () => {
        const old = makeBar(64)
        document.body.appendChild(old)
        const heights = []
        const stop = followFloatBar({ onHeight: (px) => heights.push(px) })
        expect(heights).toEqual([64])
        const fresh = makeBar(120)
        old.replaceWith(fresh)
        await settle()
        expect(old.isConnected).toBe(false)
        expect(FakeResizeObserver.watching(old)).toHaveLength(0)
        expect(FakeResizeObserver.watching(fresh)).toHaveLength(1)
        expect(heights.at(-1)).toBe(120)
        // The detached bar's size says nothing any more.
        const before = heights.length
        FakeResizeObserver.resize(old)
        expect(heights).toHaveLength(before)
        // A bar removed with none in its place gives its height back.
        fresh.remove()
        await settle()
        expect(heights.at(-1)).toBe(0)
        expect(FakeResizeObserver.watching(fresh)).toHaveLength(0)
        stop()
    })

    it('the canvas itself follows a bar that mounts after it, and a bar that replaces it', async () => {
        render(<RawGraphSurface nodes={[]} edges={[]} />)
        const bar = makeBar(64)
        document.body.appendChild(bar)
        await settle()
        expect(FakeResizeObserver.watching(bar).length).toBeGreaterThanOrEqual(1)
        const fresh = makeBar(90)
        bar.replaceWith(fresh)
        await settle()
        expect(FakeResizeObserver.watching(bar)).toHaveLength(0)
        expect(FakeResizeObserver.watching(fresh).length).toBeGreaterThanOrEqual(1)
    })
})
