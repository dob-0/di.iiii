const os = require('node:os')
const { config } = require('../config')
const { hasRequiredAuthRole } = require('../authAccess')
const { cameThroughAProxy } = require('../localOwner')
const crypto = require('node:crypto')
const path = require('node:path')

// The person at the machine (a direct loopback call, no proxy marks), an admin
// signed in, or an install that asks nobody to sign in. Everyone else is a
// stranger and is told only whether the server is up (public check 2026-11-29:
// the monitor page named the machine, its version and uptime to anyone).
const isLoopbackDirect = (req) => {
  const address = req.socket?.remoteAddress || ''
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address) && !cameThroughAProxy(req)
}
const seesServerDetail = (req) => {
  if (isLoopbackDirect(req)) return true
  if (!config.requireAuth) return true
  const state = req.authState
  return Boolean(state?.authenticated) && hasRequiredAuthRole(state.role, 'admin')
}

function registerStatusRoutes(router, {
  recentEvents,
  startedAt,
  releaseInfo,
  // The monitor page (serverXR/public/index.html), shown to admins only.
  monitorPage = path.resolve(__dirname, '..', '..', 'public', 'index.html'),
  // One cheap read that proves the database answers. Injected so a test can
  // break it; the default is the live handle.
  checkDb = () => require('../db').getDb().prepare('SELECT 1 AS ok').get()
}) {
  // What this install is following on other di.iiii, and whether the ops are
  // moving. Read-only and loopback-only: it names other machines and is nobody
  // else's business, least of all a visitor's. Loopback alone is not the person
  // at the machine: a proxy on the same host (nginx, cloudflared, ssh -L)
  // re-originates every visitor from 127.0.0.1, so its headers forfeit it.
  router.get('/api/follows', (req, res) => {
    const address = req.socket?.remoteAddress || ''
    if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address) || cameThroughAProxy(req)) {
      res.status(404).json({ error: 'not found' })
      return
    }
    try {
      // On a server that shares its data folder with another, only one of the
      // two carries the follows (follow/lease.js); the other answers with an
      // empty list AND says who does, so `di follows` never reads as "nothing
      // is running" when something is.
      const { followStates, followCarrier } = require('../follow')
      res.json({ follows: followStates(), ...followCarrier() })
    } catch {
      res.json({ follows: [] })
    }
  })

  // Same server, same answer; different servers, different answers. Opaque, so
  // `di follow` can still tell "that is me" (share.mjs instanceOf) without a
  // stranger learning when the server started.
  const instance = crypto.createHash('sha256')
    .update(`${startedAt}:${process.env.PORT || ''}:${process.pid}`)
    .digest('hex').slice(0, 16)

  const health = (req, res) => {
    const memory = process.memoryUsage()
    // Whose server is this? `npm run dev` attaches to a server already on its port
    // only if it is this checkout's own (scripts/dev-stack-lib.mjs, classifyAttach),
    // never the installed di's or another tree's. Paths are nobody else's business,
    // so only a direct loopback caller (no proxy marks) is told.
    const direct = isLoopbackDirect(req)
    // Liveness without the database is not health: a server whose SQLite file is
    // locked, unreadable or closed answers 503, so a supervisor restarts it.
    let dbOk = true
    let dbError = null
    try { checkDb() } catch (error) { dbOk = false; dbError = error?.message || String(error) }
    if (!dbOk) res.status(503)
    if (!seesServerDetail(req)) {
      // The bare answer: up or not, and the commit served — every `di` install
      // reads release.gitCommit from the hub to know which build to fetch
      // (scripts/di/channels.mjs), and the commit is public in the repo anyway.
      res.json({
        ok: dbOk,
        database: dbOk ? 'ok' : 'unavailable',
        instance,
        timestamp: Date.now(),
        // deployEnv tells the failover board which machine serves (standby-failover.sh);
        // generatedAt/packedAt give the Monitor its build age (monitorHub checkTier). None is private.
        release: Object.fromEntries(['gitCommit', 'deployEnv', 'generatedAt', 'packedAt']
          .filter((k) => releaseInfo?.[k] != null).map((k) => [k, releaseInfo[k]]))
      })
      return
    }
    res.json({
      ...(direct ? { serverRoot: config.root, dataRoot: config.dataDir } : {}),
      ok: dbOk,
      database: dbOk ? 'ok' : 'unavailable',
      ...(dbOk || !direct ? {} : { databaseError: dbError }),
      nodeVersion: process.version,
      uptimeSeconds: process.uptime(),
      startedAt,
      timestamp: Date.now(),
      mode: process.env.NODE_ENV || 'production',
      port: process.env.PORT || 'unknown',
      memory: {
        rss: memory.rss,
        heapTotal: memory.heapTotal,
        heapUsed: memory.heapUsed
      },
      host: {
        platform: process.platform,
        release: os.release(),
        cpus: os.cpus().length
      },
      instance,
      release: {
        ...releaseInfo
      }
    })
  }
  router.get('/api/health', health)

  // The monitor page itself: admins get it, everyone else the bare health
  // answer (uptime checks that knock on /serverXR/ still see "ok").
  router.get('/', (req, res, next) => {
    if (!seesServerDetail(req)) return health(req, res)
    res.set('Cache-Control', 'no-store')
    res.sendFile(monitorPage, (error) => { if (error) next() })
  })

  // This route has no requiredSpaceId, so the global requireReadRole/
  // requireWriteRole middleware never applies to it — gate the sensitive
  // detail (raw request URLs, error text) here instead. Deploy/monitoring
  // tooling still gets a 200 + valid JSON shape without it.
  router.get('/api/events', (req, res) => {
    if (!config.requireAuth) {
      return res.json({ events: recentEvents })
    }
    const state = req.authState
    const isAdmin = Boolean(state?.authenticated) && hasRequiredAuthRole(state.role, 'admin')
    if (!isAdmin) {
      return res.json({ events: [] })
    }
    res.json({ events: recentEvents })
  })
}

module.exports = {
  registerStatusRoutes,
  seesServerDetail
}
