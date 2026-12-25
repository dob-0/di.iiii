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
// a save on top of someone else's newer save is refused, not merged silently, and a
// save is one request: nothing can come between storing its bytes and recording them.

function makeFakeRouter() {
  const routes = {}
  const record = (method) => (p, ...handlers) => { routes[`${method} ${p}`] = handlers }
  return { routes, get: record('get'), post: record('post'), put: record('put'), patch: record('patch'), delete: record('delete'), use: () => {} }
}

const normalizeSpaceId = (value) => {
  const slug = String(value || '').toLowerCase()
  return /^[a-z0-9-]{1,48}$/.test(slug) ? slug : null
}

async function call(router, method, route, { params = {}, body = {}, authState = null, file = undefined } = {}) {
  const handlers = router.routes[`${method} ${route}`]
  const res = {
    statusCode: 200,
    body: undefined,
    status(code) { this.statusCode = code; return this },
    json(payload) { this.body = payload; return this }
  }
  let failure = null
  await handlers[handlers.length - 1]({ params, body, file, baseUrl: '/serverXR', authState }, res, (error) => { failure = error })
  if (failure) throw failure
  return res
}

let tmpRoot
let clock
let router
let getSpacePaths
let tempCount = 0

// multer's part of a save: the bytes in a temp file, as upload.single('file') leaves them
const fakeUpload = { single: () => (req, res, next) => next() }
const tempFile = async (text, mimetype = 'text/plain') => {
  const filePath = path.join(tmpRoot, `upload-${++tempCount}`)
  await fs.writeFile(filePath, text)
  return { path: filePath, mimetype, originalname: 'ignored' }
}
const sha = (text) => crypto.createHash('sha256').update(Buffer.from(text)).digest('hex')
const saveIn = (r, spaceId, name, text, base = null, extra = {}) => tempFile(text, extra.mimetype).then((file) =>
  call(r, 'post', '/api/spaces/:spaceId/files/save', { params: { spaceId }, body: { name, ...(base ? { base } : {}) }, file, authState: extra.authState || null }))
const save = (name, text, base, extra) => saveIn(router, 's1', name, text, base, extra)
const restore = (body) => call(router, 'post', '/api/spaces/:spaceId/files/versions', { params: { spaceId: 's1' }, body })
const list = async (spaceId = 's1') => (await call(router, 'get', '/api/spaces/:spaceId/files', { params: { spaceId } })).body.files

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
    upload: fakeUpload,
    writeJson,
    fileRecord: createFileRecord({ getSpacePaths, readJson, writeJson, now: () => ++clock })
  })
})

afterEach(async () => {
  await fs.rm(tmpRoot, { recursive: true, force: true })
})

