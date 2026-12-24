import { afterEach, describe, expect, it } from 'vitest'
import { createRequire } from 'node:module'
import dgram from 'node:dgram'
import http from 'node:http'

const require = createRequire(import.meta.url)
const { WebSocket } = require('ws')
const { network, openLightLine, readRoutes } = require('./routes/lightEngineRoutes.js')

const undo = []
afterEach(async () => { network.allowed = false; for (const f of undo.splice(0).reverse()) await f() })
const ear = () => new Promise((done) => {
  const socket = dgram.createSocket('udp4'), got = []
  socket.on('message', (msg) => got.push(msg))
  socket.bind(0, '127.0.0.1', () => { undo.push(() => new Promise((r) => socket.close(r))); done({ port: socket.address().port, got }) })
})
const free = async () => { const s = dgram.createSocket('udp4'); await new Promise((r) => s.bind(0, '127.0.0.1', r)); const { port } = s.address(); await new Promise((r) => s.close(r)); return port }
const until = async (test) => { for (let i = 0; i < 100 && !test(); i += 1) await new Promise((r) => setTimeout(r, 20)) }
const frame = (universe, levels) => { const b = Buffer.alloc(514); b.writeUInt16BE(universe, 0); Buffer.from(levels).copy(b, 2); return b }

const LAMP = { by: 'artnet', to: '127.0.0.1', universes: [3], rate: 40 }
const page = async (options) => {
  const line = openLightLine({ port: await free(), ...options }), server = http.createServer()
  server.on('upgrade', line.upgrade)
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const ws = new WebSocket(`ws://127.0.0.1:${server.address().port}`), said = []
  ws.on('message', (msg, binary) => { if (!binary) said.push(JSON.parse(msg)) })
  await new Promise((r) => ws.on('open', r))
  undo.push(() => new Promise((r) => { ws.terminate(); line.close(); server.close(r) }))
  await until(() => line.status().ready)
  return { ws, said, line }
}

describe('DMX Out to real lights', () => {
  it('sends Art-Net and sACN with the right universe and levels, once this computer is switched on', async () => {
    const box = await ear(), sacn = await ear()
    const { ws, said, line } = await page({ artnetPort: box.port, sacnPort: sacn.port })
    ws.send(JSON.stringify({ routes: [{ by: 'artnet', to: '127.0.0.1', universes: [3], rate: 40 }, { by: 'sacn', to: '127.0.0.1', universes: [3], rate: 40 }] }))
    ws.send(frame(3, [230, 0, 7]))
    await until(() => line.status().universes.length)
    expect(line.status().universes).toEqual([{ universe: 3, packets: 1 }])
    expect([box.got.length, sacn.got.length]).toEqual([0, 0])

    network.allowed = true
    await until(() => said.at(-1)?.sending)
    ws.send(frame(3, [230, 0, 7]))
    ws.send(frame(4, [9])) // no route names it
    await until(() => box.got.length && sacn.got.length)
    await until(() => line.status().universes.length === 2)
    expect(box.got).toHaveLength(1)
    const art = box.got[0]
    expect(art.toString('latin1', 0, 8)).toBe('Art-Net\0')
    expect([art.readUInt16LE(8), art.readUInt16LE(14), art.readUInt16BE(16)]).toEqual([0x5000, 3, 512])
    expect([...art.subarray(18, 21)]).toEqual([230, 0, 7])
    const e = sacn.got[0]
    expect(e.readUInt16BE(113)).toBe(4) // sACN counts from 1
    expect([...e.subarray(126, 129)]).toEqual([230, 0, 7])
  })
  const lit = async (line3 = {}) => {
    const box = await ear()
    const p = await page({ artnetPort: box.port })
    network.allowed = true
    network.project = 'mine'
    p.set = (routes, lines, project = 'mine') => p.ws.send(JSON.stringify({ project, routes, lines }))
    p.set([LAMP], [{ u: 3, keep: '02' + '0'.repeat(126), ...line3 }]) // channel 2 is a head's place
    await until(() => p.said.at(-1)?.sending)
    p.ws.send(frame(3, [200, 90, 30]))
    await until(() => box.got.length)
    p.last = () => [...box.got.at(-1).subarray(18, 21)]
    expect(p.last()).toEqual([200, 90, 30])
    return { ...p, box }
  }
  const DARK = [0, 90, 0]
  it.each([
    ['its DMX Out is deleted or unwired', (p) => p.set([], [])],
    ['the page is closed', (p) => p.ws.terminate()],
    ['real lights are switched off', () => { network.allowed = false }],
    ['it is sent to another box', (p) => p.set([{ ...LAMP, to: '127.0.0.2' }], [{ u: 3, keep: '02' + '0'.repeat(126) }])]
  ])('tells the lamps to go dark when %s, and a head keeps its place', async (_, end) => {
    const p = await lit()
    end(p)
    await until(() => p.last()[0] === 0)
    expect(p.last()).toEqual(DARK)
    await new Promise((r) => setTimeout(r, 700))
    const quiet = p.box.got.length
    await new Promise((r) => setTimeout(r, 150))
    expect(p.box.got.length).toBe(quiet)
  })
  it('leaves the last light when the DMX Out says so', async () => {
    const p = await lit({ hold: true })
    p.set([], [])
    await new Promise((r) => setTimeout(r, 200))
    expect(p.last()).toEqual([200, 90, 30])
  })
  it('lights only the project that asked: another one sends nothing', async () => {
    const p = await lit()
    const before = p.box.got.length
    p.set([LAMP], [{ u: 3 }], 'another')
    await until(() => !p.said.at(-1)?.allowed)
    expect(p.said.at(-1).allowed).toBe(false)
    await new Promise((r) => setTimeout(r, 100))
    const now = p.box.got.length
    p.ws.send(frame(3, [255]))
    await new Promise((r) => setTimeout(r, 100))
    expect(p.box.got.slice(before).every((m) => m[18] === 0)).toBe(true)
    expect(p.box.got.length).toBe(now)
  })
  it('refuses an address that is not a light network, and says what is missing', () => {
    const ask = (r) => readRoutes(JSON.stringify({ routes: [r] }))
    expect(ask({ by: 'artnet', to: '8.8.8.8' })).toMatchObject({ routes: [], note: '8.8.8.8 is not an address of a light network' })
    expect(ask({ by: 'artnet', to: '' }).note).toBe('type the address of your Art-Net box')
    expect(ask({ by: 'test', to: '10.0.0.5' }).routes).toEqual([])
    expect(ask({ by: 'artnet', to: '10.0.0.5', universes: [1], rate: 900 }).routes[0].every).toBeCloseTo(1000 / 44)
    expect(readRoutes('{').note).toBe('the settings could not be read')
  })
})
