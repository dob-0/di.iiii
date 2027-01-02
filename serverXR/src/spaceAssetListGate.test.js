// @vitest-environment node

import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { spawnServerUntilReady } from './testSupport/spawnServer.mjs'

vi.setConfig({ testTimeout: 25_000, hookTimeout: 40_000 })

// Public check 2026-11-29: GET /api/spaces/<space>/assets listed every upload of
// a space — 104 files over 4 spaces, unused ones included — to anyone. The list is
// now for the people who work in the space (owner, admin, an editor whose scope
// reaches it). A file a project points at is still fetched by its id.

const SERVER_ENTRY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'index.js')
const ADMIN = 'gate-admin-token'
const EDITOR = 'gate-editor-token' // editor of the space
const VIEWER = 'gate-viewer-token' // signed-in viewer of the space

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
let server = null
let assetId = null

const as = (token) => (token ? { Authorization: `Bearer ${token}` } : {})

// One PNG-named upload, exactly the shape the Still window sends.
const stillUpload = (token) => {
    const form = new FormData()
    form.append('asset', new Blob([Uint8Array.from([1, 2, 3, 4])], { type: 'application/octet-stream' }), 'still-scene-2026-10-21T14-03-07.bin')
    return fetch(`${server.baseUrl}/api/projects/door/assets`, { method: 'POST', headers: as(token), body: form })
}

beforeAll(async () => {
    const cwd = await mkdtemp(path.join(os.tmpdir(), 'dii-assetlist-cwd-'))
    const dataRoot = await mkdtemp(path.join(os.tmpdir(), 'dii-assetlist-data-'))
    const { child, port } = await spawnServerUntilReady({ entry: SERVER_ENTRY, cwd, env: {
        ...process.env,
        NODE_ENV: 'production',
        APP_BASE_PATH: '/serverXR',
        DATA_ROOT: dataRoot,
        API_TOKEN: ADMIN,
        EDITOR_API_TOKEN: EDITOR,
        EDITOR_ALLOWED_SPACES: 'show',
        VIEWER_API_TOKEN: VIEWER,
        VIEWER_ALLOWED_SPACES: 'show',
        REQUIRE_AUTH: 'true',
        CORS_ORIGINS: '*',
        AUTH_SESSION_SECRET: 'gate-session-secret',
        AUTH_SESSION_COOKIE_SECURE: 'false',
        AUTH_HUB_URL: 'off'
    } })
    server = {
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
    const post = (url, body) => fetch(`${server.baseUrl}${url}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...as(ADMIN) },
        body: JSON.stringify(body)
    })
    expect((await post('/api/spaces', { label: 'The Show', slug: 'show' })).status).toBe(201)
    const form = new FormData()
    form.append('asset', new Blob([Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], { type: 'image/png' }), 'poster.png')
    const up = await fetch(`${server.baseUrl}/api/spaces/show/assets`, { method: 'POST', headers: as(ADMIN), body: form })
    expect(up.status).toBe(200)
    assetId = (await up.json()).assetId
    expect(assetId).toBeTruthy()
})

afterAll(async () => { await server?.stop() })

const list = (token) => fetch(`${server.baseUrl}/api/spaces/show/assets`, { headers: as(token) })

describe('the list of a space\'s uploads', () => {
    it('is refused for a visitor with no sign-in', async () => {
        expect((await list(null)).status).toBe(401)
    })

    it('is refused for a signed-in viewer of the space', async () => {
        expect((await list(VIEWER)).status).toBe(403)
    })

    it('answers an editor of the space and an admin', async () => {
        for (const token of [EDITOR, ADMIN]) {
            const res = await list(token)
            expect(res.status).toBe(200)
            expect((await res.json()).assets.map((a) => a.id)).toContain(assetId)
        }
    })

    it('still serves one file by its id to anyone who may read the space', async () => {
        expect((await fetch(`${server.baseUrl}/api/spaces/show/assets/${assetId}`, { headers: as(VIEWER) })).status).toBe(200)
    })
})