describe('file record: a save adds a version, never replaces one', () => {
  it('a save is ONE request: seeds a new name from its uploads, stores the bytes, puts them on top', async () => {
    const first = await store('s1', 'notes.md', '# one\n', 10)
    const second = await store('s1', 'notes.md', '# two\n', 20)
    await store('s1', 'other.md', 'x', 30)

    const res = await save('notes.md', '# three\n', second)
    expect(res.statusCode).toBe(200)
    expect(res.body.saved).toBe(true)
    const saved = sha('# three\n')
    expect(res.body.file.versions.map((v) => v.assetId)).toEqual([saved, second, first])
    expect(res.body.file.versions[0].url).toBe(`/serverXR/api/spaces/s1/assets/${saved}`)
    expect(res.body.file).not.toHaveProperty('refused')
    // the bytes and their meta are in the asset store, the temp file is gone
    const { assetsDir } = getSpacePaths('s1')
    await expect(fs.readFile(path.join(assetsDir, saved), 'utf-8')).resolves.toBe('# three\n')
    expect(await readJson(path.join(assetsDir, `${saved}.json`))).toMatchObject({ id: saved, name: 'notes.md', mimeType: 'text/plain', size: 8 })
    expect((await fs.readdir(tmpRoot)).filter((f) => f.startsWith('upload-'))).toEqual([])

    const files = await list()
    expect(files).toHaveLength(1)
    expect(files[0].name).toBe('notes.md')
    expect(files[0].versions.map((v) => v.assetId)).toEqual([saved, second, first])
  })

  it('a new file: a save with no base on a name nobody has', async () => {
    const res = await save('new.txt', 'hello')
    expect(res.statusCode).toBe(200)
    expect((await list())[0].versions.map((v) => v.assetId)).toEqual([sha('hello')])
  })

  it('restore = the old bytes become newest again; every earlier entry stays', async () => {
    const a = await store('s1', 'table.tsv', 'a\tb\n', 10)
    await save('table.tsv', 'a\tc\n', a)
    const b = sha('a\tc\n')
    const res = await restore({ name: 'table.tsv', assetId: a, base: b })
    expect(res.body.saved).toBe(true)
    expect(res.body.file.versions.map((v) => v.assetId)).toEqual([a, b, a])
    const { assetsDir } = getSpacePaths('s1')
    await expect(fs.readFile(path.join(assetsDir, a), 'utf-8')).resolves.toBe('a\tb\n')
    await expect(fs.readFile(path.join(assetsDir, b), 'utf-8')).resolves.toBe('a\tc\n')
  })

  it('saving the bytes that are already newest changes nothing', async () => {
    const a = await store('s1', 'same.json', '{}', 10)
    const res = await save('same.json', '{}', a, { mimetype: 'application/json' })
    expect(res.body.saved).toBe(false)
    expect(res.body.file.versions.map((v) => v.assetId)).toEqual([a])
  })

  it('two saves at the same moment on two files both land (per-space lock)', async () => {
    await Promise.all([save('x.txt', 'a'), save('y.txt', 'b')])
    expect((await list()).map((f) => f.name).sort()).toEqual(['x.txt', 'y.txt'])
  })

  it('a version whose bytes were deleted is left out of the answer, not out of the file', async () => {
    const a = await store('s1', 'gone.txt', 'a', 10)
    await save('gone.txt', 'b', a)
    const b = sha('b')
    await fs.rm(path.join(getSpacePaths('s1').assetsDir, a))
    expect((await list())[0].versions.map((v) => v.assetId)).toEqual([b])
    const onDisk = await readJson(path.join(tmpRoot, 's1', 'files.json'))
    expect(onDisk.files[0].versions.map((v) => v.assetId)).toEqual([b, a])
  })

  it('a space with no record answers an empty list', async () => {
    const res = await call(router, 'get', '/api/spaces/:spaceId/files', { params: { spaceId: 'empty' } })
    expect(res.body).toEqual({ files: [] })
  })

  it('a file may be called __proto__ without touching the object prototype', async () => {
    const res = await save('__proto__', 'p')
    expect(res.statusCode).toBe(200)
    expect({}.assetId).toBeUndefined()
  })

  it('a save signed in names who saved; auth off names nobody', async () => {
    const res = await save('who.txt', 'a', null, { authState: { authenticated: true, type: 'session', label: 'Ana' } })
    expect(res.body.file.versions[0].by).toBe('Ana')
    expect(authorOf({ authenticated: true, type: 'disabled', label: 'Auth Disabled' })).toBeNull()
    expect(authorOf({ authenticated: false, label: 'Guest' })).toBeNull()
    expect(authorOf(null)).toBeNull()
  })
})

describe('file record: two editors at once', () => {
  it('concurrent saves from the same version: one wins, the other is a 409 naming the winner, and stores nothing', async () => {
    const a = await store('s1', 'n.md', 'a', 10)
    const [one, two] = await Promise.all([
      save('n.md', 'from editor one', a, { authState: { authenticated: true, type: 'session', label: 'One' } }),
      save('n.md', 'from editor two', a, { authState: { authenticated: true, type: 'session', label: 'Two' } })
    ])
    const statuses = [one.statusCode, two.statusCode].sort()
    expect(statuses).toEqual([200, 409])
    const [won, lost] = one.statusCode === 200 ? [one, two] : [two, one]
    const winner = won.body.file.versions[0]
    // the loser hears the winner's bytes, time, size and author
    expect(lost.body.current).toBe(winner.assetId)
    expect(lost.body.newest).toEqual({ assetId: winner.assetId, savedAt: winner.savedAt, size: winner.size, by: winner.by })
    expect(winner.by).toMatch(/^(One|Two)$/)
    // the loser's bytes were never stored: the list has the winner on top, nothing stray
    const loserText = lost === one ? 'from editor one' : 'from editor two'
    await expect(fs.access(path.join(getSpacePaths('s1').assetsDir, sha(loserText)))).rejects.toThrow()
    expect((await list())[0].versions.map((v) => v.assetId)).toEqual([winner.assetId, a])
  })

  it('the loser saves on top of the winner on purpose (base = the winner): both stay in History', async () => {
    const a = await store('s1', 'n.md', 'a', 10)
    await save('n.md', 'theirs', a)
    const refused = await save('n.md', 'mine', a)
    expect(refused.statusCode).toBe(409)
    const ok = await save('n.md', 'mine', refused.body.current)
    expect(ok.statusCode).toBe(200)
    expect(ok.body.file.versions.map((v) => v.assetId)).toEqual([sha('mine'), sha('theirs'), a])
  })

  it('a save whose record cannot be written leaves no stray bytes and nothing newest', async () => {
    const a = await store('s1', 'n.md', 'a', 10)
    const failing = makeFakeRouter()
    const brokenWrite = async (file, data) => {
      if (file.endsWith('files.json')) throw new Error('disk full')
      return writeJson(file, data)
    }
    registerFileRoutes(failing, {
      ensureSpaceWritable: vi.fn().mockResolvedValue({}), getSpacePaths, isValidAssetId, normalizeSpaceId, readJson, upload: fakeUpload, writeJson: brokenWrite,
      fileRecord: createFileRecord({ getSpacePaths, readJson, writeJson: brokenWrite, now: () => ++clock })
    })
    await expect(saveIn(failing, 's1', 'n.md', 'stray?', a)).rejects.toThrow('disk full')
    const { assetsDir } = getSpacePaths('s1')
    expect((await fs.readdir(assetsDir)).sort()).toEqual([a, `${a}.json`].sort())
    expect((await fs.readdir(tmpRoot)).filter((f) => f.startsWith('upload-'))).toEqual([])
    // a working save from the same version is not a 409: nothing stray passes for an upload
    const res = await save('n.md', 'real', a)
    expect(res.statusCode).toBe(200)
    expect(res.body.file.versions.map((v) => v.assetId)).toEqual([sha('real'), a])
  })
})

