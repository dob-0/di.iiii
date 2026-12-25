// @vitest-environment node

// di Create's server half (createRoutes.js + createStore.js): who may make,
// the daily share, the switched-off answers, the call to the GPU (with a fake
// fetch: the key goes in the headers and nowhere else), the saved file and its
// record, and the "made here" list.
import { createRequire } from 'node:module'
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const require = createRequire(import.meta.url)
const express = require('express')
const { initDb, closeDb, getDb } = require('./db.js')
const { createCreateStore } = require('./createStore.js')
const { registerCreateRoutes, readCreateConfig } = require('./createRoutes.js')

const KEY = 'ak-test-key-id'
const SECRET = 'as-very-secret-value-123'
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])

const IMAGE_KIND = {
  key: 'image', label: 'Picture', input: 'none', prompt: 'required', output: 'image/png', gpu: 'L40S', endpoint: 'di-create-image',
  options: { shape: { choices: ['square', 'wide', 'tall'], default: 'square' } },
  model: { id: 'black-forest-labs/FLUX.1-schnell', name: 'FLUX.1 schnell', revision: 'abc123', licence: 'Apache-2.0', use: 'free, also commercial' }
}
const EDIT_KIND = {
  key: 'edit', label: 'Change', input: 'picture', prompt: 'required', output: 'image/png', endpoint: 'di-create-edit',
  model: { id: 'x/edit', revision: 'def456', licence: 'Apache-2.0', use: 'free' }
}

let tmp, kindsDir, spacesDir, server, base, logLines, fetchCalls, gpuAnswer, store, nowMs

const signedIn = (subject = 'user-1', extra = {}) => ({ authenticated: true, type: 'session', subject, role: 'editor', label: `Person ${subject}`, spaces: null, ...extra })

const start = async ({ env = {}, kinds = [IMAGE_KIND], requireAuth = true, dailyMax } = {}) => {
  await mkdir(kindsDir, { recursive: true })
  for (const kind of kinds) await writeFile(path.join(kindsDir, `${kind.key}.json`), JSON.stringify(kind))
  const config = readCreateConfig({
    DI_CREATE_MODAL_URL: 'https://ws--{endpoint}.modal.run',
    DI_CREATE_MODAL_KEY: KEY,
    DI_CREATE_MODAL_SECRET: SECRET,
    DI_CREATE_KINDS_DIR: kindsDir,
    ...(dailyMax !== undefined ? { DI_CREATE_DAILY_MAX: String(dailyMax) } : {}),
    ...env
  })
  store = createCreateStore({ getDb, defaultMax: config.dailyMax, now: () => nowMs })
  const log = {
    info: (line) => logLines.push(String(line)),
    warn: (line) => logLines.push(String(line))
  }
  const app = express()
  app.use(express.json())
  // Stand-in for the session middleware: the test says who is asking.
  app.use((req, _res, next) => {
    const who = req.get('x-test-who')
    req.authState = who ? JSON.parse(who) : { authenticated: false }
    next()
  })
  const router = express.Router()
  registerCreateRoutes(router, {
    config,
    store,
    requireAuth: () => requireAuth,
    getAuthState: (req) => req.authState,
    hasRequiredAuthRole: (role, needed) => ['guest', 'viewer', 'editor', 'admin'].indexOf(role) >= ['guest', 'viewer', 'editor', 'admin'].indexOf(needed),
    canAccessSpace: (state, spaceId) => !state.spaces || state.spaces.includes(spaceId),
    normalizeSpaceId: (id) => (/^[a-z0-9_-]+$/.test(String(id)) ? String(id) : null),
    loadSpaceMeta: async (id) => (id === 'nowhere' ? null : { id, allowEdits: id !== 'frozen' }),
    ensureSpaceWritable: async (id) => {
      if (id === 'frozen') { const e = new Error('Space is read-only.'); e.status = 403; throw e }
    },
    getSpacePaths: (id) => ({ assetsDir: path.join(spacesDir, id, 'assets') }),
    fetchImpl: async (url, init) => {
      fetchCalls.push({ url, init })
      return gpuAnswer(url, init)
    },
    now: () => nowMs,
    log
  })
  app.use('/serverXR', router)
  app.use((err, _req, res, _next) => res.status(500).json({ error: err.message }))
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve) })
  base = `http://127.0.0.1:${server.address().port}/serverXR`
}

