const http = require('http')
const https = require('https')
const { requireLocalRuntime } = require('../localRuntimeGuard')

// Read-only visual DMX + Desk mirror proxy for the local lighting desk (N10194).
//
// Hard safety invariants:
//   1. GET only — never sends GO, load, hold, master, blackout, or any write.
//   2. Whitelist ONLY tiny read-only endpoints (~26 KB combined).
//      NEVER calls /light/api/state (255 MB OOM trap) or /light/api/looks (74 MB).
//   3. Loopback-only target host (127.0.0.1 / [::1] / localhost / *.localhost).
//   4. Local-runtime inbound guard (requireLocalRuntime) matching /light and /show.
//   5. Change-aware revisions + fast in-memory caches so idle polls never churn UI.

const ALLOWED_ENDPOINTS = Object.freeze([
  'dmx',
  'clock',
  'summary',
  'onair',
  'show',
  'layers',
  'cues',
  'midi',
  'midi/padorder'
])
const ALLOWED_SET = new Set(ALLOWED_ENDPOINTS)
const ALLOWED_HOSTS = new Set(['127.0.0.1', '::1', '[::1]', 'localhost', 'diiii.localhost'])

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
    let settled = false
    let resRef = null

    const done = (err, val) => {
      if (settled) return
      settled = true
      clearTimeout(deadline)
      if (err) reject(err)
      else resolve(val)
    }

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
        resRef = res
        if (res.statusCode !== 200) {
          res.destroy()
          req.destroy()
          done(new Error(`HTTP ${res.statusCode} from ${parsed.pathname}`))
          return
        }
        const chunks = []
        let total = 0
        const MAX_BYTES = 128 * 1024
        res.on('data', (chunk) => {
          if (settled) return
          total += chunk.length
          if (total > MAX_BYTES) {
            res.destroy()
            req.destroy()
            done(new Error(`Payload cap exceeded on ${parsed.pathname}`))
            return
          }
          chunks.push(chunk)
        })
        res.on('error', (err) => {
          req.destroy()
          done(err)
        })
        res.on('close', () => {
          if (!settled && !res.complete) {
            done(new Error(`Aborted reading ${parsed.pathname}`))
          }
        })
        res.on('end', () => {
          if (settled) return
          try {
            done(null, JSON.parse(Buffer.concat(chunks).toString('utf8')))
          } catch (err) {
            done(err)
          }
        })
      }
    )

    const deadline = setTimeout(() => {
      if (resRef) resRef.destroy()
      req.destroy()
      done(new Error(`Deadline exceeded reading ${parsed.pathname}`))
    }, timeoutMs + 500)

    req.on('timeout', () => {
      if (resRef) resRef.destroy()
      req.destroy()
      done(new Error(`Timeout reading ${parsed.pathname}`))
    })
    req.on('error', (err) => done(err))
    req.end()
  })
}

// Match desk `onAirOf` precedence: highest priority active layer (tie -> later).
function pickTopLayer(layers) {
  if (!Array.isArray(layers) || !layers.length) return null
  let best = null
  for (const l of layers) {
    if (!l || l.on === false) continue
    if (Number.isFinite(l.level) && l.level <= 0) continue
    if (!l.lookId) continue
    const prio = Number.isFinite(l.priority) ? Number(l.priority) : 0
    const bestPrio = best && Number.isFinite(best.priority) ? Number(best.priority) : -Infinity
    if (!best || prio >= bestPrio) best = l
  }
  return best
}

function normalizeDmxFrame({ dmx, clock }, fetchedAt, rev) {
  const rawUniverses = dmx?.dmx && typeof dmx.dmx === 'object' ? dmx.dmx : {}
  const universes = {}
  for (const [u, arr] of Object.entries(rawUniverses)) {
    if (Array.isArray(arr)) universes[String(u)] = arr
  }
  const activeLayer = pickTopLayer(dmx?.looks) || (Array.isArray(dmx?.looks) && dmx.looks[0] ? dmx.looks[0] : {})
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
    epoch: Number.isFinite(clock?.epoch) ? Number(clock.epoch) : 0,
    beatsPerBar: Number.isFinite(clock?.beatsPerBar) ? Number(clock.beatsPerBar) : 4,
    master: Math.max(0, Math.min(255, rawMaster)),
    blackout,
    lookId: String(activeLayer.lookId || ''),
    cueIndex: Number.isFinite(dmx?.cues?.index) && dmx.cues.index >= 0 ? dmx.cues.index + 1 : 0,
    cueName: String(dmx?.cues?.name || ''),
    universes
  }
}

