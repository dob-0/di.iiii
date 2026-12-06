import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs/promises'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const require = createRequire(import.meta.url)
const { registerFileRoutes, authorOf } = require('./fileRoutes.js')
const { createFileRecord, isValidFileName } = require('../fileRecord.js')
const { readJson, writeJson } = require('../jsonStore.js')
const { isValidAssetId } = require('../assetHash.js')

// The Files view's version record (fileRecord.js + fileRoutes.js). The bytes are
// content-addressed and never overwritten, so these tests hold the promise the
// editor's History makes: a save adds, a restore adds, nothing is ever dropped,
// and a save on top of someone else's newer save is refused, not merged silently.

function makeFakeRouter() {
  const routes = {}
  const record = (method) => (p, ...handlers) => { routes[`${method} ${p}`] = handlers }
  return { routes, get: record('get'), post: record('post'), put: record('put'), patch: record('patch'), delete: record('delete'), use: () => {} }
}

const normalizeSpaceId = (value) => {
  const slug = String(value || '').toLowerCase()
  return /^[a-z0-9-]{1,48}$/.test(slug) ? slug : null
}

async function call(router, method, route, { params = {}, body = {}, authState = null } = {}) {
  const handlers = router.routes[`${method} ${route}`]
  const res = {
    statusCode: 200,
    body: undefined,
    status(code) { this.statusCode = code; return this },
    json(payload) { this.body = payload; return this }
  }
  let failure = null
  await handlers[handlers.length - 1]({ params, body, baseUrl: '/serverXR', authState }, res, (error) => { failure = error })
  if (failure) throw failure
  return res
}

let tmpRoot
let clock
let router
let getSpacePaths

const store = async (spaceId, name, text, createdAt) => {
  const bytes = Buffer.from(text)
  const id = crypto.createHash('sha256').update(bytes).digest('hex')
  const { assetsDir } = getSpacePaths(spaceId)
  await fs.mkdir(assetsDir, { recursive: true })
  await fs.writeFile(path.join(assetsDir, id), bytes)
  await writeJson(path.join(assetsDir, `${id}.json`), { id, name, mimeType: 'text/plain', size: bytes.length, createdAt })
  return id
}

beforeEach(async () => {
  tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'file-record-'))
  clock = 1_000_000
  getSpacePaths = (spaceId) => ({ spaceDir: path.join(tmpRoot, spaceId), assetsDir: path.join(tmpRoot, spaceId, 'assets') })
  router = makeFakeRouter()
  registerFileRoutes(router, {
    ensureSpaceWritable: vi.fn().mockResolvedValue({}),
    getSpacePaths,
    isValidAssetId,
    normalizeSpaceId,
    readJson,
    writeJson,
    fileRecord: createFileRecord({ getSpacePaths, readJson, writeJson, now: () => ++clock })
  })
})

afterEach(async () => {
  await fs.rm(tmpRoot, { recursive: true, force: true })
})