const pngAnswer = (seconds = '3.4') => () => new Response(PNG, {
  status: 200,
  headers: { 'Content-Type': 'image/png', 'X-Di-Model': 'black-forest-labs/FLUX.1-schnell@abc123', 'X-Di-Seconds': seconds }
})

const get = (space, who) => fetch(`${base}/api/spaces/${space}/create`, { headers: who ? { 'x-test-who': JSON.stringify(who) } : {} })
const post = (space, who, body) => fetch(`${base}/api/spaces/${space}/create`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...(who ? { 'x-test-who': JSON.stringify(who) } : {}) },
  body: JSON.stringify(body)
})

beforeEach(async () => {
  initDb(':memory:')
  tmp = await mkdtemp(path.join(os.tmpdir(), 'di-create-test-'))
  kindsDir = path.join(tmp, 'kinds.d')
  spacesDir = path.join(tmp, 'spaces')
  logLines = []
  fetchCalls = []
  gpuAnswer = pngAnswer()
  nowMs = Date.parse('2026-12-07T10:00:00Z')
})

afterEach(async () => {
  await new Promise((resolve) => (server ? server.close(resolve) : resolve()))
  server = null
  closeDb()
  await rm(tmp, { recursive: true, force: true })
})

const noSecretAnywhere = async (texts) => {
  for (const text of [...texts, ...logLines]) {
    expect(text).not.toContain(SECRET)
    expect(text).not.toContain(KEY)
  }
}

describe('who may create', () => {
  it('refuses a request with no sign-in (401) and calls no GPU', async () => {
    await start()
    const res = await post('hall', null, { kind: 'image', prompt: 'a beam' })
    expect(res.status).toBe(401)
    expect((await res.json()).error).toBe('Sign in to create.')
    expect(fetchCalls).toHaveLength(0)
  })

  it('refuses a guest, a viewer, a sync key and a person scoped to another space (403)', async () => {
    await start()
    for (const who of [
      signedIn('guest:abc', { type: 'session' }),
      signedIn('user-2', { role: 'viewer' }),
      signedIn('key-1', { type: 'sync-key' }),
      signedIn('user-3', { spaces: ['other'] })
    ]) {
      const res = await post('hall', who, { kind: 'image', prompt: 'a beam' })
      expect(res.status).toBe(403)
    }
    expect(fetchCalls).toHaveLength(0)
  })

  it('GET to someone who may not make here: kinds and made, but no share and canMake false', async () => {
    await start()
    const body = await (await get('hall', signedIn('user-2', { role: 'viewer' }))).json()
    expect(body.share).toBeNull()
    expect(body.canMake).toBe(false)
    expect(body.kinds.map((k) => k.key)).toEqual(['image'])
    expect(body.note).toMatch(/edit this space/)
  })

  it('a read-only space refuses (403) before any GPU call', async () => {
    await start()
    const res = await post('frozen', signedIn(), { kind: 'image', prompt: 'x' })
    expect(res.status).toBe(403)
    expect(fetchCalls).toHaveLength(0)
  })
})

describe('switched off', () => {
  it('without the Modal key: GET lists every kind as not ready with a plain note; POST answers 503', async () => {
    await start({ env: { DI_CREATE_MODAL_SECRET: '' } })
    const res = await get('hall', signedIn())
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.on).toBe(false)
    expect(body.canMake).toBe(false)
    expect(body.kinds.every((k) => k.ready === false)).toBe(true)
    expect(body.note).toMatch(/not switched on here yet/)
    const made = await post('hall', signedIn(), { kind: 'image', prompt: 'x' })
    expect(made.status).toBe(503)
    expect((await made.json()).error).toBe('Create is not switched on here yet.')
    expect(fetchCalls).toHaveLength(0)
    // The log says which setting is missing, never a value.
    expect(logLines.join('\n')).toContain('DI_CREATE_MODAL_SECRET')
    await noSecretAnywhere([JSON.stringify(body)])
  })

  it('an http:// endpoint does not switch it on', () => {
    expect(readCreateConfig({ DI_CREATE_MODAL_URL: 'http://ws--{endpoint}.modal.run', DI_CREATE_MODAL_KEY: 'a', DI_CREATE_MODAL_SECRET: 'b' }).on).toBe(false)
  })

  it('with no kinds at all: GET answers an empty list and a note, no crash', async () => {
    await start({ kinds: [] })
    const body = await (await get('hall', signedIn())).json()
    expect(body.kinds).toEqual([])
    expect(body.note).toMatch(/No kinds/)
    expect(body.canMake).toBe(false)
  })

  it('a broken kind file is skipped and the others still load', async () => {
    await mkdir(kindsDir, { recursive: true })
    await writeFile(path.join(kindsDir, 'aaa-broken.json'), '{ not json')
    await writeFile(path.join(kindsDir, 'zzz-nolabel.json'), JSON.stringify({ key: 'zzz', model: { id: 'm' } }))
    await start({ kinds: [IMAGE_KIND, EDIT_KIND] })
    const body = await (await get('hall', signedIn())).json()
    expect(body.kinds.map((k) => k.key)).toEqual(['edit', 'image'])
  })
})

