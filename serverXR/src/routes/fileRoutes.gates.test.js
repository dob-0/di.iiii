// @vitest-environment node
//
// The Files record through the REAL server's gates (index.js): the list of a
// space's files (GET /api/spaces/:id/files) is for the people who work in it —
// the same rule as the asset list (mayListSpaceAssets) — and a save
// (POST /files/save, bytes + version in one request) or a restore
// (POST /files/versions) needs an editor (requireWriteRole). A visitor of a
// PUBLIC space and a viewer are refused. One real server, auth on.

import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { spawnServerUntilReady } from '../testSupport/spawnServer.mjs'

vi.setConfig({ testTimeout: 25_000, hookTimeout: 40_000 })

const SERVER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const SERVER_ENTRY = path.join(SERVER_ROOT, 'src/index.js')

const ADMIN = 'files-admin-token'
const EDITOR = 'files-editor-token' // editor scoped to the space
const VIEWER = 'files-viewer-token' // viewer scoped to the same space

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
let server = null

const startServer = async () => {
    const cwd = await mkdtemp(path.join(os.tmpdir(), 'dii-files-cwd-'))
    const dataRoot = await mkdtemp(path.join(os.tmpdir(), 'dii-files-data-'))
    const { child, port } = await spawnServerUntilReady({ entry: SERVER_ENTRY, cwd, env: {
        ...process.env,
        NODE_ENV: 'production',
        APP_BASE_PATH: '/serverXR',
        DATA_ROOT: dataRoot,
        API_TOKEN: ADMIN,
        EDITOR_API_TOKEN: EDITOR,
        EDITOR_ALLOWED_SPACES: 'open-files',
        VIEWER_API_TOKEN: VIEWER,
        VIEWER_ALLOWED_SPACES: 'open-files',
        REQUIRE_AUTH: 'true',
        CORS_ORIGINS: '*',
        AUTH_SESSION_SECRET: 'files-session-secret',
        AUTH_SESSION_COOKIE_SECURE: 'false',
        AUTH_HUB_URL: 'off'
    } })
    return {
        baseUrl: `http://127.0.0.1:${port}/serverXR`,
        stop: async () => {
            if (child.exitCode === null) {
                child.kill('SIGTERM')
                await Promise.race([new Promise((r) => child.once('exit', r)), wait(3000)])
                if (child.exitCode === null) child.kill('SIGKILL')
            }
            await rm(cwd, { recursive: true, force: true })
            await rm(dataRoot, { recursive: true, force: true })
        }
    }
}

const as = (token) => (token ? { Authorization: `Bearer ${token}` } : {})
const send = (method, pathname, token, body) => fetch(`${server.baseUrl}${pathname}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...as(token) },
    body: body === undefined ? undefined : JSON.stringify(body)
})
const ok = async (response, status = 200) => {
    if (response.status !== status) throw new Error(`expected ${status}, got ${response.status}: ${await response.text()}`)
    return response
}
const upload = async (text, name, token = ADMIN) => {
    const form = new FormData()
    form.append('asset', new Blob([text], { type: 'text/plain' }), name)
    const response = await ok(await fetch(`${server.baseUrl}/api/spaces/open-files/assets`, { method: 'POST', headers: as(token), body: form }))
    return (await response.json()).assetId
}

// a save from the Files editor: one multipart request, bytes + name + base
const saveFile = (text, name, base, token) => {
    const form = new FormData()
    form.append('name', name)
    if (base) form.append('base', base)
    form.append('file', new Blob([text], { type: 'text/plain' }), name)
    return fetch(`${server.baseUrl}/api/spaces/open-files/files/save`, { method: 'POST', headers: as(token), body: form })
}
const assetCount = async () => (await (await ok(await send('GET', '/api/spaces/open-files/assets', ADMIN))).json()).assets?.length

let first = null
let second = null

beforeAll(async () => {
    server = await startServer()
    await ok(await send('POST', '/api/spaces', ADMIN, { label: 'Open Files', slug: 'open-files' }), 201)
    await ok(await send('PATCH', '/api/spaces/open-files', ADMIN, { isPublic: true }))
    first = await upload('one\n', 'notes.md')
    second = await upload('two\n', 'notes.md')
})

afterAll(async () => { await server?.stop() })

describe('Files record behind the real gates', () => {
    it('the space is public: a visitor reads a file by its id', async () => {
        const response = await fetch(`${server.baseUrl}/api/spaces/open-files/assets/${first}`)
        expect(response.status).toBe(200)
    })

    it('a visitor of the public space may not list its files (401)', async () => {
        expect((await send('GET', '/api/spaces/open-files/files')).status).toBe(401)
        expect((await send('GET', '/api/spaces/open-files/assets')).status).toBe(401)
    })

    it('a viewer may not list them either (403)', async () => {
        expect((await send('GET', '/api/spaces/open-files/files', VIEWER)).status).toBe(403)
    })

    it('a viewer may not save (403); nothing is stored or written', async () => {
        const before = await assetCount()
        expect((await saveFile('viewer\n', 'notes.md', second, VIEWER)).status).toBe(403)
        expect((await send('POST', '/api/spaces/open-files/files/versions', VIEWER, { name: 'notes.md', assetId: first, base: second })).status).toBe(403)
        const listed = await (await ok(await send('GET', '/api/spaces/open-files/files', ADMIN))).json()
        expect(listed.files).toEqual([])
        expect(await assetCount()).toBe(before)
    })

    it('a visitor may not save (401); nothing is stored', async () => {
        const before = await assetCount()
        expect((await saveFile('visitor\n', 'notes.md', second, null)).status).toBe(401)
        expect((await send('POST', '/api/spaces/open-files/files/versions', null, { name: 'notes.md', assetId: first, base: second })).status).toBe(401)
        expect(await assetCount()).toBe(before)
    })

    it('the space\'s editor saves in one request; a second save from the same version is a 409 naming the first', async () => {
        const response = await ok(await saveFile('three\n', 'notes.md', second, EDITOR))
        const body = await response.json()
        const saved = body.file.versions[0].assetId
        expect(body.file.versions.map((v) => v.assetId)).toEqual([saved, second, first])
        const stale = await saveFile('four\n', 'notes.md', second, EDITOR)
        expect(stale.status).toBe(409)
        expect((await stale.json()).current).toBe(saved)
        const listed = await (await ok(await send('GET', '/api/spaces/open-files/files', EDITOR))).json()
        expect(listed.files[0].versions.map((v) => v.assetId)).toEqual([saved, second, first])
        // a restore by the editor
        const restored = await (await ok(await send('POST', '/api/spaces/open-files/files/versions', EDITOR, { name: 'notes.md', assetId: first, base: saved }))).json()
        expect(restored.file.versions[0].assetId).toBe(first)
    })
})
