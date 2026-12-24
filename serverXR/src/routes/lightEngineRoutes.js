const dgram = require('dgram')
const fs = require('fs')
const path = require('path')
const { WebSocketServer } = require('ws')
const { buildDmx } = require('../lighting/artnet.js')
const { buildPacket, cidFor, multicastAddress, wireUniverse, PORT: SACN_PORT } = require('../lighting/sacn.js')
const { hasLocalRuntime, isLanAllowed, isLoopbackRequest, ownPageRefusal, requireLocalRuntime, requireOwnPage } = require('../localRuntimeGuard')

// The light chain's server half: it hands the graph a rig and its looks from one folder (a COPY of a show,
// made by a script; this file never writes there), and it is the network end of the DMX nodes.
//
// DMX Universe Out sends Art-Net or sACN, one packet per universe per frame. Every frame goes to the test line
// below, a socket on this machine's loopback; DMX Universe In is what arrived there, packet by packet. Real
// lamps are reached only when BOTH are true: the node names a box, and this computer was switched to "may send
// to real lights". That switch is off at every start and lives here, never in a project, so opening somebody's
// project cannot put light on a rig a desk is already driving (DI_DMX_OUT=1 for an installation that must).
// It is switched on for ONE project: another project opened later has to ask again.
//
// Lamps keep the last level they heard. So when a page stops sending a universe for any reason (its DMX Out
// turned off, unwired or deleted, the page closed, real lights switched off) this file sends half a second of
// dark, unless that DMX Out says "Last light stays". A head keeps its place: only light channels go to 0.

const TEST_PORT = 16454 // not 6454: that is the desk's own Art-Net input
const SAFE_ID = /^[\w.-]{1,80}$/
const IN_EVERY_MS = 25
const HOLD_MS = 1000
const ARTNET_PORT = 6454
const DARK_MS = 500
const ALWAYS = process.env.DI_DMX_OUT === '1'
const network = { allowed: ALWAYS, project: '', at: 0 }
const mayLight = (project) => network.allowed && (ALWAYS || network.project === project)

// Only addresses a lighting network uses: private ranges, Art-Net's own 2.x, link-local, and their broadcasts.
const isLightAddress = (ip) => {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(ip || ''))
  if (!m || m.slice(1).some((n) => Number(n) > 255)) return false
  const [a, b] = m.slice(1).map(Number)
  return a === 2 || a === 10 || a === 127 || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 169 && b === 254)
}

// What a page asks for, checked: [{ universes: Set, by, to, every }] or the reason it cannot go out.
const readRoutes = (text) => {
  const routes = []
  let note = ''
  let raw = null
  let said = null
  try { said = JSON.parse(text) } catch { return { routes, note: 'the settings could not be read' } }
  raw = said?.routes
  const project = String(said?.project || '').slice(0, 200)
  // every universe the page sends now: does it stay lit when it ends, and which channels are not light (hex bits)
  const lines = new Map()
  for (const l of Array.isArray(said?.lines) ? said.lines.slice(0, 512) : []) {
    const keep = Buffer.alloc(64)
    if (/^[0-9a-f]{128}$/.test(l?.keep || '')) Buffer.from(l.keep, 'hex').copy(keep)
    lines.set(Number(l?.u) & 0x7fff, { hold: l?.hold === true, keep })
  }
  for (const r of Array.isArray(raw) ? raw.slice(0, 64) : []) {
    const by = r?.by === 'sacn' ? 'sacn' : r?.by === 'artnet' ? 'artnet' : null
    if (!by) continue
    const to = String(r.to || '').trim()
    if (!to && by === 'artnet') { note = 'type the address of your Art-Net box'; continue }
    if (to && !isLightAddress(to)) { note = `${to.slice(0, 40)} is not an address of a light network`; continue }
    const rate = Math.max(1, Math.min(44, Number(r.rate) || 40))
    routes.push({ universes: new Set((Array.isArray(r.universes) ? r.universes : []).slice(0, 512).map(Number)), by, to, every: 1000 / rate, last: new Map() })
  }
  return { routes, note, project, lines }
}

const darkOf = (data, keep) => Buffer.from(data.map((v, i) => (keep && keep[i >> 3] & (1 << (i & 7)) ? v : 0)))

