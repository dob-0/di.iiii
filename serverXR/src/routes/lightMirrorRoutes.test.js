import { describe, expect, it } from 'vitest'
import http from 'http'
import express from 'express'
import lightMirrorRoutes from './lightMirrorRoutes.js'

const {
  registerLightMirrorRoutes,
  isAllowedTargetBase,
  ALLOWED_ENDPOINTS
} = lightMirrorRoutes

async function withServer(app, fn) {
  const server = http.createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  try {
    return await fn(`http://127.0.0.1:${port}`)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
}

describe('lightMirrorRoutes (read-only live DMX mirror)', () => {
  it('allows only loopback / *.localhost targets', () => {
    expect(isAllowedTargetBase('http://diiii.localhost')).toBe(true)
    expect(isAllowedTargetBase('http://127.0.0.1:4000')).toBe(true)
    expect(isAllowedTargetBase('http://example.com')).toBe(false)
    expect(isAllowedTargetBase('http://10.0.0.1')).toBe(false)
  })

  it('whitelists only tiny safe endpoints (never state or looks)', () => {
    expect(ALLOWED_ENDPOINTS).toEqual([
      'dmx', 'clock', 'summary', 'onair', 'show', 'layers', 'cues', 'midi', 'midi/padorder'
    ])
    expect(ALLOWED_ENDPOINTS).not.toContain('state')
    expect(ALLOWED_ENDPOINTS).not.toContain('looks')
  })

  it('returns normalized live DMX universes with two-tier caching', async () => {
    const calls = []
    let now = 1000
    const fixtures = {
      '/light/api/dmx': {
        dmx: { 2: [128, 0, 0, 128, 0, 255, 0, 0, 255, 64, 0, 0], 4: [64, 0, 128, 0, 0, 0, 0, 0, 200, 0, 0, 0, 0, 0, 0, 0, 255, 255, 0] },
        master: 255,
        blackout: false,
        looks: [{ lookId: 'm6-ring-winder', level: 1 }],
        cues: { project: 'hayfilm-bcco-death-bell-2026-12-18', index: 39, name: '40 M6 Ring winder' }
      },
      '/light/api/clock': { up: true, bpm: 140, master: 255, blackout: false, show: 'bcco-death-bell-18-dec' }
    }

    const app = express()
    registerLightMirrorRoutes(app, {
      targetBase: 'http://diiii.localhost',
      nowFn: () => now,
      fetcher: async (url) => {
        const p = new URL(url).pathname
        calls.push(p)
        return fixtures[p]
      }
    })

    await withServer(app, async (base) => {
      const r1 = await fetch(`${base}/api/light-mirror/dmx`)
      expect(r1.status).toBe(200)
      const body = await r1.json()
      expect(body.ok).toBe(true)
      expect(body.readOnly).toBe(true)
      expect(body.show).toBe('bcco-death-bell-18-dec')
      expect(body.bpm).toBe(140)
      expect(body.master).toBe(255)
      expect(body.lookId).toBe('m6-ring-winder')
      expect(body.cueIndex).toBe(40)
      expect(body.universes['2'][5]).toBe(255)
      expect(calls).toHaveLength(2)

      // Within DMX cache TTL: 0 new upstream calls
      now += 40
      await fetch(`${base}/api/light-mirror/dmx`)
      expect(calls).toHaveLength(2)

      // Past DMX TTL (80ms) but within clock TTL (500ms): only dmx refreshes
      now += 100
      await fetch(`${base}/api/light-mirror/dmx`)
      expect(calls).toHaveLength(3)
    })
  })

  it('returns normalized desk snapshot with MIDI maps, APC40 pads, cues and layers', async () => {
    const calls = []
    let now = 2000
    const fixtures = {
      '/light/api/summary': { master: 255, blackout: false, fixtures: 33, looks: 41, universes: [2, 3, 4, 5], fx: { mode: 'none', bpm: 120, depth: 255, enabled: false }, chase: { enabled: false, index: 0, count: 0 } },
      '/light/api/onair': { lookId: 'reika-k12-rust', layerId: 'cue', blackout: false, rev: 10 },
      '/light/api/show': { space: 'bcco-death-bell-18-dec', label: 'BCCO × Death Bell · 18 Dec', live: true },
      '/light/api/layers': { layers: [{ id: 'cue', name: 'Cues', lookId: 'reika-k12-rust', level: 1, on: true, merge: 'ltp', fadeMs: 0, firedBy: 'manual' }] },
      '/light/api/cues': { cues: { project: 'hayfilm-bcco-death-bell-2026-12-18', index: 0, n: 2, name: '01 C1 Sleep', running: false, loop: false, autoplay: false, progress: 0, fading: false, list: [{ id: 'c1', name: '01 C1 Sleep', lookId: 'reika-v9b-c1-sleep', hold: 60, fade: 2 }, { id: 'c2', name: '02 N1 Heartline', lookId: 'reika-n1-heartline', hold: 60, fade: 2 }] } },
      '/light/api/midi': { midi: { maps: [{ key: 'grp:left:dim', type: 'cc', ch: 7, num: 7 }, { key: 'lookpad:0', type: 'note', ch: 0, num: 32 }] } },
      '/light/api/midi/padorder': { pads: [{ slot: 0, page: 0, pad: 0, row: 0, column: 0, id: 'reika-k12-rust', name: 'K12 Rust', brightness: 18.4 }] }
    }
    const app = express()
    registerLightMirrorRoutes(app, {
      targetBase: 'http://diiii.localhost',
      nowFn: () => now,
      fetcher: async (url) => {
        const p = new URL(url).pathname
        calls.push(p)
        return fixtures[p]
      }
    })
    await withServer(app, async (base) => {
      const r = await fetch(`${base}/api/light-mirror/desk`)
      expect(r.status).toBe(200)
      const body = await r.json()
      expect(body.ok).toBe(true)
      expect(body.readOnly).toBe(true)
      expect(body.onair.lookId).toBe('reika-k12-rust')
      expect(body.cues.index).toBe(1)
      expect(body.cues.list).toHaveLength(2)
      expect(body.midi.mapCount).toBe(2)
      expect(body.midi.counts.grp).toBe(1)
      expect(body.pads[0].name).toBe('K12 Rust')
      expect(body.layers[0].merge).toBe('ltp')
      expect(calls).toHaveLength(7)

      // Cached inside TTL
      now += 100
      await fetch(`${base}/api/light-mirror/desk`)
      expect(calls).toHaveLength(7)
    })
  })

  it('rejects POST writes with 404 — strictly read-only', async () => {
    const app = express()
    registerLightMirrorRoutes(app, { fetcher: async () => ({}) })
    await withServer(app, async (base) => {
      const r1 = await fetch(`${base}/api/light-mirror/dmx`, { method: 'POST' })
      const r2 = await fetch(`${base}/api/light-mirror/desk`, { method: 'POST' })
      expect(r1.status).toBe(404)
      expect(r2.status).toBe(404)
    })
  })
})