describe('file record: a save adds a version, never replaces one', () => {
  it('seeds a new name from the uploads already stored under it, then puts the save on top', async () => {
    const first = await store('s1', 'notes.md', '# one\n', 10)
    const second = await store('s1', 'notes.md', '# two\n', 20)
    await store('s1', 'other.md', 'x', 30)
    const saved = await store('s1', 'notes.md', '# three\n', 40)

    const res = await call(router, 'post', '/api/spaces/:spaceId/files/versions', { params: { spaceId: 's1' }, body: { name: 'notes.md', assetId: saved, base: second } })
    expect(res.statusCode).toBe(200)
    expect(res.body.saved).toBe(true)
    expect(res.body.file.versions.map((v) => v.assetId)).toEqual([saved, second, first])
    expect(res.body.file.versions[0].url).toBe(`/serverXR/api/spaces/s1/assets/${saved}`)

    const list = await call(router, 'get', '/api/spaces/:spaceId/files', { params: { spaceId: 's1' } })
    expect(list.body.files).toHaveLength(1)
    expect(list.body.files[0].name).toBe('notes.md')
    expect(list.body.files[0].versions.map((v) => v.assetId)).toEqual([saved, second, first])
  })

  it('restore = the old bytes become newest again; every earlier entry stays', async () => {
    const a = await store('s1', 'table.tsv', 'a\tb\n', 10)
    const b = await store('s1', 'table.tsv', 'a\tc\n', 20)
    await call(router, 'post', '/api/spaces/:spaceId/files/versions', { params: { spaceId: 's1' }, body: { name: 'table.tsv', assetId: b, base: a } })
    const res = await call(router, 'post', '/api/spaces/:spaceId/files/versions', { params: { spaceId: 's1' }, body: { name: 'table.tsv', assetId: a, base: b } })
    expect(res.body.saved).toBe(true)
    expect(res.body.file.versions.map((v) => v.assetId)).toEqual([a, b, a])
    // the bytes of both are still on disk
    const { assetsDir } = getSpacePaths('s1')
    await expect(fs.readFile(path.join(assetsDir, a), 'utf-8')).resolves.toBe('a\tb\n')
    await expect(fs.readFile(path.join(assetsDir, b), 'utf-8')).resolves.toBe('a\tc\n')
  })

  it('refuses a save on top of a newer one (409, names the newest) and writes nothing', async () => {
    const a = await store('s1', 'n.txt', 'a', 10)
    const b = await store('s1', 'n.txt', 'b', 20)
    const c = await store('s1', 'n.txt', 'c', 30)
    await call(router, 'post', '/api/spaces/:spaceId/files/versions', { params: { spaceId: 's1' }, body: { name: 'n.txt', assetId: b, base: c } })
    // seeded from the uploads (c newest, then a), then b went on top
    const before = await readJson(path.join(tmpRoot, 's1', 'files.json'))
    expect(before.files[0].versions[0].assetId).toBe(b)
    const res = await call(router, 'post', '/api/spaces/:spaceId/files/versions', { params: { spaceId: 's1' }, body: { name: 'n.txt', assetId: c, base: a } })
    expect(res.statusCode).toBe(409)
    expect(res.body.current).toBe(b)
    const after = await readJson(path.join(tmpRoot, 's1', 'files.json'))
    expect(after).toEqual(before)
  })

  it('saving the bytes that are already newest changes nothing', async () => {
    const a = await store('s1', 'same.json', '{}', 10)
    await call(router, 'post', '/api/spaces/:spaceId/files/versions', { params: { spaceId: 's1' }, body: { name: 'same.json', assetId: a } })
    const res = await call(router, 'post', '/api/spaces/:spaceId/files/versions', { params: { spaceId: 's1' }, body: { name: 'same.json', assetId: a, base: a } })
    expect(res.body.saved).toBe(false)
    expect(res.body.file.versions.map((v) => v.assetId)).toEqual([a])
  })

  it('two saves at the same moment both land (per-space lock)', async () => {
    const a = await store('s1', 'x.txt', 'a', 10)
    const b = await store('s1', 'y.txt', 'b', 10)
    await Promise.all([
      call(router, 'post', '/api/spaces/:spaceId/files/versions', { params: { spaceId: 's1' }, body: { name: 'x.txt', assetId: a } }),
      call(router, 'post', '/api/spaces/:spaceId/files/versions', { params: { spaceId: 's1' }, body: { name: 'y.txt', assetId: b } })
    ])
    const list = await call(router, 'get', '/api/spaces/:spaceId/files', { params: { spaceId: 's1' } })
    expect(list.body.files.map((f) => f.name).sort()).toEqual(['x.txt', 'y.txt'])
  })

  it('a version whose bytes were deleted is left out of the answer, not out of the file', async () => {
    const a = await store('s1', 'gone.txt', 'a', 10)
    const b = await store('s1', 'gone.txt', 'b', 20)
    await call(router, 'post', '/api/spaces/:spaceId/files/versions', { params: { spaceId: 's1' }, body: { name: 'gone.txt', assetId: b, base: a } })
    await fs.rm(path.join(getSpacePaths('s1').assetsDir, a))
    const list = await call(router, 'get', '/api/spaces/:spaceId/files', { params: { spaceId: 's1' } })
    expect(list.body.files[0].versions.map((v) => v.assetId)).toEqual([b])
    const onDisk = await readJson(path.join(tmpRoot, 's1', 'files.json'))
    expect(onDisk.files[0].versions.map((v) => v.assetId)).toEqual([b, a])
  })

  it('a space with no record answers an empty list', async () => {
    const list = await call(router, 'get', '/api/spaces/:spaceId/files', { params: { spaceId: 'empty' } })
    expect(list.body).toEqual({ files: [] })
  })

  it('a file may be called __proto__ without touching the object prototype', async () => {
    const a = await store('s1', '__proto__', 'p', 10)
    const res = await call(router, 'post', '/api/spaces/:spaceId/files/versions', { params: { spaceId: 's1' }, body: { name: '__proto__', assetId: a } })
    expect(res.statusCode).toBe(200)
    expect({}.assetId).toBeUndefined()
  })
})

