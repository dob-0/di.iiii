// @vitest-environment node

import { mkdtemp, mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { spawnServerUntilReady } from './testSupport/spawnServer.mjs'

const require = createRequire(import.meta.url)
const { createAuthSessionValue } = require('./authSession.js')
const { io: ioClient } = require('socket.io-client')

// Every test in this file boots a real serverXR process and talks to it over
// the loopback. Vitest's default 5s per-test budget covers the *machine*, not
// the behavior under test: with the suite running in parallel (or beside a
// second suite -- how this was reproduced) a spawn + listen + first request
// can cross 5s with nothing wrong. Two tests here failed exactly that way at
// 5074ms and 5095ms. spawnServerUntilReady already allows 15s for the boot alone, so
// the per-test budget has to be larger than that or the health wait can never
// finish. Hooks get more again: afterEach stops every server it started.
vi.setConfig({ testTimeout: 25_000, hookTimeout: 40_000 })

const SERVER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SERVER_ENTRY = path.join(SERVER_ROOT, 'src/index.js')

const activeServers = []

const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms))

// Yield until the wall clock has moved on by at least `ms`, without sleeping:
// for tests that need "strictly later than" a timestamp the server just wrote.
const untilClockAdvances = async (ms = 2) => {
    const start = Date.now()
    while (Date.now() < start + ms) await new Promise(resolve => setImmediate(resolve))
}

const startServer = async ({
    nodeEnv = 'test',
    appBasePath = '/serverXR',
    apiToken = 'test-token',
    requireAuth,
    releaseManifest = null,
    // The default install lives in ~/.di, and `send` applies dotfiles:'ignore'
    // to every segment of an absolute path — so a hidden directory anywhere in
    // the data root is a real, shipped condition, not an exotic one.
    hiddenDataRoot = false,
    extraEnv = {}
} = {}) => {
    const sandboxCwd = await mkdtemp(path.join(os.tmpdir(), 'dii-server-cwd-'))
    const sandboxDataRoot = hiddenDataRoot
        ? await mkdtemp(path.join(os.tmpdir(), '.dii-hidden-data-'))
        : await mkdtemp(path.join(os.tmpdir(), 'dii-server-data-'))
    const releaseFilePath = path.join(sandboxDataRoot, 'release.json')

    if (releaseManifest) {
        await writeFile(releaseFilePath, `${JSON.stringify(releaseManifest, null, 2)}\n`)
    }

    const childEnv = {
        ...process.env,
        NODE_ENV: nodeEnv,
        APP_BASE_PATH: appBasePath,
        DATA_ROOT: sandboxDataRoot,
        API_TOKEN: apiToken,
        CORS_ORIGINS: '*',
        // A real production boot now hard-fails if AUTH_SESSION_SECRET falls
        // back to an API token (config.js) — give the fixture a dedicated one
        // so nodeEnv:'production' tests unrelated to that specific guard
        // (CORS, cookie-secure, etc.) don't trip it. Tests that want to
        // exercise the fallback/throw behavior itself unset it via extraEnv.
        AUTH_SESSION_SECRET: 'test-session-secret',
        // The official sign-in hub is built in (authHub.js); a fixture must not
        // reach diiii.xyz from /api/auth/providers. Hub tests stand one up.
        AUTH_HUB_URL: 'off',
        ...(releaseManifest ? { SERVERXR_RELEASE_FILE: releaseFilePath } : {}),
        ...extraEnv
    }

    delete childEnv.SPACES_DIR
    delete childEnv.UPLOADS_DIR

    childEnv.REQUIRE_AUTH = requireAuth === undefined ? '' : String(requireAuth)

    // Ready = the child's own listen line, with EADDRINUSE alone retried on a
    // fresh port: see testSupport/spawnServer.mjs for why a health poll is not
    // enough when contract files run in parallel.
    const { child, port, logs: getLogs } = await spawnServerUntilReady({
        entry: SERVER_ENTRY,
        cwd: sandboxCwd,
        env: childEnv
    })

    const baseUrl = `http://127.0.0.1:${port}${appBasePath || ''}`
    const stop = async () => {
        if (child.exitCode === null) {
            child.kill('SIGTERM')
            const exited = await Promise.race([
                new Promise(resolve => child.once('exit', resolve)),
                wait(3000).then(() => false)
            ])
            if (exited === false && child.exitCode === null) {
                child.kill('SIGKILL')
                await new Promise(resolve => child.once('exit', resolve))
            }
        }
        await rm(sandboxCwd, { recursive: true, force: true })
        await rm(sandboxDataRoot, { recursive: true, force: true })
    }

    // One request, no loop: proves the routes answer, not just the socket.
    const health = await fetch(`${baseUrl}/api/health`)
    if (!health.ok) throw new Error(`Health answered ${health.status}.\n${getLogs()}`)

    const handle = {
        baseUrl,
        dataRoot: sandboxDataRoot,
        apiToken,
        logs: getLogs,
        stop
    }
    activeServers.push(handle)
    return handle
}

const withAuth = (token) => ({
    Authorization: `Bearer ${token}`
})

const createServerProject = async (server, spaceId, {
    title = 'Live Project',
    slug = 'live-project',
    source = 'studio-v3',
    visibility
} = {}) => {
    const response = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/projects`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...withAuth(server.apiToken)
        },
        body: JSON.stringify({ title, slug, source, ...(visibility ? { visibility } : {}) })
    })
    expect(response.status).toBe(201)
    const payload = await response.json()
    return payload.project
}

const createReadOnlySpace = async (server, spaceId = 'locked-space') => {
    const response = await fetch(`${server.baseUrl}/api/spaces`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
        body: JSON.stringify({ slug: spaceId, label: 'Locked Space', permanent: true, allowEdits: false })
    })
    expect(response.status).toBe(201)
    return spaceId
}

const createSpaceWithScene = async (server, {
    spaceId = 'asset-space',
    scene
} = {}) => {
    const createRes = await fetch(`${server.baseUrl}/api/spaces`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
        body: JSON.stringify({ slug: spaceId, label: 'Asset Space', permanent: true })
    })
    expect(createRes.status).toBe(201)
    if (scene) {
        const sceneRes = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/scene`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify(scene)
        })
        expect(sceneRes.status).toBe(200)
    }
    return spaceId
}

// Accounts only ever come from an OAuth callback, which a spawned fixture can't
// perform — seed the row straight into the server's DB and mint the cookie its
// own signer would have produced (startServer pins AUTH_SESSION_SECRET).
const SESSION_SECRET = 'test-session-secret'