describe('the call to the GPU', () => {
  it('sends the Modal key in headers to the kind endpoint; the key and secret appear in no answer and no log', async () => {
    await start()
    const res = await post('hall', signedIn(), { kind: 'image', prompt: 'a dark hall, one cyan beam', shape: 'wide' })
    const text = await res.text()
    expect(res.status).toBe(201)
    expect(fetchCalls).toHaveLength(1)
    const { url, init } = fetchCalls[0]
    expect(url).toBe('https://ws--di-create-image.modal.run')
    expect(init.method).toBe('POST')
    expect(init.redirect).toBe('manual')
    expect(init.headers['Modal-Key']).toBe(KEY)
    expect(init.headers['Modal-Secret']).toBe(SECRET)
    expect(JSON.parse(init.body)).toEqual({ prompt: 'a dark hall, one cyan beam', input: null, options: { shape: 'wide' } })
    const getText = await (await get('hall', signedIn())).text()
    await noSecretAnywhere([text, getText])
  })

  it('refuses an option the kind does not declare (400), costs nothing', async () => {
    await start()
    const res = await post('hall', signedIn(), { kind: 'image', prompt: 'x', options: { steps: 99 } })
    expect(res.status).toBe(400)
    expect(fetchCalls).toHaveLength(0)
  })

  it('a GPU failure answers a plain sentence and is not counted', async () => {
    await start()
    gpuAnswer = () => new Response('Traceback: boom', { status: 500, headers: { 'Content-Type': 'text/plain' } })
    const res = await post('hall', signedIn(), { kind: 'image', prompt: 'x' })
    expect(res.status).toBe(502)
    const body = await res.json()
    expect(body.error).toMatch(/Nothing was counted/)
    expect(JSON.stringify(body)).not.toContain('Traceback')
    expect(store.getShare('user-1').used).toBe(0)
  })

  it('a GPU 4xx with a plain sentence passes the sentence on (400)', async () => {
    await start()
    gpuAnswer = () => Response.json({ error: 'Say what to make.' }, { status: 400 })
    const res = await post('hall', signedIn(), { kind: 'image', prompt: 'x' })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('Say what to make.')
  })

  it('follows a same-host redirect with the key, refuses one to another host', async () => {
    await start()
    gpuAnswer = (url) => (url.includes('result')
      ? pngAnswer()()
      : new Response(null, { status: 303, headers: { Location: '/result?id=1' } }))
    expect((await post('hall', signedIn(), { kind: 'image', prompt: 'x' })).status).toBe(201)
    expect(fetchCalls[1].url).toBe('https://ws--di-create-image.modal.run/result?id=1')
    expect(fetchCalls[1].init.headers['Modal-Key']).toBe(KEY)

    fetchCalls = []
    gpuAnswer = () => new Response(null, { status: 303, headers: { Location: 'https://elsewhere.example/steal' } })
    const res = await post('hall', signedIn(), { kind: 'image', prompt: 'y' })
    expect(res.status).toBe(502)
    expect(fetchCalls).toHaveLength(1)
  })

  it('an unreachable GPU answers 502, a file type it may not keep (html) is refused', async () => {
    await start()
    gpuAnswer = () => { throw new TypeError('fetch failed') }
    expect((await post('hall', signedIn(), { kind: 'image', prompt: 'x' })).status).toBe(502)
    gpuAnswer = () => new Response('<script>alert(1)</script>', { status: 200, headers: { 'Content-Type': 'text/html' } })
    expect((await post('hall', signedIn(), { kind: 'image', prompt: 'x' })).status).toBe(502)
    expect(store.getShare('user-1').used).toBe(0)
  })
})

