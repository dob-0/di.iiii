// @vitest-environment node
//
// A look's motor paths in 16 bits (moveTrack.js): a slow move must glide on the lamps, not go in whole steps.
// Everything here is pure: engines with a DMX-less frame, no ports, no running desk.
import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { sanitizeMoves, trackAt, fadePosition, MOVE_LIMITS } = require('./moveTrack')
const { sanitizeLook, evalLook, layerValues } = require('./looks')
const { Engine, makeFixture, addProfile, removeProfile } = require('./engine')

const HEAD = 'test-head-16'
const CH = ['pan', 'pan_fine', 'tilt', 'tilt_fine', 'dimmer', 'r']
const lamp = (id, address = 1) => ({ ...makeFixture({ profile: HEAD, universe: 0, address }), id })
const beat = 60000 / 120
const step = (values, width = 1, transition = 1) => ({ values, width, transition })
// Four beats: tilt goes 100 -> 104 and back, by steps (whole numbers) and by a track (16 bits).
const slow = (moves, extra = {}) => sanitizeLook({ id: 'slow', name: 'Slow', measure: 4, bpm: 120, blend: 'linear', fixtures: ['a', 'b'],
  steps: [step({ a: { tilt: 100, dimmer: 200, r: 10 }, b: { tilt: 100, dimmer: 50, r: 20 } }), step({ a: { tilt: 104, dimmer: 200, r: 30 }, b: { tilt: 104, dimmer: 50, r: 40 } })],
  ...(moves ? { moves } : {}), ...extra })
const up = { tracks: [{ id: 'a', role: 'tilt', fine: 'tilt_fine', v: [100 * 256, 104 * 256] }] }
const pos = (cell, r = 'tilt') => cell[r] * 256 + (cell[r + '_fine'] || 0)
const state = (look, layer = {}) => ({ looks: [].concat(look), layers: [{ id: 'cue', on: true, lookId: 'slow', level: 1, priority: 1, rate: 1, mask: 'all', merge: 'htp', ...layer }] })

describe('what a look may say', () => {
  it('keeps good tracks and says them back in the same words', () => {
    expect(sanitizeMoves(up)).toEqual(up)
    expect(sanitizeMoves({ measure: 8, ...up })).toEqual({ measure: 8, ...up })
    expect(slow(up).moves).toEqual(up)
    expect(sanitizeLook(JSON.parse(JSON.stringify(slow(up))))).toEqual(slow(up))
  })
  it('drops what it cannot play, and the steps still move that lamp', () => {
    const t = up.tracks[0]
    for (const bad of [{ ...t, role: 'dimmer' }, { ...t, role: '__proto__' }, { ...t, fine: 'panFine' }, { ...t, fine: undefined }, { ...t, id: '' }, { ...t, v: [] }, { ...t, v: [1, NaN] }, { ...t, v: [1, '2'] },
      { ...t, v: new Array(MOVE_LIMITS.samples + 1).fill(0) }, null, 7]) expect(sanitizeMoves({ tracks: [bad] })).toBe(null)
    for (const v of [null, 3, 'x', {}, { tracks: 'x' }, { tracks: [] }]) expect(sanitizeMoves(v)).toBe(null)
    expect('moves' in slow({ tracks: [{ ...t, v: [] }] })).toBe(false)
    expect(sanitizeMoves({ tracks: [{ ...t, v: [-5, 70000, 12.4] }] }).tracks[0].v).toEqual([0, 65535, 12])
    expect(sanitizeMoves({ tracks: [t, { ...t, v: [1] }] }).tracks).toEqual([t])
    expect(sanitizeMoves({ measure: 900, ...up }).measure).toBe(64)
    expect('measure' in sanitizeMoves({ measure: -1, ...up })).toBe(false)
  })
  it('a look without moves is byte for byte the look it was', () => {
    const { moves, ...bare } = slow(up)
    expect(JSON.stringify(slow(null))).toBe(JSON.stringify(bare))
  })
})

