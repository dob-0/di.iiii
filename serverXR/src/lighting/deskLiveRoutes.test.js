// @vitest-environment node
//
// The group-fader and K2 live routes of the desk, on an offline desk with a throwaway data dir (no Art-Net, no ENTTEC).
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { createDesk } = require('./desk.js')

let desk, server, base, dir
const call = async (method, route, body) => {
  const r = await fetch(base + route, { method, headers: { 'content-type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) })
  const text = await r.text()
  let json = null
  try { json = JSON.parse(text) } catch { /* not json */ }
  return { status: r.status, body: json }
}
const GET = (r) => call('GET', r)
const POST = (r, b) => call('POST', r, b)

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-live-routes-'))
  desk = createDesk({ dataDir: dir, offline: true, bindPort: 0, outputEnabledDefault: false, log: () => {} })
  server = http.createServer((req, res) => desk.handle(req, res))
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  base = 'http://127.0.0.1:' + server.address().port
})
afterAll(async () => {
  desk.close()
  server.closeAllConnections?.()
  await new Promise((r) => server.close(r))
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('desk routes: group faders and the live layer', () => {
  it('POST api/submasters replaces the list, api/submaster moves one, and api/state shows both', async () => {
    const put = await POST('/api/submasters', { submasters: [
      { id: 'beams', name: 'Beams', fixtureIds: ['m1'], level: 255 },
      { id: 'led', name: 'LED', fixtureIds: ['l1'] },
    ] })
    expect(put.status).toBe(200)
    expect(put.body.submasters.map((s) => s.id)).toEqual(['beams', 'led'])
    const moved = await POST('/api/submaster', { id: 'beams', level: 100, pan: 12 })
    expect(moved.status).toBe(200)
    expect(moved.body.submaster).toMatchObject({ id: 'beams', level: 100, pan: 12, tilt: 0 })
    const st = (await GET('/api/state')).body
    expect(st.submasters.find((s) => s.id === 'beams').level).toBe(100)
    expect(st.live).toBeTruthy()
    expect(st.live.groups.beams).toBeTruthy()
  })
  it('a submaster level is clamped to 0..255', async () => {
    const r = await POST('/api/submaster', { id: 'beams', level: 9999 })
    expect(r.body.submaster.level).toBe(255)
  })
  it('the list route refuses a non-list, the one-fader route refuses an unknown id', async () => {
    expect((await POST('/api/submasters', { submasters: 'nope' })).status).toBe(400)
    expect((await POST('/api/submaster', { id: 'ghost', level: 1 })).status).toBe(404)
  })
  it('POST api/live applies a patch and shows it in the state; a bad target is refused', async () => {
    const ok = await POST('/api/live', { target: 'beams', mute: true })
    expect(ok.status).toBe(200)
    expect(ok.body.live.groups.beams.mute).toBe(true)
    expect((await GET('/api/state')).body.live.groups.beams.mute).toBe(true)
    const bad = await POST('/api/live', { target: 'ceiling' })
    expect(bad.status).toBe(400)
    expect(bad.body.error).toMatch(/target/)
    expect((await POST('/api/live', { target: 'beams', colour: [1, 2] })).status).toBe(400)
  })
  it('the live layer is not part of the saved show', async () => {
    expect(JSON.stringify(desk.state)).not.toMatch(/"live"|"k2"/)
  })
  it('a scene recalled by hand resets the K2 look and puts the beams and led faders back to full', async () => {
    await POST('/api/submasters', { submasters: [
      { id: 'beams', fixtureIds: ['m1'], level: 10 }, { id: 'led', fixtureIds: ['l1'], level: 20 }, { id: 'bulbs', fixtureIds: ['b1'], level: 30 },
    ] })
    await POST('/api/live', { target: 'beams', mute: true, colour: [1, 2, 3] })
    const seq = (await GET('/api/state')).body.live.seq
    const saved = await POST('/api/scenes/save', { name: 'rt scene' })
    expect(saved.status).toBe(200)
    const id = (await GET('/api/state')).body.scenes[0].id
    const rec = await POST('/api/scenes/recall', { id })
    expect(rec.status).toBe(200)
    const st = (await GET('/api/state')).body
    expect(st.live.seq).toBe(seq + 1)
    expect(st.live.groups.beams).toMatchObject({ mute: false, colour: null })
    const lvl = (sid) => st.submasters.find((s) => s.id === sid).level
    expect(lvl('beams')).toBe(255)
    expect(lvl('led')).toBe(255)
    expect(lvl('bulbs')).toBe(30)   // bulbs are not in SCENE_FULL_SUBS
  })
})
