// @vitest-environment node
//
// A 16-bit dimmer's fine byte under BOTH names it goes by in real shows (`dimmerFine`, `dimmer_fine`) rides the
// master, blackout and the group faders with its coarse byte as one level (owner N7671: a blackout left the
// back bars glowing; N7670: group faders dim over a running look). Before: each name was fixed by a different PR.
import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
const { Engine, makeFixture, addProfile } = createRequire(import.meta.url)('./engine.js')

const stateOf = (fixtures, extra = {}) => ({
  master: 255, blackout: false, fixtures, raw: {}, scenes: [], activeScene: null,
  chase: { enabled: false, sceneIds: [], holdMs: 1000, fadeMs: 0 }, ...extra,
})
const out = (state) => new Engine(state).render(state, 1000).get(0)

for (const fine of ['dimmerFine', 'dimmer_fine']) {
  describe(`16-bit dimmer, fine byte named ${fine}`, () => {
    const prof = `fine both ${fine}`
    addProfile(prof, ['dimmer', fine, 'r', 'g', 'b'], { replace: true })
    const lamp = (id = 'f', address = 1) => makeFixture({ id, profile: prof, address, universe: 0,
      values: { dimmer: 200, [fine]: 100, r: 50, g: 60, b: 70 } })
    const level = (buf, at = 0) => buf[at] + buf[at + 1] / 256

    it('full master, no fader: exactly the stored bytes', () => {
      const buf = out(stateOf([lamp()]))
      expect([buf[0], buf[1], buf[2], buf[3], buf[4]]).toEqual([200, 100, 50, 60, 70])
    })
    it('blackout: coarse and fine are both 0', () => {
      const buf = out(stateOf([lamp()], { blackout: true }))
      expect([buf[0], buf[1]]).toEqual([0, 0])
    })
    it('master at 0: coarse and fine are both 0', () => {
      const buf = out(stateOf([lamp()], { master: 0 }))
      expect([buf[0], buf[1]]).toEqual([0, 0])
    })
    it('master at half: the 16-bit level halves (within one fine step)', () => {
      const buf = out(stateOf([lamp()], { master: 128 }))
      expect(Math.abs(level(buf) - (200 + 100 / 256) * 128 / 255)).toBeLessThanOrEqual(1 / 256 + 1e-9)
    })
    it('group fader at 0: dark, colour bytes stay (the dimmer carries the level)', () => {
      const buf = out(stateOf([lamp()], { submasters: [{ id: 'apc-left', fixtureIds: ['f'], level: 0 }] }))
      expect([buf[0], buf[1], buf[2], buf[3], buf[4]]).toEqual([0, 0, 50, 60, 70])
    })
    it('group fader at half: the 16-bit level halves; a lamp outside the group is untouched', () => {
      const buf = out(stateOf([lamp('f', 1), lamp('o', 10)], { submasters: [{ id: 'apc-left', fixtureIds: ['f'], level: 128 }] }))
      expect(Math.abs(level(buf) - (200 + 100 / 256) * 128 / 255)).toBeLessThanOrEqual(1 / 256 + 1e-9)
      expect([buf[9], buf[10]]).toEqual([200, 100])
    })
    it('a look at dimmer 0 or a lamp switched off: the stored fine byte stays dark too', () => {
      const at0 = makeFixture({ id: 'f', profile: prof, address: 1, universe: 0, values: { dimmer: 0, [fine]: 100 } })
      const off = makeFixture({ id: 'f', profile: prof, address: 1, universe: 0, on: false, values: { dimmer: 200, [fine]: 100 } })
      expect([...out(stateOf([at0])).slice(0, 2)]).toEqual([0, 0])
      expect([...out(stateOf([off])).slice(0, 2)]).toEqual([0, 0])
    })
    it('dimmer and fine at full stay at full (no overflow)', () => {
      const l = makeFixture({ id: 'f', profile: prof, address: 1, universe: 0, values: { dimmer: 255, [fine]: 255 } })
      const buf = out(stateOf([l]))
      expect([buf[0], buf[1]]).toEqual([255, 255])
    })
  })
}
