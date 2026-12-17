const http = require('http')
const https = require('https')

// Read-only visual mirror proxy for the local lighting desk (N10194).
//
// Hard safety invariants:
//   1. GET only — never sends GO, load, hold, master, blackout, or any write.
//   2. Strict endpoint whitelist — ONLY the tiny telemetry/structure routes
//      (< 20 KB combined). NEVER calls /light/api/state (255 MB OOM trap) or
//      /light/api/looks (74 MB).
//   3. Loopback-only target host (127.0.0.1 / localhost / *.localhost).
//   4. Two-tier in-memory cache (fast telemetry 700 ms, show/cues/midi 8000 ms)
//      so multiple cards or tabs never hammer the live show desk.

const FAST_ENDPOINTS = Object.freeze([
  'clock',
  'layers',
  'onair',
  'summary'
])

const SLOW_ENDPOINTS = Object.freeze([
  'show',
  'cues',
  'midi',
  'midi/padorder'
])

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

function fetchJson(urlStr, timeoutMs = 2500) {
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
        // Hard cap 256 KB per tiny endpoint so an unexpected huge payload can never OOM.
        const MAX_BYTES = 256 * 1024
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

function inferCueBlock(index, name = '', lookId = '') {
  const lower = `${name} ${lookId}`.toLowerCase()
  if (lower.includes('blackout') || lower.includes('safe') || lower.includes('dawn') || lower.includes('bow') || lower.includes('sunrise') || lower.includes('last light')) {
    return 'closing'
  }
  if (lower.includes('db ') || lower.includes('db-') || lower.includes('iron bell') || lower.includes('subcore') || lower.includes('hallucination')) {
    return 'kamavosian'
  }
  if (lower.includes('bcco') || lower.includes('acid') || lower.includes('lime')) {
    return 'fenimore'
  }
  if (index <= 7) return 'doors'
  if (index <= 12) return 'form'
  if (index <= 19) return 'total'
  if (index <= 28) return 'fenimore'
  if (index <= 32) return 'kamavosian'
  return 'closing'
}

function extractGroupBuses(midiMaps = []) {
  const byGroup = new Map()
  const ensure = (id) => {
    if (!byGroup.has(id)) {
      byGroup.set(id, {
        id,
        label: id.charAt(0).toUpperCase() + id.slice(1),
        dim: null,
        on: null,
        hit: null
      })
    }
    return byGroup.get(id)
  }
  for (const m of midiMaps) {
    const key = String(m?.key || '')
    const fmt = `${String(m?.type || '').toUpperCase()} ${m?.num ?? '?'} · ch${m?.ch ?? '?'}`
    if (key.startsWith('grp:')) {
      const [, grpId, kind] = key.split(':')
      if (!grpId) continue
      const row = ensure(grpId)
      if (kind === 'dim') row.dim = fmt
      if (kind === 'on') row.on = fmt
    } else if (key.startsWith('hit:')) {
      const [, grpId] = key.split(':')
      if (!grpId) continue
      const row = ensure(grpId)
      row.hit = fmt
    }
  }
  return Array.from(byGroup.values())
}

function buildSnapshot({ show, clock, summary, layers, onair, cues, midi, padorder }, fetchedAt) {
  const padList = Array.isArray(padorder?.pads) ? padorder.pads : []
  const padById = new Map(padList.map((p) => [p.id, p]))
  const layerList = Array.isArray(layers?.layers) ? layers.layers : []
  const activeLayer = layerList[0] || {}
  const lookId = activeLayer.lookId || onair?.lookId || ''
  const fromLookId = activeLayer.fromLookId || ''
  const activePad = padById.get(lookId) || null
  const fromPad = padById.get(fromLookId) || null

  const rawCues = Array.isArray(cues?.cues?.list) ? cues.cues.list : []
  const normalizedCues = rawCues.map((c, idx) => ({
    index: idx + 1,
    id: String(c?.id || `cue-${idx + 1}`),
    name: String(c?.name || `Cue ${idx + 1}`),
    lookId: String(c?.lookId || ''),
    hold: Number(c?.hold) || 0,
    fade: Number(c?.fade) || 0,
    block: inferCueBlock(idx + 1, c?.name, c?.lookId)
  }))

  const activeCue = normalizedCues.find((c) => c.lookId && c.lookId === lookId)
    || normalizedCues[Number(summary?.cues?.index) || 0]
    || null

  // Build full 40-slot (5x8) page 1 matrix so empty pads render clearly too.
  const padsBySlot = new Map(padList.map((p) => [Number(p.slot), p]))
  const pads = Array.from({ length: 40 }, (_, slot) => {
    const found = padsBySlot.get(slot)
    const row = Math.floor(slot / 8)
    const col = slot % 8
    if (!found) {
      return { slot, row, col, id: '', name: '', brightness: 0, empty: true, active: false }
    }
    return {
      slot,
      row: Number.isFinite(found.row) ? found.row : row,
      col: Number.isFinite(found.column) ? found.column : col,
      id: String(found.id || ''),
      name: String(found.name || found.id || ''),
      brightness: Number(found.brightness) || 0,
      empty: false,
      active: Boolean(lookId && found.id === lookId)
    }
  })

  const midiMaps = Array.isArray(midi?.midi?.maps) ? midi.midi.maps : []
  const buses = extractGroupBuses(midiMaps)
  const output = summary?.output || {}

  return {
    ok: true,
    readOnly: true,
    fetchedAt,
    show: {
      space: String(show?.space || clock?.show || ''),
      label: String(show?.label || show?.space || 'Light Desk'),
      live: Boolean(show?.live),
      saved: Boolean(show?.saved)
    },
    clock: {
      up: Boolean(clock?.up),
      bpm: Number(clock?.bpm) || 120,
      beatsPerBar: Number(clock?.beatsPerBar) || 4,
      master: Number.isFinite(summary?.master) ? summary.master : (Number(clock?.master) || 0),
      blackout: Boolean(summary?.blackout ?? clock?.blackout ?? onair?.blackout)
    },
    summary: {
      master: Number.isFinite(summary?.master) ? summary.master : 0,
      blackout: Boolean(summary?.blackout),
      fading: Boolean(summary?.fading),
      fx: summary?.fx || { mode: 'none', bpm: 120, depth: 0, enabled: false },
      fixtures: Number(summary?.fixtures) || 0,
      looks: Number(summary?.looks) || padList.length,
      universes: Array.isArray(summary?.universes) ? summary.universes : [],
      cuesProgress: summary?.cues || null,
      output: {
        driver: String(output.driver || 'artnet'),
        enabled: Boolean(output.enabled),
        connected: Boolean(output.connected),
        packetsSent: Number(output.packetsSent) || 0,
        status: String(output.bus?.status || (output.connected ? 'ok' : 'off')),
        routes: Array.isArray(output.bus?.routes)
          ? output.bus.routes.map((r) => ({
            id: String(r?.id || ''),
            name: String(r?.name || ''),
            driver: String(r?.driver || ''),
            status: String(r?.status || 'off'),
            reason: String(r?.reason || '')
          }))
          : []
      }
    },
    onAir: {
      lookId,
      lookName: activePad?.name || lookId || 'None',
      fromLookId,
      fromLookName: fromPad?.name || fromLookId || '—',
      layerName: String(activeLayer.name || 'Cues'),
      level: Number.isFinite(activeLayer.level) ? activeLayer.level : 1,
      fadeMs: Number(activeLayer.fadeMs) || 0,
      firedBy: String(activeLayer.firedBy || ''),
      padSlot: activePad ? Number(activePad.slot) + 1 : 0,
      padRow: activePad ? Number(activePad.row) + 1 : 0,
      padCol: activePad ? Number(activePad.column) + 1 : 0,
      cueIndex: activeCue ? activeCue.index : 0,
      cueName: activeCue ? activeCue.name : ''
    },
    cues: normalizedCues,
    pads,
    groups: {
      fixtures: Number(summary?.fixtures) || 0,
      universes: Array.isArray(summary?.universes) ? summary.universes : [],
      buses,
      midiMapCount: midiMaps.length
    }
  }
}

function registerLightMirrorRoutes(app, {
  targetBase = process.env.LIGHT_MIRROR_BASE || 'http://diiii.localhost',
  fetcher = fetchJson,
  fastTtlMs = 700,
  slowTtlMs = 8000,
  nowFn = () => Date.now()
} = {}) {
  if (!isAllowedTargetBase(targetBase)) {
    throw new Error(`lightMirrorRoutes: disallowed targetBase "${targetBase}" (loopback/*.localhost only)`)
  }
  const cleanBase = targetBase.replace(/\/+$/, '')

  let fastCache = { at: 0, data: null }
  let slowCache = { at: 0, data: null }
  let fastInflight = null
  let slowInflight = null

  const readTier = async (endpoints, cacheRef, ttlMs, inflightGetter, inflightSetter) => {
    const now = nowFn()
    if (cacheRef.data && now - cacheRef.at < ttlMs) return cacheRef.data
    if (inflightGetter()) return inflightGetter()
    const p = (async () => {
      const entries = await Promise.all(
        endpoints.map(async (ep) => {
          const data = await fetcher(`${cleanBase}/light/api/${ep}`)
          return [ep, data]
        })
      )
      const data = Object.fromEntries(entries)
      cacheRef.data = data
      cacheRef.at = nowFn()
      return data
    })().finally(() => {
      inflightSetter(null)
    })
    inflightSetter(p)
    return p
  }

  app.get('/api/light-mirror/snapshot', async (req, res) => {
    res.set('Cache-Control', 'no-store')
    try {
      const [fast, slow] = await Promise.all([
        readTier(FAST_ENDPOINTS, fastCache, fastTtlMs, () => fastInflight, (v) => { fastInflight = v }),
        readTier(SLOW_ENDPOINTS, slowCache, slowTtlMs, () => slowInflight, (v) => { slowInflight = v })
      ])
      const snapshot = buildSnapshot(
        {
          clock: fast.clock,
          layers: fast.layers,
          onair: fast.onair,
          summary: fast.summary,
          show: slow.show,
          cues: slow.cues,
          midi: slow.midi,
          padorder: slow['midi/padorder']
        },
        nowFn()
      )
      res.json(snapshot)
    } catch (err) {
      res.status(200).json({
        ok: false,
        readOnly: true,
        fetchedAt: nowFn(),
        error: err?.message || 'Light desk unreachable'
      })
    }
  })
}

module.exports = {
  registerLightMirrorRoutes,
  buildSnapshot,
  isAllowedTargetBase,
  FAST_ENDPOINTS,
  SLOW_ENDPOINTS
}
