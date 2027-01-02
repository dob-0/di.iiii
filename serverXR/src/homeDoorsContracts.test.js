// @vitest-environment node
//
// The home doors against the REAL server (serverXR/src/homeDoors.js, wired in index.js): an own
// install and a hosted one, and the secret in an address — not in a stranger's answer, not in a log.
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { spawnServerUntilReady } from './testSupport/spawnServer.mjs'

vi.setConfig({ testTimeout: 25_000, hookTimeout: 40_000 })

const SERVER_ENTRY = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), 'src/index.js')
const SECRET = 'zz-test'
const LAMP = { name: 'Lamp', address: `http://192.0.2.5:8080/?key=${SECRET}` }
const cleanups = []
afterEach(async () => { for (const c of cleanups.splice(0).reverse()) await c() })

const start = async (extra) => {
    const base = await mkdtemp(path.join(os.tmpdir(), 'dii-home-doors-'))
    const client = path.join(base, 'dist')
    await mkdir(client, { recursive: true })
    await writeFile(path.join(client, 'index.html'), '<div id="root"></div>')
    const data = path.join(base, 'data')
    await mkdir(data)
    const env = { ...process.env }
    for (const key of ['TLS_CERT', 'TLS_KEY', 'DI_LOCAL', 'DI_ALLOW_LAN_DEVICES', 'API_TOKEN', 'SERVERXR_API_TOKEN', 'ADMIN_API_TOKEN', 'EDITOR_API_TOKEN']) delete env[key]
    const { child, port, logs } = await spawnServerUntilReady({
        entry: SERVER_ENTRY,
        cwd: base,
        env: {
            ...env,
            NODE_ENV: 'production', HOST: '127.0.0.1', APP_BASE_PATH: '/serverXR', CLIENT_DIR: client,
            DATA_ROOT: data, AUTH_SESSION_SECRET: 'test-session-secret', AUTH_SESSION_COOKIE_SECURE: 'false',
            DI_RIG: '0', ...extra
        }
    })
    cleanups.push(async () => {
        if (child.exitCode === null) { child.kill('SIGTERM'); await new Promise((r) => { child.once('exit', r); setTimeout(r, 3000) }) }
        await rm(base, { recursive: true, force: true })
    })
    const call = (method, { headers = {}, body, raw, tail = '' } = {}) => new Promise((resolve, reject) => {
        const payload = raw ?? (body === undefined ? undefined : JSON.stringify(body))
        const req = http.request({
            host: '127.0.0.1', port, path: `/serverXR/api/home-doors${tail}`, method,
            headers: { host: `localhost:${port}`, ...(payload === undefined ? {} : { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) }), ...headers }
        }, (res) => {
            let text = ''
            res.on('data', (d) => { text += d })
            res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text, json: () => JSON.parse(text) }))
        })
        req.on('error', reject)
        req.end(payload)
    })
    return { call, logs, data }
}

describe('/api/home-doors on the real server', () => {
    it('own install: add, list, remove; strangers get nothing; the secret is in no log', async () => {
        const { call, logs, data } = await start({ DI_LOCAL: '1', REQUIRE_AUTH: 'false' })
        expect((await call('GET')).json()).toEqual({ doors: [], shared: false })

        const added = await call('POST', { body: LAMP })
        expect(added.status).toBe(201)
        expect(added.headers['cache-control']).toBe('no-store')
        const { doors: [door] } = added.json()
        expect(door).toMatchObject(LAMP)
        expect((await call('GET')).json()).toEqual({ doors: [door], shared: false })

        const strangers = [{ 'x-forwarded-for': '198.51.100.7' }, { host: 'elsewhere.example' }, { origin: 'https://elsewhere.example' }]
        for (const headers of strangers) {
            for (const answer of [await call('GET', { headers }), await call('POST', { headers, body: { ...LAMP, name: 'Other' } }), await call('DELETE', { headers, tail: `/${door.id}` })]) {
                expect(answer.status).toBe(403)
                expect(answer.headers['cache-control']).toBe('no-store')
                expect(answer.text).not.toContain(SECRET)
                expect(answer.text).not.toContain('Lamp')
            }
        }

        const withPassword = await call('POST', { body: { name: 'Other', address: `http://someone:${SECRET}@192.0.2.5/` } })
        expect(withPassword.status).toBe(400)
        expect(withPassword.text).not.toContain(SECRET)
        // A body that is not JSON: JSON.parse would quote it, in the answer and in the log.
        const broken = await call('POST', { raw: `"${SECRET}` })
        expect(broken.status).toBe(400)
        expect(broken.text).not.toContain(SECRET)

        expect((await call('DELETE', { tail: `/${door.id}` })).json()).toEqual({ doors: [], shared: false })
        expect((await call('DELETE', { tail: `/${door.id}` })).status).toBe(404)

        // A list file it cannot read: said to the owner, once in the log, and left alone.
        await writeFile(path.join(data, 'home-doors.json'), `{ "${SECRET}`)
        const damaged = await call('GET')
        expect(damaged.status).toBe(500)
        expect(damaged.json().error).toBe('list-damaged')
        expect(damaged.text).not.toContain(data)
        expect((await call('POST', { body: LAMP })).status).toBe(500)
        expect(await readFile(path.join(data, 'home-doors.json'), 'utf8')).toBe(`{ "${SECRET}`)
        expect(logs()).toContain('The list of buttons is damaged')
        expect(logs()).not.toContain(SECRET)
    })

    it('hosted: an admin only', async () => {
        const { call, logs } = await start({ REQUIRE_AUTH: 'true', ADMIN_API_TOKEN: 'test-admin-token', EDITOR_API_TOKEN: 'test-editor-token' })
        const as = (token) => ({ headers: { authorization: `Bearer ${token}` } })
        expect((await call('POST', { ...as('test-admin-token'), body: LAMP })).status).toBe(201)
        expect((await call('GET', as('test-admin-token'))).json()).toMatchObject({ doors: [LAMP], shared: true })
        const editor = await call('GET', as('test-editor-token'))
        const nobody = await call('GET')
        expect([editor.status, nobody.status]).toEqual([403, 401])
        expect(editor.text + nobody.text + logs()).not.toContain(SECRET)
    })

    it('hosted with auth off: nobody', async () => {
        const { call } = await start({ REQUIRE_AUTH: 'false' })
        expect((await call('GET')).status).toBe(403)
        expect((await call('POST', { body: LAMP })).status).toBe(403)
    })
})