function normalizeDeskSnapshot({ summary, onair, show, layers, cues, midi, padOrder }, fetchedAt, rev) {
  const rawLayers = Array.isArray(layers?.layers) ? layers.layers : []
  const normLayers = rawLayers.map((l) => ({
    id: String(l?.id || ''),
    name: String(l?.name || l?.id || ''),
    lookId: String(l?.lookId || ''),
    fromLookId: String(l?.fromLookId || ''),
    level: Number.isFinite(l?.level) ? Math.max(0, Math.min(1, Number(l.level))) : 0,
    on: Boolean(l?.on),
    merge: String(l?.merge || 'ltp'),
    priority: Number.isFinite(l?.priority) ? Number(l.priority) : 0,
    mask: String(l?.mask || 'all'),
    rate: Number.isFinite(l?.rate) ? Number(l.rate) : 1,
    fadeMs: Number.isFinite(l?.fadeMs) ? Number(l.fadeMs) : 0,
    firedBy: String(l?.firedBy || '')
  }))

  const rawCues = cues?.cues && typeof cues.cues === 'object' ? cues.cues : {}
  const rawCueList = Array.isArray(rawCues.list) ? rawCues.list : []
  const normCueList = rawCueList.map((c, idx) => ({
    index: idx + 1,
    id: String(c?.id || ''),
    name: String(c?.name || `Cue ${idx + 1}`),
    lookId: String(c?.lookId || ''),
    hold: Number.isFinite(c?.hold) ? Number(c.hold) : 0,
    fade: Number.isFinite(c?.fade) ? Number(c.fade) : 0
  }))

  const rawMaps = Array.isArray(midi?.midi?.maps) ? midi.midi.maps : []
  const counts = {}
  const normMaps = rawMaps.map((m) => {
    const key = String(m?.key || '')
    const prefix = key.split(':')[0] || 'other'
    counts[prefix] = (counts[prefix] || 0) + 1
    return {
      key,
      type: String(m?.type || ''),
      ch: Number.isFinite(m?.ch) ? Number(m.ch) : 0,
      num: Number.isFinite(m?.num) ? Number(m.num) : 0
    }
  })

  const rawPads = Array.isArray(padOrder?.pads) ? padOrder.pads : []
  const normPads = rawPads.map((p) => ({
    slot: Number.isFinite(p?.slot) ? Number(p.slot) : 0,
    page: Number.isFinite(p?.page) ? Number(p.page) : 0,
    pad: Number.isFinite(p?.pad) ? Number(p.pad) : 0,
    row: Number.isFinite(p?.row) ? Number(p.row) : 0,
    column: Number.isFinite(p?.column) ? Number(p.column) : 0,
    id: p?.id ? String(p.id) : '',
    name: p?.name ? String(p.name) : '',
    brightness: Number.isFinite(p?.brightness) ? Number(p.brightness) : 0
  }))

  const topLayer = pickTopLayer(normLayers)
  const onAirLookId = String(onair?.lookId || topLayer?.lookId || '')
  const rawOut = summary?.output && typeof summary.output === 'object' ? summary.output : {}
  return {
    ok: true,
    readOnly: true,
    rev,
    fetchedAt,
    show: {
      space: String(show?.space || ''),
      label: String(show?.label || show?.space || ''),
      live: Boolean(show?.live)
    },
    summary: {
      master: Number.isFinite(summary?.master) ? Math.max(0, Math.min(255, Number(summary.master))) : 0,
      blackout: Boolean(summary?.blackout ?? onair?.blackout),
      fading: Boolean(summary?.fading),
      fixtures: Number.isFinite(summary?.fixtures) ? Number(summary.fixtures) : 0,
      looks: Number.isFinite(summary?.looks) ? Number(summary.looks) : 0,
      fx: summary?.fx || { mode: 'none', bpm: 120, depth: 0, enabled: false },
      chase: summary?.chase || { enabled: false, index: 0, count: 0 },
      universes: Array.isArray(summary?.universes) ? summary.universes : [],
      output: {
        driver: String(rawOut.driver || ''),
        enabled: Boolean(rawOut.enabled),
        connected: Boolean(rawOut.connected),
        packetsSent: Number.isFinite(rawOut.packetsSent) ? Number(rawOut.packetsSent) : 0
      }
    },
    onair: {
      lookId: onAirLookId,
      layerId: String(onair?.layerId || topLayer?.id || ''),
      blackout: Boolean(onair?.blackout),
      rev: Number.isFinite(onair?.rev) ? Number(onair.rev) : 0
    },
    layers: normLayers,
    cues: {
      project: String(rawCues.project || ''),
      index: Number.isFinite(rawCues.index) && rawCues.index >= 0 ? Number(rawCues.index) + 1 : 0,
      n: Number.isFinite(rawCues.n) ? Number(rawCues.n) : normCueList.length,
      name: String(rawCues.name || ''),
      running: Boolean(rawCues.running),
      loop: Boolean(rawCues.loop),
      autoplay: Boolean(rawCues.autoplay),
      progress: Number.isFinite(rawCues.progress) ? Number(rawCues.progress) : 0,
      fading: Boolean(rawCues.fading),
      list: normCueList
    },
    midi: {
      mapCount: normMaps.length,
      counts,
      maps: normMaps
    },
    pads: normPads
  }
}

function stableDigest(obj) {
  return JSON.stringify(obj, (key, val) => (key === 'fetchedAt' || key === 'rev' ? undefined : val))
}