describe('the made file and its record', () => {
  it('saves the answer as a space asset with words, person, kind, model and GPU seconds; GET lists it', async () => {
    await start()
    const res = await post('hall', signedIn(), { kind: 'image', prompt: 'a beam' })
    expect(res.status).toBe(201)
    const { made, share } = await res.json()
    expect(share).toEqual({ used: 1, max: 20 })
    expect(made).toMatchObject({
      name: 'image-20261207-100000.png',
      mime: 'image/png',
      kind: 'image',
      model: 'black-forest-labs/FLUX.1-schnell@abc123',
      prompt: 'a beam',
      by: 'Person user-1',
      at: '2026-12-07T10:00:00.000Z',
      seconds: 3.4
    })
    expect(made.url).toBe(`/serverXR/api/spaces/hall/assets/${made.id}`)
    const assetsDir = path.join(spacesDir, 'hall', 'assets')
    expect(await readFile(path.join(assetsDir, made.id))).toEqual(PNG)
    const meta = JSON.parse(await readFile(path.join(assetsDir, `${made.id}.json`), 'utf8'))
    expect(meta).toMatchObject({ id: made.id, mimeType: 'image/png', size: PNG.length, made: { kind: 'image', prompt: 'a beam', by: 'Person user-1', gpuSeconds: 3.4 } })
    expect(meta.made.model).toBe('black-forest-labs/FLUX.1-schnell@abc123')
    // No temp file left beside it.
    expect((await readdir(assetsDir)).sort()).toEqual([made.id, `${made.id}.json`].sort())
    // The account id is not handed out, only the label.
    expect(JSON.stringify(made)).not.toContain('"user-1"')
  })

  it('GET lists made things newest first, and drops one whose file was deleted', async () => {
    await start()
    const items = []
    for (const [i, words] of ['first', 'second', 'third'].entries()) {
      nowMs += 60_000
      gpuAnswer = () => new Response(Buffer.concat([PNG, Buffer.from([i])]), { status: 200, headers: { 'Content-Type': 'image/png', 'X-Di-Seconds': '2' } })
      items.push((await (await post('hall', signedIn(), { kind: 'image', prompt: words })).json()).made)
    }
    let body = await (await get('hall', signedIn())).json()
    expect(body.made.map((m) => m.prompt)).toEqual(['third', 'second', 'first'])
    expect(body.share).toEqual({ used: 3, max: 20 })
    await rm(path.join(spacesDir, 'hall', 'assets', items[1].id))
    body = await (await get('hall', signedIn())).json()
    expect(body.made.map((m) => m.prompt)).toEqual(['third', 'first'])
    // Another space sees none of them.
    expect((await (await get('other', signedIn())).json()).made).toEqual([])
  })

  it('starts from a file already in the space (by name), sent to the GPU as base64', async () => {
    await start({ kinds: [EDIT_KIND] })
    const assetsDir = path.join(spacesDir, 'hall', 'assets')
    await mkdir(assetsDir, { recursive: true })
    await writeFile(path.join(assetsDir, 'abc'), PNG)
    await writeFile(path.join(assetsDir, 'abc.json'), JSON.stringify({ id: 'abc', name: 'stage.png', mimeType: 'image/png' }))
    const res = await post('hall', signedIn(), { kind: 'edit', prompt: 'make it blue', input: { assetName: 'stage.png' } })
    expect(res.status).toBe(201)
    expect(JSON.parse(fetchCalls[0].init.body).input).toEqual({ mime: 'image/png', base64: PNG.toString('base64') })
    expect((await post('hall', signedIn(), { kind: 'edit', prompt: 'x' })).status).toBe(400)
    expect((await post('hall', signedIn(), { kind: 'edit', prompt: 'x', input: { assetId: '../../etc/passwd' } })).status).toBe(400)
  })

  it('a kind with no words (cut-out) needs none; an optional starting file (voice) may be left out', async () => {
    const CUT = { ...EDIT_KIND, key: 'cutout', label: 'Cut-out', prompt: 'none', endpoint: 'di-create-cutout' }
    const VOICE = { ...EDIT_KIND, key: 'voice', label: 'Voice', input: 'sound', input_optional: true, prompt: 'required', endpoint: 'di-create-voice' }
    await start({ kinds: [CUT, VOICE] })
    const assetsDir = path.join(spacesDir, 'hall', 'assets')
    await mkdir(assetsDir, { recursive: true })
    await writeFile(path.join(assetsDir, 'abc'), PNG)
    await writeFile(path.join(assetsDir, 'abc.json'), JSON.stringify({ id: 'abc', name: 'stage.png', mimeType: 'image/png' }))
    expect((await post('hall', signedIn(), { kind: 'cutout', input: { assetName: 'stage.png' } })).status).toBe(201)
    expect((await post('hall', signedIn(), { kind: 'voice', prompt: 'hello hall' })).status).toBe(201)
    expect(JSON.parse(fetchCalls[1].init.body).input).toBe(null)
    expect((await post('hall', signedIn(), { kind: 'voice' })).status).toBe(400)
  })

  it('a voice sample needs the sender to tick that its owner said yes', async () => {
    const VOICE = { ...EDIT_KIND, key: 'voice', label: 'Voice', input: 'sound', input_optional: true, endpoint: 'di-create-voice', consent: 'The voice sample is mine, or its owner said yes to copying it.' }
    await start({ kinds: [VOICE] })
    const assetsDir = path.join(spacesDir, 'hall', 'assets')
    await mkdir(assetsDir, { recursive: true })
    await writeFile(path.join(assetsDir, 'v1'), Buffer.from('RIFF'))
    await writeFile(path.join(assetsDir, 'v1.json'), JSON.stringify({ id: 'v1', name: 'me.wav', mimeType: 'audio/wav' }))
    const no = await post('hall', signedIn(), { kind: 'voice', prompt: 'hi', input: { assetName: 'me.wav' } })
    expect(no.status).toBe(400)
    expect(fetchCalls.length).toBe(0)
    expect((await post('hall', signedIn(), { kind: 'voice', prompt: 'hi', input: { assetName: 'me.wav' }, consent: true })).status).toBe(201)
  })

  it('takes an upload (multipart field input), refuses one over 25 MB with 413', async () => {
    await start({ kinds: [EDIT_KIND] })
    const form = new FormData()
    form.set('kind', 'edit')
    form.set('prompt', 'make it blue')
    form.set('input', new Blob([PNG], { type: 'image/png' }), 'mine.png')
    const res = await fetch(`${base}/api/spaces/hall/create`, { method: 'POST', headers: { 'x-test-who': JSON.stringify(signedIn()) }, body: form })
    expect(res.status).toBe(201)
    expect(JSON.parse(fetchCalls[0].init.body).input.base64).toBe(PNG.toString('base64'))

    const big = new FormData()
    big.set('kind', 'edit')
    big.set('prompt', 'x')
    big.set('input', new Blob([Buffer.alloc(25 * 1024 * 1024 + 1)], { type: 'image/png' }), 'big.png')
    const tooBig = await fetch(`${base}/api/spaces/hall/create`, { method: 'POST', headers: { 'x-test-who': JSON.stringify(signedIn()) }, body: big })
    expect(tooBig.status).toBe(413)
    expect(fetchCalls).toHaveLength(1)
  })
})

