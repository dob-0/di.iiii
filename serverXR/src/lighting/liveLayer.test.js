// @vitest-environment node
//
// The K2 live layer (live.js): what the controller does to the room on top of the scene. Held on engine.k2, never saved.
import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
const { defaultLive, applyLivePatch, publicLive, liveFrame, resetLook, HOLD_MS, GATE_PERIOD, GATE_ON, turnColour, pingpong } =
  createRequire(import.meta.url)('./live.js')

// bulbs 1+2 (one column each), beams 3+4, led 5, strobe 6, and 7 in no group.
const fixtures = ['b1', 'b2', 'm1', 'm2', 'l1', 's1', 'x1'].map((id, i) => ({ id, x: i * 0.1, y: 0.5, profile: 'rgb' }))
const state = {
  fixtures, fx: { bpm: 120 },
  submasters: [
    { id: 'bulbs', fixtureIds: ['b1', 'b2'], level: 255 },
    { id: 'beams', fixtureIds: ['m1', 'm2'], level: 255 },
    { id: 'led', fixtureIds: ['l1'], level: 255 },
    { id: 'strobe', fixtureIds: ['s1'], level: 255 },
  ],
}
const patch = (live, body, now = 1000) => applyLivePatch(live, body, now)

describe('live layer: group buttons', () => {
  it('a fresh live layer does nothing: no frame at all', () => {
    expect(liveFrame(defaultLive(), state, 5000)).toBeNull()
    expect(liveFrame(null, state, 5000)).toBeNull()
  })
  it('a group mute gives gate 0 to that group only', () => {
    const live = defaultLive()
    expect(patch(live, { target: 'beams', mute: true })).toEqual({ ok: true })
    const f = liveFrame(live, state, 5000)
    expect(f.get('m1').gate).toBe(0)
    expect(f.get('m2').gate).toBe(0)
    expect(f.has('b1')).toBe(false)
    expect(f.has('x1')).toBe(false)
  })
  it('a colour sets r/g/b (and zeroes w) on the group; a colour on null lets go', () => {
    const live = defaultLive()
    patch(live, { target: 'bulbs', colour: [10, 20, 30] })
    expect(liveFrame(live, state, 5000).get('b1').values).toMatchObject({ r: 10, g: 20, b: 30, w: 0 })
    patch(live, { target: 'bulbs', colour: null })
    expect(liveFrame(live, state, 5000)).toBeNull()
  })
  it('the LED strip follows the bulbs colour unless it has its own', () => {
    const live = defaultLive()
    patch(live, { target: 'bulbs', colour: [1, 2, 3] })
    expect(liveFrame(live, state, 5000).get('l1').values).toMatchObject({ r: 1, g: 2, b: 3 })
    patch(live, { target: 'led', colour: [9, 8, 7] })
    expect(liveFrame(live, state, 5000).get('l1').values).toMatchObject({ r: 9, g: 8, b: 7 })
  })
  it('colour to white: the group white amount is passed on for the engine', () => {
    const live = defaultLive()
    patch(live, { target: 'beams', white: 0.75 })
    expect(liveFrame(live, state, 5000).get('m1').white).toBe(0.75)
  })
  it('motion 0 on a group stands that group still; room motion 0 stands everything still', () => {
    const live = defaultLive()
    patch(live, { target: 'beams', motion: 0 })
    const f = liveFrame(live, state, 5000)
    expect(f.get('m1').motion).toBe(0)
    expect(f.has('b1')).toBe(false)
    const live2 = defaultLive()
    patch(live2, { target: 'room', motion: 0 })
    const f2 = liveFrame(live2, state, 5000)
    for (const fx of fixtures) expect(f2.get(fx.id).motion).toBe(0)
  })
  it('a bad value is an error, an unknown target is an error, unknown fields are ignored', () => {
    const live = defaultLive()
    expect(patch(live, { target: 'beams', colour: [1, 2] }).error).toMatch(/colour/)
    expect(patch(live, { target: 'beams', fx: 'wobble' }).error).toMatch(/fx/)
    expect(patch(live, { target: 'strobe', hold: 'purple' }).error).toMatch(/hold/)
    expect(patch(live, { target: 'nope' }).error).toMatch(/target/)
    expect(patch(live, null).error).toBeTruthy()
    expect(patch(live, { target: 'room', banana: 1 })).toEqual({ ok: true })
  })
})