const seedAccount = (server, id) => {
    const db = new DatabaseSync(path.join(server.dataRoot, 'di.db'))
    const now = Date.now()
    db.prepare(`
        INSERT INTO users (id, provider, provider_id, email, display_name, role, spaces, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, 'github', id, `${id}@example.com`, id, 'editor', '[]', now, now)
    db.close()
}

const mintSessionCookie = (subject) => {
    const { value } = createAuthSessionValue({
        secret: SESSION_SECRET,
        session: { subject, label: subject, role: 'editor', spaces: [], tokenVersion: 0 }
    })
    return `dii_serverxr_session=${value}`
}

// Socket.IO carries the same session cookie as the HTTP routes, so it needs the
// same revocation check — the client half follows meshHub.test.js, the server
// half is the real spawned process, which is what makes the wiring at the
// initializeSocket call site part of what this exercises.
const connectSocket = (server, cookie) => new Promise((resolve) => {
    const url = new URL(server.baseUrl)
    const socket = ioClient(url.origin, {
        path: `${url.pathname}/socket.io`,
        transports: ['websocket'],
        reconnection: false,
        extraHeaders: { Cookie: cookie }
    })
    const settle = (outcome) => {
        clearTimeout(timer)
        socket.close()
        resolve(outcome)
    }
    const timer = setTimeout(() => settle({ connected: false, error: 'timeout' }), 5000)
    socket.on('connect', () => settle({ connected: true, error: null }))
    socket.on('connect_error', (error) => settle({ connected: false, error: error.message }))
})

const readSession = async (server, cookie) => {
    const response = await fetch(`${server.baseUrl}/api/auth/session`, { headers: { Cookie: cookie } })
    expect(response.status).toBe(200)
    return response.json()
}

afterEach(async () => {
    await Promise.all(activeServers.splice(0).map(server => server.stop()))
})

describe('server write contracts', () => {
    // The layers decision, 2026-09-23, unit 1: a space card says what the space
    // holds — but only to someone who may enter it. A stranger looking at a
    // public space learns nothing about its drafts.
    it('the space list counts a space\'s projects only for a caller who may enter it', async () => {
        const server = await startServer({ nodeEnv: 'production' })
        const admin = { 'Content-Type': 'application/json', ...withAuth(server.apiToken) }
        expect((await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST', headers: admin, body: JSON.stringify({ label: 'Counted', slug: 'counted' })
        })).status).toBe(201)
        for (const slug of ['one-piece', 'two-piece']) {
            expect((await fetch(`${server.baseUrl}/api/spaces/counted/projects`, {
                method: 'POST', headers: admin, body: JSON.stringify({ title: slug, slug })
            })).status).toBe(201)
        }
        expect((await fetch(`${server.baseUrl}/api/projects/two-piece/shelf`, {
            method: 'PATCH', headers: admin, body: JSON.stringify({ state: 'draft' })
        })).ok).toBe(true)
        expect((await fetch(`${server.baseUrl}/api/spaces/counted`, {
            method: 'PATCH', headers: admin, body: JSON.stringify({ isPublic: true })
        })).status).toBe(200)

        const asAdmin = (await (await fetch(`${server.baseUrl}/api/spaces`, { headers: admin })).json())
            .spaces.find((space) => space.id === 'counted')
        expect(asAdmin).toMatchObject({ projectCount: 2, publishedCount: 1 })

        const asStranger = (await (await fetch(`${server.baseUrl}/api/spaces`)).json())
            .spaces.find((space) => space.id === 'counted')
        expect(asStranger).toBeTruthy()
        expect(asStranger.projectCount).toBeUndefined()
        expect(asStranger.publishedCount).toBeUndefined()
    })

    // Marketing audit 2026-10-21, G23: a space's one line for visitors is set
    // by its owner, listed with the space, and is what its share card says.
    it('a space\'s blurb is saved, listed, cleared, refused when too long, and is its card\'s description', async () => {
        const server = await startServer({ nodeEnv: 'production' })
        const admin = { 'Content-Type': 'application/json', ...withAuth(server.apiToken) }
        expect((await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST', headers: admin, body: JSON.stringify({ label: 'Told', slug: 'told', isPublic: true })
        })).status).toBe(201)
        const patch = (body) => fetch(`${server.baseUrl}/api/spaces/told`, { method: 'PATCH', headers: admin, body: JSON.stringify(body) })
        const listed = async () => (await (await fetch(`${server.baseUrl}/api/spaces`)).json()).spaces.find((s) => s.id === 'told')

        const saved = await patch({ blurb: '  Films made\n by   children.  ', isPublic: true })
        expect(saved.status).toBe(200)
        expect((await listed()).blurb).toBe('Films made by children.')

        const card = await (await fetch(`${server.baseUrl}/og/told`)).text()
        expect(card).toContain('<meta property="og:description" content="Films made by children.">')

        expect((await patch({ blurb: 'x'.repeat(161) })).status).toBe(400)
        expect((await patch({ blurb: 42 })).status).toBe(400)
        expect((await listed()).blurb).toBe('Films made by children.')
        // Another field written later must not wipe it.
        expect((await patch({ label: 'Told again' })).status).toBe(200)
        expect((await listed()).blurb).toBe('Films made by children.')

        expect((await patch({ blurb: '' })).status).toBe(200)
        expect((await listed()).blurb).toBeNull()
    })

    it('requires auth by default in production when REQUIRE_AUTH is unset', async () => {
        const server = await startServer({ nodeEnv: 'production' })

        const unauthenticated = await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ label: 'Prod Space', slug: 'prod-space' })
        })
        expect(unauthenticated.status).toBe(401)

        const authenticated = await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...withAuth(server.apiToken)
            },
            body: JSON.stringify({ label: 'Prod Space', slug: 'prod-space' })
        })
        expect(authenticated.status).toBe(201)
    })

    it('accepts signed auth session cookies for production writes', async () => {
        const server = await startServer({
            nodeEnv: 'production',
            extraEnv: {
                AUTH_SESSION_COOKIE_SECURE: 'false'
            }
        })

        const login = await fetch(`${server.baseUrl}/api/auth/session`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: server.apiToken })
        })
        expect(login.status).toBe(200)
        const loginPayload = await login.json()
        expect(loginPayload.authenticated).toBe(true)

        const setCookie = login.headers.get('set-cookie') || ''
        expect(setCookie).toContain('dii_serverxr_session=')
        expect(setCookie).toContain('HttpOnly')
        expect(setCookie).toContain('SameSite=Lax')

        const cookie = setCookie.split(';')[0]
        const sessionStatus = await fetch(`${server.baseUrl}/api/auth/session`, {
            headers: { Cookie: cookie }
        })
        expect(sessionStatus.status).toBe(200)
        await expect(sessionStatus.json()).resolves.toMatchObject({
            requireAuth: true,
            authenticated: true,
            type: 'session',
            role: 'admin',
            subject: 'legacy-admin'
        })

        const created = await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Cookie: cookie
            },
            body: JSON.stringify({ label: 'Cookie Space', slug: 'cookie-space' })
        })
        expect(created.status).toBe(201)
    })

    it('limits editor credentials to allowed spaces and reserves space management for admins', async () => {
        const editorToken = 'editor-token'
        const server = await startServer({
            nodeEnv: 'production',
            extraEnv: {
                AUTH_SESSION_COOKIE_SECURE: 'false',
                EDITOR_API_TOKEN: editorToken,
                EDITOR_ALLOWED_SPACES: 'role-space'
            }
        })

        const createSpaceResponse = await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...withAuth(server.apiToken)
            },
            body: JSON.stringify({ label: 'Role Space', slug: 'role-space' })
        })
        expect(createSpaceResponse.status).toBe(201)

        const createOtherSpaceResponse = await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...withAuth(server.apiToken)
            },
            body: JSON.stringify({ label: 'Other Space', slug: 'other-space' })
        })
        expect(createOtherSpaceResponse.status).toBe(201)

        const editorProjectResponse = await fetch(`${server.baseUrl}/api/spaces/role-space/projects`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...withAuth(editorToken)
            },
            body: JSON.stringify({ title: 'Editor Project', slug: 'editor-project', source: 'studio-v3' })
        })
        expect(editorProjectResponse.status).toBe(201)

        const otherProject = await createServerProject(server, 'other-space', {
            title: 'Other Project',
            slug: 'other-project'
        })

        const deniedOtherSpaceWrite = await fetch(`${server.baseUrl}/api/spaces/other-space/projects`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...withAuth(editorToken)
            },
            body: JSON.stringify({ title: 'Blocked Project', slug: 'blocked-project', source: 'studio-v3' })
        })
        expect(deniedOtherSpaceWrite.status).toBe(403)
        await expect(deniedOtherSpaceWrite.json()).resolves.toMatchObject({
            error: 'Space access denied.',
            requiredSpaceId: 'other-space',
            allowedSpaces: ['role-space']
        })

        // The open-a-file exemption must not depend on the query string.
        const deniedViaQuery = await fetch(`${server.baseUrl}/api/spaces/other-space/projects?x=/api/spaces/bundle`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...withAuth(editorToken)
            },
            body: JSON.stringify({ title: 'Query Project', slug: 'query-project', source: 'studio-v3' })
        })
        expect(deniedViaQuery.status).toBe(403)
        await expect(deniedViaQuery.json()).resolves.toMatchObject({
            error: 'Space access denied.',
            requiredSpaceId: 'other-space'
        })

        const deniedOtherProjectWrite = await fetch(`${server.baseUrl}/api/projects/${otherProject.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                ...withAuth(editorToken)
            },
            body: JSON.stringify({ title: 'Blocked Rename' })
        })
        expect(deniedOtherProjectWrite.status).toBe(403)
        await expect(deniedOtherProjectWrite.json()).resolves.toMatchObject({
            error: 'Space access denied.',
            requiredSpaceId: 'other-space',
            allowedSpaces: ['role-space']
        })

        // Regression: /api/sync/spaces/:spaceId/* must enforce the same
        // per-space scope as /api/spaces/:spaceId — it previously had no
        // middleware setting req.requiredSpaceId, so canAccessSpace(state, null)
        // treated it as scope-exempt and any editor could push/pull any space.
        const deniedSyncPush = await fetch(`${server.baseUrl}/api/sync/spaces/other-space/push`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...withAuth(editorToken)
            }
        })
        expect(deniedSyncPush.status).toBe(403)
        await expect(deniedSyncPush.json()).resolves.toMatchObject({
            error: 'Space access denied.',
            requiredSpaceId: 'other-space',
            allowedSpaces: ['role-space']
        })

        const deniedSyncPull = await fetch(`${server.baseUrl}/api/sync/spaces/other-space/pull`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...withAuth(editorToken)
            }
        })
        expect(deniedSyncPull.status).toBe(403)
        await expect(deniedSyncPull.json()).resolves.toMatchObject({
            error: 'Space access denied.',
            requiredSpaceId: 'other-space',
            allowedSpaces: ['role-space']
        })

        // Space creation is open to signed-in accounts (governed by the free-tier
        // quota), but an API-token identity is not a session account, so it is
        // still blocked — now with an account-required error rather than admin-role.
        const deniedCreate = await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...withAuth(editorToken)
            },
            body: JSON.stringify({ label: 'Denied Space', slug: 'denied-space' })
        })
        expect(deniedCreate.status).toBe(403)
        await expect(deniedCreate.json()).resolves.toMatchObject({
            code: 'auth_required'
        })

        const editorLogin = await fetch(`${server.baseUrl}/api/auth/session`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: editorToken })
        })
        expect(editorLogin.status).toBe(200)
        await expect(editorLogin.json()).resolves.toMatchObject({
            authenticated: true,
            role: 'editor',
            subject: 'editor',
            spaces: ['role-space']
        })
        const editorCookie = (editorLogin.headers.get('set-cookie') || '').split(';')[0]

        const deniedPublish = await fetch(`${server.baseUrl}/api/spaces/role-space`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Cookie: editorCookie
            },
            body: JSON.stringify({ publishedProjectId: 'editor-project' })
        })
        // In scope, but not the owner (the space was created by the admin API
        // token, so it has no ownerUserId) — space management is owner-or-admin.
        expect(deniedPublish.status).toBe(403)
        await expect(deniedPublish.json()).resolves.toMatchObject({
            error: 'Only the space owner or an admin can manage this space.'
        })

        const deniedDelete = await fetch(`${server.baseUrl}/api/projects/editor-project`, {
            method: 'DELETE',
            headers: {
                'Content-Type': 'application/json',
                ...withAuth(editorToken)
            }
        })
        expect(deniedDelete.status).toBe(403)
        await expect(deniedDelete.json()).resolves.toMatchObject({
            error: 'Admin role required.',
            requiredRole: 'admin',
            currentRole: 'editor'
        })

        const editorSession = await fetch(`${server.baseUrl}/api/auth/session`, {
            headers: { Cookie: editorCookie }
        })
        expect(editorSession.status).toBe(200)
        await expect(editorSession.json()).resolves.toMatchObject({
            requireAuth: true,
            authenticated: true,
            type: 'session',
            role: 'editor',
            subject: 'editor',
            spaces: ['role-space']
        })

        const mixedSessionAndTokenStatus = await fetch(`${server.baseUrl}/api/auth/session`, {
            headers: {
                Cookie: editorCookie,
                ...withAuth(server.apiToken)
            }
        })
        expect(mixedSessionAndTokenStatus.status).toBe(200)
        await expect(mixedSessionAndTokenStatus.json()).resolves.toMatchObject({
            authenticated: true,
            type: 'session',
            role: 'editor',
            subject: 'editor',
            spaces: ['role-space']
        })

        const mixedSessionAndAdminTokenWrite = await fetch(`${server.baseUrl}/api/spaces/role-space`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Cookie: editorCookie,
                ...withAuth(server.apiToken)
            },
            body: JSON.stringify({ publishedProjectId: null })
        })
        expect(mixedSessionAndAdminTokenWrite.status).toBe(403)
        await expect(mixedSessionAndAdminTokenWrite.json()).resolves.toMatchObject({
            error: 'Only the space owner or an admin can manage this space.'
        })

        const adminDelete = await fetch(`${server.baseUrl}/api/projects/editor-project`, {
            method: 'DELETE',
            headers: withAuth(server.apiToken)
        })
        expect(adminDelete.status).toBe(200)
        await expect(adminDelete.json()).resolves.toMatchObject({ ok: true })
    })

    it('lets a signed-in account create spaces up to the free limit, then blocks more', async () => {
        const editorToken = 'quota-editor-token'
        const server = await startServer({
            nodeEnv: 'production',
            extraEnv: {
                AUTH_SESSION_COOKIE_SECURE: 'false',
                EDITOR_API_TOKEN: editorToken,
                EDITOR_ALLOWED_SPACES: 'seed-space',
                FREE_SPACE_LIMIT: '2'
            }
        })

        // An API-token identity is not a signed-in account — blocked.
        const tokenCreate = await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...withAuth(editorToken) },
            body: JSON.stringify({ label: 'Token Space', slug: 'token-space' })
        })
        expect(tokenCreate.status).toBe(403)
        await expect(tokenCreate.json()).resolves.toMatchObject({ code: 'auth_required' })

        // Log the editor into a session, then create within the quota.
        const login = await fetch(`${server.baseUrl}/api/auth/session`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: editorToken })
        })
        expect(login.status).toBe(200)
        const cookie = (login.headers.get('set-cookie') || '').split(';')[0]

        const create = (slug) => fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: cookie },
            body: JSON.stringify({ label: slug, slug })
        })

        expect((await create('quota-one')).status).toBe(201)
        expect((await create('quota-two')).status).toBe(201)

        const third = await create('quota-three')
        expect(third.status).toBe(403)
        await expect(third.json()).resolves.toMatchObject({ code: 'space_limit', limit: 2, owned: 2 })

        const status = await fetch(`${server.baseUrl}/api/auth/session`, { headers: { Cookie: cookie } })
        await expect(status.json()).resolves.toMatchObject({
            spaceLimit: 2,
            ownedSpaceCount: 2,
            canCreateSpace: false
        })
    })

    it('lets a space owner self-manage their space, but keeps admin-only fields and others\' spaces off-limits', async () => {
        const editorToken = 'owner-editor-token'
        const server = await startServer({
            nodeEnv: 'production',
            extraEnv: {
                AUTH_SESSION_COOKIE_SECURE: 'false',
                EDITOR_API_TOKEN: editorToken,
                // Token-login sessions are not DB users, so the on-create scope
                // grant can't reach them — pre-scope the owned space instead.
                EDITOR_ALLOWED_SPACES: 'admin-space,owned-space'
            }
        })

        // Space created by the admin API token — no ownerUserId.
        const adminSpace = await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ label: 'Admin Space', slug: 'admin-space' })
        })
        expect(adminSpace.status).toBe(201)

        const login = await fetch(`${server.baseUrl}/api/auth/session`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: editorToken })
        })
        expect(login.status).toBe(200)
        const cookie = (login.headers.get('set-cookie') || '').split(';')[0]

        // The session account creates a space and becomes its owner.
        const created = await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: cookie },
            body: JSON.stringify({ label: 'Mine', slug: 'owned-space' })
        })
        expect(created.status).toBe(201)

        // GET /api/spaces reports isOwner per requester.
        const listed = await fetch(`${server.baseUrl}/api/spaces`, { headers: { Cookie: cookie } })
        const { spaces } = await listed.json()
        const bySlug = Object.fromEntries(spaces.map(space => [space.id, space.isOwner]))
        expect(bySlug['owned-space']).toBe(true)
        expect(bySlug['admin-space']).toBe(false)

        // Owner self-service: rename, visibility, publish target.
        const ownerProject = await createServerProject(server, 'owned-space', { title: 'Own Project', slug: 'own-project' })
        const patched = await fetch(`${server.baseUrl}/api/spaces/owned-space`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', Cookie: cookie },
            body: JSON.stringify({ label: 'Renamed Mine', isPublic: true, publishedProjectId: ownerProject.id })
        })
        expect(patched.status).toBe(200)
        await expect(patched.json()).resolves.toMatchObject({
            space: { label: 'Renamed Mine', isPublic: true, publishedProjectId: ownerProject.id }
        })

        // kind/permanent change platform behavior — admin-only even for the owner.
        const deniedKind = await fetch(`${server.baseUrl}/api/spaces/owned-space`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', Cookie: cookie },
            body: JSON.stringify({ permanent: true })
        })
        expect(deniedKind.status).toBe(403)
        await expect(deniedKind.json()).resolves.toMatchObject({
            error: 'Only an admin can change kind or permanent.'
        })

        // Someone else's space stays off-limits even in scope.
        const deniedOther = await fetch(`${server.baseUrl}/api/spaces/admin-space`, {
            method: 'DELETE',
            headers: { Cookie: cookie }
        })
        expect(deniedOther.status).toBe(403)
        await expect(deniedOther.json()).resolves.toMatchObject({
            error: 'Only the space owner or an admin can manage this space.'
        })

        // Owner deletes their own project, then their own space.
        const deletedProject = await fetch(`${server.baseUrl}/api/projects/${ownerProject.id}`, {
            method: 'DELETE',
            headers: { Cookie: cookie }
        })
        expect(deletedProject.status).toBe(200)

        const deletedSpace = await fetch(`${server.baseUrl}/api/spaces/owned-space`, {
            method: 'DELETE',
            headers: { Cookie: cookie }
        })
        expect(deletedSpace.status).toBe(200)
        await expect(deletedSpace.json()).resolves.toMatchObject({ ok: true })
    })

    // Ownership used to be write-once — set from the creating session and
    // reachable by no other route. Every space provisioned by an API token (how
    // the linked repos sync theirs) was born ownerless and could never be
    // adopted, so owner-gated actions all fell through to global admin.
    it('lets an admin assign and clear the owner of an already-created space', async () => {
        const editorToken = 'adopt-editor-token'
        const server = await startServer({
            nodeEnv: 'production',
            extraEnv: {
                AUTH_SESSION_COOKIE_SECURE: 'false',
                EDITOR_API_TOKEN: editorToken,
                EDITOR_ALLOWED_SPACES: 'orphan-space,mine-space'
            }
        })

        // Provisioned by an API token: no session, therefore no owner.
        const created = await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ label: 'Orphan', slug: 'orphan-space' })
        })
        expect(created.status).toBe(201)
        await expect(created.json()).resolves.toMatchObject({ space: { ownerUserId: null } })

        // Handing someone a space is a grant, not a preference — editors can't.
        const login = await fetch(`${server.baseUrl}/api/auth/session`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: editorToken })
        })
        const cookie = (login.headers.get('set-cookie') || '').split(';')[0]
        const mine = await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: cookie },
            body: JSON.stringify({ label: 'Mine', slug: 'mine-space' })
        })
        expect(mine.status).toBe(201)
        // Owning a space does not let you give it away.
        const denied = await fetch(`${server.baseUrl}/api/spaces/mine-space`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', Cookie: cookie },
            body: JSON.stringify({ ownerUserId: 'somebody' })
        })
        expect(denied.status).toBe(403)
        await expect(denied.json()).resolves.toMatchObject({
            error: 'Only an admin can change the owner of a space.'
        })

        // An id that belongs to no account is a typo, not a new owner.
        const unknown = await fetch(`${server.baseUrl}/api/spaces/orphan-space`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ ownerUserId: 'no-such-user' })
        })
        expect(unknown.status).toBe(404)
        await expect(unknown.json()).resolves.toMatchObject({ error: 'Owner account not found.' })

        // A guest subject is a cookie, not an account.
        const guestOwner = await fetch(`${server.baseUrl}/api/spaces/orphan-space`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ ownerUserId: 'guest:abc123' })
        })
        expect(guestOwner.status).toBe(400)
        await expect(guestOwner.json()).resolves.toMatchObject({
            error: 'A guest identity cannot own a space.'
        })

        // Explicit null is the release valve: a space can be returned to the
        // platform without deleting it.
        const cleared = await fetch(`${server.baseUrl}/api/spaces/orphan-space`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ ownerUserId: null })
        })
        expect(cleared.status).toBe(200)
        await expect(cleared.json()).resolves.toMatchObject({ space: { ownerUserId: null } })

        // An unrelated PATCH must not clear ownership as a side effect.
        const renamed = await fetch(`${server.baseUrl}/api/spaces/orphan-space`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ label: 'Still Orphan' })
        })
        expect(renamed.status).toBe(200)
        await expect(renamed.json()).resolves.toMatchObject({
            space: { label: 'Still Orphan', ownerUserId: null }
        })
    })

    // A CODE space's piece is React in src/, so it has no project document and
    // nowhere on the server to keep what its author tunes. The algovrithm
    // Director could save only through a Vite dev-server middleware: openable
    // on the live site, unsavable from it.
    it('keeps a small settings blob per space, bounded and shaped', async () => {
        const server = await startServer({ nodeEnv: 'production' })
        const auth = { 'Content-Type': 'application/json', ...withAuth(server.apiToken) }

        await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST', headers: auth,
            body: JSON.stringify({ label: 'Code Space', slug: 'code-space' })
        })

        // Never tuned reads as {}, not 404 — callers need no "not yet" case.
        const empty = await fetch(`${server.baseUrl}/api/spaces/code-space/settings`, { headers: withAuth(server.apiToken) })
        expect(empty.status).toBe(200)
        await expect(empty.json()).resolves.toEqual({ settings: {} })

        const timing = { algovrithm: { timing: { 's01-white-tunnel': { startSec: 0, endSec: 6.2 } } } }
        const saved = await fetch(`${server.baseUrl}/api/spaces/code-space/settings`, {
            method: 'PUT', headers: auth, body: JSON.stringify({ settings: timing })
        })
        expect(saved.status).toBe(200)
        const read = await fetch(`${server.baseUrl}/api/spaces/code-space/settings`, { headers: withAuth(server.apiToken) })
        await expect(read.json()).resolves.toEqual({ settings: timing })

        // An array is an object to typeof and would round-trip as a shape no
        // reader expects.
        const asArray = await fetch(`${server.baseUrl}/api/spaces/code-space/settings`, {
            method: 'PUT', headers: auth, body: JSON.stringify({ settings: [1, 2, 3] })
        })
        expect(asArray.status).toBe(400)

        // Arbitrary JSON with no ceiling is a way to fill a disk.
        const huge = await fetch(`${server.baseUrl}/api/spaces/code-space/settings`, {
            method: 'PUT', headers: auth, body: JSON.stringify({ settings: { blob: 'x'.repeat(70_000) } })
        })
        expect(huge.status).toBe(413)

        // The rejected writes changed nothing.
        const after = await fetch(`${server.baseUrl}/api/spaces/code-space/settings`, { headers: withAuth(server.apiToken) })
        await expect(after.json()).resolves.toEqual({ settings: timing })

        const missing = await fetch(`${server.baseUrl}/api/spaces/no-such-space/settings`, { headers: withAuth(server.apiToken) })
        expect(missing.status).toBe(404)
    })

    it('gives every session the communal open space plus one private sandbox', async () => {
        const server = await startServer({
            nodeEnv: 'production',
            extraEnv: {
                AUTH_SESSION_COOKIE_SECURE: 'false',
                GUEST_SPACES: ''
            }
        })

        // Fresh anonymous visitor → guest session scoped to the open space
        // plus a private sandbox.
        const guest = await fetch(`${server.baseUrl}/api/auth/session`)
        expect(guest.status).toBe(200)
        const guestState = await guest.json()
        expect(guestState).toMatchObject({ authenticated: true, type: 'guest', role: 'editor', openSpaceId: 'open' })
        expect(guestState.spaces).toHaveLength(2)
        expect(guestState.spaces[0]).toBe('open')
        expect(guestState.spaces[1]).toMatch(/^sandbox-/)
        expect(guestState.sandboxSpaceId).toBe(guestState.spaces[1])
        const guestCookie = (guest.headers.get('set-cookie') || '').split(';')[0]

        // Two guests share the open space but never a sandbox.
        const secondGuest = await fetch(`${server.baseUrl}/api/auth/session`)
        const secondState = await secondGuest.json()
        expect(secondState.spaces[0]).toBe('open')
        expect(secondState.spaces[1]).not.toBe(guestState.spaces[1])

        // The open space is ensured at boot — public, communal, sweep-proof —
        // and guests can write to it.
        const openMeta = await fetch(`${server.baseUrl}/api/spaces/open`, { headers: { Cookie: guestCookie } })
        expect(openMeta.status).toBe(200)
        await expect(openMeta.json()).resolves.toMatchObject({ space: { kind: 'global', isPublic: true } })
        const openWrite = await fetch(`${server.baseUrl}/api/spaces/open/scene`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', Cookie: guestCookie },
            body: JSON.stringify({ objects: [{ id: 'guest-cube' }], assets: [] })
        })
        expect(openWrite.status).toBe(200)

        // The shared jam project is ensured with the space — the door never
        // opens onto an empty project hub.
        const jam = await fetch(`${server.baseUrl}/api/projects/open-jam`, { headers: { Cookie: guestCookie } })
        expect(jam.status).toBe(200)
        await expect(jam.json()).resolves.toMatchObject({ project: { id: 'open-jam', spaceId: 'open' } })

        // Guests cannot create named spaces.
        const guestCreate = await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: guestCookie },
            body: JSON.stringify({ label: 'Guest Space', slug: 'guest-space' })
        })
        expect(guestCreate.status).toBe(403)
        await expect(guestCreate.json()).resolves.toMatchObject({ code: 'auth_required' })

        // Issuing sessions alone writes nothing: sandboxes are provisioned
        // lazily on first access, so pure viewers never mint spaces.
        const sandboxId = guestState.spaces[1]
        const adminListBefore = await fetch(`${server.baseUrl}/api/spaces`, { headers: withAuth(server.apiToken) })
        const beforeIds = (await adminListBefore.json()).spaces.map((s) => s.id)
        expect(beforeIds).toContain('open')
        expect(beforeIds.some((id) => id.startsWith('sandbox-'))).toBe(false)

        // The guest still sees their own sandbox card (synthesized until provisioned).
        const guestList = await fetch(`${server.baseUrl}/api/spaces`, { headers: { Cookie: guestCookie } })
        const guestSpaces = (await guestList.json()).spaces
        expect(guestSpaces.some((s) => s.id === sandboxId && s.kind === 'sandbox')).toBe(true)

        // First real access provisions the sandbox for its own session…
        const scene = await fetch(`${server.baseUrl}/api/spaces/${sandboxId}/scene`, { headers: { Cookie: guestCookie } })
        expect(scene.status).toBe(200)
        const provisioned = await fetch(`${server.baseUrl}/api/spaces/${sandboxId}`, { headers: withAuth(server.apiToken) })
        expect(provisioned.status).toBe(200)
        await expect(provisioned.json()).resolves.toMatchObject({ space: { kind: 'sandbox', label: 'Guest Sandbox' } })

        // …while a stranger requesting an unprovisioned sandbox id mints nothing.
        const strangerProbe = await fetch(`${server.baseUrl}/api/spaces/${secondState.spaces[1]}`, { headers: withAuth(server.apiToken) })
        expect(strangerProbe.status).toBe(404)

        // Even once provisioned, sandboxes stay out of everyone else's
        // directory — the admin gets the collapsed summary instead of cards.
        const adminListAfter = await fetch(`${server.baseUrl}/api/spaces`, { headers: withAuth(server.apiToken) })
        const adminAfter = await adminListAfter.json()
        expect(adminAfter.spaces.some((s) => s.id.startsWith('sandbox-'))).toBe(false)
        expect(adminAfter.sandboxSummary).toMatchObject({ total: 1 })

        // Admin repoints the open space → new guests land there, sandbox still private.
        const sharedSpace = await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ label: 'Shared Main', slug: 'shared-main' })
        })
        expect(sharedSpace.status).toBe(201)
        const configPatch = await fetch(`${server.baseUrl}/api/config`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ globalSpaceId: 'shared-main' })
        })
        expect(configPatch.status).toBe(200)

        const sharedGuest = await fetch(`${server.baseUrl}/api/auth/session`)
        const sharedState = await sharedGuest.json()
        expect(sharedState.type).toBe('guest')
        expect(sharedState.spaces[0]).toBe('shared-main')
        expect(sharedState.spaces[1]).toMatch(/^sandbox-/)
    })

    // The cookie the browser keeps and the expiry the signed payload claims are
    // two different numbers, and they used to disagree: setAuthSessionCookie
    // always stamped the 12h account ttl while guest sessions were minted for
    // GUEST_SESSION_TTL_MS (a week). The browser dropped the cookie overnight,
    // so every returning guest was a brand-new subject — new sandbox, and any
    // space an invite had granted them gone with it. A six-day workshop lost a
    // room of people's work every night. Both numbers, both directions.
    it('stamps every session cookie with the ttl its own payload claims', async () => {
        const guestTtlMs = 7 * 24 * 60 * 60 * 1000
        const accountTtlMs = 12 * 60 * 60 * 1000
        const editorToken = 'cookie-ttl-editor-token'
        const server = await startServer({
            nodeEnv: 'production',
            extraEnv: {
                AUTH_SESSION_COOKIE_SECURE: 'false',
                GUEST_SPACES: '',
                SANDBOX_TTL_MS: String(guestTtlMs),
                AUTH_SESSION_TTL_MS: String(accountTtlMs),
                EDITOR_API_TOKEN: editorToken,
                EDITOR_ALLOWED_SPACES: 'ttl-space'
            }
        })

        const maxAgeOf = (response) => {
            const header = response.headers.get('set-cookie') || ''
            const match = /max-age=(\d+)/i.exec(header)
            expect(match, `no Max-Age in Set-Cookie: ${header}`).toBeTruthy()
            return Number(match[1])
        }
        // Max-Age is what the browser obeys; expiresAt is what the payload
        // promises. Anything more than a minute apart is the bug.
        const expectAgreement = (maxAgeSeconds, expiresAt) => {
            expect(Number.isFinite(Number(expiresAt))).toBe(true)
            const payloadSeconds = Math.round((Number(expiresAt) - Date.now()) / 1000)
            expect(Math.abs(payloadSeconds - maxAgeSeconds)).toBeLessThan(60)
        }

        // A guest: cookie must last the guest ttl (the week its sandbox lives),
        // not the 12h account ttl.
        const guest = await fetch(`${server.baseUrl}/api/auth/session`)
        const guestState = await guest.json()
        expect(guestState.type).toBe('guest')
        const guestMaxAge = maxAgeOf(guest)
        expect(guestMaxAge).toBe(guestTtlMs / 1000)
        expectAgreement(guestMaxAge, guestState.expiresAt)
        const guestCookie = (guest.headers.get('set-cookie') || '').split(';')[0]

        // An account: still its own shorter ttl — the fix must not hand a 12h
        // payload a week-long cookie in the other direction.
        const login = await fetch(`${server.baseUrl}/api/auth/session`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: editorToken })
        })
        expect(login.status).toBe(200)
        const loginState = await login.json()
        const accountMaxAge = maxAgeOf(login)
        expect(accountMaxAge).toBe(accountTtlMs / 1000)
        expectAgreement(accountMaxAge, loginState.expiresAt)
        const ownerCookie = (login.headers.get('set-cookie') || '').split(';')[0]

        // Redeeming an invite re-mints the guest session with the granted space
        // in scope — also on the guest ttl, so the grant does not quietly
        // expire with the cookie hours after it was handed out.
        const created = await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
            body: JSON.stringify({ label: 'TTL Space', slug: 'ttl-space' })
        })
        expect(created.status).toBe(201)
        const minted = await fetch(`${server.baseUrl}/api/spaces/ttl-space/invites`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
            body: JSON.stringify({ label: 'camp' })
        })
        expect(minted.status).toBe(201)
        const { token: inviteToken } = await minted.json()

        const redeemed = await fetch(`${server.baseUrl}/api/invites/redeem`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: guestCookie },
            body: JSON.stringify({ token: inviteToken })
        })
        expect(redeemed.status).toBe(200)
        await expect(redeemed.json()).resolves.toMatchObject({ granted: true })
        expect(maxAgeOf(redeemed)).toBe(guestTtlMs / 1000)

        // And the re-minted cookie really is the week-long one the guest keeps.
        const grantedCookie = (redeemed.headers.get('set-cookie') || '').split(';')[0]
        const back = await fetch(`${server.baseUrl}/api/auth/session`, { headers: { Cookie: grantedCookie } })
        const backState = await back.json()
        expect(backState.subject).toBe(guestState.subject)
        expect(backState.spaces).toContain('ttl-space')
    })

    // A venue is one public address and many people. Keying the upload throttle
    // on the address gave a whole room a single 60-per-10-minutes budget, so the
    // first few uploaders spent everyone's and the rest got 429 on the day the
    // class collects photos. Budgets belong to people.
    it('gives two people behind one address independent upload budgets', async () => {
        const server = await startServer({
            nodeEnv: 'production',
            extraEnv: {
                AUTH_SESSION_COOKIE_SECURE: 'false',
                GUEST_SPACES: ''
            }
        })

        // One venue wifi: the same forwarded client IP for both visitors.
        const venue = { 'X-Forwarded-For': '203.0.113.7, 10.0.0.1' }

        const newGuest = async () => {
            const response = await fetch(`${server.baseUrl}/api/auth/session`, { headers: venue })
            const state = await response.json()
            expect(state.type).toBe('guest')
            return {
                cookie: (response.headers.get('set-cookie') || '').split(';')[0],
                sandbox: state.sandboxSpaceId
            }
        }

        const first = await newGuest()
        const second = await newGuest()
        expect(first.sandbox).not.toBe(second.sandbox)

        // The limiter runs before the upload route validates anything, so an
        // empty POST still spends budget — which is exactly what is being
        // counted here. Only the 429 matters, not the rejection status.
        const upload = (guest) => fetch(`${server.baseUrl}/api/spaces/${guest.sandbox}/assets`, {
            method: 'POST',
            headers: { ...venue, Cookie: guest.cookie }
        })

        // Spend the full window as the first person: 60 through, the 61st out.
        const statuses = []
        for (let i = 0; i < 61; i++) statuses.push((await upload(first)).status)
        expect(statuses.slice(0, 60).every((status) => status !== 429)).toBe(true)
        expect(statuses[60]).toBe(429)

        // Same wifi, different person — untouched.
        const neighbour = await upload(second)
        expect(neighbour.status).not.toBe(429)
    })

    it('accounts reach their own persistent sandbox without cookie scope, and admins can purge stale guest sandboxes', async () => {
        const editorToken = 'sandbox-editor-token'
        const server = await startServer({
            nodeEnv: 'production',
            extraEnv: {
                AUTH_SESSION_COOKIE_SECURE: 'false',
                SANDBOX_TTL_MS: '1',
                EDITOR_API_TOKEN: editorToken,
                EDITOR_ALLOWED_SPACES: 'role-space'
            }
        })

        // Mint a cookie session for the editor identity (stands in for an
        // OAuth account: type 'session', non-guest subject, scoped spaces).
        const mint = await fetch(`${server.baseUrl}/api/auth/session`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: editorToken })
        })
        expect(mint.status).toBe(200)
        const accountCookie = (mint.headers.get('set-cookie') || '').split(';')[0]

        // The session reports its deterministic sandbox even though the
        // cookie scope never mentions it.
        const session = await fetch(`${server.baseUrl}/api/auth/session`, { headers: { Cookie: accountCookie } })
        const sessionState = await session.json()
        expect(sessionState.sandboxSpaceId).toMatch(/^sandbox-/)
        expect(sessionState.spaces || []).not.toContain(sessionState.sandboxSpaceId)

        // First access provisions it as a permanent (sweep-proof) sandbox.
        const sceneRead = await fetch(`${server.baseUrl}/api/spaces/${sessionState.sandboxSpaceId}/scene`, {
            headers: { Cookie: accountCookie }
        })
        expect(sceneRead.status).toBe(200)
        const meta = await fetch(`${server.baseUrl}/api/spaces/${sessionState.sandboxSpaceId}`, { headers: withAuth(server.apiToken) })
        await expect(meta.json()).resolves.toMatchObject({ space: { kind: 'sandbox', label: 'Sandbox', permanent: true } })

        // A guest provisions a throwaway sandbox; with SANDBOX_TTL_MS=1 it is
        // immediately stale — the admin purge removes it but never the
        // permanent account sandbox.
        const guest = await fetch(`${server.baseUrl}/api/auth/session`)
        const guestState = await guest.json()
        const guestCookie = (guest.headers.get('set-cookie') || '').split(';')[0]
        await fetch(`${server.baseUrl}/api/spaces/${guestState.sandboxSpaceId}/scene`, { headers: { Cookie: guestCookie } })
        await untilClockAdvances()

        const purge = await fetch(`${server.baseUrl}/api/admin/sandboxes/purge`, {
            method: 'POST',
            headers: withAuth(server.apiToken)
        })
        expect(purge.status).toBe(200)
        await expect(purge.json()).resolves.toMatchObject({ ok: true, removed: 1 })
        const guestProbe = await fetch(`${server.baseUrl}/api/spaces/${guestState.sandboxSpaceId}`, { headers: withAuth(server.apiToken) })
        expect(guestProbe.status).toBe(404)
        const accountProbe = await fetch(`${server.baseUrl}/api/spaces/${sessionState.sandboxSpaceId}`, { headers: withAuth(server.apiToken) })
        expect(accountProbe.status).toBe(200)

        // The purge trashed the guest sandbox, it did not destroy it, and it
        // said so where an admin reads it. An editor may not read that list.
        const sweep = await fetch(`${server.baseUrl}/api/admin/sweep`, { headers: withAuth(server.apiToken) })
        expect(sweep.status).toBe(200)
        const sweepBody = await sweep.json()
        expect(sweepBody.log).toContainEqual(expect.objectContaining({ spaceId: guestState.sandboxSpaceId, action: 'trashed', owner: 'guest' }))
        expect(Array.isArray(sweepBody.due)).toBe(true)
        const editorSweep = await fetch(`${server.baseUrl}/api/admin/sweep`, { headers: { Cookie: accountCookie } })
        expect(editorSweep.status).toBe(403)

        // The guest comes back inside the hold: their room is restored, not
        // refused as a name that sits in the trash.
        const guestBack = await fetch(`${server.baseUrl}/api/spaces/${guestState.sandboxSpaceId}/scene`, { headers: { Cookie: guestCookie } })
        expect(guestBack.status).toBe(200)
    })

    it('archives a long-idle account sandbox to a snapshot and revives it when the owner returns', async () => {
        const editorToken = 'archive-editor-token'
        const server = await startServer({
            nodeEnv: 'production',
            extraEnv: {
                AUTH_SESSION_COOKIE_SECURE: 'false',
                ACCOUNT_SANDBOX_TTL_MS: '1',
                EDITOR_API_TOKEN: editorToken
            }
        })

        const mint = await fetch(`${server.baseUrl}/api/auth/session`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: editorToken })
        })
        const accountCookie = (mint.headers.get('set-cookie') || '').split(';')[0]
        const session = await (await fetch(`${server.baseUrl}/api/auth/session`, { headers: { Cookie: accountCookie } })).json()
        const sandboxId = session.sandboxSpaceId

        // The account builds something, then goes idle past the TTL.
        const write = await fetch(`${server.baseUrl}/api/spaces/${sandboxId}/scene`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', Cookie: accountCookie },
            body: JSON.stringify({ objects: [{ id: 'archived-cube' }], assets: [] })
        })
        expect(write.status).toBe(200)
        await untilClockAdvances()

        // The sweep folds the sandbox down to a snapshot — the space row and
        // directory are gone…
        const purge = await fetch(`${server.baseUrl}/api/admin/sandboxes/purge`, {
            method: 'POST',
            headers: withAuth(server.apiToken)
        })
        await expect(purge.json()).resolves.toMatchObject({ ok: true, archived: 1 })
        const goneProbe = await fetch(`${server.baseUrl}/api/spaces/${sandboxId}`, { headers: withAuth(server.apiToken) })
        expect(goneProbe.status).toBe(404)

        // …but the owner's next visit re-provisions it from the snapshot.
        const revived = await (await fetch(`${server.baseUrl}/api/spaces/${sandboxId}/scene`, {
            headers: { Cookie: accountCookie }
        })).json()
        expect((revived.scene.objects || []).some((o) => o.id === 'archived-cube')).toBe(true)
        const meta = await fetch(`${server.baseUrl}/api/spaces/${sandboxId}`, { headers: withAuth(server.apiToken) })
        await expect(meta.json()).resolves.toMatchObject({ space: { kind: 'sandbox', permanent: true } })
    })

    it('carries a guest sandbox onto the account at sign-in, without clobbering existing account work', async () => {
        const editorToken = 'keep-room-editor-token'
        const server = await startServer({
            nodeEnv: 'production',
            extraEnv: {
                AUTH_SESSION_COOKIE_SECURE: 'false',
                EDITOR_API_TOKEN: editorToken
            }
        })

        // A guest builds something in their sandbox…
        const guest = await fetch(`${server.baseUrl}/api/auth/session`)
        const guestState = await guest.json()
        const guestCookie = (guest.headers.get('set-cookie') || '').split(';')[0]
        const guestSandboxId = guestState.sandboxSpaceId
        const write = await fetch(`${server.baseUrl}/api/spaces/${guestSandboxId}/scene`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', Cookie: guestCookie },
            body: JSON.stringify({ objects: [{ id: 'kept-cube' }], assets: [] })
        })
        expect(write.status).toBe(200)
        // …and a project in it.
        const made = await fetch(`${server.baseUrl}/api/spaces/${guestSandboxId}/projects`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: guestCookie },
            body: JSON.stringify({ title: 'Kept Project', slug: 'kept-project' })
        })
        expect(made.status).toBe(201)

        // …then signs in. Token session mint is the same upgrade moment as an
        // OAuth callback: the old guest cookie still rides on the request.
        const mint = await fetch(`${server.baseUrl}/api/auth/session`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: guestCookie },
            body: JSON.stringify({ token: editorToken })
        })
        expect(mint.status).toBe(200)
        await expect(mint.clone().json()).resolves.toMatchObject({ keptSandbox: true })
        const accountCookie = (mint.headers.get('set-cookie') || '').split(';')[0]

        // The account's sandbox now holds the guest's scene, permanently.
        const session = await (await fetch(`${server.baseUrl}/api/auth/session`, { headers: { Cookie: accountCookie } })).json()
        expect(session.sandboxSpaceId).not.toBe(guestSandboxId)
        const scene = await (await fetch(`${server.baseUrl}/api/spaces/${session.sandboxSpaceId}/scene`, { headers: { Cookie: accountCookie } })).json()
        expect((scene.scene.objects || []).some((o) => o.id === 'kept-cube')).toBe(true)
        const meta = await (await fetch(`${server.baseUrl}/api/spaces/${session.sandboxSpaceId}`, { headers: withAuth(server.apiToken) })).json()
        expect(meta.space).toMatchObject({ kind: 'sandbox', label: 'Sandbox', permanent: true })
        const gone = await fetch(`${server.baseUrl}/api/spaces/${guestSandboxId}`, { headers: withAuth(server.apiToken) })
        expect(gone.status).toBe(404)
        // The moved project's document on disk names its new home: reading it
        // never writes, so the promote rewrites it itself, under the write lock.
        const keptDocument = JSON.parse(fs.readFileSync(path.join(server.dataRoot, 'spaces', session.sandboxSpaceId, 'projects', 'kept-project', 'document.json'), 'utf8'))
        expect(keptDocument.projectMeta.spaceId).toBe(session.sandboxSpaceId)

        // A second guest signing in to the SAME identity never clobbers the
        // account sandbox that now has real work in it.
        const guest2 = await fetch(`${server.baseUrl}/api/auth/session`)
        const guest2State = await guest2.json()
        const guest2Cookie = (guest2.headers.get('set-cookie') || '').split(';')[0]
        await fetch(`${server.baseUrl}/api/spaces/${guest2State.sandboxSpaceId}/scene`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', Cookie: guest2Cookie },
            body: JSON.stringify({ objects: [{ id: 'other-cube' }], assets: [] })
        })
        const mint2 = await fetch(`${server.baseUrl}/api/auth/session`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: guest2Cookie },
            body: JSON.stringify({ token: editorToken })
        })
        await expect(mint2.json()).resolves.toMatchObject({ keptSandbox: false })
        const sceneAfter = await (await fetch(`${server.baseUrl}/api/spaces/${session.sandboxSpaceId}/scene`, { headers: withAuth(server.apiToken) })).json()
        expect((sceneAfter.scene.objects || []).some((o) => o.id === 'kept-cube')).toBe(true)
        expect((sceneAfter.scene.objects || []).some((o) => o.id === 'other-cube')).toBe(false)
    })

    it('restores the open space scene from its boot snapshot', async () => {
        const server = await startServer({
            nodeEnv: 'production',
            extraEnv: { AUTH_SESSION_COOKIE_SECURE: 'false' }
        })

        // Vandalize the open space…
        const vandalize = await fetch(`${server.baseUrl}/api/spaces/open/scene`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ objects: [{ id: 'vandal' }], assets: [] })
        })
        expect(vandalize.status).toBe(200)

        // …then restore the latest snapshot. The boot snapshot is taken before
        // the server listens, so it exists by the time startServer returns.
        const restore = await fetch(`${server.baseUrl}/api/spaces/open/restore-snapshot`, {
            method: 'POST',
            headers: withAuth(server.apiToken)
        })
        expect(restore.status).toBe(200)
        const restored = await restore.json()
        expect(restored.ok).toBe(true)
        expect(restored.restoredFrom).toBeTruthy()

        const scene = await (await fetch(`${server.baseUrl}/api/spaces/open/scene`, { headers: withAuth(server.apiToken) })).json()
        expect((scene.scene.objects || []).some((o) => o.id === 'vandal')).toBe(false)
    })

    it('enforces the same space scope on reads as on writes, except for isPublic spaces', async () => {
        const editorToken = 'reader-editor-token'
        const server = await startServer({
            nodeEnv: 'production',
            extraEnv: {
                AUTH_SESSION_COOKIE_SECURE: 'false',
                EDITOR_API_TOKEN: editorToken,
                EDITOR_ALLOWED_SPACES: 'role-space'
            }
        })

        await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ label: 'Role Space', slug: 'role-space' })
        })
        await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ label: 'Other Space', slug: 'other-space' })
        })

        const deniedRead = await fetch(`${server.baseUrl}/api/spaces/other-space`, {
            headers: withAuth(editorToken)
        })
        expect(deniedRead.status).toBe(403)
        await expect(deniedRead.json()).resolves.toMatchObject({
            error: 'Space access denied.',
            requiredSpaceId: 'other-space',
            allowedSpaces: ['role-space']
        })

        const unauthenticatedRead = await fetch(`${server.baseUrl}/api/spaces/other-space`)
        expect(unauthenticatedRead.status).toBe(401)

        const allowedRead = await fetch(`${server.baseUrl}/api/spaces/role-space`, {
            headers: withAuth(editorToken)
        })
        expect(allowedRead.status).toBe(200)

        const makePublic = await fetch(`${server.baseUrl}/api/spaces/other-space`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ isPublic: true })
        })
        expect(makePublic.status).toBe(200)

        const publicReadNoAuth = await fetch(`${server.baseUrl}/api/spaces/other-space`)
        expect(publicReadNoAuth.status).toBe(200)
        await expect(publicReadNoAuth.json()).resolves.toMatchObject({
            space: expect.objectContaining({ id: 'other-space', isPublic: true })
        })

        const publicReadOutOfScopeToken = await fetch(`${server.baseUrl}/api/spaces/other-space`, {
            headers: withAuth(editorToken)
        })
        expect(publicReadOutOfScopeToken.status).toBe(200)
    })

    it('scopes the GET /api/spaces list to public spaces plus the caller\'s own scope', async () => {
        const editorToken = 'list-scope-editor-token'
        const server = await startServer({
            nodeEnv: 'production',
            extraEnv: {
                AUTH_SESSION_COOKIE_SECURE: 'false',
                EDITOR_API_TOKEN: editorToken,
                EDITOR_ALLOWED_SPACES: 'role-space'
            }
        })

        await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ label: 'Role Space', slug: 'role-space' })
        })
        await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ label: 'Public Space', slug: 'public-space' })
        })
        await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ label: 'Hidden Space', slug: 'hidden-space' })
        })
        await fetch(`${server.baseUrl}/api/spaces/public-space`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ isPublic: true })
        })

        const unauthenticatedList = await fetch(`${server.baseUrl}/api/spaces`)
        expect(unauthenticatedList.status).toBe(200)
        // The communal open space is public by design, so it shows for everyone.
        const unauthenticatedIds = (await unauthenticatedList.json()).spaces.map((space) => space.id).sort()
        expect(unauthenticatedIds).toEqual(['open', 'public-space'])

        const editorList = await fetch(`${server.baseUrl}/api/spaces`, {
            headers: withAuth(editorToken)
        })
        expect(editorList.status).toBe(200)
        const editorIds = (await editorList.json()).spaces.map((space) => space.id).sort()
        expect(editorIds).toEqual(['open', 'public-space', 'role-space'])

        const adminList = await fetch(`${server.baseUrl}/api/spaces`, {
            headers: withAuth(server.apiToken)
        })
        expect(adminList.status).toBe(200)
        const adminIds = (await adminList.json()).spaces.map((space) => space.id).sort()
        expect(adminIds).toEqual(['hidden-space', 'main', 'open', 'public-space', 'role-space'])
    })

    it('restricts /api/users to admins on every method, including GET', async () => {
        const editorToken = 'user-mgmt-editor-token'
        const server = await startServer({
            nodeEnv: 'production',
            extraEnv: {
                AUTH_SESSION_COOKIE_SECURE: 'false',
                EDITOR_API_TOKEN: editorToken
            }
        })

        const unauthenticatedList = await fetch(`${server.baseUrl}/api/users`)
        expect(unauthenticatedList.status).toBe(401)

        const editorList = await fetch(`${server.baseUrl}/api/users`, {
            headers: withAuth(editorToken)
        })
        expect(editorList.status).toBe(403)
        await expect(editorList.json()).resolves.toMatchObject({
            error: 'Admin role required.',
            requiredRole: 'admin',
            currentRole: 'editor'
        })

        const adminList = await fetch(`${server.baseUrl}/api/users`, {
            headers: withAuth(server.apiToken)
        })
        expect(adminList.status).toBe(200)
        await expect(adminList.json()).resolves.toMatchObject({ users: [] })

        const editorPatch = await fetch(`${server.baseUrl}/api/users/some-user-id`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', ...withAuth(editorToken) },
            body: JSON.stringify({ spaces: ['main'] })
        })
        expect(editorPatch.status).toBe(403)

        const adminPatchMissing = await fetch(`${server.baseUrl}/api/users/some-user-id`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ spaces: ['main'] })
        })
        expect(adminPatchMissing.status).toBe(404)
    })

    // The guest book and its bouncer (appVisitors.js), end to end through the real
    // middleware order. Callers are sent "through the proxies" with an
    // X-Forwarded-For — a bare loopback caller is the machine itself and is never
    // counted, which is also why every other test in this file is unaffected.
    it('sorts programs by User-Agent: anonymous reads throttled with a hint, apps listed with their contact, blocked names turned away', async () => {
        const server = await startServer({
            nodeEnv: 'production',
            extraEnv: { AUTH_SESSION_COOKIE_SECURE: 'false' }
        })
        const fromOutside = (userAgent, address) => ({ 'X-Forwarded-For': `${address}, 10.0.0.1`, 'User-Agent': userAgent })
        const healthUrl = `${server.baseUrl}/api/health`
        const statuses = async (headers, count) => {
            const seen = []
            for (let i = 0; i < count; i += 1) {
                const response = await fetch(healthUrl, { headers })
                seen.push(response.status)
                if (i < count - 1) await response.arrayBuffer()
                else return { seen, last: response }
            }
            return { seen }
        }

        const anonymous = await statuses(fromOutside('curl/8.9.1', '203.0.113.1'), 31)
        expect(anonymous.seen.slice(0, 30).every((status) => status === 200)).toBe(true)
        expect(anonymous.last.status).toBe(429)
        const throttled = await anonymous.last.json()
        expect(throttled.hint).toContain('/for-apps')

        const app = await statuses(fromOutside('SpaceMirror/1.4 ( ops@example.org )', '203.0.113.2'), 40)
        expect(app.seen.every((status) => status === 200)).toBe(true)
        await app.last.arrayBuffer()
        const browser = await statuses(fromOutside('Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0', '203.0.113.3'), 40)
        expect(browser.seen.every((status) => status === 200)).toBe(true)
        await browser.last.arrayBuffer()

        expect((await fetch(`${server.baseUrl}/api/admin/app-visitors`)).status).toBe(401)
        const book = await fetch(`${server.baseUrl}/api/admin/app-visitors`, { headers: withAuth(server.apiToken) })
        expect(book.status).toBe(200)
        const { agents } = await book.json()
        expect(agents).toContainEqual(expect.objectContaining({ agent: 'curl', kind: 'anonymous', today: 31 }))
        expect(agents).toContainEqual(expect.objectContaining({ agent: 'spacemirror', kind: 'app', contact: 'ops@example.org' }))
        expect(agents).toContainEqual(expect.objectContaining({ agent: 'browser', kind: 'browser', today: 40, firstSeen: null }))
        // The admin's own requests came over loopback: not a visitor.
        expect(agents.every((entry) => entry.agent !== 'node')).toBe(true)

        const block = await fetch(`${server.baseUrl}/api/admin/app-visitors/blocks/spacemirror`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ blocked: true })
        })
        expect(block.status).toBe(200)
        const refused = await fetch(healthUrl, { headers: fromOutside('SpaceMirror/1.4 ( ops@example.org )', '203.0.113.2') })
        expect(refused.status).toBe(403)
        await expect(refused.json()).resolves.toMatchObject({ see: '/for-apps' })

        // A caller who proved who they are is never a stranger, whatever it is called.
        const known = await fetch(healthUrl, {
            headers: { ...fromOutside('SpaceMirror/1.4 ( ops@example.org )', '203.0.113.2'), ...withAuth(server.apiToken) }
        })
        expect(known.status).toBe(200)
    })

    it('allows writes outside production when REQUIRE_AUTH is unset', async () => {
        const server = await startServer({ nodeEnv: 'test' })

        const response = await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ label: 'Dev Space', slug: 'dev-space' })
        })

        expect(response.status).toBe(201)
    })

    it('mounts health at the root when APP_BASE_PATH is empty', async () => {
        const server = await startServer({ appBasePath: '' })
        const response = await fetch(`${server.baseUrl}/api/health`)
        expect(response.status).toBe(200)
    })

    it('mounts health under custom base paths', async () => {
        const server = await startServer({ appBasePath: '/nested/app' })
        const response = await fetch(`${server.baseUrl}/api/health`)
        expect(response.status).toBe(200)
    })

    it('hides recent-events detail from unauthenticated callers when auth is required', async () => {
        const server = await startServer({ requireAuth: true })

        const response = await fetch(`${server.baseUrl}/api/events`)

        expect(response.status).toBe(200)
        await expect(response.json()).resolves.toEqual({ events: [] })
    })

    it('returns full recent-events detail for an admin-authenticated caller', async () => {
        const server = await startServer({ requireAuth: true })

        // Generate at least one request for /api/events to report back.
        await fetch(`${server.baseUrl}/api/health`)

        const response = await fetch(`${server.baseUrl}/api/events`, {
            headers: withAuth(server.apiToken)
        })

        expect(response.status).toBe(200)
        const body = await response.json()
        expect(Array.isArray(body.events)).toBe(true)
        expect(body.events.length).toBeGreaterThan(0)
    })

    it('still returns full recent-events detail unauthenticated when REQUIRE_AUTH is unset', async () => {
        const server = await startServer({ nodeEnv: 'test' })

        const response = await fetch(`${server.baseUrl}/api/events`)

        expect(response.status).toBe(200)
        const body = await response.json()
        expect(Array.isArray(body.events)).toBe(true)
    })

    it('reports release metadata from the runtime manifest', async () => {
        const releaseManifest = {
            deployEnv: 'dev',
            sourceRef: 'dev',
            gitCommit: 'abcdef1234567890',
            releaseId: 'cpanel-20260412-120000',
            generatedAt: '2026-04-12T12:00:00.000Z'
        }
        const server = await startServer({ releaseManifest })
        const response = await fetch(`${server.baseUrl}/api/health`)

        expect(response.status).toBe(200)
        await expect(response.json()).resolves.toMatchObject({
            ok: true,
            release: releaseManifest
        })
    })

    it('hydrates a scene asset manifest from object asset refs for legacy scenes', async () => {
        const server = await startServer({ nodeEnv: 'production', requireAuth: true })
        const assetId = '4c122913-7872-42b3-8b04-9f73942022fd'
        const spaceId = await createSpaceWithScene(server, {
            scene: {
                version: 4,
                objects: [{
                    id: 'image-1',
                    type: 'image',
                    assetRef: {
                        id: assetId,
                        name: '1.webp',
                        mimeType: 'image/webp',
                        size: 6872,
                        createdAt: 1773766320415
                    }
                }]
            }
        })
        const assetsDir = path.join(server.dataRoot, 'spaces', spaceId, 'assets')
        await writeFile(path.join(assetsDir, assetId), Buffer.from('image'))
        await writeFile(path.join(assetsDir, `${assetId}.json`), JSON.stringify({
            id: assetId,
            name: '1.webp',
            mimeType: 'image/webp',
            size: 5,
            createdAt: 1773766320415
        }, null, 2))

        const response = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/scene`, {
            headers: withAuth(server.apiToken)
        })
        expect(response.status).toBe(200)

        const payload = await response.json()
        expect(payload.version).toBe(1)
        expect(payload.scene.assetsBaseUrl).toBe(`/serverXR/api/spaces/${spaceId}/assets`)
        expect(payload.scene.assets).toEqual([
            expect.objectContaining({
                id: assetId,
                name: '1.webp',
                mimeType: 'image/webp',
                url: `/serverXR/api/spaces/${spaceId}/assets/${assetId}`
            })
        ])
    })

    it('omits scene asset manifest entries when the backing asset file is missing', async () => {
        const server = await startServer({ nodeEnv: 'production', requireAuth: true })
        const assetId = '4c122913-7872-42b3-8b04-9f73942022fd'
        const missingAssetId = '5d233024-8983-4ba6-a7df-61818c45ec60'
        const spaceId = await createSpaceWithScene(server, {
            scene: {
                version: 4,
                objects: [{
                    id: 'image-1',
                    type: 'image',
                    assetRef: {
                        id: assetId,
                        name: '1.webp',
                        mimeType: 'image/webp',
                        size: 6872,
                        createdAt: 1773766320415
                    }
                }],
                assets: [
                    {
                        id: assetId,
                        name: '1.webp',
                        mimeType: 'image/webp',
                        archivePath: `assets/${assetId}`
                    },
                    {
                        id: missingAssetId,
                        name: 'missing.webp',
                        mimeType: 'image/webp',
                        archivePath: `assets/${missingAssetId}`
                    }
                ]
            }
        })

        const assetsDir = path.join(server.dataRoot, 'spaces', spaceId, 'assets')
        await writeFile(path.join(assetsDir, assetId), Buffer.from('image'))
        await writeFile(path.join(assetsDir, `${assetId}.json`), JSON.stringify({
            id: assetId,
            name: '1.webp',
            mimeType: 'image/webp',
            size: 5,
            createdAt: 1773766320415
        }, null, 2))
        expect(fs.existsSync(path.join(assetsDir, missingAssetId))).toBe(false)

        const response = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/scene`, {
            headers: withAuth(server.apiToken)
        })
        expect(response.status).toBe(200)

        const payload = await response.json()
        expect(payload.scene.assets).toEqual([
            expect.objectContaining({
                id: assetId,
                url: `/serverXR/api/spaces/${spaceId}/assets/${assetId}`
            })
        ])
    })

    it('gets and updates the live published project for a space', async () => {
        const server = await startServer({ nodeEnv: 'production', requireAuth: true })

        const createSpaceResponse = await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...withAuth(server.apiToken)
            },
            body: JSON.stringify({ label: 'Showcase Space', slug: 'showcase-space' })
        })
        expect(createSpaceResponse.status).toBe(201)

        const project = await createServerProject(server, 'showcase-space', {
            title: 'Showcase Live Project',
            slug: 'showcase-live-project'
        })

        const readResponse = await fetch(`${server.baseUrl}/api/spaces/showcase-space`, {
            headers: withAuth(server.apiToken)
        })
        expect(readResponse.status).toBe(200)
        const readPayload = await readResponse.json()
        expect(readPayload.space.publishedProjectId).toBeNull()

        const publishResponse = await fetch(`${server.baseUrl}/api/spaces/showcase-space`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                ...withAuth(server.apiToken)
            },
            body: JSON.stringify({ publishedProjectId: project.id })
        })
        expect(publishResponse.status).toBe(200)
        const publishPayload = await publishResponse.json()
        expect(publishPayload.space.publishedProjectId).toBe(project.id)

        const clearResponse = await fetch(`${server.baseUrl}/api/spaces/showcase-space`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                ...withAuth(server.apiToken)
            },
            body: JSON.stringify({ publishedProjectId: null })
        })
        expect(clearResponse.status).toBe(200)
        const clearPayload = await clearResponse.json()
        expect(clearPayload.space.publishedProjectId).toBeNull()
    })

    it('rejects publishing a project that belongs to another space', async () => {
        const server = await startServer({ nodeEnv: 'production', requireAuth: true })

        const createOriginSpace = await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...withAuth(server.apiToken)
            },
            body: JSON.stringify({ label: 'Origin Space', slug: 'origin-space' })
        })
        expect(createOriginSpace.status).toBe(201)

        const createTargetSpace = await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...withAuth(server.apiToken)
            },
            body: JSON.stringify({ label: 'Target Space', slug: 'target-space' })
        })
        expect(createTargetSpace.status).toBe(201)

        const project = await createServerProject(server, 'origin-space', {
            title: 'Origin Live Project',
            slug: 'origin-live-project'
        })

        const publishResponse = await fetch(`${server.baseUrl}/api/spaces/target-space`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                ...withAuth(server.apiToken)
            },
            body: JSON.stringify({ publishedProjectId: project.id })
        })
        expect(publishResponse.status).toBe(404)
        await expect(publishResponse.json()).resolves.toMatchObject({
            error: 'Published project not found in this space.'
        })
    })

    it('rejects invalid published project ids and accepts empty-string clear', async () => {
        const server = await startServer({ nodeEnv: 'production', requireAuth: true })

        const createSpaceResponse = await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...withAuth(server.apiToken)
            },
            body: JSON.stringify({ label: 'Publish Edge Space', slug: 'publish-edge-space' })
        })
        expect(createSpaceResponse.status).toBe(201)

        const project = await createServerProject(server, 'publish-edge-space', {
            title: 'Publish Edge Project',
            slug: 'publish-edge-project'
        })

        const publishResponse = await fetch(`${server.baseUrl}/api/spaces/publish-edge-space`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                ...withAuth(server.apiToken)
            },
            body: JSON.stringify({ publishedProjectId: project.id })
        })
        expect(publishResponse.status).toBe(200)

        const invalidPublishResponse = await fetch(`${server.baseUrl}/api/spaces/publish-edge-space`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                ...withAuth(server.apiToken)
            },
            body: JSON.stringify({ publishedProjectId: '***' })
        })
        expect(invalidPublishResponse.status).toBe(400)
        await expect(invalidPublishResponse.json()).resolves.toMatchObject({
            error: 'Invalid published project id.'
        })

        const clearWithEmptyString = await fetch(`${server.baseUrl}/api/spaces/publish-edge-space`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                ...withAuth(server.apiToken)
            },
            body: JSON.stringify({ publishedProjectId: '' })
        })
        expect(clearWithEmptyString.status).toBe(200)
        const clearedPayload = await clearWithEmptyString.json()
        expect(clearedPayload.space.publishedProjectId).toBeNull()
    })

    it('rejects read-only scene, asset, and live mutations with 403', async () => {
        const server = await startServer({ nodeEnv: 'production', requireAuth: true })
        const spaceId = await createReadOnlySpace(server)

        const opsResponse = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/ops`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...withAuth(server.apiToken)
            },
            body: JSON.stringify({
                baseVersion: 0,
                ops: [{ type: 'replaceScene', payload: { scene: { version: 4, objects: [] } } }]
            })
        })
        expect(opsResponse.status).toBe(403)

        const sceneResponse = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/scene`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                ...withAuth(server.apiToken)
            },
            body: JSON.stringify({ version: 4, objects: [] })
        })
        expect(sceneResponse.status).toBe(403)

        const liveResponse = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/live`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...withAuth(server.apiToken)
            },
            body: JSON.stringify({ payload: { objects: [] } })
        })
        expect(liveResponse.status).toBe(403)

        const formData = new FormData()
        formData.append('asset', new Blob(['hello'], { type: 'text/plain' }), 'hello.txt')
        const assetResponse = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/assets`, {
            method: 'POST',
            headers: withAuth(server.apiToken),
            body: formData
        })
        expect(assetResponse.status).toBe(403)

        const deleteResponse = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/assets/4c122913-7872-42b3-8b04-9f73942022fd`, {
            method: 'DELETE',
            headers: withAuth(server.apiToken)
        })
        expect(deleteResponse.status).toBe(403)

        const uploads = await readdir(path.join(server.dataRoot, 'uploads'))
        expect(uploads).toEqual([])
    })

    // Regression test for a real lost-update race (docs/ai/known-fixes.md,
    // 2026-07-16 audit): two requests at the same baseVersion, fired truly
    // concurrently, used to both pass the conflict check and both write to
    // scene.json — one silently clobbering the other's op while both callers
    // got 200. The fix serializes the check-then-write per space
    // (serverXR/src/asyncLock.js); this asserts exactly one now wins with a
    // 200 and the other gets a real 409.
    it('serializes two truly concurrent space ops requests at the same baseVersion — exactly one wins, the other gets 409', async () => {
        const server = await startServer()

        const makeRequest = (label) => fetch(`${server.baseUrl}/api/spaces/main/ops`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({
                baseVersion: 0,
                ops: [{ type: 'addObject', payload: { object: { id: `race-${label}`, type: 'box' } } }]
            })
        })

        const [responseA, responseB] = await Promise.all([makeRequest('a'), makeRequest('b')])
        const statuses = [responseA.status, responseB.status].sort()
        expect(statuses).toEqual([200, 409])

        const winner = responseA.status === 200 ? responseA : responseB
        const winnerBody = await winner.json()
        expect(winnerBody.newVersion).toBe(1)

        const opsResponse = await fetch(`${server.baseUrl}/api/spaces/main/ops`, { headers: withAuth(server.apiToken) })
        const opsPayload = await opsResponse.json()
        expect(opsPayload.ops.filter(op => op.version === 1)).toHaveLength(1)
    })

    // Regression test for audit finding #16: a client retry resent the same
    // opId, and the server had no way to recognize it — treated as brand-new,
    // reapplied and given a fresh version number. Simulates the retry: submit
    // at baseVersion 0, then resubmit the identical (same-opId) op at
    // baseVersion 1, as a client does after a 409 catch-up reveals its own
    // retried op already landed.
    it('does not reapply or re-version a space ops batch whose opId was already committed', async () => {
        const server = await startServer()
        const retriedOp = {
            opId: 'space-retry-op-fixed-id',
            type: 'addObject',
            payload: { object: { id: 'retry-object', type: 'box' } }
        }

        const first = await fetch(`${server.baseUrl}/api/spaces/main/ops`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ baseVersion: 0, ops: [retriedOp] })
        })
        expect(first.status).toBe(200)
        expect((await first.json()).newVersion).toBe(1)

        const retry = await fetch(`${server.baseUrl}/api/spaces/main/ops`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ baseVersion: 1, ops: [retriedOp] })
        })
        expect(retry.status).toBe(200)
        const retryBody = await retry.json()
        expect(retryBody.newVersion).toBe(1)
        expect(retryBody.ops).toEqual([])

        const opsResponse = await fetch(`${server.baseUrl}/api/spaces/main/ops`, { headers: withAuth(server.apiToken) })
        const opsPayload = await opsResponse.json()
        expect(opsPayload.ops.filter(op => op.opId === 'space-retry-op-fixed-id')).toHaveLength(1)
    })

    it('throttles repeated login attempts with 429 + Retry-After', async () => {
        const server = await startServer({ nodeEnv: 'production', requireAuth: true })

        let sawTooMany = null
        for (let i = 0; i < 11; i++) {
            const attempt = await fetch(`${server.baseUrl}/api/auth/session`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ token: `wrong-token-${i}` })
            })
            if (attempt.status === 429) {
                sawTooMany = attempt
                break
            }
            expect(attempt.status).toBe(401)
        }

        expect(sawTooMany).not.toBeNull()
        expect(Number(sawTooMany.headers.get('retry-after'))).toBeGreaterThan(0)
    })

    // Regression test for audit finding #9: /api/sync/spaces/:spaceId had no
    // rate limiter at all, unlike the equivalent asset-upload route — pull/push
    // do real disk I/O plus an outbound HTTP call with nothing throttling it.
    // Generous timeout (default is 5000ms): up to 31 sequential real HTTP
    // round trips against a spawned server, each doing real disk I/O plus an
    // outbound liveFetch attempt, has flaked on a loaded CI runner more than
    // once (2026-07-17) -- this test now also gates real deploys (audit
    // 2026-07-17's CI-gate fix), so flakiness here has real cost.
    it('throttles repeated sync status requests with 429 + Retry-After', async () => {
        const server = await startServer()

        let sawTooMany = null
        for (let i = 0; i < 31; i++) {
            const attempt = await fetch(`${server.baseUrl}/api/sync/spaces/main/status`, {
                headers: withAuth(server.apiToken)
            })
            if (attempt.status === 429) {
                sawTooMany = attempt
                break
            }
            expect(attempt.status).toBe(200)
        }

        expect(sawTooMany).not.toBeNull()
        expect(Number(sawTooMany.headers.get('retry-after'))).toBeGreaterThan(0)
    }, 20000)

    // undici (global fetch) instantiates a WASM HTTP parser that OOMs under
    // cPanel/LVE memory limits — every outbound HTTP call in serverXR must go
    // through httpClient.js (node:http/https). This bug class shipped twice
    // (GitHub sync, then syncRoutes); this contract keeps it at zero.
    it('serverXR source never calls global fetch', async () => {
        const offenders = []
        const scan = async (dir) => {
            for (const entry of await readdir(dir, { withFileTypes: true })) {
                const fullPath = path.join(dir, entry.name)
                if (entry.isDirectory()) { await scan(fullPath); continue }
                if (!entry.name.endsWith('.js') || entry.name.endsWith('.test.js')) continue
                if (entry.name === 'httpClient.js') continue
                // The lighting desk's interface is BROWSER code the server hands out as
                // files (fetch there is the page talking to the desk), and its tests/ are
                // a plain-node harness against a throwaway desk, run by vitest — neither
                // is outbound HTTP from the server process. The laser desk's page (src/laser/ui,
                // 2026-10-29) is the same kind of file, and so is the Show desk's page
                // (src/showDesk/ui, 2026-10-31).
                const rel = path.relative(SERVER_ROOT, fullPath)
                if (rel.startsWith(path.join('src', 'lighting', 'ui')) || rel.startsWith(path.join('src', 'lighting', 'tests'))) continue
                if (rel.startsWith(path.join('src', 'laser', 'ui'))) continue
                if (rel.startsWith(path.join('src', 'showDesk', 'ui'))) continue
                const source = fs.readFileSync(fullPath, 'utf8')
                for (const [index, line] of source.split('\n').entries()) {
                    const code = line.replace(/\/\/.*$/, '')
                    if (/(^|[^.\w])fetch\s*\(/.test(code)) {
                        offenders.push(`${path.relative(SERVER_ROOT, fullPath)}:${index + 1}`)
                    }
                }
            }
        }
        await scan(path.join(SERVER_ROOT, 'src'))
        expect(offenders).toEqual([])
    })

    // Regression guard: the used-by check once scanned only project documents —
    // an asset referenced solely by the space's legacy V1 scene.json could be
    // deleted silently, breaking the scene's rendering.
    it('refuses to delete an asset referenced only by the V1 scene, unless forced', async () => {
        const server = await startServer()
        const spaceId = 'v1-del-space'
        const createRes = await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ slug: spaceId, label: 'V1 Delete Space', permanent: true })
        })
        expect(createRes.status).toBe(201)

        const formData = new FormData()
        formData.append('asset', new Blob(['v1-bytes'], { type: 'text/plain' }), 'v1.txt')
        const uploadRes = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/assets`, {
            method: 'POST',
            headers: withAuth(server.apiToken),
            body: formData
        })
        expect(uploadRes.status).toBe(200)
        const { assetId } = await uploadRes.json()

        const sceneRes = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/scene`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({
                version: 1,
                objects: [{ id: 'obj-1', type: 'image', name: 'Legacy Poster', assetRef: { id: assetId } }]
            })
        })
        expect(sceneRes.status).toBe(200)

        const blockedRes = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/assets/${assetId}`, {
            method: 'DELETE',
            headers: withAuth(server.apiToken)
        })
        expect(blockedRes.status).toBe(409)
        const blocked = await blockedRes.json()
        expect(blocked.code).toBe('asset_in_use')
        expect(blocked.usedBy[0].title).toBe('Space scene (V1)')
        expect(blocked.usedBy[0].entities).toContain('Legacy Poster')

        const forcedRes = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/assets/${assetId}?force=1`, {
            method: 'DELETE',
            headers: withAuth(server.apiToken)
        })
        expect(forcedRes.status).toBe(200)
    })

    // Regression test for audit finding #11: a supplied assetId that ISN'T
    // sha256-shaped (the legacy uuid-style path) had no integrity check at
    // all — any writer could silently overwrite an existing legacy asset's
    // bytes under the same id. A brand-new legacy id is still accepted as-is
    // (the migration case this path exists for); an existing one now
    // requires a content match.
    it('protects legacy (non-sha256) space asset ids from being silently overwritten with different content', async () => {
        const server = await startServer()
        const legacyId = '11111111-2222-4333-8444-555555555555'

        const first = new FormData()
        first.append('assetId', legacyId)
        first.append('asset', new Blob(['original-legacy-bytes'], { type: 'text/plain' }), 'legacy.txt')
        const firstRes = await fetch(`${server.baseUrl}/api/spaces/main/assets`, {
            method: 'POST',
            headers: withAuth(server.apiToken),
            body: first
        })
        expect(firstRes.status).toBe(200)
        const firstAsset = await firstRes.json()
        expect(firstAsset.assetId).toBe(legacyId)

        const poison = new FormData()
        poison.append('assetId', legacyId)
        poison.append('asset', new Blob(['attacker-controlled-bytes'], { type: 'text/plain' }), 'legacy.txt')
        const poisonRes = await fetch(`${server.baseUrl}/api/spaces/main/assets`, {
            method: 'POST',
            headers: withAuth(server.apiToken),
            body: poison
        })
        expect(poisonRes.status).toBe(409)

        const survivor = await fetch(new URL(firstAsset.url, server.baseUrl))
        expect(await survivor.text()).toBe('original-legacy-bytes')
    })

    it('lets an owner set, validate, and clear the card preview image', async () => {
        const server = await startServer()
        const spaceId = 'preview-image-space'
        const createRes = await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ slug: spaceId, label: 'Preview Image Space', permanent: true })
        })
        expect(createRes.status).toBe(201)

        // malformed id → 400; well-formed but missing asset → 404
        const invalidRes = await fetch(`${server.baseUrl}/api/spaces/${spaceId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ previewImageAssetId: '../escape' })
        })
        expect(invalidRes.status).toBe(400)
        const missingRes = await fetch(`${server.baseUrl}/api/spaces/${spaceId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ previewImageAssetId: 'deadbeef-0000-4000-8000-000000000000' })
        })
        expect(missingRes.status).toBe(404)

        const formData = new FormData()
        formData.append('asset', new Blob(['cover-bytes'], { type: 'image/png' }), 'cover.png')
        const uploadRes = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/assets`, {
            method: 'POST',
            headers: withAuth(server.apiToken),
            body: formData
        })
        expect(uploadRes.status).toBe(200)
        const { assetId } = await uploadRes.json()

        const setRes = await fetch(`${server.baseUrl}/api/spaces/${spaceId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ previewImageAssetId: assetId })
        })
        expect(setRes.status).toBe(200)
        expect((await setRes.json()).space.previewImageAssetId).toBe(assetId)

        // the hub reads spaces from the list endpoint — the override must survive it
        const listRes = await fetch(`${server.baseUrl}/api/spaces`, { headers: withAuth(server.apiToken) })
        const listed = (await listRes.json()).spaces.find((space) => space.id === spaceId)
        expect(listed.previewImageAssetId).toBe(assetId)

        const clearRes = await fetch(`${server.baseUrl}/api/spaces/${spaceId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ previewImageAssetId: null })
        })
        expect(clearRes.status).toBe(200)
        expect((await clearRes.json()).space.previewImageAssetId).toBe(null)
    })

    it('gates GitHub App discovery behind sign-in and reports unconfigured cleanly', async () => {
        // Blank the App vars explicitly — dotenv won't override set env vars, so
        // this wins over any developer serverXR/.env.local on the machine.
        const server = await startServer({
            nodeEnv: 'production',
            requireAuth: true,
            extraEnv: { GITHUB_APP_ID: '', GITHUB_APP_PRIVATE_KEY: '', GITHUB_APP_PRIVATE_KEY_B64: '', GITHUB_APP_PRIVATE_KEY_PATH: '' }
        })

        const anonApp = await fetch(`${server.baseUrl}/api/github/app`)
        expect(anonApp.status).toBe(403)
        const anonRepos = await fetch(`${server.baseUrl}/api/github/repos`)
        expect(anonRepos.status).toBe(403)

        const login = await fetch(`${server.baseUrl}/api/auth/session`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: server.apiToken })
        })
        const cookie = (login.headers.get('set-cookie') || '').split(';')[0]

        // No GITHUB_APP_ID in the test env — endpoints must degrade, not 500.
        const appRes = await fetch(`${server.baseUrl}/api/github/app`, { headers: { Cookie: cookie } })
        expect(appRes.status).toBe(200)
        await expect(appRes.json()).resolves.toMatchObject({ configured: false })

        const reposRes = await fetch(`${server.baseUrl}/api/github/repos`, { headers: { Cookie: cookie } })
        expect(reposRes.status).toBe(200)
        await expect(reposRes.json()).resolves.toMatchObject({ configured: false, repos: [] })
    })

    it('deletes space assets with used-by protection, force override, and commons unshare', async () => {

        const server = await startServer()
        const spaceId = 'del-space'
        const createRes = await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ slug: spaceId, label: 'Delete Space', permanent: true })
        })
        expect(createRes.status).toBe(201)

        const formData = new FormData()
        formData.append('asset', new Blob(['space-bytes'], { type: 'text/plain' }), 'space.txt')
        const uploadRes = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/assets`, {
            method: 'POST',
            headers: withAuth(server.apiToken),
            body: formData
        })
        expect(uploadRes.status).toBe(200)
        const { assetId } = await uploadRes.json()

        const shareRes = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/assets/${assetId}/share`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ public: true })
        })
        expect(shareRes.status).toBe(200)

        const projectRes = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/projects`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ title: 'Uses Asset', slug: 'uses-asset' })
        })
        expect(projectRes.status).toBe(201)
        const docRes = await fetch(`${server.baseUrl}/api/projects/uses-asset/document`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({
                entities: [{
                    id: 'e1',
                    type: 'image',
                    name: 'Poster',
                    components: { media: { assetId } }
                }]
            })
        })
        expect(docRes.status).toBe(200)

        const blockedRes = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/assets/${assetId}`, {
            method: 'DELETE',
            headers: withAuth(server.apiToken)
        })
        expect(blockedRes.status).toBe(409)
        const blocked = await blockedRes.json()
        expect(blocked.code).toBe('asset_in_use')
        expect(blocked.usedBy[0].projectId).toBe('uses-asset')
        expect(blocked.usedBy[0].entities).toContain('Poster')

        const forcedRes = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/assets/${assetId}?force=1`, {
            method: 'DELETE',
            headers: withAuth(server.apiToken)
        })
        expect(forcedRes.status).toBe(200)

        const goneRes = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/assets/${assetId}`, {
            headers: withAuth(server.apiToken)
        })
        expect(goneRes.status).toBe(404)

        const commonsRes = await fetch(`${server.baseUrl}/api/commons/assets`)
        expect(commonsRes.status).toBe(200)
        const commons = await commonsRes.json()
        expect(commons.assets.some((a) => a.id === assetId)).toBe(false)
    })

    it('GET /api/spaces returns the full list unpaginated by default, and pages when ?limit= is given', async () => {
        const server = await startServer({ nodeEnv: 'production' })
        for (const slug of ['pg-alpha', 'pg-bravo', 'pg-charlie']) {
            const created = await fetch(`${server.baseUrl}/api/spaces`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
                body: JSON.stringify({ slug, label: slug, permanent: true })
            })
            expect(created.status).toBe(201)
        }

        const unpaged = await fetch(`${server.baseUrl}/api/spaces`, { headers: withAuth(server.apiToken) })
        expect(unpaged.status).toBe(200)
        const unpagedBody = await unpaged.json()
        expect(unpagedBody.spaces.length).toBeGreaterThanOrEqual(3)
        expect(unpagedBody.total).toBeUndefined()
        expect(unpagedBody.hasMore).toBeUndefined()

        const total = unpagedBody.spaces.length
        const firstPage = await fetch(`${server.baseUrl}/api/spaces?limit=2`, { headers: withAuth(server.apiToken) })
        const firstBody = await firstPage.json()
        expect(firstBody.spaces).toHaveLength(2)
        expect(firstBody).toMatchObject({ total, offset: 0, limit: 2, hasMore: total > 2 })

        const secondPage = await fetch(`${server.baseUrl}/api/spaces?limit=2&offset=2`, { headers: withAuth(server.apiToken) })
        const secondBody = await secondPage.json()
        expect(secondBody.offset).toBe(2)
        expect(secondBody.spaces).toEqual(unpagedBody.spaces.slice(2, 4))
    })

    // Stored XSS: uploads pass on filename extension alone, so an SVG (or an
    // `.png` declared text/html) lands with a script-bearing body and a
    // client-chosen mimeType, then gets served same-origin. Assets must never
    // reach the browser as a document.
    it('serves script-capable assets as downloads, never as same-origin documents', async () => {
        const server = await startServer()
        const spaceId = 'xss-space'
        const created = await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ slug: spaceId, label: 'XSS Space', permanent: true })
        })
        expect(created.status).toBe(201)

        const svgBody = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
        const uploadAsset = async (blob, filename) => {
            const form = new FormData()
            form.append('asset', blob, filename)
            const res = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/assets`, {
                method: 'POST',
                headers: withAuth(server.apiToken),
                body: form
            })
            expect(res.status).toBe(200)
            return (await res.json()).assetId
        }

        const svgId = await uploadAsset(new Blob([svgBody], { type: 'image/svg+xml' }), 'poster.svg')
        const svgRes = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/assets/${svgId}`)
        expect(svgRes.status).toBe(200)
        expect(svgRes.headers.get('x-content-type-options')).toBe('nosniff')
        expect(svgRes.headers.get('content-disposition')).toBe('attachment')

        // Extension-only acceptance: `.png` is on the allowlist, so a declared
        // text/html sails through the filter and would be echoed back as HTML.
        const htmlId = await uploadAsset(new Blob([svgBody], { type: 'text/html' }), 'looks-like.png')
        const htmlRes = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/assets/${htmlId}`)
        expect(htmlRes.status).toBe(200)
        expect(htmlRes.headers.get('content-type')).toBe('application/octet-stream')
        expect(htmlRes.headers.get('content-disposition')).toBe('attachment')

        // A real image keeps its type (and renders) — only nosniff is added.
        const pngId = await uploadAsset(new Blob(['png-bytes'], { type: 'image/png' }), 'flat.png')
        const pngRes = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/assets/${pngId}`)
        expect(pngRes.headers.get('content-type')).toContain('image/png')
        expect(pngRes.headers.get('content-disposition')).toBe(null)
        expect(pngRes.headers.get('x-content-type-options')).toBe('nosniff')

        // The project asset route serves the same blob store and needs the
        // same headers.
        const project = await createServerProject(server, spaceId, { title: 'XSS Project', slug: 'xss-project' })
        const projForm = new FormData()
        projForm.append('asset', new Blob([svgBody], { type: 'image/svg+xml' }), 'poster.svg')
        const projUpload = await fetch(`${server.baseUrl}/api/projects/${project.id}/assets`, {
            method: 'POST',
            headers: withAuth(server.apiToken),
            body: projForm
        })
        expect(projUpload.status).toBe(200)
        const projAssetId = (await projUpload.json()).asset.id
        const projRes = await fetch(`${server.baseUrl}/api/projects/${project.id}/assets/${projAssetId}`)
        expect(projRes.status).toBe(200)
        expect(projRes.headers.get('x-content-type-options')).toBe('nosniff')
        expect(projRes.headers.get('content-disposition')).toBe('attachment')
    })

    // Sandboxes are created with no ownerUserId (they must not count toward the
    // owned-space quota), and owner gating keyed on ownerUserId alone — so an
    // account was 403'd from managing its own sandbox.
    it('lets a signed-in account manage its own sandbox space', async () => {
        const editorToken = 'sandbox-owner-token'
        const server = await startServer({
            nodeEnv: 'production',
            extraEnv: {
                AUTH_SESSION_COOKIE_SECURE: 'false',
                EDITOR_API_TOKEN: editorToken,
                EDITOR_ALLOWED_SPACES: 'seed-space'
            }
        })

        const login = await fetch(`${server.baseUrl}/api/auth/session`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: editorToken })
        })
        expect(login.status).toBe(200)
        const cookie = (login.headers.get('set-cookie') || '').split(';')[0]
        const status = await fetch(`${server.baseUrl}/api/auth/session`, { headers: { Cookie: cookie } })
        const { sandboxSpaceId } = await status.json()
        expect(sandboxSpaceId).toMatch(/^sandbox-/)

        // First access provisions it.
        const scene = await fetch(`${server.baseUrl}/api/spaces/${sandboxSpaceId}/scene`, { headers: { Cookie: cookie } })
        expect(scene.status).toBe(200)

        const renamed = await fetch(`${server.baseUrl}/api/spaces/${sandboxSpaceId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', Cookie: cookie },
            body: JSON.stringify({ label: 'My Sandbox' })
        })
        expect(renamed.status).toBe(200)
        await expect(renamed.json()).resolves.toMatchObject({ space: { label: 'My Sandbox' } })

        // Someone else's sandbox stays someone else's.
        const guest = await fetch(`${server.baseUrl}/api/auth/session`)
        const guestSandboxId = (await guest.json()).sandboxSpaceId
        const stranger = await fetch(`${server.baseUrl}/api/spaces/${guestSandboxId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', Cookie: cookie },
            body: JSON.stringify({ label: 'Not Mine' })
        })
        expect(stranger.status).toBe(403)
    })
})

