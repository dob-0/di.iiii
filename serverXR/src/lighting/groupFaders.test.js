// @vitest-environment node
//
// Group faders (state.submasters) and the dimmer fine-byte fix in the render engine.
import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
const { Engine, makeFixture, addProfile } = createRequire(import.meta.url)('./engine.js')

const stateOf = (fixtures, extra = {}) => ({
  master: 255, blackout: false, fixtures, raw: {}, scenes: [], activeScene: null,
  chase: { enabled: false, sceneIds: [], holdMs: 1000, fadeMs: 0 }, ...extra,
})
const par = (id, address) => makeFixture({ id, profile: 'rgb', address, universe: 0, values: { r: 200, g: 100, b: 50, dimmer: 255 } })
const out = (state, k2) => { const e = new Engine(state); if (k2) e.k2 = k2; return e.render(state, 1000).get(0) }

describe('group faders', () => {
  it('a group fader at 128 halves its fixtures and leaves the others alone', () => {
    const a = par('a', 1), b = par('b', 10), c = par('c', 20)
    const state = stateOf([a, b, c], { submasters: [{ id: 'g', fixtureIds: ['a', 'b'], level: 128 }] })
    const buf = out(state)
    expect(buf[0]).toBeCloseTo(200 * 128 / 255, 0)
    expect(buf[1]).toBeCloseTo(100 * 128 / 255, 0)
    expect(buf[9]).toBeCloseTo(200 * 128 / 255, 0)
    expect([buf[19], buf[20], buf[21]]).toEqual([200, 100, 50])
  })
  it('a fixture in no group is untouched, whatever the groups do', () => {
    const a = par('a', 1)
    const plain = out(stateOf([a]))
    const withGroups = out(stateOf([a], { submasters: [{ id: 'g', fixtureIds: ['zzz'], level: 0 }] }))
    expect([...withGroups.slice(0, 3)]).toEqual([...plain.slice(0, 3)])
    expect([plain[0], plain[1], plain[2]]).toEqual([200, 100, 50])
  })
  it('a group at 0 is dark; no group list renders exactly as before', () => {
    const a = par('a', 1)
    const dark = out(stateOf([a], { submasters: [{ id: 'g', fixtureIds: ['a'], level: 0 }] }))
    expect([dark[0], dark[1], dark[2]]).toEqual([0, 0, 0])
    expect(out(stateOf([a], { submasters: [] }))[0]).toBe(200)
  })
  it('a fixture in two groups gets both levels multiplied', () => {
    const a = par('a', 1)
    const buf = out(stateOf([a], { submasters: [
      { id: 'g1', fixtureIds: ['a'], level: 128 }, { id: 'g2', fixtureIds: ['a'], level: 128 }] }))
    expect(buf[0]).toBeCloseTo(200 * (128 / 255) ** 2, 0)
  })
  it('the K2 live layer mute darkens its group in the render', () => {
    const a = par('a', 1), b = par('b', 10)
    const { defaultLive, applyLivePatch } = createRequire(import.meta.url)('./live.js')
    const live = defaultLive()
    applyLivePatch(live, { target: 'bulbs', mute: true }, Date.now())
    const state = stateOf([a, b], { submasters: [{ id: 'bulbs', fixtureIds: ['a'], level: 255 }] })
    const buf = out(state, live)
    expect([buf[0], buf[1], buf[2]]).toEqual([0, 0, 0])
    expect(buf[9]).toBe(200)
  })
})

describe('dimmer fine byte', () => {
  addProfile('lt fine test', ['dimmer', 'dimmerFine', 'r', 'g', 'b'], { replace: true })
  const lamp = () => makeFixture({ id: 'f', profile: 'lt fine test', address: 1, universe: 0,
    values: { dimmer: 200, dimmerFine: 255, r: 255, g: 255, b: 255 } })

  it('still outputs the stored fine byte when the level is up', () => {
    const buf = out(stateOf([lamp()]))
    expect(buf[0]).toBe(200)
    expect(buf[1]).toBe(255)
  })
  it('outputs fine 0 in blackout', () => {
    const buf = out(stateOf([lamp()], { blackout: true }))
    expect(buf[0]).toBe(0)
    expect(buf[1]).toBe(0)
  })
  it('outputs fine 0 with the master at 0', () => {
    const buf = out(stateOf([lamp()], { master: 0 }))
    expect(buf[0]).toBe(0)
    expect(buf[1]).toBe(0)
  })
  it('outputs fine 0 when its group fader is at 0', () => {
    const buf = out(stateOf([lamp()], { submasters: [{ id: 'g', fixtureIds: ['f'], level: 0 }] }))
    expect(buf[0]).toBe(0)
    expect(buf[1]).toBe(0)
  })
})
