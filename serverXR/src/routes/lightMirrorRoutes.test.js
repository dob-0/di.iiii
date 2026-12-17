import { describe, expect, it } from 'vitest'
import http from 'http'
import express from 'express'
import lightMirrorRoutes from './lightMirrorRoutes.js'

const {
  registerLightMirrorRoutes,
  isAllowedTargetBase,
  FAST_ENDPOINTS,
  SLOW_ENDPOINTS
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

describe('lightMirrorRoutes (read-only visual desk mirror)', () => {
  it('allows only loopback / *.localhost targets', () => {
    expect(isAllowedTargetBase('http://diiii.localhost')).toBe(true)
    expect(isAllowedTargetBase('http://127.0.0.1:4000')).toBe(true)
    expect(isAllowedTargetBase('http://example.com')).toBe(false)
    expect(isAllowedTargetBase('http://10.0.0.1')).toBe(false)
  })

  it('never includes /api/state or /api/looks in its endpoint whitelists', () => {
    const all = [...FAST_ENDPOINTS, ...SLOW_ENDPOINTS]
    expect(all).not.toContain('state')
    expect(all).not.toContain('looks')
  })

  it('aggregates whitelisted GET endpoints into a normalized read-only snapshot and caches tiers', async () => {
    const calls = []
    let now = 1000
    const fixtures = {
      '/light/api/clock': { up: true, bpm: 138, beatsPerBar: 4, master: 255, blackout: false, show: 'bcco-death-bell-18-dec' },
      '/light/api/layers': { layers: [{ id: 'cue', name: 'Cues', lookId: 'bcco-01-kick-piston', fromLookId: 'reika-v5-11', level: 1, fadeMs: 500 }] },
      '/light/api/onair': { lookId: 'bcco-01-kick-piston', layerId: 'cue', blackout: false, rev: 7 },
      '/light/api/summary': {
        master: 255,
        blackout: false,
        fading: false,
        fx: { mode: 'none', bpm: 138, depth: 0, enabled: false },
        fixtures: 33,
        looks: 37,
        universes: [2, 3, 4, 5],
        output: { driver: 'artnet', enabled: true, connected: true, packetsSent: 123456, bus: { status: 'ok', routes: [] } }
      },
      '/light/api/show': { space: 'bcco-death-bell-18-dec', label: 'BCCO × Death Bell · 18 Dec', live: true, saved: true },
      '/light/api/cues': { cues: { list: [{ id: 'c1', name: '21 BCCO 1 · Kick Piston', lookId: 'bcco-01-kick-piston', hold: 60, fade: 2 }] } },
      '/light/api/midi': {
        midi: {
          maps: [
            { key: 'grp:left:dim', type: 'cc', ch: 7, num: 7 },
            { key: 'grp:left:on', type: 'note', ch: 7, num: 50 },
            { key: 'hit:left', type: 'note', ch: 1, num: 63 }
          ]
        }
      },
      '/light/api/midi/padorder': {
        pads: [{ slot: 20, page: 0, pad: 20, row: 2, column: 4, id: 'bcco-01-kick-piston', name: 'BCCO 1 · Kick Piston', brightness: 0.9 }]
      }
    }

    const app = express()
    registerLightMirrorRoutes(app, {
      targetBase: 'http://diiii.localhost',
      nowFn: () => now,
      fetcher: async (url) => {
        const path = new URL(url).pathname
        calls.push(path)
        return fixtures[path]
      }
    })

    await withServer(app, async (base) => {
      const r1 = await fetch(`${base}/api/light-mirror/snapshot`)
      expect(r1.status).toBe(200)
      const body = await r1.json()
      expect(body.ok).toBe(true)
      expect(body.readOnly).toBe(true)
      expect(body.show.label).toBe('BCCO × Death Bell · 18 Dec')
      expect(body.onAir.lookId).toBe('bcco-01-kick-piston')
      expect(body.onAir.padSlot).toBe(21)
      expect(body.onAir.padRow).toBe(3)
      expect(body.onAir.padCol).toBe(5)
      expect(body.pads).toHaveLength(40)
      expect(body.pads[20].active).toBe(true)
      expect(body.groups.buses[0]).toEqual({
        id: 'left',
        label: 'Left',
        dim: 'CC 7 · ch7',
        on: 'NOTE 50 · ch7',
        hit: 'NOTE 63 · ch1'
      })
      expect(calls).toHaveLength(8)

      // Within fast TTL: 0 new upstream calls
      now += 200
      await fetch(`${base}/api/light-mirror/snapshot`)
      expect(calls).toHaveLength(8)

      // After fast TTL but before slow TTL: only the 4 fast endpoints refresh
      now += 1000
      await fetch(`${base}/api/light-mirror/snapshot`)
      expect(calls).toHaveLength(12)
    })
  })

  it('rejects writes (POST) with 404 — strictly read-only', async () => {
    const app = express()
    registerLightMirrorRoutes(app, { fetcher: async () => ({}) })
    await withServer(app, async (base) => {
      const r = await fetch(`${base}/api/light-mirror/snapshot`, { method: 'POST' })
      expect(r.status).toBe(404)
    })
  })
})
