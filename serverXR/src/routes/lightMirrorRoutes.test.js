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

describe('lightMirrorRoutes (read-only live DMX + Desk mirror)', () => {
  it('allows only loopback / *.localhost targets', () => {
    expect(isAllowedTargetBase('http://diiii.localhost')).toBe(true)
    expect(isAllowedTargetBase('http://127.0.0.1:4000')).toBe(true)
    expect(isAllowedTargetBase('http://[::1]:4000')).toBe(true)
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

  it('returns normalized live DMX universes with two-tier caching and change-aware rev', async () => {
    const calls = []
    let now = 1000
    let u2Dim = 255
    const fixtures = {
      '/light/api/dmx': () => ({
        dmx: { 2: [128, 0, 0, 128, 0, u2Dim, 0, 0, 255, 64, 0, 0], 4: [64, 0, 128, 0, 0, 0, 0, 255, 200, 0, 0, 0, 0, 0, 0, 0, 255, 255, 0] },
        master: 255,
        blackout: false,
        looks: [{ lookId: 'm6-ring-winder', level: 1, priority: 1 }],
        cues: { project: 'hayfilm-bcco-death-bell-2026-12-18', index: 39, name: '40 M6 Ring winder' }
      }),
      '/light/api/clock': () => ({ up: true, bpm: 140, epoch: 1234, beatsPerBar: 4, master: 255, blackout: false, show: 'bcco-death-bell-18-dec' })
    }

    const app = express()
    registerLightMirrorRoutes(app, {
      targetBase: 'http://diiii.localhost',
      guard: null,
      nowFn: () => now,
      fetcher: async (url) => {
        const p = new URL(url).pathname
        calls.push(p)
        return fixtures[p]()
      }
    })

    await withServer(app, async (base) => {
      const r1 = await fetch(`${base}/api/light-mirror/dmx`)
      expect(r1.status).toBe(200)
      const body1 = await r1.json()
      expect(body1.ok).toBe(true)
      expect(body1.readOnly).toBe(true)
      expect(body1.rev).toBe(1)
      expect(body1.show).toBe('bcco-death-bell-18-dec')
      expect(body1.bpm).toBe(140)
      expect(body1.master).toBe(255)
      expect(body1.lookId).toBe('m6-ring-winder')
      expect(body1.cueIndex).toBe(40)
      expect(body1.universes['2'][5]).toBe(255)
      expect(calls).toHaveLength(2)

      // Within DMX cache TTL: 0 new upstream calls
      now += 40
      await fetch(`${base}/api/light-mirror/dmx`)
      expect(calls).toHaveLength(2)

      // Past DMX TTL (80ms) with identical DMX bytes: refreshes upstream, rev stays 1 (no UI churn)
      now += 100
      const body2 = await (await fetch(`${base}/api/light-mirror/dmx`)).json()
      expect(calls).toHaveLength(3)
      expect(body2.rev).toBe(1)

      // When DMX bytes actually change, rev increments to 2
      now += 100
      u2Dim = 128
      const body3 = await (await fetch(`${base}/api/light-mirror/dmx`)).json()
      expect(body3.rev).toBe(2)
      expect(body3.universes['2'][5]).toBe(128)
    })
  })

  it('returns normalized desk snapshot and tolerates partial endpoint failures', async () => {
    const calls = []
    let now = 2000
    const fixtures = {
      '/light/api/summary': { master: 255, blackout: false, fixtures: 33, looks: 41, universes: [2, 3, 4, 5], output: { driver: 'artnet', enabled: true, connected: true, packetsSent: 500 }, fx: { mode: 'none', bpm: 120, depth: 255, enabled: false }, chase: { enabled: false, index: 0, count: 0 } },
      '/light/api/onair': { lookId: 'reika-k12-rust', layerId: 'cue', blackout: false, rev: 10 },
      '/light/api/show': { space: 'bcco-death-bell-18-dec', label: 'BCCO × Death Bell · 18 Dec', live: true },
      '/light/api/layers': { layers: [{ id: 'cue', name: 'Cues', lookId: 'reika-k12-rust', fromLookId: 'reika-v5-01', level: 1, on: true, merge: 'ltp', priority: 1, fadeMs: 0, firedBy: 'manual' }] },
      '/light/api/cues': { cues: { project: 'hayfilm-bcco-death-bell-2026-12-18', index: -1, n: 2, name: '', running: false, loop: false, autoplay: false, progress: 0, fading: false, list: [{ id: 'c1', name: '01 C1 Sleep', lookId: 'reika-v9b-c1-sleep', hold: 60, fade: 2 }, { id: 'c2', name: '02 N1 Heartline', lookId: 'reika-n1-heartline', hold: 60, fade: 2 }] } },
      '/light/api/midi': { midi: { maps: [{ key: 'grp:left:dim', type: 'cc', ch: 7, num: 7 }, { key: 'lookpad:0', type: 'note', ch: 0, num: 32 }] } },
      '/light/api/midi/padorder': { pads: [{ slot: 0, page: 0, pad: 0, row: 0, column: 0, id: 'reika-k12-rust', name: 'K12 Rust', brightness: 18.4 }, { slot: 1, page: 0, pad: 1, row: 0, column: 1, id: null, name: null, brightness: null }] }
    }
    const app = express()
    registerLightMirrorRoutes(app, {
      targetBase: 'http://diiii.localhost',
      guard: null,
      nowFn: () => now,
      fetcher: async (url) => {
        const p = new URL(url).pathname
        calls.push(p)
        if (p === '/light/api/show') throw new Error('transient error')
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
      expect(body.summary.output.enabled).toBe(true)
      expect(body.cues.index).toBe(0) // index -1 maps cleanly to 0 (idle)
      expect(body.cues.list).toHaveLength(2)
      expect(body.midi.mapCount).toBe(2)
      expect(body.midi.counts.grp).toBe(1)
      expect(body.pads[0].name).toBe('K12 Rust')
      expect(body.pads[1].id).toBe('')
      expect(body.layers[0].fromLookId).toBe('reika-v5-01')
      expect(calls).toHaveLength(7)

      // Cached inside TTL
      now += 100
      await fetch(`${base}/api/light-mirror/desk`)
      expect(calls).toHaveLength(8) // only failed /show retried, 6 cached endpoints skipped
    })
  })

  it('rejects POST writes with 404 — strictly read-only', async () => {
    const app = express()
    registerLightMirrorRoutes(app, { guard: null, fetcher: async () => ({}) })
    await withServer(app, async (base) => {
      const r1 = await fetch(`${base}/api/light-mirror/dmx`, { method: 'POST' })
      const r2 = await fetch(`${base}/api/light-mirror/desk`, { method: 'POST' })
      expect(r1.status).toBe(404)
      expect(r2.status).toBe(404)
    })
  })

  it('enforces guard middleware when provided', async () => {
    const app = express()
    registerLightMirrorRoutes(app, {
      guard: (req, res) => res.status(403).json({ error: 'local only' }),
      fetcher: async () => ({})
    })
    await withServer(app, async (base) => {
      const r = await fetch(`${base}/api/light-mirror/dmx`)
      expect(r.status).toBe(403)
    })
  })
})
