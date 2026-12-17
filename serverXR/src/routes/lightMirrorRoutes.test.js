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

  it('whitelists only tiny dmx and clock endpoints (never state or looks)', () => {
    expect(ALLOWED_ENDPOINTS).toEqual(['dmx', 'clock'])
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

  it('rejects POST writes with 404 — strictly read-only', async () => {
    const app = express()
    registerLightMirrorRoutes(app, { fetcher: async () => ({}) })
    await withServer(app, async (base) => {
      const r = await fetch(`${base}/api/light-mirror/dmx`, { method: 'POST' })
      expect(r.status).toBe(404)
    })
  })
})
