// @vitest-environment node
//
// sanitizeLfo: optional phase (0..1) and duty (0.02..0.98, a square's ON share), written only when set.
import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
const { sanitizeLfo, sanitizeLfos } = createRequire(import.meta.url)('./lfo.js')

const base = { id: 'x', name: 'n', enabled: true, wave: 'square', beats: 2, depth: 100, spread: 0.5, channel: 'dimmer' }

describe('lfo phase and duty', () => {
  it('keeps phase and duty when given and in range', () => {
    const l = sanitizeLfo({ ...base, phase: 0.25, duty: 0.2 })
    expect(l.phase).toBe(0.25)
    expect(l.duty).toBe(0.2)
  })
  it('clamps phase to 0..1 and duty to 0.02..0.98', () => {
    expect(sanitizeLfo({ ...base, phase: 7 }).phase).toBe(1)
    expect(sanitizeLfo({ ...base, duty: 0.001 }).duty).toBe(0.02)
    expect(sanitizeLfo({ ...base, duty: 5 }).duty).toBe(0.98)
  })
  it('drops phase and duty that are junk or neutral (0 and 0.5)', () => {
    for (const bad of ['abc', null, undefined, NaN, {}]) {
      const l = sanitizeLfo({ ...base, phase: bad, duty: bad })
      expect('phase' in l).toBe(false)
      expect('duty' in l).toBe(false)
    }
    const neutral = sanitizeLfo({ ...base, phase: 0, duty: 0.5 })
    expect('phase' in neutral).toBe(false)
    expect('duty' in neutral).toBe(false)
  })
  it('an LFO without them sanitizes to exactly the old shape, with no new keys', () => {
    const l = sanitizeLfo(base)
    expect(Object.keys(l).sort()).toEqual(['bipolar', 'beats', 'channel', 'depth', 'enabled', 'id', 'name', 'spread', 'targets', 'wave'].sort())
    expect(sanitizeLfo(l)).toEqual(l)
  })
  it('phase and duty survive a round trip through the list sanitizer', () => {
    const [l] = sanitizeLfos([{ ...base, phase: 0.5, duty: 0.75 }])
    expect(l).toMatchObject({ phase: 0.5, duty: 0.75 })
    expect(sanitizeLfo(l)).toEqual(l)
  })
})
