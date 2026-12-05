import { describe, expect, it } from 'vitest'
import {
    chainIsAnimated, cssLook, effectCatalogue, effectChain, effectDef, effectParams,
    editableParams, glPasses, glslFor, hasCssForm, newEffect, shapeAt, visualTakesShaders
} from './visualEffects.js'

describe('visual effects catalogue', () => {
    it('every effect has a shader, params with defaults in range, and uniforms that give two vec4s', () => {
        effectCatalogue().forEach((def) => {
            expect(glslFor(def.type)).toMatch(/vec4 effect\(vec2 uv\)/)
            def.params.forEach((spec) => {
                if (spec.kind === 'number') {
                    expect(spec.default).toBeGreaterThanOrEqual(spec.min)
                    expect(spec.default).toBeLessThanOrEqual(spec.max)
                }
            })
            const [pass] = glPasses([newEffect(def.type)], 12.5)
            expect(pass.a).toHaveLength(4)
            expect(pass.b).toHaveLength(4)
            pass.a.forEach((value) => expect(Number.isFinite(value)).toBe(true))
        })
    })

    it('a new effect carries its defaults and an id', () => {
        const effect = newEffect('kaleido')
        expect(effect.id).toBeTruthy()
        expect(effect).toMatchObject({ type: 'kaleido', on: true, params: { segments: 6, zoom: 1 } })
        expect(newEffect('nope')).toBeNull()
    })

    it('reads stored params through their spec: missing, wrong type and out of range all come back usable', () => {
        expect(effectParams({ type: 'pixelate', params: { size: 9999 } })).toEqual({ size: 240 })
        expect(effectParams({ type: 'pixelate', params: { size: 'big' } })).toEqual({ size: 24 })
        expect(effectParams({ type: 'flip', params: { mode: 'sideways' } })).toEqual({ mode: 'h' })
        expect(effectParams({ type: 'colorize', params: { colour: 'red' } }).colour).toBe('#ff2a55')
    })

    it('the chain is the clip effects then the composition effects, without bypassed or unknown ones', () => {
        const clip = [{ id: 'a', type: 'invert', on: true }, { id: 'b', type: 'blur', on: false }, { id: 'c', type: 'future', on: true }]
        const comp = [{ id: 'd', type: 'strobe', on: true }]
        expect(effectChain(clip, comp).map((effect) => effect.id)).toEqual(['a', 'd'])
        expect(effectChain(undefined, undefined)).toEqual([])
    })

    it('knows which chains move on their own', () => {
        expect(chainIsAnimated([{ type: 'invert', params: {} }])).toBe(false)
        expect(chainIsAnimated([{ type: 'hue', params: { speed: 30 } }])).toBe(true)
        expect(chainIsAnimated([{ type: 'strobe', params: {} }])).toBe(true)
    })

    it('a web link gets only the CSS effects, and they compose into one filter and one transform', () => {
        expect(visualTakesShaders({ source: { kind: 'url' } })).toBe(false)
        expect(visualTakesShaders({ source: { kind: 'html' } })).toBe(true)
        expect(hasCssForm('invert')).toBe(true)
        expect(hasCssForm('kaleido')).toBe(false)
        const look = cssLook([
            { type: 'invert', params: { amount: 1 } },
            { type: 'hue', params: { hue: 90, speed: 0 } },
            { type: 'kaleido', params: {} },
            { type: 'flip', params: { mode: 'h' } }
        ], 0)
        expect(look.filter).toBe('invert(1) hue-rotate(90.00deg)')
        expect(look.transform).toBe('scale(-1, 1)')
        expect(look.opacity).toBe(1)
    })

    it('strobe is on for its duty of each period, in wall-clock time', () => {
        const strobe = { type: 'strobe', params: { rate: 2, duty: 0.5, mode: 'white' } }
        expect(glPasses([strobe], 10.1)[0].a[0]).toBe(1)
        expect(glPasses([strobe], 10.3)[0].a[0]).toBe(0)
        expect(cssLook([strobe], 10.1).flash).toBe('#ffffff')
        expect(cssLook([strobe], 10.3).flash).toBe(null)
        expect(effectDef('blur').passes).toBe(2)
    })
})

