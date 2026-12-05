import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { batchable, createStageBatch } from './stageBatch.js'

// 2026-12-04, the bar desk "is laggy". Two causes, both guarded here:
// 1. Every slice drew its own canvas (a WebGL draw, a snapshot and a 2D copy
//    per slice per frame): 16 cubes kept Chrome's GPU thread at 97% and the
//    wall got ~60 of a page's 120 fps. A plain stage now paints as ONE
//    picture (stageBatch.js + meshRenderer drawStage).
// 2. The relay pages sat at opacity 0, and Chrome throttles a fully
//    transparent cross-origin frame: 1 fps alone, 25-50 uneven in the desk.

const canvasEl = () => ({ style: { visibility: '' }, width: 0, height: 0, getContext: () => ({ clearRect() {}, drawImage() {} }) })

const member = (order, phase = 'shown', { changed = true } = {}) => {
    const m = {
        canvas: canvasEl(),
        drawnAlone: 0,
        prepared: [],
        order: () => order,
        phase: () => m.phaseNow,
        phaseNow: phase,
        changed,
        invalidate() { m.changed = true },
        prepare(force) {
            if (!force && !m.changed) return null
            m.prepared.push(force)
            return { id: order, done: () => { m.changed = false } }
        },
        frame() { m.drawnAlone += 1; m.changed = false }
    }
    return m
}

const fakeRenderer = () => {
    const calls = []
    return { calls, drawStage: (args) => { calls.push(args.items.map((item) => item.id)); return true } }
}

describe('stage batch: which stages may paint as one picture', () => {
    it('one shown layer per surface is fine; loading layers are skipped', () => {
        expect(batchable([member(0), member(1), member(2, 'loading')])).toBe(true)
    })
    it('two shown layers on one surface (a crossfade) are not', () => {
        expect(batchable([member(0), member(0)])).toBe(false)
    })
    it('a leaving layer (fading out) is not', () => {
        expect(batchable([member(0), member(1, 'leaving')])).toBe(false)
        // A clip fading in keeps its own canvas, so its CSS fade is seen (MapCrossfade 'entering').
        expect(batchable([member(0), member(1, 'entering')])).toBe(false)
    })
})

describe('stage batch: switching painters', () => {
    const setup = (members, { eligible = true, off = false } = {}) => {
        const renderer = fakeRenderer()
        const batch = createStageBatch({ renderer, off, pixelRatio: () => 1 })
        const stageCanvas = canvasEl()
        batch.setCanvas(stageCanvas)
        batch.setSize(200, 100)
        batch.setEligible(eligible)
        members.forEach((m) => batch.add(m))
        return { renderer, batch, stageCanvas }
    }

    it('a plain stage draws every slice in order in one call and hides the slice canvases', () => {
        const a = member(2); const b = member(0); const c = member(1)
        const { renderer, batch, stageCanvas } = setup([a, b, c])
        batch.layer.frame()
        expect(renderer.calls).toEqual([[0, 1, 2]])
        expect(batch.mode).toBe('stage')
        expect(stageCanvas.style.visibility).toBe('visible')
        expect([a, b, c].map((m) => m.canvas.style.visibility)).toEqual(['hidden', 'hidden', 'hidden'])
        expect(a.drawnAlone + b.drawnAlone + c.drawnAlone).toBe(0)
        expect([stageCanvas.width, stageCanvas.height]).toEqual([200, 100])
    })

    it('draws again only when a slice changed, and then with every slice', () => {
        const a = member(0); const b = member(1)
        const { renderer, batch } = setup([a, b])
        batch.layer.frame()
        batch.layer.frame()
        expect(renderer.calls.length).toBe(1)
        b.changed = true
        batch.layer.frame()
        expect(renderer.calls).toEqual([[0, 1], [0, 1]])
    })

    it('a crossfade hands over to the slices in the same frame, and the stage takes back after', () => {
        const a = member(0); const b = member(1)
        const { batch, stageCanvas } = setup([a, b])
        batch.layer.frame()
        const incoming = member(1)
        batch.add(incoming)
        expect(incoming.canvas.style.visibility).toBe('hidden')
        batch.layer.frame()
        expect(batch.mode).toBe('slices')
        expect(stageCanvas.style.visibility).toBe('hidden')
        expect([a, b, incoming].map((m) => [m.drawnAlone, m.canvas.style.visibility])).toEqual([[1, ''], [1, ''], [1, '']])
        incoming.phaseNow = 'shown'
        b.phaseNow = 'leaving'
        batch.layer.frame()
        expect(batch.mode).toBe('slices')
    })

    it('a stage whose look needs CSS, or the off switch, keeps drawing slice by slice', () => {
        const a = member(0)
        const notPlain = setup([a], { eligible: false })
        notPlain.batch.layer.frame()
        expect(notPlain.renderer.calls.length).toBe(0)
        expect(a.drawnAlone).toBe(1)
        const b = member(0)
        const off = setup([b], { off: true })
        off.batch.layer.frame()
        expect(off.renderer.calls.length).toBe(0)
        expect(b.drawnAlone).toBe(1)
    })

    it('a renderer that cannot draw (no WebGL) falls back to the slices', () => {
        const a = member(0)
        const renderer = { drawStage: () => false }
        const batch = createStageBatch({ renderer, pixelRatio: () => 1 })
        batch.setCanvas(canvasEl())
        batch.setSize(10, 10)
        batch.setEligible(true)
        batch.add(a)
        batch.layer.frame()
        expect(batch.mode).toBe('slices')
        expect(a.drawnAlone).toBe(1)
    })
})

describe('relay pages stay counted as visible', () => {
    const css = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'mapSurface.css'), 'utf8')
    const rule = (css.match(/\.map-relay-rack\s*\{([^}]*)\}/) || [])[1] || ''
    it('the rack is not fully transparent (Chrome throttles opacity 0 frames)', () => {
        const opacity = Number((rule.match(/opacity:\s*([\d.]+)/) || [])[1])
        expect(rule).not.toBe('')
        expect(opacity).toBeGreaterThan(0)
    })
    it('the rack keeps a visible area', () => {
        expect(rule).not.toMatch(/display:\s*none|visibility:\s*hidden|width:\s*0(px)?\s*;|height:\s*0(px)?\s*;/)
    })
})