describe('file record: what a failed or a good save leaves behind', () => {
  it('a failed record write never deletes bytes that were already stored (only their meta was missing)', async () => {
    const a = await store('s1', 'n.md', 'a', 10)
    const { assetsDir } = getSpacePaths('s1')
    // the bytes of 'kept' are on disk with no meta (an earlier half-written upload)
    const kept = sha('kept')
    await fs.writeFile(path.join(assetsDir, kept), 'kept')
    const failing = makeFakeRouter()
    const brokenWrite = async (file, data) => {
      if (file.endsWith('files.json')) throw new Error('disk full')
      return writeJson(file, data)
    }
    registerFileRoutes(failing, {
      ensureSpaceWritable: vi.fn().mockResolvedValue({}), getSpacePaths, isValidAssetId, normalizeSpaceId, readJson, upload: fakeUpload, writeJson: brokenWrite,
      fileRecord: createFileRecord({ getSpacePaths, readJson, writeJson: brokenWrite, now: () => ++clock })
    })
    await expect(saveIn(failing, 's1', 'n.md', 'kept', a)).rejects.toThrow('disk full')
    await expect(fs.readFile(path.join(assetsDir, kept), 'utf-8')).resolves.toBe('kept')
    await expect(fs.access(path.join(assetsDir, `${kept}.json`))).rejects.toThrow()
  })

  it('a save and a restore touch the space (its idle sweep sees it was used); a no-change save does not', async () => {
    const touched = []
    const r = makeFakeRouter()
    registerFileRoutes(r, {
      ensureSpaceWritable: vi.fn().mockResolvedValue({}), getSpacePaths, isValidAssetId, normalizeSpaceId, readJson, upload: fakeUpload, writeJson,
      upsertSpaceMeta: async (spaceId, patch) => { touched.push([spaceId, patch]) },
      fileRecord: createFileRecord({ getSpacePaths, readJson, writeJson, now: () => ++clock })
    })
    const a = await store('s1', 'n.md', 'a', 10)
    expect((await saveIn(r, 's1', 'n.md', 'b', a)).statusCode).toBe(200)
    expect(touched).toEqual([['s1', { touch: true }]])
    expect((await saveIn(r, 's1', 'n.md', 'b', sha('b'))).body.saved).toBe(false)
    expect(touched).toHaveLength(1)
    const back = await call(r, 'post', '/api/spaces/:spaceId/files/versions', { params: { spaceId: 's1' }, body: { name: 'n.md', assetId: a, base: sha('b') } })
    expect(back.statusCode).toBe(200)
    expect(touched).toHaveLength(2)
  })
})