function registerLightEngineRoutes(app, { dir }) {
  const file = (name) => path.join(dir, name)
  const send = (type, name) => (req, res) => fs.readFile(file(name), (err, buf) => {
    if (err) return res.status(404).json({ error: 'No show copy here yet' })
    res.set('Cache-Control', 'no-cache').type(type).send(buf)
  })
  app.get('/api/light-engine/rig', requireLocalRuntime, send('json', 'rig.json'))
  app.get('/api/light-engine/photo', requireLocalRuntime, send('jpeg', 'photo.jpg'))
  app.get('/api/light-engine/look/:id', requireLocalRuntime, (req, res) => {
    if (!SAFE_ID.test(req.params.id)) return res.status(400).json({ error: 'bad look id' })
    return send('json', path.join('looks', `${req.params.id}.json`))(req, res)
  })
  app.get('/api/light-engine/network', requireLocalRuntime, (req, res) => res.json({ allowed: network.allowed, project: network.project }))
  // The switch itself: only this machine's own page, the rule the lasers are armed by.
  app.post('/api/light-engine/network', requireOwnPage, require('express').json({ limit: '1kb' }), (req, res) => {
    network.allowed = req.body?.on === true
    network.project = network.allowed ? String(req.body?.project || '').slice(0, 200) : ''
    network.at = Date.now()
    res.json({ allowed: network.allowed })
  })
}