describe('live layer: strobes and holds', () => {
  it('a held strobe on bulbs, beams or led never lights a light more than 3 times a second', () => {
    for (const gid of ['bulbs', 'beams', 'led']) {
      const live = defaultLive()
      patch(live, { target: gid, strobe: true }, 0)
      const ids = state.submasters.find((s) => s.id === gid).fixtureIds
      for (const id of ids) {
        let lit = 0, prev = false
        for (let t = 0; t < 1000; t += 5) {
          const f = liveFrame(live, state, t)
          const on = f.get(id).gate > 0
          if (on && !prev) lit++
          prev = on
        }
        expect(lit, gid + ' ' + id).toBeLessThanOrEqual(3)
        expect(lit).toBeGreaterThan(0)
      }
    }
  })
  it('the strobe is lit for only a third of each period', () => {
    expect(GATE_PERIOD).toBeCloseTo(1000 / 3)
    expect(GATE_ON).toBeCloseTo(GATE_PERIOD / 3)
    const live = defaultLive()
    patch(live, { target: 'bulbs', strobe: true }, 0)
    let on = 0, n = 0
    for (let t = 0; t < 1000; t += 1) { n++; if (liveFrame(live, state, t).get('b1').gate > 0) on++ }
    expect(on / n).toBeCloseTo(1 / 3, 1)
  })
  it('the room strobe dips the gate by its amount in the dark part of the period', () => {
    const live = defaultLive()
    patch(live, { target: 'room', strobe: 1 })
    const dark = liveFrame(live, state, GATE_PERIOD * 0.9)
    expect(dark.get('b1').gate).toBe(0)
    expect(dark.has('s1')).toBe(false)   // the Thunder Wash is not in the room strobe
    expect(liveFrame(live, state, 1)).toBeNull()   // the lit part of the period: nothing to change
  })
  it('a hold not refreshed for HOLD_MS lets go by itself', () => {
    expect(HOLD_MS).toBe(2500)
    const live = defaultLive()
    patch(live, { target: 'strobe', hold: 'white' }, 10000)
    expect(liveFrame(live, state, 10000 + HOLD_MS - 1).get('s1').solo).toBe(true)
    expect(publicLive(live, 10000 + HOLD_MS - 1).strobe.hold).toBe('white')
    expect(liveFrame(live, state, 10000 + HOLD_MS + 1)).toBeNull()
    expect(publicLive(live, 10000 + HOLD_MS + 1).strobe.hold).toBeNull()
  })
  it('a refreshed hold keeps holding; hold:null lets go at once', () => {
    const live = defaultLive()
    patch(live, { target: 'strobe', hold: 'soft' }, 0)
    patch(live, { target: 'strobe', hold: 'soft' }, 2000)
    expect(liveFrame(live, state, 4000)).not.toBeNull()
    patch(live, { target: 'strobe', hold: null }, 4100)
    expect(liveFrame(live, state, 4100)).toBeNull()
  })
  it('a held group strobe or flash also lets go after HOLD_MS', () => {
    const live = defaultLive()
    patch(live, { target: 'beams', strobe: true, flash: true }, 0)
    expect(publicLive(live, 100).groups.beams).toMatchObject({ strobe: true, flash: true })
    expect(publicLive(live, HOLD_MS + 1).groups.beams).toMatchObject({ strobe: false, flash: false })
    expect(liveFrame(live, state, HOLD_MS + 1)).toBeNull()
  })
  it('the held Thunder Wash plays white at its own levels and is solo (no group fader, no effect)', () => {
    const live = defaultLive()
    patch(live, { target: 'strobe', hold: 'white' }, 0)
    const e = liveFrame(live, state, 100).get('s1')
    expect(e.solo).toBe(true)
    expect(e.values).toMatchObject({ r: 255, g: 255, b: 255, w: 255, dimmer: 80 })
  })
  it('a flash is full white and solo, one column at a time', () => {
    const live = defaultLive()
    patch(live, { target: 'bulbs', flash: true }, 0)
    const f = liveFrame(live, state, 10)
    expect(f.get('b1').solo).toBe(true)
    expect(f.get('b1').values).toMatchObject({ r: 255, g: 255, b: 255, w: 255, dimmer: 80 })
    expect(f.get('b1').gate + f.get('b2').gate).toBe(1)
  })
})