describe('the path', () => {
  it('is a straight line between neighbours and the last joins the first', () => {
    const v = [0, 1000, 3000, 65535]
    expect([0, 0.125, 0.25, 0.5, 0.75, 0.875, 1, 1.25, -0.75].map((p) => trackAt(v, p))).toEqual([0, 500, 1000, 3000, 65535, Math.round(65535 / 2), 0, 1000, 1000])
    expect(trackAt([777], 0.6)).toBe(777)
  })
  it('moves in 16-bit steps where the steps of the look jump a whole number', () => {
    const fixtures = [lamp('a'), lamp('b', 7)], n = 200
    const run = (look) => Array.from({ length: n }, (_, k) => pos(evalLook(look, fixtures, (k / n) * 4 * beat).get('a')))
    const biggest = (r) => Math.max(...r.map((x, k) => Math.abs(r[(k + 1) % n] - x)))
    expect(biggest(run(slow(null)))).toBe(256)            // the reason for this file: a whole step, 1 to 2 degrees on a head
    expect(biggest(run(slow(up)))).toBeLessThanOrEqual(11) // the same move: 8 * 256 / 200 = 10.24 a frame
    run(slow(up)).forEach((x, k) => expect(Math.abs(x - run(slow(null))[k])).toBeLessThanOrEqual(128 + 11))
  })
  it('leaves everything else to the steps, and lamps without a track too', () => {
    const fixtures = [lamp('a'), lamp('b', 7)]
    for (let k = 0; k < 40; k++) {
      const now = 1e9 + k * 77
      const w = evalLook(slow(up), fixtures, now), o = evalLook(slow(null), fixtures, now)
      expect(w.get('b')).toEqual(o.get('b'))
      const { tilt, tilt_fine, ...rest } = w.get('a'), { tilt: t2, ...rest2 } = o.get('a')
      expect(rest).toEqual(rest2)
    }
  })
  it('keeps the look\'s clock: tempo, layer speed, beat anchor, and its own loop length', () => {
    const f = [lamp('a')], at = (look, now, o) => pos(evalLook(look, f, now, o).get('a'))
    expect(at(slow(up), 1000)).toBe(104 * 256)                                       // half of 4 beats at 120
    expect(at(slow(up, { bpm: null }), 1000, { bpm: 60 })).toBe(102 * 256)
    expect(at(slow(up), 500, { rate: 2 })).toBe(104 * 256)
    expect(at(slow(up), 5300, { epoch: 4300 })).toBe(104 * 256)
    expect(at(slow({ measure: 8, ...up }), 1000)).toBe(102 * 256)
    expect(at(slow(up, { phase: 360 }), 1000)).toBe(104 * 256)                       // a path belongs to one lamp: no fan
  })
  it('moves only lamps the look runs on, and none when the look is about colour or level', () => {
    const f = [lamp('a'), lamp('b', 7)]
    const other = { tracks: [{ ...up.tracks[0], id: 'b' }, { ...up.tracks[0], id: 'gone' }] }
    expect(evalLook(slow(other, { fixtures: ['a'] }), f, 1000).has('b')).toBe(false)
    expect([...evalLook(slow(other), f, 1000).keys()].sort()).toEqual(['a', 'b'])
    for (const kind of ['colour', 'intensity', 'beam']) expect('tilt_fine' in (evalLook(slow(up, { kind }), f, 1000).get('a') || {})).toBe(false)
    expect(pos(evalLook(slow(up, { kind: 'position' }), f, 900).get('a'))).toBe(trackAt(up.tracks[0].v, 0.45))
  })
})

describe('in the stack', () => {
  const f = () => [{ ...lamp('a'), values: { pan: 128, tilt: 128, tilt_fine: 0, dimmer: 0 } }]
  it('the layer fader crossfades the position as one number: no saw', () => {
    const at = (level, now) => pos(layerValues(state(slow(up), { level }), f(), now, 120).get('a'))
    for (const level of [1, 0.75, 0.5, 0.1]) {
      const r = Array.from({ length: 200 }, (_, k) => at(level, (k / 200) * 4 * beat))
      expect(Math.max(...r.map((x, k) => Math.abs(r[(k + 1) % 200] - x)))).toBeLessThanOrEqual(12)
      expect(Math.abs(r[0] - (128 * 256 + (100 - 128) * 256 * level))).toBeLessThanOrEqual(1)
    }
    expect(fadePosition(128, 0, 100, 0, 0.5)).toEqual([114, 0])
  })
  it('a look above with whole numbers does not keep the fine byte of the one below', () => {
    const top = sanitizeLook({ id: 'top', measure: 1, fixtures: ['a'], steps: [step({ a: { tilt: 60 } })] })
    const s = state([slow(up), top]); s.layers.push({ id: 'two', on: true, lookId: 'top', level: 1, priority: 2, rate: 1, mask: 'all' })
    const c = layerValues(s, f(), 900, 120).get('a')
    expect([c.tilt, c.tilt_fine]).toEqual([60, 0])
    s.layers[1].level = 0.5
    const h = pos(layerValues(s, f(), 900, 120).get('a'))
    expect(Math.abs(h - (trackAt(up.tracks[0].v, 0.45) + 60 * 256) / 2)).toBeLessThanOrEqual(1)
  })
  it('a layer that is masked to colour lets the motors be', () => {
    const c = layerValues(state(slow(up), { mask: 'colour' }), f(), 900, 120).get('a')
    expect('tilt' in c || 'tilt_fine' in c).toBe(false)
    expect('tilt_fine' in layerValues(state(slow(up), { mask: 'position' }), f(), 900, 120).get('a')).toBe(true)
  })
})

describe('on the wire', () => {
  it('reaches the lamp as coarse + fine, under the lamp\'s own trim', () => {
    addProfile(HEAD, CH)
    try {
      const fx = lamp('a')
      const st = { fixtures: [fx], ...state(slow(up)), master: 255, blackout: false, fx: { bpm: 120, mode: 'none' }, scenes: [], raw: {} }
      const engine = new Engine(st)
      const bytes = (now) => { const b = engine.render(st, now).get(0); return b[2] * 256 + b[3] }
      const plain = Array.from({ length: 100 }, (_, k) => bytes(k * 20))
      expect(Math.max(...plain.map((x, k) => Math.abs(plain[(k + 1) % 100] - x)))).toBeLessThanOrEqual(21)
      expect(plain[50]).toBe(104 * 256)
      fx.limits = { ...fx.limits, tiltTrim: -3.5 }
      Array.from({ length: 100 }, (_, k) => expect(bytes(k * 20)).toBe(plain[k] - 3.5 * 256))
    } finally { removeProfile(HEAD) }
  })
})
