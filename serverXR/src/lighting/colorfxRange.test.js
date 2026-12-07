// @vitest-environment node
//
// Colour FX mode "range": there and back between colour a and colour b along the arc that never passes through green.
import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
const { sanitizeColorFx, colorFxFrame, colorFxRgb, rgbToHsv, COLORFX_MODES } = createRequire(import.meta.url)('./colorfx.js')
const { PROFILES } = createRequire(import.meta.url)('./engine.js')

describe('colour fx range', () => {
  it('range is an accepted mode', () => {
    expect(COLORFX_MODES).toContain('range')
    expect(sanitizeColorFx(null, { mode: 'range' }).mode).toBe('range')
    expect(sanitizeColorFx(null, { mode: 'nonsense' }).mode).toBe('none')
  })
  it('red to cyan over a full cycle never shows green, and reaches both ends', () => {
    const fixtures = [{ id: 'a', profile: 'rgb' }, { id: 'b', profile: 'rgb' }, { id: 'c', profile: 'rgb' }]
    const colorFx = sanitizeColorFx(null, { mode: 'range', a: '#ff0000', b: '#00d2ff', beats: 4, spread: 0.5 })
    const state = { fixtures, fx: { bpm: 120 }, colorFx }
    const profileOf = (f) => PROFILES[f.profile]
    const cycle = 4 * 500
    const hues = []
    let sawRed = false, sawCyan = false
    for (let t = 0; t < cycle; t += 10) {
      const fr = colorFxFrame(state, t, new Set(), () => null, profileOf)
      for (const f of fixtures) {
        const [r, g, b] = colorFxRgb(fr, f.id, [255, 0, 0])
        const [h] = rgbToHsv(r, g, b)
        hues.push(h)
        // green is never the clear leader of the three channels
        expect(g, `t=${t} ${[r, g, b]}`).toBeLessThanOrEqual(Math.max(r, b) + 1)
        expect(h < 70 || h > 160, `hue ${h} at t=${t}`).toBe(true)
        if (r > 250 && g < 5 && b < 5) sawRed = true
        if (r < 5 && b > 250) sawCyan = true
      }
    }
    expect(sawRed).toBe(true)
    expect(sawCyan).toBe(true)
    expect(hues.some((h) => h > 260 && h < 320)).toBe(true)   // it went through violet, not through the yellows
  })
  it('a dark light stays dark', () => {
    const state = { fixtures: [{ id: 'a', profile: 'rgb' }], fx: { bpm: 120 }, colorFx: sanitizeColorFx(null, { mode: 'range' }) }
    const fr = colorFxFrame(state, 0, new Set(), () => null, (f) => PROFILES[f.profile])
    expect(colorFxRgb(fr, 'a', [0, 0, 0])).toEqual([0, 0, 0])
  })
})