describe('open-call application contracts', () => {
    it('accepts public submissions without auth, gates review behind admin, and validates status updates', async () => {
        const server = await startServer({ nodeEnv: 'production' })

        const submitRes = await fetch(`${server.baseUrl}/api/open-calls/beyond_form/applications`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name: 'Test Applicant',
                email: 'test@example.am',
                city: 'Gyumri',
                why: 'City and Time',
                experience: ['3D մոդելավորում']
            })
        })
        expect(submitRes.status).toBe(201)
        const submitted = await submitRes.json()
        expect(submitted.ok).toBe(true)
        expect(submitted.id).toBeTruthy()

        const invalidRes = await fetch(`${server.baseUrl}/api/open-calls/beyond_form/applications`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: '', email: 'nope' })
        })
        expect(invalidRes.status).toBe(400)

        const unauthenticatedList = await fetch(`${server.baseUrl}/api/open-calls/beyond_form/applications`)
        expect([401, 403]).toContain(unauthenticatedList.status)

        const listRes = await fetch(`${server.baseUrl}/api/open-calls/beyond_form/applications`, {
            headers: withAuth(server.apiToken)
        })
        expect(listRes.status).toBe(200)
        const listed = await listRes.json()
        expect(listed.applications).toHaveLength(1)
        expect(listed.applications[0].id).toBe(submitted.id)
        expect(listed.applications[0].status).toBe('new')
        expect(listed.applications[0].payload.why).toBe('City and Time')

        expect([401, 403]).toContain((await fetch(`${server.baseUrl}/api/open-calls`)).status)
        const callsRes = await fetch(`${server.baseUrl}/api/open-calls`, { headers: withAuth(server.apiToken) })
        expect(callsRes.status).toBe(200)
        expect((await callsRes.json()).calls).toEqual([
            { callId: 'beyond_form', total: 1, fresh: 1, latestAt: listed.applications[0].createdAt }
        ])

        const patchRes = await fetch(`${server.baseUrl}/api/open-calls/beyond_form/applications/${submitted.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ status: 'shortlist', notes: 'strong portfolio' })
        })
        expect(patchRes.status).toBe(200)
        const patched = await patchRes.json()
        expect(patched.application.status).toBe('shortlist')
        expect(patched.application.notes).toBe('strong portfolio')

        const badPatch = await fetch(`${server.baseUrl}/api/open-calls/beyond_form/applications/${submitted.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ status: 'maybe' })
        })
        expect(badPatch.status).toBe(400)

        const unauthenticatedDelete = await fetch(`${server.baseUrl}/api/open-calls/beyond_form/applications/${submitted.id}`, {
            method: 'DELETE'
        })
        expect([401, 403]).toContain(unauthenticatedDelete.status)

        const wrongCallDelete = await fetch(`${server.baseUrl}/api/open-calls/other_call/applications/${submitted.id}`, {
            method: 'DELETE',
            headers: withAuth(server.apiToken)
        })
        expect(wrongCallDelete.status).toBe(404)

        const deleteRes = await fetch(`${server.baseUrl}/api/open-calls/beyond_form/applications/${submitted.id}`, {
            method: 'DELETE',
            headers: withAuth(server.apiToken)
        })
        expect(deleteRes.status).toBe(200)
        expect((await deleteRes.json()).ok).toBe(true)

        const afterDelete = await fetch(`${server.baseUrl}/api/open-calls/beyond_form/applications`, {
            headers: withAuth(server.apiToken)
        })
        expect((await afterDelete.json()).applications).toHaveLength(0)
    })

    it('answers submission preflights permissively for sandboxed (Origin: null) iframes', async () => {
        const server = await startServer({ nodeEnv: 'production', extraEnv: { CORS_ORIGINS: 'https://diiii.xyz' } })

        const preflight = await fetch(`${server.baseUrl}/api/open-calls/beyond_form/applications`, {
            method: 'OPTIONS',
            headers: {
                Origin: 'null',
                'Access-Control-Request-Method': 'POST',
                'Access-Control-Request-Headers': 'Content-Type'
            }
        })
        expect(preflight.status).toBe(204)
        expect(preflight.headers.get('access-control-allow-origin')).toBe('*')
        expect(preflight.headers.get('access-control-allow-methods')).toContain('POST')

        const submitRes = await fetch(`${server.baseUrl}/api/open-calls/beyond_form/applications`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: 'null' },
            body: JSON.stringify({ name: 'Sandboxed Applicant', email: 'sandbox@example.am' })
        })
        expect(submitRes.status).toBe(201)
        expect(submitRes.headers.get('access-control-allow-origin')).toBe('*')
    })

    it('lets a sandboxed code page read the house font from a client dir', async () => {
        // express.static's setHeaders is (res, path, stat): the request is not an
        // argument. Read on a `di` install 2026-09-06 — every /fonts request from
        // origin "null" came back without the header and the house face fell back.
        const clientDir = await mkdtemp(path.join(os.tmpdir(), 'dii-client-'))
        await mkdir(path.join(clientDir, 'fonts'), { recursive: true })
        await writeFile(path.join(clientDir, 'index.html'), '<!doctype html><title>x</title>')
        await writeFile(path.join(clientDir, 'fonts', 'inter-regular.woff'), 'not-really-a-font')
        await writeFile(path.join(clientDir, 'plain.txt'), 'no header for this one')
        const server = await startServer({ nodeEnv: 'production', extraEnv: { CLIENT_DIR: clientDir, CORS_ORIGINS: 'https://diiii.xyz' } })
        const origin = new URL(server.baseUrl).origin

        const font = await fetch(`${origin}/fonts/inter-regular.woff`, { headers: { Origin: 'null' } })
        expect(font.status).toBe(200)
        expect(font.headers.get('access-control-allow-origin')).toBe('*')

        const other = await fetch(`${origin}/plain.txt`, { headers: { Origin: 'null' } })
        expect(other.status).toBe(200)
        expect(other.headers.get('access-control-allow-origin')).toBeNull()
    })

    // Regression guard for feat/wcc-landing-project: the WCC landing became a
    // `code` project living in a sandboxed (opaque-origin) srcdoc iframe, and
    // its process gallery loads /wcc/process/*.jpeg into WebGL textures — a
    // CORS-mode fetch, same class as the font case above. Without this, the
    // gallery silently renders nothing and logs a CORS error nobody watching
    // the page would see.
    it('lets a sandboxed code page read wcc\'s public assets', async () => {
        const clientDir = await mkdtemp(path.join(os.tmpdir(), 'dii-client-'))
        await mkdir(path.join(clientDir, 'wcc', 'process'), { recursive: true })
        await writeFile(path.join(clientDir, 'index.html'), '<!doctype html><title>x</title>')
        await writeFile(path.join(clientDir, 'wcc', 'process', 'process-01.jpeg'), 'not-really-a-jpeg')
        const server = await startServer({ nodeEnv: 'production', extraEnv: { CLIENT_DIR: clientDir, CORS_ORIGINS: 'https://diiii.xyz' } })
        const origin = new URL(server.baseUrl).origin

        const photo = await fetch(`${origin}/wcc/process/process-01.jpeg`, { headers: { Origin: 'null' } })
        expect(photo.status).toBe(200)
        expect(photo.headers.get('access-control-allow-origin')).toBe('*')
    })

    it('serves project asset reads with permissive CORS for sandboxed iframes', async () => {
        const server = await startServer({ nodeEnv: 'production', extraEnv: { CORS_ORIGINS: 'https://diiii.xyz' } })

        const preflight = await fetch(`${server.baseUrl}/api/projects/some-project/assets/some-asset`, {
            method: 'OPTIONS',
            headers: { Origin: 'null', 'Access-Control-Request-Method': 'GET' }
        })
        expect(preflight.status).toBe(204)
        expect(preflight.headers.get('access-control-allow-origin')).toBe('*')

        const missing = await fetch(`${server.baseUrl}/api/projects/some-project/assets/some-asset`, {
            headers: { Origin: 'null' }
        })
        expect(missing.headers.get('access-control-allow-origin')).toBe('*')
    })

    it('lets a space owner mint invite links that grant scope on redeem, and revoke them', async () => {
        const editorToken = 'invite-owner-token'
        const server = await startServer({
            nodeEnv: 'production',
            extraEnv: {
                AUTH_SESSION_COOKIE_SECURE: 'false',
                EDITOR_API_TOKEN: editorToken,
                EDITOR_ALLOWED_SPACES: 'invite-space',
                GUEST_SPACES: ''
            }
        })

        const login = await fetch(`${server.baseUrl}/api/auth/session`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: editorToken })
        })
        expect(login.status).toBe(200)
        const ownerCookie = (login.headers.get('set-cookie') || '').split(';')[0]

        // Owner creates a private space.
        const created = await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
            body: JSON.stringify({ label: 'Invite Space', slug: 'invite-space' })
        })
        expect(created.status).toBe(201)

        // A stranger guest can neither see the space nor mint invites for it.
        const guest = await fetch(`${server.baseUrl}/api/auth/session`)
        const guestCookie = (guest.headers.get('set-cookie') || '').split(';')[0]
        const guestProbe = await fetch(`${server.baseUrl}/api/spaces/invite-space`, { headers: { Cookie: guestCookie } })
        expect(guestProbe.status).toBe(403)
        const guestMint = await fetch(`${server.baseUrl}/api/spaces/invite-space/invites`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: guestCookie },
            body: JSON.stringify({})
        })
        expect(guestMint.status).toBe(403)

        // Owner mints an invite — plaintext token shown once.
        const minted = await fetch(`${server.baseUrl}/api/spaces/invite-space/invites`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
            body: JSON.stringify({ label: 'crew' })
        })
        expect(minted.status).toBe(201)
        const mintedBody = await minted.json()
        expect(mintedBody.token).toMatch(/^dii_invite_/)
        expect(mintedBody.invite).toMatchObject({ spaceId: 'invite-space', label: 'crew', useCount: 0 })

        // Garbage and tampered tokens fail closed.
        const badRedeem = await fetch(`${server.baseUrl}/api/invites/redeem`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: guestCookie },
            body: JSON.stringify({ token: 'dii_invite_deadbeef.not-the-secret' })
        })
        expect(badRedeem.status).toBe(404)

        // Guest redeems the real invite → new cookie carries the space in scope.
        const redeemed = await fetch(`${server.baseUrl}/api/invites/redeem`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: guestCookie },
            body: JSON.stringify({ token: mintedBody.token })
        })
        expect(redeemed.status).toBe(200)
        await expect(redeemed.json()).resolves.toMatchObject({
            ok: true,
            granted: true,
            space: { id: 'invite-space' }
        })
        const grantedCookie = (redeemed.headers.get('set-cookie') || '').split(';')[0]
        expect(grantedCookie).toBeTruthy()
        const guestRead = await fetch(`${server.baseUrl}/api/spaces/invite-space`, { headers: { Cookie: grantedCookie } })
        expect(guestRead.status).toBe(200)

        // Scope membership is not ownership — the invited guest still can't
        // manage the space or mint further invites (no escalation).
        const invitedMint = await fetch(`${server.baseUrl}/api/spaces/invite-space/invites`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: grantedCookie },
            body: JSON.stringify({})
        })
        expect(invitedMint.status).toBe(403)

        // Owner sees usage, then revokes; a revoked invite stops redeeming.
        const listed = await fetch(`${server.baseUrl}/api/spaces/invite-space/invites`, { headers: { Cookie: ownerCookie } })
        expect(listed.status).toBe(200)
        const { invites } = await listed.json()
        expect(invites).toHaveLength(1)
        expect(invites[0].useCount).toBe(1)

        const revoked = await fetch(`${server.baseUrl}/api/spaces/invite-space/invites/${invites[0].id}`, {
            method: 'DELETE',
            headers: { Cookie: ownerCookie }
        })
        expect(revoked.status).toBe(200)

        const secondGuest = await fetch(`${server.baseUrl}/api/auth/session`)
        const secondCookie = (secondGuest.headers.get('set-cookie') || '').split(';')[0]
        const redeemRevoked = await fetch(`${server.baseUrl}/api/invites/redeem`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: secondCookie },
            body: JSON.stringify({ token: mintedBody.token })
        })
        expect(redeemRevoked.status).toBe(404)
    })
})