describe('file record: an upload made outside the editor', () => {
  const post = (body) => call(router, 'post', '/api/spaces/:spaceId/files/versions', { params: { spaceId: 's1' }, body })
  const list = async () => (await call(router, 'get', '/api/spaces/:spaceId/files', { params: { spaceId: 's1' } })).body.files

  it('an upload under a recorded name AFTER its newest version is listed as the newest', async () => {
    const a = await store('s1', 'n.md', 'a', 10)
    const b = await store('s1', 'n.md', 'b', 20)
    await post({ name: 'n.md', assetId: b, base: a }) // savedAt = clock 1_000_001
    const later = await store('s1', 'n.md', 'later', 2_000_000)
    expect((await list())[0].versions.map((v) => v.assetId)).toEqual([later, b, a])
    // a save from the version the editor had open is now a 409 naming the upload
    const mine = await store('s1', 'n.md', 'mine', 2_000_001)
    const refused = await post({ name: 'n.md', assetId: mine, base: b })
    expect(refused.statusCode).toBe(409)
    expect(refused.body.current).toBe(later)
    // the refused bytes are kept aside: never shown as an upload newer than the record
    const files = await list()
    expect(files[0].versions.map((v) => v.assetId)).toEqual([later, b, a])
    expect(files[0].refused).toEqual([mine])
    // saving on top of the newest, on purpose, lands both: the upload and the save
    const ok = await post({ name: 'n.md', assetId: mine, base: later })
    expect(ok.statusCode).toBe(200)
    expect(ok.body.file.versions.map((v) => v.assetId)).toEqual([mine, later, b, a])
    expect(ok.body.file.refused).toEqual([])
  })
})

describe('file record: what it refuses', () => {
  it('refuses bytes stored under another name (400), unless they are a version of it (restore)', async () => {
    const other = await store('s1', 'other.md', 'o', 10)
    const res = await call(router, 'post', '/api/spaces/:spaceId/files/versions', { params: { spaceId: 's1' }, body: { name: 'n.md', assetId: other } })
    expect(res.statusCode).toBe(400)
    await expect(fs.access(path.join(tmpRoot, 's1', 'files.json'))).rejects.toThrow()
  })

  it('a save with no base on a name that has versions is a 409 naming the newest', async () => {
    const a = await store('s1', 'n.md', 'a', 10)
    const b = await store('s1', 'n.md', 'b', 20)
    const res = await call(router, 'post', '/api/spaces/:spaceId/files/versions', { params: { spaceId: 's1' }, body: { name: 'n.md', assetId: b } })
    expect(res.statusCode).toBe(409)
    expect(res.body.current).toBe(a)
  })

  it('History names who saved only when someone is signed in (auth off: nobody)', () => {
    expect(authorOf({ authenticated: true, type: 'disabled', label: 'Auth Disabled' })).toBeNull()
    expect(authorOf({ authenticated: false, label: 'Guest' })).toBeNull()
    expect(authorOf({ authenticated: true, type: 'session', label: 'Ana' })).toBe('Ana')
    expect(authorOf(null)).toBeNull()
  })

  it('refuses bytes that are not stored in this space (404)', async () => {
    const elsewhere = await store('s2', 'a.txt', 'a', 10)
    const res = await call(router, 'post', '/api/spaces/:spaceId/files/versions', { params: { spaceId: 's1' }, body: { name: 'a.txt', assetId: elsewhere } })
    expect(res.statusCode).toBe(404)
  })

  it('refuses a bad asset id or a bad base (400)', async () => {
    expect((await call(router, 'post', '/api/spaces/:spaceId/files/versions', { params: { spaceId: 's1' }, body: { name: 'a.txt', assetId: '../x' } })).statusCode).toBe(400)
    const a = await store('s1', 'a.txt', 'a', 10)
    expect((await call(router, 'post', '/api/spaces/:spaceId/files/versions', { params: { spaceId: 's1' }, body: { name: 'a.txt', assetId: a, base: '../x' } })).statusCode).toBe(400)
  })

  it.each([['folder/name.md'], ['..'], [''], [' lead.md'], ['a\nb'], ['x'.repeat(256)], [42]])('refuses the name %j (400)', async (name) => {
    const a = await store('s1', 'a.txt', 'a', 10)
    const res = await call(router, 'post', '/api/spaces/:spaceId/files/versions', { params: { spaceId: 's1' }, body: { name, assetId: a } })
    expect(res.statusCode).toBe(400)
  })

  it('a read-only space refuses the save before anything is written', async () => {
    const denied = makeFakeRouter()
    const error = Object.assign(new Error('Space is read-only.'), { status: 403 })
    registerFileRoutes(denied, { ensureSpaceWritable: vi.fn().mockRejectedValue(error), getSpacePaths, isValidAssetId, normalizeSpaceId, readJson, writeJson })
    const a = await store('s1', 'a.txt', 'a', 10)
    await expect(call(denied, 'post', '/api/spaces/:spaceId/files/versions', { params: { spaceId: 's1' }, body: { name: 'a.txt', assetId: a } })).rejects.toBe(error)
    await expect(fs.access(path.join(tmpRoot, 's1', 'files.json'))).rejects.toThrow()
  })

  it('names: flat, trimmed, no control characters', () => {
    expect(isValidFileName('Report 2026-12-06.md')).toBe(true)
    expect(isValidFileName('a/b')).toBe(false)
    expect(isValidFileName('a\\b')).toBe(false)
  })
})