// One line for every page: frames in from the graph, Art-Net out, and what the receiver heard back to them all.
// A page's message is binary: per universe, 2 bytes port address (big endian) + 512 levels.
function openLightLine({ port = TEST_PORT, artnetPort = ARTNET_PORT, sacnPort = SACN_PORT } = {}) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 })
  const out = dgram.createSocket('udp4')
  const ear = dgram.createSocket('udp4')
  const heard = new Map()
  const seq = new Map()
  const owner = new Map()
  let ready = false
  let error = ''
  let retry = null
  const listen = () => ear.bind(port, '127.0.0.1', () => { ready = true; error = '' })
  const fail = (err) => {
    error = err.message
    // the server before this one still holds the port for a moment after a restart
    if (err.code === 'EADDRINUSE' && !ready) { clearTimeout(retry); retry = setTimeout(listen, 1000); retry.unref?.() }
  }
  out.on('error', fail)
  out.bind(0, () => { try { out.setBroadcast(true) } catch { /* unicast still works */ } })
  const cid = cidFor('graph')
  let sendError = ''
  const sent = (err) => { sendError = err ? err.message : '' }
  const say = (ws) => {
    const allowed = mayLight(ws.project)
    const text = JSON.stringify({ allowed, note: ws.note || sendError || (ready ? '' : error && 'another di on this computer has the light line'), sending: allowed && Boolean(ws.routes?.length) })
    if (text !== ws.said && ws.readyState === 1) { ws.said = text; ws.send(text) }
  }
  const toLamps = (routes, universe, n, data, now) => {
    for (const r of routes || []) {
      if (!r.universes.has(universe) || now - (r.last.get(universe) || 0) < r.every - 3) continue
      r.last.set(universe, now)
      if (r.by === 'artnet') out.send(buildDmx(universe, n, data), artnetPort, r.to, sent)
      else out.send(buildPacket({ cid, sourceName: 'di.iiii graph', universe: wireUniverse(universe), priority: 100, sequence: n, data }), sacnPort, r.to || multicastAddress(wireUniverse(universe)), sent)
    }
  }
  const next = (universe) => { const n = (seq.get(universe) || 0) % 255 + 1; seq.set(universe, n); return n }
  // universe -> { data, until, routes }: what is being told to go dark now
  const leaving = new Map()
  const leave = (ws, universe, routes) => {
    const last = ws.live.get(universe)
    ws.live.delete(universe)
    if (!last || last.hold || owner.get(universe)?.ws !== ws) return
    leaving.set(universe, { data: darkOf(last.data, last.keep), until: Date.now() + DARK_MS, routes })
    owner.delete(universe)
  }
  const goDark = (now) => {
    for (const [universe, l] of leaving) {
      if (now > l.until) { leaving.delete(universe); continue }
      const n = next(universe)
      if (ready) out.send(buildDmx(universe, n, l.data), port, '127.0.0.1')
      toLamps(l.routes, universe, n, l.data, now)
    }
  }
  ear.on('error', fail)
  ear.on('message', (msg) => {
    if (msg.length < 20 || msg.toString('latin1', 0, 8) !== 'Art-Net\0' || msg.readUInt16LE(8) !== 0x5000) return
    const universe = msg.readUInt16LE(14) & 0x7fff
    const length = Math.min(512, msg.readUInt16BE(16), msg.length - 18)
    const was = heard.get(universe)
    const data = Buffer.alloc(512)
    msg.copy(data, 0, 18, 18 + length)
    heard.set(universe, { data, packets: (was?.packets || 0) + 1, at: Date.now() })
  })
  listen()
  wss.on('connection', (ws) => {
    ws.on('error', () => {})
    ws.live = new Map()
    say(ws)
    ws.on('close', () => { for (const u of [...ws.live.keys()]) leave(ws, u, ws.lit ? ws.routes : []) })
    ws.on('message', (msg, binary) => {
      if (!binary) {
        const { routes: old, lit } = ws
        const asked = readRoutes(msg.toString('utf8', 0, 65536))
        for (const u of [...ws.live.keys()]) {
          if (!asked.lines?.has(u)) { leave(ws, u, lit ? old : []); continue }
          // still sent, but no longer to this box: that box is told to go dark
          const gone = lit ? (old || []).filter((r) => r.universes.has(u) && !asked.routes.some((n) => n.by === r.by && n.to === r.to && n.universes.has(u))) : []
          const last = ws.live.get(u)
          if (gone.length && !last.hold) for (const r of gone) { r.last.clear(); toLamps([r], u, next(u), darkOf(last.data, last.keep), Date.now()) }
        }
        Object.assign(ws, asked)
        ws.lit = mayLight(ws.project)
        say(ws)
        return
      }
      if (!ready) return
      for (let i = 0; i + 514 <= msg.length; i += 514) {
        const universe = msg.readUInt16BE(i) & 0x7fff
        // one page drives a universe at a time: two would make the lights jump between them
        const has = owner.get(universe)
        const now = Date.now()
        if (has && has.ws !== ws && now - has.at < HOLD_MS) continue
        owner.set(universe, { ws, at: now })
        leaving.delete(universe)
        const n = next(universe)
        const levels = msg.subarray(i + 2, i + 514)
        ws.live.set(universe, { data: levels, hold: false, ...ws.lines?.get(universe) })
        out.send(buildDmx(universe, n, levels), port, '127.0.0.1')
        ws.lit = mayLight(ws.project)
        if (ws.lit) toLamps(ws.routes, universe, n, levels, now)
      }
    })
  })
  // u16 universe, u32 packets heard, u16 ms since the last one, u8 "you are sending it", 512 levels
  const timer = setInterval(() => {
    const now = Date.now()
    for (const ws of wss.clients) {
      say(ws)
      // real lights were switched off while this page was sending to them
      if (ws.lit && !mayLight(ws.project)) {
        ws.lit = false
        for (const [u, last] of ws.live) if (!last.hold) for (let k = 0; k < 3; k++) { for (const r of ws.routes || []) r.last.clear(); toLamps(ws.routes, u, next(u), darkOf(last.data, last.keep), now) }
      }
    }
    goDark(now)
    if (!wss.clients.size || !heard.size) return
    for (const ws of wss.clients) {
      if (ws.readyState !== 1 || ws.bufferedAmount > 64 * 1024) continue
      const buf = Buffer.alloc(heard.size * 521)
      let i = 0
      for (const [universe, h] of heard) {
        const has = owner.get(universe)
        buf.writeUInt16BE(universe, i)
        buf.writeUInt32BE(h.packets, i + 2)
        buf.writeUInt16BE(Math.min(65535, now - h.at), i + 6)
        buf.writeUInt8(has?.ws === ws && now - has.at < HOLD_MS ? 1 : 0, i + 8)
        h.data.copy(buf, i + 9)
        i += 521
      }
      ws.send(buf)
    }
  }, IN_EVERY_MS)
  timer.unref?.()
  return {
    upgrade: (req, socket, head) => wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req)),
    status: () => ({ ready, error, universes: [...heard].map(([universe, h]) => ({ universe, packets: h.packets })) }),
    close: () => {
      clearInterval(timer); clearTimeout(retry)
      for (const ws of wss.clients) { for (const u of [...(ws.live?.keys() || [])]) leave(ws, u, ws.lit ? ws.routes : []); ws.terminate() }
      for (const l of leaving.values()) for (const r of l.routes || []) r.last.clear()
      goDark(Date.now())
      wss.close()
      // the last dark packets leave before the socket does
      setTimeout(() => { for (const s of [out, ear]) { try { s.close() } catch { /* already closed */ } } }, 40)
    }
  }
}

/** Joins the line to a running di: only a page of this machine's own di gets through. Opened on first use. */
function attachLightLine(httpServer, { paths = ['/api/light-engine/line'] } = {}) {
  const mounts = new Set(paths)
  let line = null
  httpServer.on('upgrade', (req, socket, head) => {
    let pathname
    try { pathname = new URL(req.url, 'http://localhost').pathname } catch { return }
    if (!mounts.has(pathname)) return // Socket.IO, the mesh and Live AI listen on the same server
    if (!hasLocalRuntime() || (!isLoopbackRequest(req) && !isLanAllowed()) || ownPageRefusal(req)) { socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return }
    line ||= openLightLine({ port: Number(process.env.DI_LIGHT_LINE_PORT) || TEST_PORT })
    line.upgrade(req, socket, head)
  })
  httpServer.on('close', () => line?.close())
}

module.exports = { registerLightEngineRoutes, openLightLine, attachLightLine, readRoutes, network, TEST_PORT }