describe('open inscriptions (append-only portal writes)', () => {
    it('accepts anonymous inscriptions only on opted-in public spaces, append-only', async () => {
        const server = await startServer({ requireAuth: true })

        // field space: created by admin, made public + openInscriptions
        const create = await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ slug: 'vi-field', label: 'vi.ritual field' })
        })
        expect(create.status).toBe(201)
        const patch = await fetch(`${server.baseUrl}/api/spaces/vi-field`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ isPublic: true, openInscriptions: true })
        })
        expect(patch.status).toBe(200)
        const patched = await patch.json()
        expect(patched.space.openInscriptions).toBe(true)

        // a second public space WITHOUT the flag refuses inscriptions
        const other = await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ slug: 'plain-public', label: 'Plain' })
        })
        expect(other.status).toBe(201)
        await fetch(`${server.baseUrl}/api/spaces/plain-public`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ isPublic: true })
        })
        const refused = await fetch(`${server.baseUrl}/api/spaces/plain-public/inscriptions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: 'anna', word: 'thread' })
        })
        expect(refused.status).toBe(403)

        // anonymous inscription on the opted-in space lands as a scene object
        const inscribe = await fetch(`${server.baseUrl}/api/spaces/vi-field/inscriptions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: '  anna ', word: 'thread  across ' })
        })
        expect(inscribe.status).toBe(201)
        const inscribed = await inscribe.json()
        expect(inscribed.ok).toBe(true)
        expect(inscribed.id.startsWith('insc-')).toBe(true)
        expect(inscribed.total).toBe(1)
        // one-time proof of authorship comes back raw, exactly once
        expect(typeof inscribed.proof).toBe('string')
        expect(inscribed.proof.length).toBeGreaterThanOrEqual(24)

        const sceneRes = await fetch(`${server.baseUrl}/api/spaces/vi-field/scene`)
        expect(sceneRes.status).toBe(200)
        const scenePayload = await sceneRes.json()
        const stones = (scenePayload.scene?.objects || []).filter((obj) => obj.id.startsWith('insc-'))
        expect(stones.length).toBe(1)
        expect(stones[0].type).toBe('text-2d')
        expect(stones[0].data).toBe('anna · thread across')
        // the publicly readable object carries only the sha256, never the raw proof
        const { createHash } = await import('node:crypto')
        expect(stones[0].proofHash).toBe(createHash('sha256').update(inscribed.proof, 'utf8').digest('hex'))
        expect(JSON.stringify(scenePayload)).not.toContain(inscribed.proof)

        // self-unmake: wrong proof 403, unknown id 404, right proof removes the stone
        const wrongProof = await fetch(`${server.baseUrl}/api/spaces/vi-field/inscriptions/${inscribed.id}`, {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ proof: 'not-the-proof' })
        })
        expect(wrongProof.status).toBe(403)
        const unknownId = await fetch(`${server.baseUrl}/api/spaces/vi-field/inscriptions/insc-does-not-exist`, {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ proof: inscribed.proof })
        })
        expect(unknownId.status).toBe(404)
        const deletePreflight = await fetch(`${server.baseUrl}/api/spaces/vi-field/inscriptions/${inscribed.id}`, {
            method: 'OPTIONS',
            headers: { Origin: 'null', 'Access-Control-Request-Method': 'DELETE', 'Access-Control-Request-Headers': 'Content-Type' }
        })
        expect(deletePreflight.status).toBe(204)
        expect(deletePreflight.headers.get('access-control-allow-origin')).toBe('*')
        const versionBefore = (await (await fetch(`${server.baseUrl}/api/spaces/vi-field`, { headers: withAuth(server.apiToken) })).json()).space.sceneVersion
        const unmade = await fetch(`${server.baseUrl}/api/spaces/vi-field/inscriptions/${inscribed.id}`, {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ proof: inscribed.proof })
        })
        expect(unmade.status).toBe(200)
        const unmadeBody = await unmade.json()
        expect(unmadeBody).toEqual({ ok: true, id: inscribed.id, total: 0 })
        const sceneAfter = await (await fetch(`${server.baseUrl}/api/spaces/vi-field/scene`)).json()
        expect((sceneAfter.scene?.objects || []).filter((obj) => obj.id.startsWith('insc-')).length).toBe(0)
        const versionAfter = (await (await fetch(`${server.baseUrl}/api/spaces/vi-field`, { headers: withAuth(server.apiToken) })).json()).space.sceneVersion
        expect(versionAfter).toBe(versionBefore + 1)

        // a word is required
        const empty = await fetch(`${server.baseUrl}/api/spaces/vi-field/inscriptions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: 'anna', word: '   ' })
        })
        expect(empty.status).toBe(400)

        // sandboxed viewers (opaque origin) need CORS on the public paths
        const preflight = await fetch(`${server.baseUrl}/api/spaces/vi-field/inscriptions`, {
            method: 'OPTIONS',
            headers: { Origin: 'null', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'Content-Type' }
        })
        expect(preflight.status).toBe(204)
        expect(preflight.headers.get('access-control-allow-origin')).toBe('*')
        const sceneCors = await fetch(`${server.baseUrl}/api/spaces/vi-field/scene`, { headers: { Origin: 'null' } })
        expect(sceneCors.headers.get('access-control-allow-origin')).toBe('*')

        // the generic ops route stays gated — inscriptions do not open writes
        const rawOps = await fetch(`${server.baseUrl}/api/spaces/vi-field/ops`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ baseVersion: 1, ops: [{ type: 'deleteObject', payload: { objectId: inscribed.id } }] })
        })
        expect(rawOps.status).toBe(401)

        // allowEdits=false is the owner's kill switch
        await fetch(`${server.baseUrl}/api/spaces/vi-field`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ allowEdits: false })
        })
        const killed = await fetch(`${server.baseUrl}/api/spaces/vi-field/inscriptions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: 'b', word: 'later' })
        })
        expect(killed.status).toBe(403)
    })
})

