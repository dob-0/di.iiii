import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WIRE_ALARM_STROKE, WIRE_DASH, WIRE_GONE_STROKE, WIRE_NOTICE_STROKE, WIRE_STARTING_DASH, wireLook } from './wireLook.js'

describe('wireLook: a wire says its state by its line (round 7c of #1430, part 2)', () => {
    it('live is a solid line in the wire colour', () => {
        expect(wireLook({ state: 'live', reason: '', gone: false })).toEqual({ look: 'live', dash: undefined, stroke: null, moving: false })
    })
    it('starting is the notice tone from the palette, a dash that moves', () => {
        expect(wireLook({ state: 'starting', reason: '', gone: false })).toEqual({ look: 'starting', dash: WIRE_STARTING_DASH, stroke: WIRE_NOTICE_STROKE, moving: true })
        expect(WIRE_NOTICE_STROKE).toBe('var(--di-warning)')
    })
    // Review #6 of #1430, S3: saved and starting differed only by dash length and
    // motion; with motion reduced they looked alike.
    it('without motion the four states still have four different lines', () => {
        const looks = ['live', 'starting', 'failed', 'saved'].map((state) => wireLook({ state, reason: '', gone: false }))
        expect(new Set(looks.map((l) => `${l.dash}|${l.stroke}`)).size).toBe(4)
        const saved = looks[3]
        const starting = looks[1]
        expect(starting.stroke).not.toBe(saved.stroke)
    })
    it('reduced motion stops only the dash: the tone is not touched', () => {
        const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../styles/raw.css'), 'utf8')
        const reduced = css.match(/@media \(prefers-reduced-motion: reduce\) \{\s*\.raw-wire-line\.is-starting \{([^}]*)\}/)
        expect(reduced).not.toBeNull()
        expect(reduced[1]).toMatch(/animation: none/)
        expect(reduced[1]).not.toMatch(/stroke/)
    })
    it('failed is the alarm colour, dashed, from the palette token', () => {
        const look = wireLook({ state: 'failed', reason: 'no picture', gone: false })
        expect(look).toEqual({ look: 'failed', dash: WIRE_DASH, stroke: WIRE_ALARM_STROKE, moving: false })
        expect(WIRE_ALARM_STROKE).toBe('var(--di-danger)')
    })
    it('saved · not running yet is the quiet dash, still', () => {
        expect(wireLook({ state: 'saved', reason: 'not running yet', gone: false })).toEqual({ look: 'saved', dash: WIRE_DASH, stroke: null, moving: false })
    })
    it('an unplugged thing keeps its wire grey', () => {
        expect(wireLook({ state: 'failed', reason: 'Camera is unplugged', gone: true })).toEqual({ look: 'gone', dash: undefined, stroke: WIRE_GONE_STROKE, moving: false })
    })
    it('the four states have four different lines', () => {
        const looks = ['live', 'starting', 'failed', 'saved'].map((state) => wireLook({ state, reason: '', gone: false }))
        const keys = looks.map((l) => `${l.dash}|${l.stroke}|${l.moving}`)
        expect(new Set(keys).size).toBe(4)
    })
    it('a wire without a status is drawn plain', () => {
        expect(wireLook(null).look).toBe('plain')
    })
})
