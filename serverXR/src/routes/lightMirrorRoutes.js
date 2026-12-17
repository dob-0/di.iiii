const http = require('http')
const https = require('https')

// Read-only visual DMX mirror proxy for the local lighting desk (N10194).
//
// Hard safety invariants:
//   1. GET only — never sends GO, load, hold, master, blackout, or any write.
//   2. Whitelist ONLY /light/api/dmx (~5.4 KB) and /light/api/clock (129 B).
//      NEVER calls /light/api/state (255 MB OOM trap) or /light/api/looks (74 MB).
//   3. Loopback-only target host (127.0.0.1 / localhost / *.localhost).
//   4. Fast in-memory cache (80 ms DMX, 500 ms clock) so multiple tabs or nodes
//      smoothly animate the 3D rig (~12 fps) without stressing the live desk.

const ALLOWED_ENDPOINTS = Object.freeze(['dmx', 'clock'])
const ALLOWED_HOSTS = new Set(['127.0.0.1', 'localhost', 'diiii.localhost'])

function isAllowedTargetBase(rawBase) {
  try {
    const parsed = new URL(rawBase)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    const host = parsed.hostname.toLowerCase()
    return ALLOWED_HOSTS.has(host) || host.endsWith('.localhost')
  } catch {
    return false
  }
}

function fetchJson(urlStr, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr)
    const mod = parsed.protocol === 'https:' ? https : http
    const req = mod.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
        path: parsed.pathname + parsed.search,
        method: 'GET',
        timeout: timeoutMs,
        headers: { Accept: 'application/json' }
      },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume()
          reject(new Error(`HTTP ${res.statusCode} from ${parsed.pathname}`))
          return
        }
        const chunks = []
        let total = 0
        const MAX_BYTES = 128 * 1024
        res.on('data', (chunk) => {
          total += chunk.length
          if (total > MAX_BYTES) {
            req.destroy(new Error(`Payload cap exceeded on ${parsed.pathname}`))
            return
          }
          chunks.push(chunk)
        })
        res.on('end', () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
          } catch (err) {
            reject(err)
          }
        })
      }
    )
    req.on('timeout', () => req.destroy(new Error(`Timeout reading ${parsed.pathname}`)))
    req.on('error', reject)
    req.end()
  })
}

function normalizeDmxFrame({ dmx, clock }, fetchedAt, rev) {
  const rawUniverses = dmx?.dmx && typeof dmx.dmx === 'object' ? dmx.dmx : {}
  const universes = {}
  for (const [u, arr] of Object.entries(rawUniverses)) {
    if (Array.isArray(arr)) universes[String(u)] = arr
  }
  const activeLayer = Array.isArray(dmx?.looks) && dmx.looks[0] ? dmx.looks[0] : {}
  const rawMaster = Number.isFinite(dmx?.master)
    ? dmx.master
    : (Number.isFinite(clock?.master) ? clock.master : 0)
  const blackout = Boolean(dmx?.blackout ?? clock?.blackout)
  return {
    ok: true,
    readOnly: true,
    rev,
    fetchedAt,
    show: String(clock?.show || dmx?.cues?.project || ''),
    bpm: Number(clock?.bpm) || 120,
    master: Math.max(0, Math.min(255, rawMaster)),
    blackout,
    lookId: String(activeLayer.lookId || ''),
    cueIndex: Number.isFinite(dmx?.cues?.index) ? dmx.cues.index + 1 : 0,
    cueName: String(dmx?.cues?.name || ''),
    universes
  }
}

function registerLightMirrorRoutes(app, {
  targetBase = process.env.LIGHT_MIRROR_BASE || 'http://diiii.localhost',
  fetcher = fetchJson,
  dmxTtlMs = 80,
  clockTtlMs = 500,
  nowFn = () => Date.now()
} = {}) {
  if (!isAllowedTargetBase(targetBase)) {
    throw new Error(`lightMirrorRoutes: disallowed targetBase "${targetBase}" (loopback/*.localhost only)`)
  }
  const cleanBase = targetBase.replace(/\/+$/, '')

  let dmxCache = { at: 0, data: null }
  let clockCache = { at: 0, data: null }
  let dmxInflight = null
  let clockInflight = null
  let rev = 0

  const readEndpoint = async (endpoint, cacheRef, ttlMs, getInflight, setInflight) => {
    const now = nowFn()
    if (cacheRef.data && now - cacheRef.at < ttlMs) return cacheRef.data
    if (getInflight()) return getInflight()
    const p = fetcher(`${cleanBase}/light/api/${endpoint}`)
      .then((data) => {
        cacheRef.data = data
        cacheRef.at = nowFn()
        if (endpoint === 'dmx') rev += 1
        return data
      })
      .finally(() => setInflight(null))
    setInflight(p)
    return p
  }

  app.get('/api/light-mirror/dmx', async (req, res) => {
    res.set('Cache-Control', 'no-store')
    try {
      const [dmx, clock] = await Promise.all([
        readEndpoint('dmx', dmxCache, dmxTtlMs, () => dmxInflight, (v) => { dmxInflight = v }),
        readEndpoint('clock', clockCache, clockTtlMs, () => clockInflight, (v) => { clockInflight = v })
      ])
      res.json(normalizeDmxFrame({ dmx, clock }, nowFn(), rev))
    } catch (err) {
      res.status(200).json({
        ok: false,
        readOnly: true,
        rev,
        fetchedAt: nowFn(),
        error: err?.message || 'Light desk unreachable',
        universes: {}
      })
    }
  })
}

module.exports = {
  registerLightMirrorRoutes,
  normalizeDmxFrame,
  isAllowedTargetBase,
  ALLOWED_ENDPOINTS
}