describe('the daily share', () => {
  it('counts only made things; at the share a plain 429; the next UTC day starts again', async () => {
    await start({ dailyMax: 2 })
    gpuAnswer = () => new Response('no', { status: 500 })
    expect((await post('hall', signedIn(), { kind: 'image', prompt: 'x' })).status).toBe(502)
    gpuAnswer = pngAnswer()
    expect((await post('hall', signedIn(), { kind: 'image', prompt: 'one' })).status).toBe(201)
    expect((await post('hall', signedIn(), { kind: 'image', prompt: 'two' })).status).toBe(201)
    const third = await post('hall', signedIn(), { kind: 'image', prompt: 'three' })
    expect(third.status).toBe(429)
    const body = await third.json()
    expect(body.error).toBe('Your share for today is used: 2 of 2. It starts again at midnight UTC.')
    expect(fetchCalls).toHaveLength(3)
    // Another person has their own share.
    expect((await post('hall', signedIn('user-9'), { kind: 'image', prompt: 'mine' })).status).toBe(201)
    nowMs = Date.parse('2026-12-08T00:00:01Z')
    expect((await post('hall', signedIn(), { kind: 'image', prompt: 'next day' })).status).toBe(201)
  })

  it('one person can be given their own number, and put back on the default', () => {
    nowMs = Date.parse('2026-12-07T10:00:00Z')
    const s = createCreateStore({ getDb, defaultMax: 20, now: () => nowMs })
    expect(s.getShare('a')).toMatchObject({ used: 0, max: 20 })
    expect(s.setMax('a', 50, { setBy: 'admin' }).max).toBe(50)
    expect(s.getShare('b').max).toBe(20)
    s.countOne('a')
    expect(s.getShare('a')).toMatchObject({ used: 1, max: 50, day: '2026-12-07' })
    expect(s.setMax('a', null).max).toBe(20)
    expect(() => s.setMax('a', -1)).toThrow()
  })

  it('DI_CREATE_DAILY_MAX sets the default; nonsense falls back to 20', () => {
    expect(readCreateConfig({ DI_CREATE_DAILY_MAX: '5' }).dailyMax).toBe(5)
    expect(readCreateConfig({ DI_CREATE_DAILY_MAX: 'lots' }).dailyMax).toBe(20)
    expect(readCreateConfig({}).dailyMax).toBe(20)
  })

  it('two at once for one person with one left: only one reaches the GPU', async () => {
    await start({ dailyMax: 1 })
    let release
    const gate = new Promise((resolve) => { release = resolve })
    gpuAnswer = async () => { await gate; return pngAnswer()() }
    const first = post('hall', signedIn(), { kind: 'image', prompt: 'a' })
    await vi.waitFor(() => expect(fetchCalls).toHaveLength(1))
    const second = await post('hall', signedIn(), { kind: 'image', prompt: 'b' })
    expect(second.status).toBe(429)
    release()
    expect((await first).status).toBe(201)
    expect(fetchCalls).toHaveLength(1)
  })
})

