const http = require('http')
const https = require('https')

// Read-only visual DMX + Desk mirror proxy for the local lighting desk (N10194).
//
// Hard safety invariants:
//   1. GET only — never sends GO, load, hold, master, blackout, or any write.
//   2. Whitelist ONLY tiny read-only endpoints (~26 KB combined).
//      NEVER calls /light/api/state (255 MB OOM trap) or /light/api/looks (74 MB).
//   3. Loopback-only target host (127.0.0.1 / localhost / *.localhost).
//   4. Fast in-memory caches (80 ms DMX, 400–2000 ms desk/MIDI/cues) so multiple
//      tabs or nodes animate smoothly without stressing the live desk.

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

function normalizeDeskSnapshot({ summary, onair, show, layers, cues, midi, padOrder }, fetchedAt, rev) {
  const rawLayers = Array.isArray(layers?.layers) ? layers.layers : []
  const normLayers = rawLayers.map((l) => ({
    id: String(l?.id || ''),
    name: String(l?.name || l?.id || ''),
    lookId: String(l?.lookId || ''),
    level: Number.isFinite(l?.level) ? Math.max(0, Math.min(1, Number(l.level))) : 0,
    on: Boolean(l?.on),
    merge: String(l?.merge || 'ltp'),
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
    id: String(p?.id || ''),
    name: String(p?.name || p?.id || ''),
    brightness: Number.isFinite(p?.brightness) ? Number(p.brightness) : 0
  }))

  const onAirLookId = String(onair?.lookId || normLayers[0]?.lookId || '')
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
      fixtures: Number.isFinite(summary?.fixtures) ? Number(summary.fixtures) : 0,
      looks: Number.isFinite(summary?.looks) ? Number(summary.looks) : 0,
      fx: summary?.fx || { mode: 'none', bpm: 120, depth: 0, enabled: false },
      chase: summary?.chase || { enabled: false, index: 0, count: 0 },
      universes: Array.isArray(summary?.universes) ? summary.universes : []
    },
    onair: {
      lookId: onAirLookId,
      layerId: String(onair?.layerId || normLayers[0]?.id || ''),
      blackout: Boolean(onair?.blackout),
      rev: Number.isFinite(onair?.rev) ? Number(onair.rev) : 0
    },
    layers: normLayers,
    cues: {
      project: String(rawCues.project || ''),
      index: Number.isFinite(rawCues.index) ? Number(rawCues.index) + 1 : 0,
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

function registerLightMirrorRoutes(app, {
  targetBase = process.env.LIGHT_MIRROR_BASE || 'http://diiii.localhost',
  fetcher = fetchJson,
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
  let rev = 0
  let deskRev = 0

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
        if (endpoint === 'dmx') rev += 1
        if (endpoint === 'onair' || endpoint === 'cues' || endpoint === 'layers') deskRev += 1
        return data
      })
      .finally(() => inflights.delete(endpoint))
    inflights.set(endpoint, p)
    return p
  }

  app.get('/api/light-mirror/dmx', async (req, res) => {
    res.set('Cache-Control', 'no-store')
    try {
      const [dmx, clock] = await Promise.all([
        readEndpoint('dmx', dmxTtlMs),
        readEndpoint('clock', clockTtlMs)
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

  app.get('/api/light-mirror/desk', async (req, res) => {
    res.set('Cache-Control', 'no-store')
    try {
      const [summary, onair, show, layers, cues, midi, padOrder] = await Promise.all([
        readEndpoint('summary', deskTtlMs),
        readEndpoint('onair', deskTtlMs),
        readEndpoint('show', midiTtlMs),
        readEndpoint('layers', deskTtlMs),
        readEndpoint('cues', Math.max(deskTtlMs, 800)),
        readEndpoint('midi', midiTtlMs),
        readEndpoint('midi/padorder', midiTtlMs)
      ])
      res.json(normalizeDeskSnapshot({ summary, onair, show, layers, cues, midi, padOrder }, nowFn(), deskRev))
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