describe('session revocation (logout)', () => {
    it('rejects a session that was issued before logout', async () => {
        const server = await startServer({ requireAuth: true })
        seedAccount(server, 'revoke-one')
        const cookie = mintSessionCookie('revoke-one')

        await expect(readSession(server, cookie)).resolves.toMatchObject({
            authenticated: true,
            type: 'session',
            subject: 'revoke-one'
        })

        const logout = await fetch(`${server.baseUrl}/api/auth/session`, {
            method: 'DELETE',
            headers: { Cookie: cookie }
        })
        expect(logout.status).toBe(204)

        const after = await readSession(server, cookie)
        expect(after.subject).not.toBe('revoke-one')
        expect(after.type).toBe('guest')
    })

    it('rejects a second device holding a session for the same account', async () => {
        const server = await startServer({ requireAuth: true })
        seedAccount(server, 'revoke-two')
        const phone = mintSessionCookie('revoke-two')
        const laptop = mintSessionCookie('revoke-two')

        await expect(readSession(server, laptop)).resolves.toMatchObject({ subject: 'revoke-two' })

        const logout = await fetch(`${server.baseUrl}/api/auth/session`, {
            method: 'DELETE',
            headers: { Cookie: phone }
        })
        expect(logout.status).toBe(204)

        const after = await readSession(server, laptop)
        expect(after.subject).not.toBe('revoke-two')
        expect(after.type).toBe('guest')
    })

    it('keeps verifying a session whose subject has no user row, and logs it out without error', async () => {
        const server = await startServer({ requireAuth: true })
        const cookie = mintSessionCookie('sandbox-only-subject')

        await expect(readSession(server, cookie)).resolves.toMatchObject({
            authenticated: true,
            type: 'session',
            subject: 'sandbox-only-subject'
        })

        const logout = await fetch(`${server.baseUrl}/api/auth/session`, {
            method: 'DELETE',
            headers: { Cookie: cookie }
        })
        expect(logout.status).toBe(204)

        // Nothing to revoke without a user row: the same cookie still verifies,
        // exactly as it did before token_version existed.
        await expect(readSession(server, cookie)).resolves.toMatchObject({
            authenticated: true,
            subject: 'sandbox-only-subject'
        })
    })
})

describe('session revocation reaches the realtime layer', () => {
    it('refuses a Socket.IO connection made with a cookie that was revoked by logout', async () => {
        const server = await startServer({ requireAuth: true })
        seedAccount(server, 'revoke-socket')
        const cookie = mintSessionCookie('revoke-socket')

        // Positive case first, so a suite that simply broke sockets cannot pass.
        await expect(connectSocket(server, cookie)).resolves.toMatchObject({ connected: true })

        const logout = await fetch(`${server.baseUrl}/api/auth/session`, {
            method: 'DELETE',
            headers: { Cookie: cookie }
        })
        expect(logout.status).toBe(204)

        // The cookie is still signature-valid and unexpired — only token_version
        // has moved. Without the check on the socket entry point a logged-out
        // cookie could still open a realtime connection and keep writing.
        await expect(connectSocket(server, cookie)).resolves.toMatchObject({
            connected: false,
            error: 'Unauthorized'
        })
    })
})

// A local install (`di up`, DI_LOCAL=1 from the CLI runner) must be able to
// say so to the client — otherwise the browser keeps speaking hosted-product
// copy ("sign in to edit", "3 free spaces") to the person who owns the whole
// machine. One boolean, surfaced twice: on the session (the app's contract)
// and on /api/config (which the landing page already fetches — it must never
// have to mint a guest session just to learn where it is running).
describe('local-install truth (DI_LOCAL)', () => {
    it('reports local: true on session and config when DI_LOCAL=1', async () => {
        const server = await startServer({ requireAuth: false, extraEnv: { DI_LOCAL: '1' } })
        const session = await (await fetch(`${server.baseUrl}/api/auth/session`)).json()
        expect(session.local).toBe(true)
        expect(session.requireAuth).toBe(false)

        const config = await (await fetch(`${server.baseUrl}/api/config`)).json()
        expect(config.config.local).toBe(true)
        expect(config.config.requireAuth).toBe(false)
    })

    // The quota is the other half of the sentence this describe block is about,
    // and it was still being sent: SpaceHub renders `spaceLimit` as "+ Create ·
    // 0/3" whenever the number is finite, so a local install advertised a free
    // tier it does not have. null is the value that removes the counter — the
    // client already guards on Number.isFinite.
    it('reports no space quota on a local install', async () => {
        const server = await startServer({ requireAuth: false, extraEnv: { DI_LOCAL: '1' } })
        const session = await (await fetch(`${server.baseUrl}/api/auth/session`)).json()
        expect(session.spaceLimit).toBeNull()
        expect(session.canCreateSpace).toBe(true)
    })

    it('still reports the free-tier quota on a hosted boot', async () => {
        const server = await startServer({ requireAuth: true })
        const session = await (await fetch(`${server.baseUrl}/api/auth/session`)).json()
        expect(Number.isFinite(session.spaceLimit)).toBe(true)
    })

    it('reports local: false on a hosted-style boot, with requireAuth mirrored on config', async () => {
        const server = await startServer({ requireAuth: true })
        const session = await (await fetch(`${server.baseUrl}/api/auth/session`)).json()
        expect(session.local).toBe(false)
        expect(session.requireAuth).toBe(true)

        const config = await (await fetch(`${server.baseUrl}/api/config`)).json()
        expect(config.config.local).toBe(false)
        expect(config.config.requireAuth).toBe(true)
    })
})

// The guest cookie must not outlive the room it is scoped to: guest sandboxes
// are swept after 7 idle days (config.sandboxTtlMs) and guest snapshots are
// never revived, but the cookie used to claim 30 days — a promise the sweep
// could not keep. The session's expiresAt now tracks the sandbox TTL.
describe('guest session TTL matches the sandbox sweep', () => {
    it('issues guest sessions that expire with the sandbox TTL, not after it', async () => {
        const server = await startServer({ requireAuth: true })
        const session = await (await fetch(`${server.baseUrl}/api/auth/session`)).json()
        expect(session.type).toBe('guest')
        // expiresAt is a ms epoch (authSession.js), not an ISO string
        const ttlMs = Number(session.expiresAt) - Date.now()
        const sevenDays = 7 * 24 * 60 * 60 * 1000
        expect(ttlMs).toBeGreaterThan(sevenDays - 60 * 60 * 1000)
        expect(ttlMs).toBeLessThanOrEqual(sevenDays + 60 * 60 * 1000)
    })
})