function registerLightMirrorRoutes(app, {
  targetBase = process.env.LIGHT_MIRROR_BASE || 'http://diiii.localhost',
  fetcher = fetchJson,
  guard = requireLocalRuntime,
  dmxTtlMs = 80,
  clockTtlMs = 500,
  deskTtlMs = 400,
  midiTtlMs = 2000,
  nowFn = () => Date.now()
} = {}) {
  if (!isAllowedTargetBase(targetBase)) {
    throw new Error(`lightMirrorRoutes: disallowed targetBase "${targetBase}" (loopback/*.localhost only)`)
  }
  const cleanBase = targetBase.replace(/\/+$/, '')

  const caches = new Map()
  const inflights = new Map()
  let dmxRev = 0
  let lastDmxDigest = ''
  let deskRev = 0
  let lastDeskDigest = ''

  const readEndpoint = async (endpoint, ttlMs) => {
    if (!ALLOWED_SET.has(endpoint)) {
      throw new Error(`lightMirrorRoutes: endpoint "${endpoint}" is not whitelisted`)
    }
    const now = nowFn()
    const cached = caches.get(endpoint)
    if (cached && now - cached.at < ttlMs) return cached.data
    if (inflights.has(endpoint)) return inflights.get(endpoint)
    const p = fetcher(`${cleanBase}/light/api/${endpoint}`)
      .then((data) => {
        caches.set(endpoint, { at: nowFn(), data })
        return data
      })
      .finally(() => inflights.delete(endpoint))
    inflights.set(endpoint, p)
    return p
  }

  const readSoft = async (endpoint, ttlMs) => {
    try {
      return { ok: true, data: await readEndpoint(endpoint, ttlMs) }
    } catch (err) {
      const stale = caches.get(endpoint)
      if (stale) return { ok: true, stale: true, data: stale.data }
      return { ok: false, error: err }
    }
  }

  const middleware = typeof guard === 'function' ? [guard] : []

  app.get('/api/light-mirror/dmx', ...middleware, async (req, res) => {
    res.set('Cache-Control', 'no-store')
    try {
      const [dmxRes, clockRes] = await Promise.all([
        readSoft('dmx', dmxTtlMs),
        readSoft('clock', clockTtlMs)
      ])
      if (!dmxRes.ok) {
        throw dmxRes.error || new Error('DMX endpoint unreachable')
      }
      const normalized = normalizeDmxFrame(
        { dmx: dmxRes.data, clock: clockRes.ok ? clockRes.data : null },
        nowFn(),
        dmxRev
      )
      const digest = stableDigest(normalized)
      if (digest !== lastDmxDigest) {
        lastDmxDigest = digest
        dmxRev += 1
        normalized.rev = dmxRev
      }
      res.json(normalized)
    } catch (err) {
      res.status(200).json({
        ok: false,
        readOnly: true,
        rev: dmxRev,
        fetchedAt: nowFn(),
        error: err?.message || 'Light desk unreachable',
        universes: {}
      })
    }
  })

  app.get('/api/light-mirror/desk', ...middleware, async (req, res) => {
    res.set('Cache-Control', 'no-store')
    try {
      const [summaryR, onairR, showR, layersR, cuesR, midiR, padOrderR] = await Promise.all([
        readSoft('summary', deskTtlMs),
        readSoft('onair', deskTtlMs),
        readSoft('show', midiTtlMs),
        readSoft('layers', deskTtlMs),
        readSoft('cues', Math.max(deskTtlMs, 800)),
        readSoft('midi', midiTtlMs),
        readSoft('midi/padorder', midiTtlMs)
      ])
      // Require at least one core live desk endpoint to succeed.
      if (!summaryR.ok && !onairR.ok && !layersR.ok && !cuesR.ok) {
        throw summaryR.error || onairR.error || new Error('Light desk unreachable')
      }
      const normalized = normalizeDeskSnapshot(
        {
          summary: summaryR.ok ? summaryR.data : null,
          onair: onairR.ok ? onairR.data : null,
          show: showR.ok ? showR.data : null,
          layers: layersR.ok ? layersR.data : null,
          cues: cuesR.ok ? cuesR.data : null,
          midi: midiR.ok ? midiR.data : null,
          padOrder: padOrderR.ok ? padOrderR.data : null
        },
        nowFn(),
        deskRev
      )
      const digest = stableDigest(normalized)
      if (digest !== lastDeskDigest) {
        lastDeskDigest = digest
        deskRev += 1
        normalized.rev = deskRev
      }
      res.json(normalized)
    } catch (err) {
      res.status(200).json({
        ok: false,
        readOnly: true,
        rev: deskRev,
        fetchedAt: nowFn(),
        error: err?.message || 'Light desk unreachable'
      })
    }
  })
}

module.exports = {
  registerLightMirrorRoutes,
  normalizeDmxFrame,
  normalizeDeskSnapshot,
  isAllowedTargetBase,
  ALLOWED_ENDPOINTS
}