describe('the real kinds (services/create-gpu/kinds.d) through the server', () => {
  const realDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../services/create-gpu/kinds.d')
  const SAMPLE = { picture: ['image/png', PNG], sound: ['audio/wav', Buffer.from('RIFF0000WAVE')], video: ['video/mp4', Buffer.from('mp4')] }

  it('every kind makes, its answer type is kept, and its own time limit is used', async () => {
    const kinds = []
    for (const f of (await readdir(realDir)).filter((n) => n.endsWith('.json'))) kinds.push(JSON.parse(await readFile(path.join(realDir, f), 'utf8')))
    expect(kinds.length).toBeGreaterThanOrEqual(11)
    await start({ kinds, dailyMax: 100 })
    const assetsDir = path.join(spacesDir, 'hall', 'assets')
    await mkdir(assetsDir, { recursive: true })
    for (const [family, [mime, bytes]] of Object.entries(SAMPLE)) {
      await writeFile(path.join(assetsDir, `in-${family}`), bytes)
      await writeFile(path.join(assetsDir, `in-${family}.json`), JSON.stringify({ id: `in-${family}`, name: `in.${family}`, mimeType: mime }))
    }
    const timeouts = []
    const spy = vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => { timeouts.push(ms); return new AbortController().signal })
    try {
      for (const kind of kinds) {
        gpuAnswer = () => new Response(Buffer.from(`made by ${kind.key}`), { status: 200, headers: { 'Content-Type': kind.output, 'X-Di-Seconds': '1.0' } })
        const body = { kind: kind.key, prompt: kind.prompt === 'none' ? '' : 'a test', consent: true }
        if (kind.input && kind.input !== 'none') body.input = { assetId: `in-${kind.input}` }
        const res = await post('hall', signedIn(), body)
        expect([kind.key, res.status, res.status === 201 ? '' : (await res.json()).error]).toEqual([kind.key, 201, ''])
        expect(timeouts.at(-1)).toBe((kind.timeout_s + 60) * 1000)
      }
    } finally {
      spy.mockRestore()
    }
  })
})

describe('the spending cap', () => {
  it('tries that reach the GPU count even when they fail: per person twice the share, and for the whole server', async () => {
    await start({ dailyMax: 1, env: { DI_CREATE_DAILY_GPU_TRIES: '3' } })
    gpuAnswer = () => new Response('boom', { status: 500 })
    expect((await post('hall', signedIn(), { kind: 'image', prompt: 'a' })).status).toBe(502)
    expect((await post('hall', signedIn(), { kind: 'image', prompt: 'a' })).status).toBe(502)
    const third = await post('hall', signedIn(), { kind: 'image', prompt: 'a' })
    expect(third.status).toBe(429)
    expect((await third.json()).error).toMatch(/did not work/)
    const other = signedIn('user-2')
    expect((await post('hall', other, { kind: 'image', prompt: 'a' })).status).toBe(502)
    const capped = await post('hall', other, { kind: 'image', prompt: 'a' })
    expect(capped.status).toBe(429)
    expect((await capped.json()).error).toMatch(/limit for today/)
  })
})