// A mistyped space id must be distinguishable from a locked door: the client's
// restricted card says "nothing lives at this address" only if the server
// answers 404 for a space that was never created, instead of the scope error
// it used to send for existent and nonexistent spaces alike.
describe('nonexistent space vs restricted space', () => {
    it('404s a guest GET for a space that never existed, 403s one that exists but is out of scope', async () => {
        const server = await startServer({ requireAuth: true, extraEnv: { GITHUB_CLIENT_ID: 'd', GITHUB_CLIENT_SECRET: 'd' } })
        // admin creates a private space
        const login = await fetch(`${server.baseUrl}/api/auth/session`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: 'test-token' })
        })
        expect(login.status).toBe(200)
        const adminCookie = (login.headers.get('set-cookie') || '').split(';')[0]
        const created = await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
            body: JSON.stringify({ label: 'secret-lab' })
        })
        expect(created.status).toBe(201)

        // a fresh guest session
        const guest = await fetch(`${server.baseUrl}/api/auth/session`)
        const guestCookie = (guest.headers.get('set-cookie') || '').split(';')[0]

        const missing = await fetch(`${server.baseUrl}/api/spaces/br-id-gr`, { headers: { Cookie: guestCookie } })
        expect(missing.status).toBe(404)

        const locked = await fetch(`${server.baseUrl}/api/spaces/secret-lab`, { headers: { Cookie: guestCookie } })
        expect(locked.status).toBe(403)
    })

    // The scene read is the one every room opens with, and it used to
    // provision the space it was asked for: a directory and a blank
    // scene.json per mistyped id, in the real data tier. With auth on,
    // requireReadRole's 404 hid this; with auth off (a `di up` install) the
    // handler ran, and seven stub folders appeared during the 2026-09-06
    // festival-machine test. A read must answer 404 and leave the disk alone
    // in both modes — and a boot-ensured space that has a row but no
    // scene.json yet (main) must still read as the blank scene, since the
    // read no longer writes one.
    it('404s a scene read for a space that never existed and leaves the disk alone, auth on or off', async () => {
        for (const requireAuth of [false, true]) {
            const server = await startServer({ requireAuth })
            const spacesDir = path.join(server.dataRoot, 'spaces')
            const before = (await readdir(spacesDir)).sort()
            expect(before).toContain('main')

            const missing = await fetch(`${server.baseUrl}/api/spaces/never-made/scene`, { headers: withAuth(server.apiToken) })
            expect(missing.status).toBe(404)
            await expect(missing.json()).resolves.toMatchObject({ error: 'Space not found.' })
            expect((await readdir(spacesDir)).sort()).toEqual(before)
            expect(fs.existsSync(path.join(spacesDir, 'never-made'))).toBe(false)

            const main = await fetch(`${server.baseUrl}/api/spaces/main/scene`, { headers: withAuth(server.apiToken) })
            expect(main.status).toBe(200)
            const payload = await main.json()
            expect(payload.scene).toBeTruthy()
            expect(payload.version).toBe(0)
            // Reading did not write the blank scene down either.
            expect(fs.existsSync(path.join(spacesDir, 'main', 'scene.json'))).toBe(false)
        }
    })
})

// Work as files, the browser's half. The same document `di save` writes and
// `di open` reads — one file holding a space, its whole history and its assets
// — reachable without a terminal.
//
// Both routes SPAWN scripts/space-bundle.mjs rather than reimplementing the
// format. These check the two things that wiring can get wrong: that the file
// coming out is really a bundle, and that the failures arrive as something a
// browser can act on rather than as a 500.
describe('saving and opening a space as a file', () => {
    it('hands back a real bundle, named for the space', async () => {
        const server = await startServer({ requireAuth: false })
        await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ label: 'saveable', permanent: true })
        })

        const response = await fetch(`${server.baseUrl}/api/spaces/saveable/bundle`)
        expect(response.status).toBe(200)
        expect(response.headers.get('content-disposition')).toContain('saveable.diiii')

        // A gzip member, not an error page with a 200 on it.
        const bytes = Buffer.from(await response.arrayBuffer())
        expect(bytes.length).toBeGreaterThan(0)
        expect(bytes[0]).toBe(0x1f)
        expect(bytes[1]).toBe(0x8b)
    })

    // Every save used to leave a whole copy of the space in the temp folder for
    // good, from 2026-08-19 on: the callback that removes it read a variable the
    // handler had already set to null.
    it('leaves no copy of the space in the temp folder once the file is handed over', async () => {
        const server = await startServer({ requireAuth: false })
        // A name of its own finds this test's copies in the shared temp folder.
        // (A private TMPDIR would not do: Node ignores it when its binary
        // carries file capabilities, as it does on a desk that may use port 80.)
        const spaceId = `handed-over-${process.pid}-${Date.now()}`
        const made = await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ label: spaceId, permanent: true })
        })
        expect(made.ok).toBe(true)
        const copies = () => fs.readdirSync(os.tmpdir())
            .filter(name => name.startsWith('di-bundle-') && fs.existsSync(path.join(os.tmpdir(), name, `${spaceId}.diiii`)))

        // Read to the end, and asked for its headers only.
        const response = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/bundle`)
        expect(response.status).toBe(200)
        expect((await response.arrayBuffer()).byteLength).toBeGreaterThan(0)
        expect((await fetch(`${server.baseUrl}/api/spaces/${spaceId}/bundle`, { method: 'HEAD' })).status).toBe(200)

        // Refused before a byte goes out: the browser still gets an answer.
        const refused = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/bundle`, {
            headers: { Range: 'bytes=99999999999-' },
            signal: AbortSignal.timeout(5000)
        })
        expect(refused.status).toBe(416)

        // Called off while the file is still being made: nobody is left to
        // answer, and it is no fault of the server.
        const calledOff = new AbortController()
        const gone = fetch(`${server.baseUrl}/api/spaces/${spaceId}/bundle`, { signal: calledOff.signal }).catch(error => error.name)
        await fetch(`${server.baseUrl}/api/health`)
        calledOff.abort()
        expect(await gone).toBe('AbortError')
        // This save begins later than the one called off, so it also ends later.
        expect((await (await fetch(`${server.baseUrl}/api/spaces/${spaceId}/bundle`)).arrayBuffer()).byteLength).toBeGreaterThan(0)
        const { events } = await (await fetch(`${server.baseUrl}/api/events`)).json()
        expect(events.filter(event => JSON.stringify(event).includes('aborted'))).toEqual([])

        const deadline = Date.now() + 3000
        while (copies().length && Date.now() < deadline) await wait(50)
        expect(copies()).toEqual([])
    })

    it('opens a saved file back into a space', async () => {
        const server = await startServer({ requireAuth: false })
        await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ label: 'round trip', permanent: true })
        })
        const saved = Buffer.from(await (await fetch(`${server.baseUrl}/api/spaces/round-trip/bundle`)).arrayBuffer())

        const form = new FormData()
        form.append('bundle', new Blob([saved]), 'round-trip.diiii')
        form.append('as', 'came-back')
        const response = await fetch(`${server.baseUrl}/api/spaces/bundle`, { method: 'POST', body: form })
        expect(response.status).toBe(201)
        expect((await response.json()).spaceId).toBe('came-back')

        const listed = await (await fetch(`${server.baseUrl}/api/spaces`)).json()
        expect(listed.spaces.map((space) => space.id)).toContain('came-back')
    })

    it('answers a name already taken with 409 and a code, not with terminal flags', async () => {
        // The tool says "use --force to overwrite or --as <newId>", which is
        // good advice in a terminal and meaningless in a page. The browser gets
        // the fact and offers its own way out.
        const server = await startServer({ requireAuth: false })
        await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ label: 'clashing', permanent: true })
        })
        const saved = Buffer.from(await (await fetch(`${server.baseUrl}/api/spaces/clashing/bundle`)).arrayBuffer())

        const form = new FormData()
        form.append('bundle', new Blob([saved]), 'clashing.diiii')
        const response = await fetch(`${server.baseUrl}/api/spaces/bundle`, { method: 'POST', body: form })
        expect(response.status).toBe(409)
        const body = await response.json()
        expect(body.code).toBe('space_exists')
        expect(body.spaceId).toBe('clashing')
        expect(body.error).not.toContain('--force')
        expect(body.error).not.toContain('--as')
    })

    it('refuses something that is not a di.iiii file, with the reason', async () => {
        // multer rejects by throwing, which the generic handler turns into a
        // 500 "Server error" — so the one sentence that says what to do instead
        // never arrives.
        const server = await startServer({ requireAuth: false })
        const form = new FormData()
        form.append('bundle', new Blob([Buffer.from('not a bundle')]), 'notes.txt')
        const response = await fetch(`${server.baseUrl}/api/spaces/bundle`, { method: 'POST', body: form })
        expect(response.status).toBe(400)
        expect((await response.json()).error).toMatch(/Not a di\.iiii file/)
    })

    // The import route called grantSpaceToSessionUser(req, opened) against a
    // (req, res, userId, spaceId) signature, so userId was undefined and the
    // grant returned at once: every signed-in account that opened a file got a
    // 201 and a space it could not open. Auth ON here — with auth off every
    // request is an admin and the missing grant never shows.
    it('lets the signed-in account that opened a file into the space it made', async () => {
        const server = await startServer({
            nodeEnv: 'production',
            extraEnv: { AUTH_SESSION_COOKIE_SECURE: 'false' }
        })
        const made = await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ label: 'carried file' })
        })
        expect(made.status).toBe(201)
        const saved = await fetch(`${server.baseUrl}/api/spaces/carried-file/bundle`, { headers: withAuth(server.apiToken) })
        expect(saved.status).toBe(200)
        const bytes = Buffer.from(await saved.arrayBuffer())
        // Gone from this server, so the file opens under its own name — the
        // way the Spaces page sends it, with no `as`.
        const removed = await fetch(`${server.baseUrl}/api/spaces/carried-file`, { method: 'DELETE', headers: withAuth(server.apiToken) })
        expect(removed.status).toBe(200)
        // Delete is the soft delete now (the space waits in the trash); the file
        // opens under its own name only once the trash has let go of it.
        const purged = await fetch(`${server.baseUrl}/api/spaces/carried-file/purge`, { method: 'DELETE', headers: withAuth(server.apiToken) })
        expect(purged.status).toBe(200)

        const register = await fetch(`${server.baseUrl}/api/auth/password/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: 'importer', password: 'importer-passphrase-9x' })
        })
        expect(register.status).toBeLessThan(300)
        const accountCookie = (register.headers.get('set-cookie') || '').split(';')[0]
        expect(accountCookie).toBeTruthy()

        const form = new FormData()
        form.append('bundle', new Blob([bytes]), 'carried-file.diiii')
        const opened = await fetch(`${server.baseUrl}/api/spaces/bundle`, {
            method: 'POST',
            headers: { Cookie: accountCookie },
            body: form
        })
        const openedBody = await opened.json()
        expect({ status: opened.status, body: openedBody }).toMatchObject({ status: 201, body: { spaceId: 'carried-file' } })
        // The grant re-issues the cookie so the space is in scope at once.
        const refreshedCookie = (opened.headers.get('set-cookie') || '').split(';')[0]
        expect(refreshedCookie).toBeTruthy()

        const session = await (await fetch(`${server.baseUrl}/api/auth/session`, { headers: { Cookie: refreshedCookie } })).json()
        expect(session.spaces).toContain('carried-file')
        const scene = await fetch(`${server.baseUrl}/api/spaces/carried-file/scene`, { headers: { Cookie: refreshedCookie } })
        expect({ status: scene.status, body: scene.status === 200 ? null : await scene.json() }).toEqual({ status: 200, body: null })

        // …and only that one: a second account gets nothing from it.
        const stranger = await fetch(`${server.baseUrl}/api/auth/password/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: 'stranger', password: 'stranger-passphrase-9x' })
        })
        const strangerCookie = (stranger.headers.get('set-cookie') || '').split(';')[0]
        const refused = await fetch(`${server.baseUrl}/api/spaces/carried-file/scene`, { headers: { Cookie: strangerCookie } })
        expect(refused.status).toBe(403)
    })

    it('keeps node\'s own warnings out of what the browser is shown', async () => {
        // node prints an ExperimentalWarning the first time node:sqlite loads.
        // In a terminal it is noise; in a dialog it is the first thing read.
        const server = await startServer({ requireAuth: false })
        await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ label: 'noisy', permanent: true })
        })
        const saved = Buffer.from(await (await fetch(`${server.baseUrl}/api/spaces/noisy/bundle`)).arrayBuffer())
        const form = new FormData()
        form.append('bundle', new Blob([saved]), 'noisy.diiii')
        const response = await fetch(`${server.baseUrl}/api/spaces/bundle`, { method: 'POST', body: form })
        const body = await response.json()
        expect(body.error).not.toMatch(/ExperimentalWarning|\(node:\d+\)/)
    })
})


// THE DOTFILE TRAP, which has now bitten twice.
//
// `res.sendFile(absolutePath)` looks harmless and is not: `send` applies
// dotfiles: 'ignore' to EVERY segment of the path, and the default install
// lives in `~/.di`. So on a real `di` install every asset anyone uploaded
// 404'd — while the API answered, the app loaded and the upload itself
// returned 201 with a URL. It reads as a routing bug and it is not one.
//
// It was found and fixed once for index.html (index.js serves it with `root`),
// and the same line was left in the project asset route, where it survived
// until someone put a real library into a real install. Hence a test with a
// dot in the path rather than a note in a doc.
describe('assets serve from a hidden directory (~/.di is one)', () => {
    it('serves an uploaded project asset back, byte for byte', async () => {
        const server = await startServer({ requireAuth: false, hiddenDataRoot: true })
        expect(server.dataRoot).toContain('/.dii-hidden-data-')

        await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ label: 'dotted', permanent: true })
        })
        const created = await (await fetch(`${server.baseUrl}/api/spaces/dotted/projects`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title: 'dotted project' })
        })).json()
        const projectId = created?.project?.id
        expect(projectId).toBeTruthy()

        const bytes = Buffer.from('%PDF-1.4 a small but real file\n')
        const form = new FormData()
        form.append('asset', new Blob([bytes], { type: 'application/pdf' }), 'paper.pdf')
        const uploaded = await (await fetch(`${server.baseUrl}/api/projects/${projectId}/assets`, {
            method: 'POST',
            body: form
        })).json()
        const url = uploaded?.asset?.url
        expect(url).toBeTruthy()

        // The whole point: the URL the server just handed out must serve.
        const fetched = await fetch(new URL(url, server.baseUrl.replace(/\/serverXR$/, '')))
        expect(fetched.status).toBe(200)
        expect(Buffer.from(await fetched.arrayBuffer()).equals(bytes)).toBe(true)
    })
})

// Sign in with Telegram. The mint endpoint is the entire trust boundary of the
// feature: it is the only thing standing between "di.bo says who this is" and
// a session on this server. It is tested here rather than only in the store's
// own unit tests because the store cannot see a request, and every failure
// below is a request-shaped one.
describe('sign in with Telegram', () => {
    // OAUTH_CALLBACK_BASE_URL is part of the config, not decoration: the
    // minted link goes into a chat message and has to be absolute.
    const withTelegram = {
        TELEGRAM_LOGIN_SECRET: 'test-bot-secret',
        TELEGRAM_BOT_USERNAME: '@diiii111bot',
        OAUTH_CALLBACK_BASE_URL: 'https://example.test'
    }

    it('is absent until a bot secret is configured', async () => {
        const server = await startServer({ requireAuth: true })
        const providers = await (await fetch(`${server.baseUrl}/api/auth/providers`)).json()
        expect(providers.telegram).toBe(false)
        // And the endpoint must mint nothing — an advertised-off provider
        // whose route still answers is the worst of both. It answers 401
        // rather than 404 because the unregistered path falls through to the
        // API's own auth guard; what matters is that no link comes back.
        const minted = await fetch(`${server.baseUrl}/api/auth/telegram/login-link`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-telegram-login-secret': 'anything' },
            body: JSON.stringify({ telegramId: '1' })
        })
        expect(minted.status).not.toBe(201)
        expect(await minted.text()).not.toContain('telegram/callback')
    })

    it('advertises itself, and its bot, once configured', async () => {
        const server = await startServer({ requireAuth: true, extraEnv: withTelegram })
        const providers = await (await fetch(`${server.baseUrl}/api/auth/providers`)).json()
        expect(providers.telegram).toBe(true)
        // Stored without the @, so a client can build t.me/<name> safely.
        expect(providers.telegramBot).toBe('diiii111bot')
    })

    it('refuses to mint a link for anyone who cannot present the bot secret', async () => {
        const server = await startServer({ requireAuth: true, extraEnv: withTelegram })
        for (const headers of [{}, { 'x-telegram-login-secret': 'wrong' }, { 'x-telegram-login-secret': '' }]) {
            const res = await fetch(`${server.baseUrl}/api/auth/telegram/login-link`, {
                method: 'POST',
                headers: { 'content-type': 'application/json', ...headers },
                body: JSON.stringify({ telegramId: '207260649' })
            })
            expect(res.status).toBe(401)
        }
    })

    it('refuses a Telegram id that is not a Telegram id', async () => {
        const server = await startServer({ requireAuth: true, extraEnv: withTelegram })
        for (const telegramId of ['', 'abc', '12a', '../../etc', '1'.repeat(21), null]) {
            const res = await fetch(`${server.baseUrl}/api/auth/telegram/login-link`, {
                method: 'POST',
                headers: { 'content-type': 'application/json', 'x-telegram-login-secret': 'test-bot-secret' },
                body: JSON.stringify({ telegramId })
            })
            expect(res.status, `should refuse ${JSON.stringify(telegramId)}`).toBe(400)
        }
    })

    it('turns a minted link into a real signed-in account, once', async () => {
        const server = await startServer({ requireAuth: true, extraEnv: withTelegram })
        const minted = await (await fetch(`${server.baseUrl}/api/auth/telegram/login-link`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-telegram-login-secret': 'test-bot-secret' },
            body: JSON.stringify({ telegramId: '207260649', displayName: 'A Kid' })
        })).json()
        expect(minted.url).toContain('/api/auth/telegram/callback?token=')

        const onServer = (url) => server.baseUrl + new URL(url).pathname + new URL(url).search
        const res = await fetch(onServer(minted.url), { redirect: 'manual' })
        expect(res.status).toBe(302)
        expect(res.headers.get('location')).toContain('auth=ok')
        const cookie = res.headers.get('set-cookie')
        expect(cookie, 'the callback must set a session cookie').toBeTruthy()

        // That cookie must be a NAMED person, not a guest — the whole point.
        const session = await (await fetch(`${server.baseUrl}/api/auth/session`, {
            headers: { cookie: cookie.split(';')[0] }
        })).json()
        expect(session.type).toBe('session')
        expect(session.label).toBe('A Kid')

        // And the link is spent: a forwarded chat message buys nothing.
        const replay = await fetch(onServer(minted.url), { redirect: 'manual' })
        expect(replay.headers.get('location')).toContain('auth=error')
    })

    it('never lets a minted link carry a role', async () => {
        // A bot compromise must cost accounts, not the platform.
        const server = await startServer({ requireAuth: true, extraEnv: withTelegram })
        const minted = await (await fetch(`${server.baseUrl}/api/auth/telegram/login-link`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-telegram-login-secret': 'test-bot-secret' },
            body: JSON.stringify({ telegramId: '999', displayName: 'Nobody', role: 'admin', isUnrestricted: true })
        })).json()
        const path = new URL(minted.url).pathname + new URL(minted.url).search
        const res = await fetch(server.baseUrl + path, { redirect: 'manual' })
        const cookie = res.headers.get('set-cookie').split(';')[0]
        const session = await (await fetch(`${server.baseUrl}/api/auth/session`, { headers: { cookie } })).json()
        expect(session.role).not.toBe('admin')
        expect(session.isUnrestricted).toBeFalsy()
    })

    it('sends a forged or expired link to the same dead end as a spent one', async () => {
        const server = await startServer({ requireAuth: true, extraEnv: withTelegram })
        for (const token of ['dii_tglogin_deadbeef.forged', 'nonsense', '']) {
            const res = await fetch(
                `${server.baseUrl}/api/auth/telegram/callback?token=${encodeURIComponent(token)}`,
                { redirect: 'manual' }
            )
            expect(res.status).toBe(302)
            expect(res.headers.get('location')).toContain('auth=error')
            expect(res.headers.get('set-cookie'), 'a bad link must not mint a session').toBeFalsy()
        }
    })
})

