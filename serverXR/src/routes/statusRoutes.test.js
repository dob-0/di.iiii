// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { registerStatusRoutes } = require('./statusRoutes')

// The routes register themselves on whatever router they are given; a stub that keeps the
// handlers is enough to call them with the requests a real deploy sees.
const routes = () => {
  const handlers = {}
  registerStatusRoutes({ get: (path, fn) => { handlers[path] = fn } }, { recentEvents: [], startedAt: 0, releaseInfo: {} })
  return handlers
}
const call = (handler, req) => {
  const res = { statusCode: 200, body: null }
  res.status = (code) => { res.statusCode = code; return res }
  res.json = (body) => { res.body = body; return res }
  handler({ headers: {}, ...req }, res)
  return res
}

describe('GET /api/follows — names other machines, so only the person at this one sees it', () => {
  it('answers a browser talking straight to the server on loopback', () => {
    const res = call(routes()['/api/follows'], { socket: { remoteAddress: '127.0.0.1' } })
    expect(res.statusCode).toBe(200)
    expect(res.body).toHaveProperty('follows')
  })

  it('does not answer another address', () => {
    const res = call(routes()['/api/follows'], { socket: { remoteAddress: '192.168.1.20' } })
    expect(res.statusCode).toBe(404)
  })

  // nginx, cloudflared, Caddy, ssh -L — a proxy on the same machine re-originates every visitor
  // from loopback. Behind a tunnel on the host that is the whole internet. The proxy's own
  // headers are the one honest sign, as in localOwner.js.
  it.each([
    ['x-forwarded-for', '203.0.113.9'],
    ['forwarded', 'for=203.0.113.9'],
    ['x-real-ip', '203.0.113.9'],
    ['x-forwarded-host', 'diiii.xyz']
  ])('does not answer loopback that came through a proxy (%s)', (header, value) => {
    const res = call(routes()['/api/follows'], { socket: { remoteAddress: '127.0.0.1' }, headers: { [header]: value } })
    expect(res.statusCode).toBe(404)
  })
})

describe('GET /api/health — a server whose database does not answer is not healthy', () => {
  const healthWith = (checkDb) => {
    const handlers = {}
    registerStatusRoutes({ get: (path, fn) => { handlers[path] = fn } }, { recentEvents: [], startedAt: 0, releaseInfo: {}, checkDb })
    return call(handlers['/api/health'], { socket: { remoteAddress: '10.0.0.5' } })
  }
  it('answers 200 ok when the read succeeds', () => {
    const res = healthWith(() => ({ ok: 1 }))
    expect(res.statusCode).toBe(200)
    expect(res.body.ok).toBe(true)
  })
  it('answers 503 ok:false when the read throws, without leaking the error to a remote caller', () => {
    const res = healthWith(() => { throw new Error('database is locked') })
    expect(res.statusCode).toBe(503)
    expect(res.body.ok).toBe(false)
    expect(res.body.databaseError).toBeUndefined()
  })
})

// Public check 2026-11-29: /serverXR/ and /api/health told anyone the machine, its
// Node version, uptime, memory and release. A stranger now learns only "up or not"
// and the commit (every `di` install reads it to pick its build); an admin, or the
// person at the machine, still gets the whole picture.
describe('GET /api/health and / — server detail only for an admin or the machine itself', () => {
  const { config } = require('../config')
  let before
  beforeEach(() => { before = config.requireAuth; config.requireAuth = true })
  afterEach(() => { config.requireAuth = before })

  const DETAIL = ['nodeVersion', 'uptimeSeconds', 'startedAt', 'memory', 'host', 'port', 'mode', 'serverRoot', 'dataRoot']
  const handlersWith = () => {
    const handlers = {}
    registerStatusRoutes({ get: (p, fn) => { handlers[p] = fn } }, {
      recentEvents: [],
      startedAt: 1234,
      releaseInfo: { gitCommit: 'abc1234', version: '9.9.9', deployEnv: 'prod', generatedAt: '2026-11-29T00:00:00Z', nodeVersion: 'v22' },
      checkDb: () => ({ ok: 1 }),
      monitorPage: '/nonexistent/monitor.html'
    })
    return handlers
  }
  const stranger = { socket: { remoteAddress: '127.0.0.1' }, headers: { 'x-forwarded-for': '203.0.113.9' }, authState: { authenticated: false } }
  const admin = { ...stranger, authState: { authenticated: true, role: 'admin' } }
  const editor = { ...stranger, authState: { authenticated: true, role: 'editor' } }

  it('a stranger behind the proxy gets only ok, the commit and an opaque instance', () => {
    const res = call(handlersWith()['/api/health'], stranger)
    expect(res.statusCode).toBe(200)
    expect(res.body.ok).toBe(true)
    expect(res.body.release).toEqual({ gitCommit: 'abc1234', deployEnv: 'prod', generatedAt: '2026-11-29T00:00:00Z' })
    expect(res.body.instance).toMatch(/^[0-9a-f]{16}$/)
    for (const key of DETAIL) expect(res.body).not.toHaveProperty(key)
    expect(JSON.stringify(res.body)).not.toContain('9.9.9')
  })

  it('a signed-in editor is still a stranger to the machine', () => {
    const res = call(handlersWith()['/api/health'], editor)
    for (const key of DETAIL) expect(res.body).not.toHaveProperty(key)
  })

  it('an admin gets the whole picture, with the same instance id', () => {
    const handlers = handlersWith()
    const res = call(handlers['/api/health'], admin)
    expect(res.body.nodeVersion).toBe(process.version)
    expect(res.body.release.version).toBe('9.9.9')
    expect(res.body.instance).toBe(call(handlers['/api/health'], stranger).body.instance)
  })

  it('the person at the machine (direct loopback) gets the whole picture', () => {
    const res = call(handlersWith()['/api/health'], { socket: { remoteAddress: '127.0.0.1' } })
    expect(res.body).toHaveProperty('uptimeSeconds')
  })

  it('the monitor page answers a stranger with the bare health, never the page', () => {
    const res = call(handlersWith()['/'], stranger)
    expect(res.body.ok).toBe(true)
    for (const key of DETAIL) expect(res.body).not.toHaveProperty(key)
  })

  it('the monitor page is sent to an admin', () => {
    const handlers = handlersWith()
    let sent = null
    const res = { set: () => res, sendFile: (file) => { sent = file } }
    handlers['/']({ ...admin, headers: admin.headers }, res, () => {})
    expect(sent).toBe('/nonexistent/monitor.html')
  })
})