describe('file record: an upload made outside the editor', () => {
  it('an upload under a recorded name AFTER its newest version is listed as the newest; a save from before it is a 409', async () => {
    const a = await store('s1', 'n.md', 'a', 10)
    await save('n.md', 'b', a) // savedAt = clock 1_000_001
    const b = sha('b')
    const later = await store('s1', 'n.md', 'later', 2_000_000)
    expect((await list())[0].versions.map((v) => v.assetId)).toEqual([later, b, a])
    const refused = await save('n.md', 'mine', b)
    expect(refused.statusCode).toBe(409)
    expect(refused.body.current).toBe(later)
    expect((await list())[0].versions.map((v) => v.assetId)).toEqual([later, b, a])
    const ok = await save('n.md', 'mine', later)
    expect(ok.body.file.versions.map((v) => v.assetId)).toEqual([sha('mine'), later, b, a])
  })
})

describe('file record: what it refuses', () => {
  it('a restore of bytes that are not a version of this name (400), nothing written', async () => {
    const other = await store('s1', 'other.md', 'o', 10)
    const res = await restore({ name: 'n.md', assetId: other })
    expect(res.statusCode).toBe(400)
    await expect(fs.access(path.join(tmpRoot, 's1', 'files.json'))).rejects.toThrow()
  })

  it('a save with no base on a name that has versions is a 409 naming the newest', async () => {
    const a = await store('s1', 'n.md', 'a', 10)
    const b = await store('s1', 'n.md', 'b', 20)
    const res = await save('n.md', 'c')
    expect(res.statusCode).toBe(409)
    expect(res.body.current).toBe(b)
    expect(a).not.toBe(b)
  })

  it('a stale restore is a 409 and writes nothing', async () => {
    const a = await store('s1', 'n.txt', 'a', 10)
    await save('n.txt', 'b', a)
    const before = await readJson(path.join(tmpRoot, 's1', 'files.json'))
    const res = await restore({ name: 'n.txt', assetId: a, base: a })
    expect(res.statusCode).toBe(409)
    expect(res.body.current).toBe(sha('b'))
    expect(await readJson(path.join(tmpRoot, 's1', 'files.json'))).toEqual(before)
  })

  it('refuses a restore of bytes not stored in this space (404)', async () => {
    const elsewhere = await store('s2', 'a.txt', 'a', 10)
    expect((await restore({ name: 'a.txt', assetId: elsewhere })).statusCode).toBe(404)
  })

  it('refuses a bad asset id or a bad base (400)', async () => {
    expect((await restore({ name: 'a.txt', assetId: '../x' })).statusCode).toBe(400)
    const a = await store('s1', 'a.txt', 'a', 10)
    expect((await restore({ name: 'a.txt', assetId: a, base: '../x' })).statusCode).toBe(400)
    expect((await save('a.txt', 'b', '../x')).statusCode).toBe(400)
  })

  it('a save that is not text (a picture would skip the upload\'s EXIF scrub) is 415, nothing stored', async () => {
    const res = await save('photo.jpg', 'not really', null, { mimetype: 'image/jpeg' })
    expect(res.statusCode).toBe(415)
    await expect(fs.access(getSpacePaths('s1').assetsDir)).rejects.toThrow()
    expect((await fs.readdir(tmpRoot)).filter((f) => f.startsWith('upload-'))).toEqual([])
  })

  it.each([['folder/name.md'], ['..'], [''], [' lead.md'], ['a\nb'], ['x'.repeat(256)], [42]])('refuses the name %j (400), nothing stored', async (name) => {
    const res = await save(name, 'a')
    expect(res.statusCode).toBe(400)
    await expect(fs.access(path.join(getSpacePaths('s1').assetsDir, sha('a')))).rejects.toThrow()
  })

  it('a read-only space refuses the save before anything is written', async () => {
    const denied = makeFakeRouter()
    const error = Object.assign(new Error('Space is read-only.'), { status: 403 })
    registerFileRoutes(denied, { ensureSpaceWritable: vi.fn().mockRejectedValue(error), getSpacePaths, isValidAssetId, normalizeSpaceId, readJson, upload: fakeUpload, writeJson })
    await expect(saveIn(denied, 's1', 'a.txt', 'a')).rejects.toBe(error)
    await expect(fs.access(path.join(tmpRoot, 's1', 'files.json'))).rejects.toThrow()
    await expect(fs.access(path.join(getSpacePaths('s1').assetsDir, sha('a')))).rejects.toThrow()
    expect((await fs.readdir(tmpRoot)).filter((f) => f.startsWith('upload-'))).toEqual([])
  })

  it('names: flat, trimmed, no control characters', () => {
    expect(isValidFileName('Report 2026-12-06.md')).toBe(true)
    expect(isValidFileName('a/b')).toBe(false)
    expect(isValidFileName('a\\b')).toBe(false)
  })
})