// di.bo acting AS a team member: POST /api/auth/telegram/act-token and what
// the token it returns can and cannot do. Owner's decision 2026-10-07. Every
// check runs against a real spawned server with auth ON, because the claim
// being tested ("the person's own access, never more") is about requests.
describe('di.bo acting as a person (act-token)', () => {
    const SECRET = 'test-bot-secret'
    const withTelegram = { TELEGRAM_LOGIN_SECRET: SECRET, OAUTH_CALLBACK_BASE_URL: 'https://example.test' }
    const PERSON = 'tg-sample-user-b'
    const TG_ID = '207260649'

    const readRows = (server, sql, ...params) => {
        const db = new DatabaseSync(path.join(server.dataRoot, 'di.db'), { readOnly: true })
        try { return db.prepare(sql).all(...params) } finally { db.close() }
    }
    const writeDb = (server, sql, ...params) => {
        const db = new DatabaseSync(path.join(server.dataRoot, 'di.db'))
        try { return db.prepare(sql).run(...params) } finally { db.close() }
    }
    // A person who signed in with Telegram once, reaching one space.
    const setup = async (extraEnv = {}) => {
        const server = await startServer({ requireAuth: true, extraEnv: { ...withTelegram, ...extraEnv } })
        await createSpaceWithScene(server, { spaceId: 'tg-mine', scene: { objects: [{ id: 'floor' }], assets: [] } })
        await createSpaceWithScene(server, { spaceId: 'tg-other', scene: { objects: [{ id: 'floor' }], assets: [] } })
        const now = Date.now()
        writeDb(server, `
            INSERT INTO users (id, provider, provider_id, email, display_name, role, spaces, created_at, updated_at)
            VALUES (?, 'telegram', ?, NULL, 'Sample User B', 'editor', ?, ?, ?)
        `, PERSON, TG_ID, JSON.stringify(['tg-mine']), now, now)
        return server
    }
    const mint = (server, telegramId = TG_ID, headers = { 'x-telegram-login-secret': SECRET }) => fetch(`${server.baseUrl}/api/auth/telegram/act-token`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify({ telegramId })
    })
    const as = (token, extra = {}) => ({ Authorization: `Bearer ${token}`, ...extra })
    const json = { 'Content-Type': 'application/json' }

    it('refuses anyone who cannot present the bot secret', async () => {
        const server = await setup()
        for (const headers of [{}, { 'x-telegram-login-secret': 'wrong' }, { 'x-telegram-login-secret': '' }]) {
            const res = await mint(server, TG_ID, headers)
            expect(res.status).toBe(401)
            expect(await res.text()).not.toContain('dii_tgact_')
        }
        expect((await mint(server, '12a')).status).toBe(400)
    })

    it('answers 404 for a Telegram id with no account, and never creates one', async () => {
        const server = await setup()
        const before = readRows(server, 'SELECT COUNT(*) AS n FROM users')[0].n
        const res = await mint(server, '555000111')
        expect(res.status).toBe(404)
        expect(await res.json()).toEqual({ bound: false })
        expect(readRows(server, 'SELECT COUNT(*) AS n FROM users')[0].n).toBe(before)
        expect(readRows(server, "SELECT COUNT(*) AS n FROM users WHERE provider = 'telegram' AND provider_id = '555000111'")[0].n).toBe(0)
        expect(readRows(server, 'SELECT COUNT(*) AS n FROM telegram_act_tokens')[0].n).toBe(0)
    })

    it('acts as the bound person, inside their spaces only, and every write says di.bo', async () => {
        const server = await setup()
        const res = await mint(server)
        expect(res.status).toBe(201)
        const body = await res.json()
        expect(body.token.startsWith('dii_tgact_')).toBe(true)
        expect(body).toMatchObject({ userId: PERSON, role: 'editor' })
        // 15 minutes, give or take the request.
        expect(Math.abs(body.expiresAt - (Date.now() + 15 * 60 * 1000))).toBeLessThan(10_000)
        // Only the hash is kept.
        const secret = body.token.split('.').slice(1).join('.')
        expect(JSON.stringify(readRows(server, 'SELECT * FROM telegram_act_tokens'))).not.toContain(secret)

        // A read in their space works; the same read outside it does not.
        const mine = await fetch(`${server.baseUrl}/api/spaces/tg-mine/projects`, { headers: as(body.token) })
        expect(mine.status).toBe(200)
        expect(mine.headers.get('set-cookie')).toBeFalsy()
        const theirs = await fetch(`${server.baseUrl}/api/spaces/tg-other/projects`, { headers: as(body.token) })
        expect(theirs.status).toBe(403)
        const writeOutside = await fetch(`${server.baseUrl}/api/spaces/tg-other/projects`, {
            method: 'POST', headers: as(body.token, json), body: JSON.stringify({ title: 'Not mine', slug: 'not-mine' })
        })
        expect(writeOutside.status).toBe(403)

        // A write inside it is stamped as theirs, through di.bo.
        const scene = await (await fetch(`${server.baseUrl}/api/spaces/tg-mine/scene`, { headers: as(body.token) })).json()
        const ops = await fetch(`${server.baseUrl}/api/spaces/tg-mine/ops`, {
            method: 'POST',
            headers: as(body.token, json),
            body: JSON.stringify({ baseVersion: scene.version, ops: [{ opId: 'via-dibo-1', type: 'addObject', payload: { object: { id: 'dibo-cube' } } }] })
        })
        expect(ops.status).toBe(200)
        const rows = readRows(server, "SELECT actor, actor_type, actor_label FROM space_ops WHERE space_id = 'tg-mine' AND data LIKE '%via-dibo-1%'")
        expect(rows).toEqual([{ actor: PERSON, actor_type: 'di.bo', actor_label: 'Sample User B via di.bo' }])

        // And the server's log has one line per write: who, through what, where,
        // how it ended. Written on the response's finish, so it can land a beat
        // after the client has the answer: wait for both lines, briefly.
        const writeLines = () => server.logs().split('\n').filter((l) => l.includes('[act-token] write'))
        for (let i = 0; i < 40 && writeLines().length < 2; i += 1) await wait(50)
        const logged = writeLines().map((l) => JSON.parse(l.slice(l.indexOf('{'))))
        expect(logged).toContainEqual(expect.objectContaining({ subject: PERSON, actor: 'di.bo', method: 'POST', path: '/api/spaces/tg-mine/ops', status: 200 }))
        expect(logged).toContainEqual(expect.objectContaining({ subject: PERSON, method: 'POST', path: '/api/spaces/tg-other/projects', status: 403 }))
    })

    it('never turns into a browser session, even on a route that re-issues one', async () => {
        const server = await setup()
        const { token } = await (await mint(server)).json()
        // Creating a space grants it to the creator and, for a browser, re-mints
        // the cookie. For di.bo's errand the grant lands and the cookie does not.
        const created = await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST', headers: as(token, json), body: JSON.stringify({ label: 'Made via di.bo', slug: 'tg-made' })
        })
        expect(created.status).toBe(201)
        expect(created.headers.get('set-cookie')).toBeFalsy()
        expect(JSON.parse(readRows(server, 'SELECT spaces FROM users WHERE id = ?', PERSON)[0].spaces)).toContain('tg-made')
    })

    it('refuses the routes a borrowed key must never reach, whatever the person\'s role', async () => {
        // Even root's token, on an admin account, is refused here: the list is
        // about the key, not the role or the tier.
        const server = await setup({ ACT_TOKEN_ROOT_TELEGRAM_IDS: TG_ID })
        writeDb(server, "UPDATE users SET role = 'admin' WHERE id = ?", PERSON)
        const { token } = await (await mint(server)).json()
        const refused = [
            ['POST', '/api/auth/telegram/act-token', { telegramId: TG_ID }, { 'x-telegram-login-secret': SECRET }],
            ['POST', '/api/auth/telegram/login-link', { telegramId: TG_ID }, { 'x-telegram-login-secret': SECRET }],
            ['GET', '/api/auth/session'],
            ['DELETE', '/api/auth/session'],
            ['GET', '/api/users'],
            ['PATCH', `/api/users/${PERSON}`, { role: 'admin' }],
            ['POST', '/api/spaces/tg-mine/sync-keys', { label: 'x' }],
            ['GET', '/api/spaces/tg-mine/sync-keys'],
            ['POST', '/api/integrations/ai/connect', { apiKey: 'sk-x' }],
            ['GET', '/api/dm/devices'],
            ['POST', '/api/approvals/decision', {}],
            ['POST', '/api/invites/redeem', { token: 'dii_invite_x.y' }],
            ['PATCH', '/api/spaces/tg-mine', { ownerUserId: PERSON }],
            ['PATCH', '/api/spaces/tg-mine', { trustedUserIds: [] }]
        ]
        for (const [method, route, payload, extra = {}] of refused) {
            const res = await fetch(`${server.baseUrl}${route}`, {
                method,
                headers: as(token, { ...json, ...extra }),
                ...(payload ? { body: JSON.stringify(payload) } : {})
            })
            expect(res.status, `${method} ${route}`).toBe(403)
            expect((await res.json()).error, `${method} ${route}`).toBe('not_through_di_bo')
        }
        expect(readRows(server, 'SELECT COUNT(*) AS n FROM telegram_act_tokens')[0].n, 'no second token was minted').toBe(1)
        expect(readRows(server, 'SELECT COUNT(*) AS n FROM space_sync_keys')[0].n).toBe(0)
        // A plain rename is the person's own business and still goes through.
        const renamed = await fetch(`${server.baseUrl}/api/spaces/tg-mine`, {
            method: 'PATCH', headers: as(token, json), body: JSON.stringify({ label: 'Renamed via di.bo' })
        })
        expect(renamed.status).toBe(200)
    })

    it('answers 401 to a forged, expired or signed-out token — never a guest', async () => {
        const server = await setup()
        const forged = await fetch(`${server.baseUrl}/api/spaces/tg-mine/projects`, { headers: as('dii_tgact_deadbeefdeadbeef.forged') })
        expect(forged.status).toBe(401)
        expect((await forged.json()).error).toBe('act_token_invalid')

        const expiring = await (await mint(server)).json()
        writeDb(server, 'UPDATE telegram_act_tokens SET expires_at = ? WHERE user_id = ?', Date.now() - 1000, PERSON)
        const expired = await fetch(`${server.baseUrl}/api/spaces/tg-mine/projects`, { headers: as(expiring.token) })
        expect(expired.status).toBe(401)
        expect(expired.headers.get('set-cookie'), 'a dead token must not be handed a guest session').toBeFalsy()

        // Signing out everywhere (the person's own logout bumps token_version)
        // ends di.bo's token the same moment it ends their cookies.
        const live = await (await mint(server)).json()
        expect((await fetch(`${server.baseUrl}/api/spaces/tg-mine/projects`, { headers: as(live.token) })).status).toBe(200)
        const logout = await fetch(`${server.baseUrl}/api/auth/session`, { method: 'DELETE', headers: { Cookie: mintSessionCookie(PERSON) } })
        expect(logout.status).toBe(204)
        expect((await fetch(`${server.baseUrl}/api/spaces/tg-mine/projects`, { headers: as(live.token) })).status).toBe(401)
    })

    // The owner, 2026-10-07: "make me root, Sample User B admin, and make the right
    // privileges" (actTokenTier.js). Three admin ACCOUNTS, three tiers: the
    // tier, not the account, decides how far di.bo reaches, and only downward.
    it('reaches by tier — root, admin, member — and never past the account', async () => {
        const server = await startServer({
            requireAuth: true,
            extraEnv: { ...withTelegram, ACT_TOKEN_ROOT_TELEGRAM_IDS: '111111', ACT_TOKEN_ADMIN_TELEGRAM_IDS: '222222, 444444' }
        })
        await createSpaceWithScene(server, { spaceId: 'tg-a', scene: { objects: [], assets: [] } })
        await createSpaceWithScene(server, { spaceId: 'tg-b', scene: { objects: [], assets: [] } })
        await createSpaceWithScene(server, { spaceId: 'tg-c', scene: { objects: [], assets: [] } })
        // tg-c is the space root deletes below. The helper marks spaces permanent,
        // and a permanent space is refused 409 by design (#789: an admin clears
        // `permanent` first, on the record) — so clear it here, the documented way.
        const unpinned = await fetch(`${server.baseUrl}/api/spaces/tg-c`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ permanent: false })
        })
        expect(unpinned.status).toBe(200)
        const now = Date.now()
        for (const [id, tg, role] of [['u-root', '111111', 'admin'], ['u-admin', '222222', 'admin'], ['u-member', '333333', 'admin'], ['u-listed-editor', '444444', 'editor']]) {
            writeDb(server, `
                INSERT INTO users (id, provider, provider_id, email, display_name, role, spaces, created_at, updated_at)
                VALUES (?, 'telegram', ?, NULL, ?, ?, ?, ?, ?)
            `, id, tg, id, role, JSON.stringify(role === 'editor' ? ['tg-a'] : []), now, now)
        }
        const tokenFor = async (tg) => (await mint(server, tg)).json()
        const root = await tokenFor('111111')
        const admin = await tokenFor('222222')
        const member = await tokenFor('333333')
        const editor = await tokenFor('444444')
        expect([root.tier, admin.tier, member.tier, editor.tier]).toEqual(['root', 'admin', 'member', 'admin'])
        expect(member.role).toBe('editor')
        const status = async (token, method, url, body) => {
            const res = await fetch(`${server.baseUrl}${url}`, {
                method, headers: as(token, body ? json : {}), ...(body ? { body: JSON.stringify(body) } : {})
            })
            return { status: res.status, body: await res.json().catch(() => null) }
        }

        // A member's admin account acts as an editor of its own spaces: tg-b is not its.
        expect((await status(member.token, 'GET', '/api/spaces/tg-b/projects')).status).toBe(403)
        // An admin tier keeps the account's admin reach across spaces.
        expect((await status(admin.token, 'GET', '/api/spaces/tg-b/projects')).status).toBe(200)
        // Listed as admin, but the account is an editor: the tier never adds reach.
        expect((await status(editor.token, 'GET', '/api/spaces/tg-b/projects')).status).toBe(403)
        expect((await status(editor.token, 'GET', '/api/spaces/tg-a/projects')).status).toBe(200)

        // The platform settings: refused below root, by rule, with the tier named.
        for (const [method, url, body] of [
            ['GET', '/api/estate/map'],
            ['PATCH', '/api/config', { defaultSpaceId: 'tg-a' }],
            ['DELETE', '/api/spaces/tg-c']
        ]) {
            for (const [who, token] of [['admin', admin.token], ['member', member.token]]) {
                const r = await status(token, method, url, body)
                expect(r.status, `${who} ${method} ${url}`).toBe(403)
                expect(r.body).toMatchObject({ error: 'not_through_di_bo', tier: who })
            }
            const r = await status(root.token, method, url, body)
            expect(r.body?.error, `root ${method} ${url}`).not.toBe('not_through_di_bo')
        }
        // Root really did it: the space is gone (to the trash or for good).
        expect((await status(root.token, 'GET', '/api/spaces/tg-c/projects')).status).not.toBe(200)
        // And root still meets the common refusals.
        expect((await status(root.token, 'GET', '/api/users')).body).toMatchObject({ error: 'not_through_di_bo' })

        // Every write line carries the tier.
        const lines = () => server.logs().split('\n').filter((l) => l.includes('[act-token] write'))
        for (let i = 0; i < 40 && !lines().some((l) => l.includes('"tier":"root"')); i += 1) await wait(50)
        expect(lines().map((l) => JSON.parse(l.slice(l.indexOf('{'))))).toContainEqual(expect.objectContaining({ subject: 'u-root', tier: 'root', method: 'DELETE', path: '/api/spaces/tg-c' }))
    })
})

// GET /ai/context at the caller's level (aiContext.js), against a real server
// with auth ON and real act tokens of each tier: no key = public; root =
// owner, admin = core, member = registered (no group column yet); a level
// above the caller's is a 403, never a lower one handed back.
describe('the one context, by level (GET /ai/context)', () => {
    const SECRET = 'test-bot-secret'
    const LEVELS = ['public', 'registered', 'partner', 'crew', 'core', 'owner']

    it('serves each caller its own level and refuses every level above it', async () => {
        const server = await startServer({
            requireAuth: true,
            extraEnv: {
                TELEGRAM_LOGIN_SECRET: SECRET,
                OAUTH_CALLBACK_BASE_URL: 'https://example.test',
                ACT_TOKEN_ROOT_TELEGRAM_IDS: '911111',
                ACT_TOKEN_ADMIN_TELEGRAM_IDS: '922222'
            }
        })
        // The non-public bundles live in the data folder, never the repo.
        for (const level of LEVELS.slice(1)) {
            fs.mkdirSync(path.join(server.dataRoot, 'ai-context', level), { recursive: true })
            fs.writeFileSync(path.join(server.dataRoot, 'ai-context', level, 'CONTEXT.md'), `# context — ${level}\n`)
        }
        const db = new DatabaseSync(path.join(server.dataRoot, 'di.db'))
        const now = Date.now()
        try {
            for (const [id, tg] of [['ctx-root', '911111'], ['ctx-admin', '922222'], ['ctx-member', '933333']]) {
                db.prepare(`
                    INSERT INTO users (id, provider, provider_id, email, display_name, role, spaces, created_at, updated_at)
                    VALUES (?, 'telegram', ?, NULL, ?, 'admin', '[]', ?, ?)
                `).run(id, tg, id, now, now)
            }
        } finally { db.close() }
        const tokenFor = async (telegramId) => (await (await fetch(`${server.baseUrl}/api/auth/telegram/act-token`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-telegram-login-secret': SECRET },
            body: JSON.stringify({ telegramId })
        })).json()).token
        const callers = [
            ['no key', null, 'public'],
            ['act token, member', await tokenFor('933333'), 'registered'],
            ['act token, admin', await tokenFor('922222'), 'core'],
            ['act token, root', await tokenFor('911111'), 'owner'],
            ['the API key', server.apiToken, 'core']
        ]
        for (const [who, token, yours] of callers) {
            const headers = token ? { Authorization: `Bearer ${token}` } : {}
            const own = await fetch(`${server.baseUrl}/ai/context`, { headers })
            expect(own.status, `${who}: own level`).toBe(200)
            expect(own.headers.get('x-di-context-level'), who).toBe(yours)
            expect(own.headers.get('content-type'), who).toContain('text/markdown')
            expect(own.headers.get('cache-control'), who).toContain('no-store')
            const text = await own.text()
            if (yours === 'public') expect(text).toMatch(/context, public level/)
            else expect(text).toBe(`# context — ${yours}\n`)
            for (const level of LEVELS) {
                const res = await fetch(`${server.baseUrl}/ai/context?level=${level}`, { headers })
                const allowed = LEVELS.indexOf(level) <= LEVELS.indexOf(yours)
                expect(res.status, `${who} asking ${level}`).toBe(allowed ? 200 : 403)
                if (!allowed) expect(await res.json()).toMatchObject({ error: 'level_refused', level, yours })
            }
        }
        // A token that does not resolve is refused, not read as public.
        const dead = await fetch(`${server.baseUrl}/ai/context`, { headers: { Authorization: 'Bearer dii_tgact_nope.nope' } })
        expect(dead.status).toBe(401)
    })
})