describe('live layer: the held white flash never passes 3 a second', () => {
  // Three beams in three columns: the middle one is lit every 2nd step of the ping-pong, the fastest any light gets.
  const beams = ['m1', 'm2', 'm3'].map((id, i) => ({ id, x: 0.2 + i * 0.3, y: 0.5, profile: 'rgb' }))
  for (const bpm of [60, 90, 120, 150, 180, 240, 300]) {
    it(`at ${bpm} BPM every light flashes at most 3 times a second`, () => {
      const st = { fixtures: beams, fx: { bpm }, submasters: [{ id: 'beams', fixtureIds: ['m1', 'm2', 'm3'], level: 255 }] }
      const live = defaultLive()
      patch(live, { target: 'beams', flash: true }, 0)
      const span = Math.min(2000, HOLD_MS - 10)
      for (const id of ['m1', 'm2', 'm3']) {
        let rises = 0, was = false
        for (let t = 0; t <= span; t += 2) {
          const l = liveFrame(live, st, t); const on = !!(l && l.get(id) && l.get(id).gate > 0)
          if (on && !was) rises++
          was = on
        }
        expect(rises).toBeLessThanOrEqual(Math.ceil(span / GATE_PERIOD) + 1)
      }
    })
  }
})

describe('live layer: look, public view', () => {
  it('resetLook puts the look neutral, keeps held buttons, and bumps seq', () => {
    const live = defaultLive()
    patch(live, { target: 'beams', colour: [1, 2, 3], mute: true, white: 0.5, motion: 0.2, zoom: 40, ring: 9, fx: 'breath' }, 0)
    patch(live, { target: 'room', motion: 0.1, strobe: 0.5, turn: true })
    patch(live, { target: 'strobe', level: 77 })
    const seq = live.seq
    resetLook(live)
    expect(live.seq).toBe(seq + 1)
    expect(live.groups.beams).toMatchObject({ colour: null, white: 0, motion: 1, zoom: null, ring: 0, mute: false, fx: null })
    expect(live.room).toEqual({ motion: 1, strobe: 0, turn: false })
    expect(live.strobe.level).toBe(77)   // the Thunder Wash fader is an instrument, not part of the look
    const after = liveFrame(live, state, 5000)
    expect([...after.keys()]).toEqual(['s1'])   // only the Thunder Wash fader is still doing something
    resetLook(live)
    expect(live.seq).toBe(seq + 2)
    expect(() => resetLook(null)).not.toThrow()
  })
  it('publicLive is plain data: holds as on/off, no functions, no expiry clocks, small', () => {
    const live = defaultLive()
    patch(live, { target: 'beams', strobe: true, colour: [1, 2, 3] }, 0)
    patch(live, { target: 'strobe', hold: 'white' }, 0)
    const pub = publicLive(live, 100)
    const json = JSON.stringify(pub)
    expect(json.length).toBeLessThan(2000)
    expect(json).not.toMatch(/Until|At"/)
    expect(JSON.parse(json)).toEqual(pub)
    expect(pub.groups.beams.strobe).toBe(true)
    expect(Object.keys(pub.groups).sort()).toEqual(['beams', 'bulbs', 'led'])
    const walk = (o) => { for (const v of Object.values(o)) { expect(typeof v).not.toBe('function'); if (v && typeof v === 'object') walk(v) } }
    walk(pub)
  })
  it('the colour turn stays off green; pingpong runs left to right and back', () => {
    for (let p = 0; p <= 1; p += 0.05) { const [r, g, b] = turnColour(p); expect(g).toBeLessThanOrEqual(Math.max(r, b)) }
    expect(turnColour(0)).toEqual([255, 0, 0])
    expect([0, 1, 2, 3, 4, 5].map((i) => pingpong(i, 3))).toEqual([0, 1, 2, 1, 0, 1])
  })
})