describe('Shape: a look saved as Shape Mask (before 2026-12-04)', () => {
    const old = { type: 'shapeMask', on: true, params: { shape: 'diamond', size: 0.5, soft: 0.3, x: 0.1, y: -0.2, keep: 'outside' } }

    it('plays exactly as the old Shape Mask did: same packing as before, y down, old softness up to 0.5', () => {
        const [pass] = glPasses([old], 0, 0)
        // The old uniforms were a: [shape, size/2, max(0.0005, soft/2), outside], b: [x, y, 0, 0];
        // here outside rides in a.x (16) with the 64 flag that picks the old drawing in the shader.
        expect(pass.a).toEqual([2 + 16 + 64, 0.25, 0.15, 0])
        expect(pass.b).toEqual([0.1, -0.2, 0, 0])
        expect(glslFor('shapeMask')).toMatch(/u_a\.x > 63\.5/)
        expect(glslFor('shapeMask')).toMatch(/\(uv - 0\.5 - u_b\.xy\) \* vec2\(u_size\.x \/ u_size\.y, 1\.0\)/)
        expect(chainIsAnimated([old])).toBe(false)
    })

    it('a missing softness is the old default 0.01', () => {
        const [pass] = glPasses([{ type: 'shapeMask', params: { shape: 'circle', size: 0.6, x: 0, y: 0 } }], 0, 0)
        expect(pass.a).toEqual([64, 0.3, 0.005, 0])
    })

    it('the first edit moves it to the new Shape; a new or newer look is never read as old', () => {
        expect(editableParams(old).area).toBe(2.4)
        const [moved] = glPasses([{ ...old, params: { ...editableParams(old), size: 0.4 } }], 0, 0)
        expect(moved.a[0]).toBeLessThan(64)
        expect(editableParams(newEffect('shapeMask'))).toEqual(newEffect('shapeMask').params)
        expect(glPasses([newEffect('shapeMask')], 0, 0)[0].a[0]).toBeLessThan(64)
        expect(glPasses([{ type: 'shapeMask', params: { shape: 'window', count: 3 } }], 0, 0)[0].a[0]).toBeLessThan(64)
    })
})

describe('Shape (the studio screen)', () => {
    const shape = (params) => effectParams({ type: 'shapeMask', params })

    it('starts as a still circle measured in a 2.4 : 1 screen, hard-edged', () => {
        const [pass] = glPasses([newEffect('shapeMask')], 0, 0)
        expect(pass.a).toEqual([0, 0.6, 1, 0])
        expect(pass.b).toEqual([0, 0, 2.4, 0])
        expect(chainIsAnimated([newEffect('shapeMask')])).toBe(false)
        expect(chainIsAnimated([{ type: 'shapeMask', params: { move: 'step' } }])).toBe(true)
    })

    it('Step with several lights them one at a time, left to right, a beat each', () => {
        const p = shape({ shape: 'window', count: 5, move: 'step', every: '1' })
        expect([0, 1, 2, 3, 4, 5, 6].map((beat) => shapeAt(p, beat + 0.5).lit)).toEqual([0, 1, 2, 3, 4, 0, 1])
        expect(shapeAt(shape({ shape: 'window', count: 5, move: 'step', every: '4' }), 7.9).lit).toBe(1)
    })

    it('Jump with several never lights the same one twice running, and the desk and wall agree', () => {
        const p = shape({ shape: 'circle', count: 4, move: 'jump' })
        let last = -1
        for (let beat = 0; beat < 300; beat += 1) {
            const { lit } = shapeAt(p, beat + 0.25)
            expect(lit).toBeGreaterThanOrEqual(0)
            expect(lit).toBeLessThan(4)
            expect(lit).not.toBe(last)
            expect(shapeAt(p, beat + 0.75).lit).toBe(lit)
            last = lit
        }
    })

    it('one shape steps through the places it fits side by side and stays on the screen', () => {
        // a 0.6-high circle fits 4 times across a 2.4-wide screen
        const p = shape({ shape: 'circle', size: 0.6, move: 'step' })
        const xs = [0, 1, 2, 3, 4].map((beat) => shapeAt(p, beat).x)
        expect(xs.map((x) => Math.round(x * 100) / 100)).toEqual([-0.9, -0.3, 0.3, 0.9, -0.9])
        xs.forEach((x) => expect(Math.abs(x) + 0.3).toBeLessThanOrEqual(1.2 + 1e-9))
    })

    it('Walk glides and wraps round the screen; a band walks down', () => {
        const row = shapeAt(shape({ shape: 'column', count: 4, move: 'walk' }), 2.5)
        expect(row).toMatchObject({ lit: -1, wrap: true })
        expect(row.x).toBeCloseTo(0.3, 6) // half a slot (2.4 / 4 / 2) on
        const band = shapeAt(shape({ shape: 'band', size: 0.5, move: 'walk' }), 0)
        expect(band.wrap).toBe(true)
        expect(band.x).toBe(0)
        expect(band.y).toBeGreaterThan(0) // starts at the top
        expect(shapeAt(shape({ shape: 'band', size: 0.5, move: 'walk' }), 1).y).toBeLessThan(band.y)
    })

    it('packs outside, wrap, outline and softness so the shader can take them apart', () => {
        const [pass] = glPasses([{ type: 'shapeMask', params: { shape: 'half', keep: 'outside', move: 'walk', line: 0.05, soft: 0.1 } }], 0, 0)
        expect(pass.a[0]).toBe(8 + 16 + 32)
        expect(Math.floor(pass.b[3])).toBe(50)
        expect(pass.b[3] % 1).toBeCloseTo(0.4, 6)
    })
})