// The contents of a space, for whoever is allowed to look.
//
// Measured on the owner's own tier on 2026-09-10: 22 spaces, 201 projects, and
// 114 of those projects reachable by no click from anywhere — not junk, every
// one with content, most of it sitting behind three front pages that nothing
// links to. The fix is a visitor-facing list; these are the two things that
// list must never get wrong, and both are checked against a server with auth
// ON, because a guard written against a local no-auth install proves nothing
// about the tier the audience is on.
describe('a space\'s contents', () => {
    const publish = async (server, spaceId) => {
        const response = await fetch(`${server.baseUrl}/api/spaces/${spaceId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ isPublic: true })
        })
        expect(response.status).toBe(200)
    }

    const setState = async (server, projectId, state) => {
        const response = await fetch(`${server.baseUrl}/api/projects/${projectId}/shelf`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ state })
        })
        expect(response.status).toBe(200)
    }

    const setMode = async (server, projectId, mode) => {
        const current = await (await fetch(`${server.baseUrl}/api/projects/${projectId}/document`, {
            headers: withAuth(server.apiToken)
        })).json()
        const response = await fetch(`${server.baseUrl}/api/projects/${projectId}/document`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            // The PUT body IS the document — not an envelope around it.
            body: JSON.stringify({
                ...current.document,
                presentationState: { ...(current.document.presentationState || {}), mode }
            })
        })
        expect(response.status).toBe(200)
    }

    const makeSpace = async (server, slug, label) => {
        const response = await fetch(`${server.baseUrl}/api/spaces`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({ label, slug })
        })
        expect(response.status).toBe(201)
    }

    it('shows a visitor every live project in a public space, and says what each one is', async () => {
        const server = await startServer({
            nodeEnv: 'production',
            extraEnv: { AUTH_SESSION_COOKIE_SECURE: 'false' }
        })
        await makeSpace(server, 'contents-open', 'Contents Open')
        await publish(server, 'contents-open')

        const room = await createServerProject(server, 'contents-open', { title: 'The Room', slug: 'the-room' })
        const page = await createServerProject(server, 'contents-open', { title: 'The Page', slug: 'the-page' })
        const shot = await createServerProject(server, 'contents-open', { title: 'One Shot', slug: 'one-shot' })
        await setMode(server, page.id, 'code')
        await setMode(server, shot.id, 'fixed-camera')

        // No token, no cookie: exactly what the audience holds.
        const response = await fetch(`${server.baseUrl}/api/spaces/contents-open/contents`)
        expect(response.status).toBe(200)
        const { projects } = await response.json()
        const byId = Object.fromEntries(projects.map((p) => [p.id, p]))
        expect(Object.keys(byId).sort()).toEqual([room.id, shot.id, page.id].sort())
        // slug is null here: creating a project uses the slug only to mint the
        // id, and the public handle stays unset until somebody sets one. The
        // field is carried anyway so the page can prefer the pretty link when
        // there is one and fall back to /{space}/p/{id} when there is not.
        expect(byId[room.id]).toMatchObject({ title: 'The Room', slug: null, mode: 'scene' })
        expect(byId[page.id]).toMatchObject({ mode: 'code' })
        expect(byId[shot.id]).toMatchObject({ mode: 'fixed-camera' })
    })

    it('never shows a visitor a draft, an archived project, or anything in a private space', async () => {
        const server = await startServer({
            nodeEnv: 'production',
            extraEnv: { AUTH_SESSION_COOKIE_SECURE: 'false' }
        })
        await makeSpace(server, 'contents-open', 'Contents Open')
        await publish(server, 'contents-open')
        await makeSpace(server, 'contents-shut', 'Contents Shut')

        const live = await createServerProject(server, 'contents-open', { title: 'On Show', slug: 'on-show' })
        const draft = await createServerProject(server, 'contents-open', { title: 'Not Finished', slug: 'not-finished' })
        const archived = await createServerProject(server, 'contents-open', { title: 'Put Away', slug: 'put-away' })
        // The pre-2026-09-10 way of archiving: the word typed into the title.
        const legacy = await createServerProject(server, 'contents-open', { title: '[archived] Older Still', slug: 'older-still' })
        const secret = await createServerProject(server, 'contents-shut', { title: 'Private Work', slug: 'private-work' })
        await setState(server, draft.id, 'draft')
        await setState(server, archived.id, 'archived')

        const response = await fetch(`${server.baseUrl}/api/spaces/contents-open/contents`)
        expect(response.status).toBe(200)
        const ids = (await response.json()).projects.map((p) => p.id)
        expect(ids).toEqual([live.id])
        expect(ids).not.toContain(draft.id)
        expect(ids).not.toContain(archived.id)
        expect(ids).not.toContain(legacy.id)

        // A private space answers a visitor the way every other read of it
        // does — and the title of the work inside it is never in the body.
        const shut = await fetch(`${server.baseUrl}/api/spaces/contents-shut/contents`)
        expect(shut.status).toBe(401)
        expect(await shut.text()).not.toContain('Private Work')
        expect(secret.id).toBe('private-work')

        // The author still sees everything at their own address.
        const authored = await fetch(`${server.baseUrl}/api/spaces/contents-open/projects`, {
            headers: withAuth(server.apiToken)
        })
        expect(authored.status).toBe(200)
        const authoredIds = (await authored.json()).projects.map((p) => p.id).sort()
        expect(authoredIds).toEqual([archived.id, draft.id, legacy.id, live.id].sort())
    })

    // 2026-10-05: the production's version list is a PRIVATE project, so a visitor's read of it was a 404
    // and the version row fell back to stale siblings (no "for the show", "Old versions (8)"). The server
    // now answers the public parts of the list, and only those.
    describe('GET /api/spaces/:spaceId/productions/:production/versions', () => {
        const entity = (id, components) => ({ id, type: 'group', name: id, components: { transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }, ...components } })
        const putDoc = async (server, projectId, entities) => {
            const current = await (await fetch(`${server.baseUrl}/api/projects/${projectId}/document`, { headers: withAuth(server.apiToken) })).json()
            const put = await fetch(`${server.baseUrl}/api/projects/${projectId}/document`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
                body: JSON.stringify({ ...current.document, entities })
            })
            expect(put.status).toBe(200)
        }
        const version = (id, projectId, status) => entity(`version-${id}`, {
            productionVersion: {
                id, projectId, title: `Title ${id}`, status,
                madeBy: { machine: 'secret-machine', install: 'secret-install', tool: 't', commit: 'c' },
                fingerprint: `sha256:${'a'.repeat(64)}`, note: 'SECRET NOTE', rig: { file: 'secret/rig.json', blob: null }
            }
        })

        it('answers a visitor and a member only {id, projectId, title, status}, and leaves out a version whose project is private', async () => {
            const server = await startServer({ nodeEnv: 'production', extraEnv: { AUTH_SESSION_COOKIE_SECURE: 'false' } })
            await makeSpace(server, 'prod-space', 'Prod Space')
            await publish(server, 'prod-space')
            const list = await createServerProject(server, 'prod-space', { title: 'Show versions', slug: 'show-2026-versions', visibility: 'private' })
            const open = await createServerProject(server, 'prod-space', { title: 'Open hall', slug: 'open-hall' })
            const other = await createServerProject(server, 'prod-space', { title: 'Other hall', slug: 'other-hall' })
            const hidden = await createServerProject(server, 'prod-space', { title: 'Hidden hall', slug: 'hidden-hall', visibility: 'private' })
            await putDoc(server, list.id, [
                entity('production', { productionMeta: { id: 'show-2026', title: 'Show', space: 'prod-space', codeList: '' } }),
                version('open', open.id, 'for-the-show'),
                version('other', other.id, 'concept'),
                version('hidden', hidden.id, 'candidate')
            ])
            const url = `${server.baseUrl}/api/spaces/prod-space/productions/show-2026/versions`

            // the list project itself is still private to a visitor
            expect((await fetch(`${server.baseUrl}/api/projects/${list.id}/document`)).status).toBe(404)

            const visitor = await fetch(url)
            expect(visitor.status).toBe(200)
            const body = await visitor.json()
            expect(body.versions).toEqual([
                { id: 'open', projectId: open.id, title: 'Title open', status: 'for-the-show' },
                { id: 'other', projectId: other.id, title: 'Title other', status: 'concept' }
            ])
            const raw = JSON.stringify(body)
            for (const leak of ['secret-machine', 'secret-install', 'SECRET NOTE', 'sha256:', 'secret/rig.json', 'hidden-hall', 'Hidden hall']) expect(raw).not.toContain(leak)

            const member = await fetch(url, { headers: withAuth(server.apiToken) })
            expect(member.status).toBe(200)
            const memberBody = await member.json()
            expect(memberBody.versions.map((v) => v.id)).toEqual(['open', 'hidden', 'other'])
            for (const v of memberBody.versions) expect(Object.keys(v).sort()).toEqual(['id', 'projectId', 'status', 'title'])

            // no such list, a malformed production id, a private space
            expect((await fetch(`${server.baseUrl}/api/spaces/prod-space/productions/nothing/versions`)).status).toBe(404)
            expect((await fetch(`${server.baseUrl}/api/spaces/prod-space/productions/Bad_Id/versions`)).status).toBe(400)
            await makeSpace(server, 'prod-shut', 'Prod Shut')
            expect((await fetch(`${server.baseUrl}/api/spaces/prod-shut/productions/show-2026/versions`)).status).toBe(401)
        })
    })

    // 2026-09-30: the rig version switch was built from a sibling list frozen into each
    // document, so Minimal named 2 of the space's 8 live versions. The switch now reads
    // the space's own list; each row carries the version mark of its document, and only that.
    it('carries a rig version mark on a row, and nothing on a row without one', async () => {
        const server = await startServer({
            nodeEnv: 'production',
            extraEnv: { AUTH_SESSION_COOKIE_SECURE: 'false' }
        })
        await makeSpace(server, 'contents-open', 'Contents Open')
        await publish(server, 'contents-open')
        const plain = await createServerProject(server, 'contents-open', { title: 'Plain Room', slug: 'plain-room' })
        const halo = await createServerProject(server, 'contents-open', { title: 'Halo', slug: 'halo' })
        const current = await (await fetch(`${server.baseUrl}/api/projects/${halo.id}/document`, { headers: withAuth(server.apiToken) })).json()
        const mark = {
            set: 'moxir-2026-10-17', id: 'minimal-halo', title: 'Minimal · halo', summary: 'a ring',
            source: 'x', siblings: [{ id: 'a', projectId: 'a', title: 'A' }, { id: 'minimal-halo', projectId: halo.id, title: 'Minimal · halo' }],
            copyOf: { projectId: 'moxir-hall-minimal', id: 'minimal', label: 'old hall 09-29' }
        }
        const put = await fetch(`${server.baseUrl}/api/projects/${halo.id}/document`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', ...withAuth(server.apiToken) },
            body: JSON.stringify({
                ...current.document,
                entities: [{ id: 'rig-show', type: 'group', name: 'show', components: { transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }, rigVariant: mark } }]
            })
        })
        expect(put.status).toBe(200)

        const { projects } = await (await fetch(`${server.baseUrl}/api/spaces/contents-open/contents`)).json()
        const byId = Object.fromEntries(projects.map((p) => [p.id, p]))
        expect('rigVariant' in byId[plain.id]).toBe(false)
        expect(byId[halo.id].rigVariant).toEqual({
            set: 'moxir-2026-10-17', id: 'minimal-halo', title: 'Minimal · halo', summary: 'a ring',
            copyOf: { projectId: 'moxir-hall-minimal', label: 'old hall 09-29' }
        })
    })
})

// The safety net (2026-09-16): every change has an author the SERVER stamped,
// every space keeps restore points, and a non-owner's burst of edits reaches
// the inner bot as one signed notice with an Undo. See spaceHistory.js.
describe('space history: authors, restore points, notices', () => {
    const OWNER = 'hist-owner'
    const EDITOR = 'hist-sample-user-b'

    const setupSpace = async (server, spaceId = 'hist-space') => {
        await createSpaceWithScene(server, { spaceId, scene: { objects: [{ id: 'floor' }], assets: [] } })
        seedAccount(server, OWNER)
        seedAccount(server, EDITOR)
        const db = new DatabaseSync(path.join(server.dataRoot, 'di.db'))
        db.prepare('UPDATE spaces SET owner_user_id = ? WHERE id = ?').run(OWNER, spaceId)
        db.prepare('UPDATE users SET spaces = ? WHERE id IN (?, ?)').run(JSON.stringify([spaceId]), OWNER, EDITOR)
        db.close()
        return { spaceId, owner: mintSessionCookie(OWNER), editor: mintSessionCookie(EDITOR) }
    }

    const readRows = (server, sql, ...params) => {
        const db = new DatabaseSync(path.join(server.dataRoot, 'di.db'), { readOnly: true })
        try { return db.prepare(sql).all(...params) } finally { db.close() }
    }

    const sceneVersion = async (server, spaceId, cookie) => {
        const res = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/scene`, { headers: { Cookie: cookie } })
        return (await res.json())
    }

    const postOps = async (server, spaceId, cookie, ops) => {
        const current = await sceneVersion(server, spaceId, cookie)
        const res = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/ops`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: cookie },
            body: JSON.stringify({ baseVersion: current.version, ops, actor: { subject: 'forged-body' } })
        })
        expect(res.status).toBe(200)
        return res.json()
    }

    const listSnapshots = async (server, spaceId, cookie) => {
        const res = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/snapshots`, { headers: { Cookie: cookie } })
        expect(res.status).toBe(200)
        return (await res.json()).snapshots
    }

    // ── the steward: the owner's word is final inside their space ───────────
    const SAMPLE_USER_D = 'hist-sample-user-d'
    const armedGate = async (bot) => startServer({
        requireAuth: true,
        extraEnv: { APPROVAL_GATE_ENABLED: 'true', APPROVAL_BOT_URL: bot.url, APPROVAL_SHARED_SECRET: 'steward-gate-secret' }
    })
    const patchSpace = (server, spaceId, headers, body) => fetch(`${server.baseUrl}/api/spaces/${spaceId}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body)
    })

    it('steward: kind, permanent and the owner itself stay with the platform — 403 for the owner, held for an admin', async () => {
        const bot = await startFakeBot()
        try {
            const server = await armedGate(bot)
            const { spaceId, owner } = await setupSpace(server)
            const denied = await patchSpace(server, spaceId, { Cookie: owner }, { permanent: true })
            expect(denied.status).toBe(403)
            // An admin's sensitive change is exactly what the gate is for.
            const held = await patchSpace(server, spaceId, withAuth(server.apiToken), { isPublic: true })
            expect(held.status).toBe(202)
            await expect(held.json()).resolves.toMatchObject({ status: 'pending_approval' })
        } finally { await bot.close() }
    })

    it('steward: trusting someone carries scope with it, and the list is the owner\'s business', async () => {
        const server = await startServer({ requireAuth: true })
        const { spaceId, owner, editor } = await setupSpace(server)
        seedAccount(server, SAMPLE_USER_D) // exists, reaches nothing yet
        expect(readRows(server, 'SELECT spaces FROM users WHERE id = ?', SAMPLE_USER_D)[0].spaces).toBe('[]')

        // Only the owner (or an admin) manages the list — being in scope is not being the owner.
        expect((await patchSpace(server, spaceId, { Cookie: editor }, { trustedUserIds: [SAMPLE_USER_D] })).status).toBe(403)
        // Shape and existence are checked; a guest cookie is not an account.
        expect((await patchSpace(server, spaceId, { Cookie: owner }, { trustedUserIds: 'sample-user-d' })).status).toBe(400)
        expect((await patchSpace(server, spaceId, { Cookie: owner }, { trustedUserIds: ['guest:someone'] })).status).toBe(400)
        expect((await patchSpace(server, spaceId, { Cookie: owner }, { trustedUserIds: ['nobody-here'] })).status).toBe(404)

        const trusted = await patchSpace(server, spaceId, { Cookie: owner }, { trustedUserIds: [SAMPLE_USER_D, SAMPLE_USER_D] })
        expect(trusted.status).toBe(200)
        await expect(trusted.json()).resolves.toMatchObject({ space: { trustedUserIds: [SAMPLE_USER_D] } })
        expect(JSON.parse(readRows(server, 'SELECT spaces FROM users WHERE id = ?', SAMPLE_USER_D)[0].spaces)).toContain(spaceId)

        // The owner and an admin see the list; a visitor who merely reaches the space does not.
        const asOwner = await (await fetch(`${server.baseUrl}/api/spaces/${spaceId}`, { headers: { Cookie: owner } })).json()
        expect(asOwner.space.trustedUserIds).toEqual([SAMPLE_USER_D])
        const asAdmin = await (await fetch(`${server.baseUrl}/api/spaces/${spaceId}`, { headers: withAuth(server.apiToken) })).json()
        expect(asAdmin.space.trustedUserIds).toEqual([SAMPLE_USER_D])
        const asVisitor = await (await fetch(`${server.baseUrl}/api/spaces/${spaceId}`, { headers: { Cookie: editor } })).json()
        expect(asVisitor.space).not.toHaveProperty('trustedUserIds')

        // Clearing it is a plain replace.
        await expect((await patchSpace(server, spaceId, { Cookie: owner }, { trustedUserIds: [] })).json()).resolves.toMatchObject({ space: { trustedUserIds: [] } })
    })

    it('stamps the author from the session on every write path and ignores one the client sends', async () => {
        const server = await startServer({ requireAuth: true })
        const { spaceId, owner, editor } = await setupSpace(server)

        await postOps(server, spaceId, editor, [{
            opId: 'forged-1',
            type: 'addObject',
            actor: { subject: 'someone-else', label: 'Not me' },
            payload: { object: { id: 'sample-user-b-cube' } }
        }])
        const spaceRows = readRows(server, "SELECT actor, actor_type, actor_label, data FROM space_ops WHERE space_id = ? AND data LIKE '%forged-1%'", spaceId)
        expect(spaceRows).toHaveLength(1)
        expect(spaceRows[0]).toMatchObject({ actor: EDITOR, actor_type: 'session', actor_label: EDITOR })
        // The op a client reads back is the shape it always was: no actor in it.
        expect(JSON.parse(spaceRows[0].data).actor).toBeUndefined()

        const put = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/scene`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', Cookie: owner },
            body: JSON.stringify({ objects: [{ id: 'floor' }], assets: [], actor: 'forged' })
        })
        expect(put.status).toBe(200)
        const replaceRow = readRows(server, "SELECT actor FROM space_ops WHERE space_id = ? AND data LIKE '%replaceScene%' ORDER BY seq DESC LIMIT 1", spaceId)
        expect(replaceRow[0].actor).toBe(OWNER)

        const project = await createServerProject(server, spaceId, { title: 'Page', slug: 'hist-page' })
        const opsRes = await fetch(`${server.baseUrl}/api/projects/${project.id}/ops`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: editor },
            body: JSON.stringify({ baseVersion: project.documentVersion || 0, ops: [{ opId: 'p-forged', type: 'setProjectMeta', actor: 'x', payload: { patch: { title: 'Renamed' } } }] })
        })
        expect(opsRes.status).toBe(200)
        const docRes = await fetch(`${server.baseUrl}/api/projects/${project.id}/document`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', Cookie: owner },
            body: JSON.stringify({ projectMeta: { title: 'Replaced' }, entities: [], actor: 'forged' })
        })
        expect(docRes.status).toBe(200)
        const projectRows = readRows(server, 'SELECT actor, data FROM project_ops WHERE project_id = ? ORDER BY seq ASC', project.id)
        expect(projectRows.map((r) => [JSON.parse(r.data).type, r.actor])).toEqual([
            ['setProjectMeta', EDITOR],
            ['replaceDocument', OWNER]
        ])
    })

    it('takes restore points before whole replaces and before a new author’s first change', async () => {
        const server = await startServer({ requireAuth: true })
        const { spaceId, owner, editor } = await setupSpace(server)

        await postOps(server, spaceId, owner, [{ type: 'addObject', payload: { object: { id: 'owner-1' } } }])
        await postOps(server, spaceId, owner, [{ type: 'addObject', payload: { object: { id: 'owner-2' } } }])
        await postOps(server, spaceId, editor, [{ type: 'addObject', payload: { object: { id: 'sample-user-b-1' } } }])
        await postOps(server, spaceId, editor, [{ type: 'addObject', payload: { object: { id: 'sample-user-b-2' } } }])

        let snapshots = await listSnapshots(server, spaceId, owner)
        // Newest first: Sample User B's first change, then the owner's first (the API
        // token's PUT at setup is a third author, and a whole replace).
        expect(snapshots.slice(0, 2).map((s) => [s.reason, s.actor?.subject])).toEqual([
            ['before-change', EDITOR],
            ['before-change', OWNER]
        ])
        expect(snapshots.some((s) => s.reason === 'before-scene-replace')).toBe(true)
        // Sample User B's point is the room before her: the owner's two objects, not hers.
        expect(snapshots[0].objects).toBe(3)

        const project = await createServerProject(server, spaceId, { title: 'Doc', slug: 'hist-doc' })
        await fetch(`${server.baseUrl}/api/projects/${project.id}/document`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', Cookie: owner },
            body: JSON.stringify({ projectMeta: { title: 'Doc' }, entities: [] })
        })
        snapshots = await listSnapshots(server, spaceId, owner)
        expect(snapshots[0]).toMatchObject({ reason: 'before-document-replace', actor: { subject: OWNER } })

        // A person who does not own the space does not read its history.
        const denied = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/snapshots`, { headers: { Cookie: editor } })
        expect(denied.status).toBe(403)
    })

    it('restores a restore point by id, and the restore takes its own point first', async () => {
        const server = await startServer({ requireAuth: true })
        const { spaceId, owner, editor } = await setupSpace(server)

        await postOps(server, spaceId, editor, [{ type: 'addObject', payload: { object: { id: 'sample-user-b-1' } } }])
        await postOps(server, spaceId, owner, [{ type: 'addObject', payload: { object: { id: 'owner-after' } } }])
        const beforeEmilya = (await listSnapshots(server, spaceId, owner))
            .find((s) => s.reason === 'before-change' && s.actor?.subject === EDITOR)
        expect(beforeEmilya).toBeTruthy()

        const missing = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/restore-snapshot`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: owner },
            body: JSON.stringify({ snapshotId: '2001-01-01T00-00-00-000Z' })
        })
        expect(missing.status).toBe(404)
        const byEditor = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/restore-snapshot`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: editor },
            body: JSON.stringify({ snapshotId: beforeEmilya.id })
        })
        expect(byEditor.status).toBe(403)

        const restore = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/restore-snapshot`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: owner },
            body: JSON.stringify({ snapshotId: beforeEmilya.id })
        })
        expect(restore.status).toBe(200)
        const restored = await restore.json()
        expect(restored).toMatchObject({ ok: true, snapshotId: beforeEmilya.id })
        expect(restored.restorePoint).toBeTruthy()

        const scene = await sceneVersion(server, spaceId, owner)
        const ids = scene.scene.objects.map((o) => o.id)
        expect(ids).toContain('floor')
        expect(ids).not.toContain('sample-user-b-1')
        expect(ids).not.toContain('owner-after')

        const after = await listSnapshots(server, spaceId, owner)
        expect(after[0]).toMatchObject({ id: restored.restorePoint, reason: 'before-restore', actor: { subject: OWNER } })
        // …which is a way back from the restore itself.
        expect(after[0].objects).toBe(3)
        const replaceRow = readRows(server, "SELECT actor FROM space_ops WHERE space_id = ? AND data LIKE '%replaceScene%' ORDER BY seq DESC LIMIT 1", spaceId)
        expect(replaceRow[0].actor).toBe(OWNER)
    })

    it('summarizes changes by author and burst', async () => {
        const server = await startServer({ requireAuth: true })
        const { spaceId, owner, editor } = await setupSpace(server)
        const since = Date.now()
        await postOps(server, spaceId, owner, [{ type: 'addObject', payload: { object: { id: 'o1' } } }])
        await postOps(server, spaceId, editor, [
            { type: 'addObject', payload: { object: { id: 'e1', type: 'image' } } },
            { type: 'deleteObject', payload: { objectId: 'o1' } }
        ])
        const res = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/changes?since=${since - 1}`, { headers: { Cookie: owner } })
        expect(res.status).toBe(200)
        const { changes } = await res.json()
        expect(changes.map((c) => c.actor.subject)).toEqual([OWNER, EDITOR])
        expect(changes[1].text).toBe(`${EDITOR} · ${spaceId} (scene) · +1 image, 1 object removed`)
        const bad = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/changes?since=yesterday-ish`, { headers: { Cookie: owner } })
        expect(bad.status).toBe(400)
    })

    const startFakeBot = async () => {
        const { createServer } = await import('node:http')
        const received = []
        const watchers = []
        // Resolves the moment a matching request has arrived -- an event, not a
        // poll. The 15s bound only turns a notice that never comes into a
        // failure with a message, instead of a silent test-timeout.
        const waitFor = (predicate, label = 'notice') => new Promise((resolve, reject) => {
            const hit = received.find(predicate)
            if (hit) { resolve(hit); return }
            const timer = setTimeout(() => reject(new Error(`No ${label} reached the bot in 15s.`)), 15000)
            watchers.push({ predicate, resolve: (r) => { clearTimeout(timer); resolve(r) } })
        })
        const bot = createServer((req, res) => {
            let body = ''
            req.on('data', (chunk) => { body += chunk })
            req.on('end', () => {
                const entry = { path: req.url, headers: req.headers, body }
                received.push(entry)
                for (const w of watchers.splice(0)) {
                    if (w.predicate(entry)) w.resolve(entry)
                    else watchers.push(w)
                }
                res.writeHead(200, { 'Content-Type': 'application/json' })
                res.end('{"ok":true}')
            })
        })
        await new Promise((resolve) => bot.listen(0, '127.0.0.1', resolve))
        const url = `http://127.0.0.1:${bot.address().port}`
        return { url, received, waitFor, close: () => new Promise((resolve) => bot.close(resolve)) }
    }

    const sign = async (secret, body) => {
        const crypto = await import('node:crypto')
        const ts = String(Date.now())
        return { ts, sig: crypto.createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex') }
    }

    it('sends one signed notice for a non-owner burst, and the signed Undo restores', async () => {
        const secret = 'history-notice-secret'
        const bot = await startFakeBot()
        try {
            const server = await startServer({
                requireAuth: true,
                extraEnv: {
                    CONTENT_CHANGE_NOTICES_ENABLED: 'true',
                    APPROVAL_BOT_URL: bot.url,
                    APPROVAL_SHARED_SECRET: secret,
                    // Long, so timing never splits the burst on a loaded machine
                    // (600ms did, under the full suite). The burst is closed below
                    // by the owner starting to edit — the other way one ends.
                    CONTENT_BURST_GAP_MS: '60000',
                    SITE_ORIGIN: 'https://diiii.test'
                }
            })
            const { spaceId, owner, editor } = await setupSpace(server)
            await postOps(server, spaceId, owner, [{ type: 'addObject', payload: { object: { id: 'owner-1' } } }])
            await postOps(server, spaceId, editor, [{ type: 'addObject', payload: { object: { id: 'e1', type: 'image' } } }])
            await postOps(server, spaceId, editor, [{ type: 'addObject', payload: { object: { id: 'e2', type: 'image' } } }])
            // Someone else starts: Sample User B's burst is over, and its notice goes.
            await postOps(server, spaceId, owner, [{ type: 'updateObject', payload: { objectId: 'owner-1', patch: {} } }])

            // Wait for the notice itself. Had the burst split, an earlier
            // "+1 image" notice would have been sent before this one and would
            // sit in bot.received (or fail the summary text below); there is
            // nothing to sleep for.
            await bot.waitFor((r) => r.path === '/content-changed' && JSON.parse(r.body).actor?.subject === EDITOR, 'editor notice')
            // Only Sample User B's: the API token that seeded the scene is another
            // non-owner author, and may get a notice of its own.
            const notices = bot.received.filter((r) => r.path === '/content-changed' && JSON.parse(r.body).actor?.subject === EDITOR)
            expect(notices).toHaveLength(1)
            const [notice] = notices
            const expected = (await import('node:crypto')).createHmac('sha256', secret)
                .update(`${notice.headers['x-dii-timestamp']}.${notice.body}`).digest('hex')
            expect(notice.headers['x-dii-signature']).toBe(`sha256=${expected}`)
            const payload = JSON.parse(notice.body)
            expect(payload).toMatchObject({
                kind: 'content.changed',
                space: { id: spaceId, ownerUserId: OWNER },
                actor: { subject: EDITOR, type: 'session' },
                summary: { text: `${EDITOR} · Asset Space (scene) · +2 images` },
                link: `https://diiii.test/${spaceId}`,
                undo: { method: 'POST', path: '/api/content-changes/undo' }
            })

            const undoBody = JSON.stringify({ ...payload.undo.body, decidedBy: 'dob' })
            const unsigned = await fetch(`${server.baseUrl}/api/content-changes/undo`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: undoBody
            })
            expect(unsigned.status).toBe(401)
            const forged = await sign('not-the-secret', undoBody)
            const wrongKey = await fetch(`${server.baseUrl}/api/content-changes/undo`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-DII-Timestamp': forged.ts, 'X-DII-Signature': `sha256=${forged.sig}` },
                body: undoBody
            })
            expect(wrongKey.status).toBe(401)

            const { ts, sig } = await sign(secret, undoBody)
            const undo = await fetch(`${server.baseUrl}/api/content-changes/undo`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-DII-Timestamp': ts, 'X-DII-Signature': `sha256=${sig}` },
                body: undoBody
            })
            expect(undo.status).toBe(200)
            const ids = (await sceneVersion(server, spaceId, owner)).scene.objects.map((o) => o.id)
            expect(ids).toContain('owner-1')
            expect(ids).not.toContain('e1')
            expect(ids).not.toContain('e2')
            const undoRow = readRows(server, "SELECT actor, actor_type FROM space_ops WHERE space_id = ? AND data LIKE '%replaceScene%' ORDER BY seq DESC LIMIT 1", spaceId)
            expect(undoRow[0]).toEqual({ actor: 'server:undo', actor_type: 'server' })
        } finally {
            await bot.close()
        }
    })

    it('sends nothing and answers no Undo unless notices are turned on', async () => {
        const secret = 'history-off-secret'
        const bot = await startFakeBot()
        try {
            const server = await startServer({
                requireAuth: true,
                extraEnv: { APPROVAL_BOT_URL: bot.url, APPROVAL_SHARED_SECRET: secret, CONTENT_BURST_GAP_MS: '60000' }
            })
            const { spaceId, owner, editor } = await setupSpace(server)
            await postOps(server, spaceId, editor, [{ type: 'addObject', payload: { object: { id: 'e1' } } }])
            // The owner starting to edit is what closes the editor's burst (as in
            // the notices-on test); a timer gap this short would fire before the
            // op row is written.
            await postOps(server, spaceId, owner, [{ type: 'addObject', payload: { object: { id: 'o1' } } }])

            // "Nothing arrives" cannot be awaited, so it is proved by a control
            // instead of a sleep: a second server with notices ON makes the same
            // edit, against the same bot, with the same 1ms gap, strictly after
            // this one. When the control's notice has arrived, this server has had
            // every chance its own would have -- and its space must be absent.
            const control = await startServer({
                requireAuth: true,
                extraEnv: {
                    CONTENT_CHANGE_NOTICES_ENABLED: 'true',
                    APPROVAL_BOT_URL: bot.url,
                    APPROVAL_SHARED_SECRET: 'control-secret',
                    CONTENT_BURST_GAP_MS: '60000',
                    SITE_ORIGIN: 'https://diiii.test'
                }
            })
            const ctl = await setupSpace(control, 'control-space')
            await postOps(control, ctl.spaceId, ctl.editor, [{ type: 'addObject', payload: { object: { id: 'c1' } } }])
            await postOps(control, ctl.spaceId, ctl.owner, [{ type: 'addObject', payload: { object: { id: 'o1' } } }])
            await bot.waitFor((r) => r.path === '/content-changed' && JSON.parse(r.body).space?.id === 'control-space', 'control notice')
            expect(bot.received.filter((r) => JSON.parse(r.body).space?.id === spaceId)).toHaveLength(0)

            const body = JSON.stringify({ spaceId, snapshotId: '2026-09-16T10-00-00-000Z' })
            const { ts, sig } = await sign(secret, body)
            const undo = await fetch(`${server.baseUrl}/api/content-changes/undo`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-DII-Timestamp': ts, 'X-DII-Signature': `sha256=${sig}` },
                body
            })
            expect(undo.status).toBe(404)
        } finally {
            await bot.close()
        }
    })
})
