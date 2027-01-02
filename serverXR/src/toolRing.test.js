// @vitest-environment node
// Admin → Tool ring, server side (toolRing.js + routes/toolRingRoutes.js): a fake di-tool-ring stands in, so nothing here
// touches a ring, a desktop or a settings file.
import { createRequire } from 'node:module'
import { EventEmitter } from 'node:events'
import { request } from 'node:http'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

const require = createRequire(import.meta.url)
const express = require('express')
const { createToolRing, INPUT_MAX } = require('./toolRing.js')
const { registerMonitorRoutes } = require('./routes/monitorRoutes.js')
const { CALLS_PER_MIN } = require('./routes/toolRingRoutes.js')

function fakeExec(answer = () => ({ ok: true })) {
    const calls = []
    const impl = (bin, args, opts, cb) => {
        const child = new EventEmitter()
        child.stdin = { end: (input) => setImmediate(() => { calls.push({ bin, args, input }); const a = answer(args, input); cb(a.error || null, a.raw ?? `${JSON.stringify(a)}\n`, '') }) }
        return child
    }
    return { impl, calls }
}

describe('toolRing: one program, fixed verbs', () => {
    it('reads, saves, draws and goes back; the settings go on stdin, never as an argument', async () => {
        const f = fakeExec()
        const r = createToolRing({ bin: 'ring', execFileImpl: f.impl })
        await r.read()
        await r.save({ version: 1, x: '$(id)' })
        await r.draw({ version: 1 }, 'note')
        await r.draw(undefined, { odd: 1 })
        await r.back()
        expect(f.calls.map((c) => c.args)).toEqual([['settings', 'get'], ['settings', 'set'], ['settings', 'draw'], ['settings', 'draw'], ['settings', 'back']])
        expect(f.calls.map((c) => c.input)).toEqual(['', '{"version":1,"x":"$(id)"}', '{"settings":{"version":1},"sel":"note"}', '{"settings":null,"sel":null}', ''])
    })
    it('a refusal with exit code 1 keeps the ring\'s own words; too long, no answer and not installed are named', async () => {
        const with_ = (a, o = {}) => createToolRing({ bin: 'ring', execFileImpl: fakeExec(() => a).impl, ...o })
        expect(await with_({ error: { code: 1 }, raw: '{"ok":false,"said":"Turn at least one tool on."}\n' }).save({})).toEqual({ ok: false, said: 'Turn at least one tool on.' })
        expect(await with_({ ok: true }).save({ x: 'y'.repeat(INPUT_MAX) })).toMatchObject({ ok: false, status: 413 })
        expect(await with_({ error: { killed: true }, raw: '' }).read()).toMatchObject({ ok: false, status: 502, said: expect.stringContaining('15 s') })
        expect(await with_({ error: { code: 1 }, raw: 'usage: …\n' }).read()).toMatchObject({ ok: false, status: 502, said: expect.stringContaining('older one') })
        expect(await with_({ error: { code: 'ENOENT' }, raw: '' }).read()).toEqual({ ok: false, missing: true, said: 'The tool ring is not installed on this computer.' })
    })
    it('a real program that never reads its input does not crash di', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'ring-'))
        try {
            const bin = join(dir, 'ring')
            writeFileSync(bin, '#!/bin/sh\nexec 0<&-\necho \'{"ok":true,"early":true}\'\n')
            chmodSync(bin, 0o755)
            expect(await createToolRing({ bin }).save({ x: 'y'.repeat(50000) })).toEqual({ ok: true, early: true })
            expect(await createToolRing({ bin: join(dir, 'none') }).read()).toMatchObject({ missing: true })
        } finally { rmSync(dir, { recursive: true }) }
    })
})

describe('the ring\'s door: who may', () => {
    async function serve(deployEnv, { role = 'admin', answer } = {}) {
        const f = fakeExec(answer)
        const app = express()
        app.use(express.json())
        app.use((req, _res, next) => { req.authState = { authenticated: true, role, subject: 'owner-1', type: 'session' }; next() })
        const router = express.Router()
        registerMonitorRoutes(router, { hub: { reports: {}, asks: {}, getSnapshot: async () => ({}) }, requireAuth: () => true, deployEnv: () => deployEnv, ownerIds: () => ['owner-1'], toolRing: createToolRing({ bin: 'ring', execFileImpl: f.impl }) })
        app.use(router)
        app.use((req, res) => res.status(404).json({ error: 'not found' }))
        const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)) })
        return { url: `http://127.0.0.1:${server.address().port}/api/monitor/ring`, calls: f.calls, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()) }) }
    }
    const ask = (url, method, body, headers = {}) => fetch(url, { method, headers: { 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body) })
    const every = (url) => [[url, 'GET'], [url, 'PUT', { settings: {} }], [`${url}/draw`, 'POST', { settings: {} }], [`${url}/back`, 'POST', {}]]

    it('answers on the local tier from this computer; a refusal the ring explains is a plain 200', async () => {
        const s = await serve(null, { answer: (args) => (args[1] === 'set' ? { ok: false, said: 'Turn at least one tool on.' } : { ok: true, args }) })
        expect(await (await ask(s.url, 'GET')).json()).toEqual({ ok: true, args: ['settings', 'get'] })
        const r = await ask(s.url, 'PUT', { settings: { version: 1 } })
        expect([r.status, (await r.json()).said]).toEqual([200, 'Turn at least one tool on.'])
        expect(s.calls.at(-1).input).toBe('{"version":1}')
        expect((await ask(`${s.url}/draw`, 'POST', { settings: { version: 1 }, sel: 'ask' })).status).toBe(200)
        expect(s.calls.at(-1).input).toBe('{"settings":{"version":1},"sel":"ask"}')
        await s.close()
    })
    it('every door refuses another site, a proxy and another computer\'s mark, and runs nothing', async () => {
        const s = await serve(null)
        for (const [url, method, body] of every(s.url)) {
            for (const mark of [{ 'sec-fetch-site': 'cross-site' }, { origin: 'https://evil.example' }, { 'x-forwarded-for': '10.0.0.9' }, { 'tailscale-user-login': 'a@b' }]) {
                expect((await ask(url, method, body, mark)).status, `${method} ${url} ${JSON.stringify(mark)}`).toBe(403)
            }
        }
        expect(s.calls).toEqual([])
        await s.close()
    })
    // a page on another port keeps its own Host through a dev proxy: fetch cannot send one, so plain http
    const asHost = (url, method, host, headers = {}) => new Promise((resolve, reject) => {
        const req = request(url, { method, headers: { 'content-type': 'application/json', host, origin: `http://${host}`, ...headers } }, (res) => {
            let body = ''
            res.on('data', (part) => { body += part }).on('end', () => resolve({ status: res.statusCode, body: JSON.parse(body) }))
        })
        req.on('error', reject)
        req.end(method === 'PUT' ? '{"settings":{}}' : method === 'POST' ? '{}' : undefined)
    })
    afterEach(() => { vi.unstubAllEnvs() })
    it('a test never saves over the real ring: a driven page, a headless browser, a copy on another port; reading stays', async () => {
        vi.stubEnv('DI_TOOL_RING_CONFIG', '')
        const s = await serve(null)
        const own = new URL(s.url).host
        const tests = [[own, { 'x-di-driven': '1' }], [own, { 'user-agent': 'Mozilla/5.0 HeadlessChrome/140.0' }], ['localhost:5199', {}]]
        for (const [host, mark] of tests) {
            for (const [url, method] of [[s.url, 'PUT'], [`${s.url}/back`, 'POST']]) {
                expect(await asHost(url, method, host, mark), `${method} ${host}`).toMatchObject({ status: 403, body: { error: 'a test' } })
            }
            expect((await asHost(s.url, 'GET', host, mark)).status).toBe(200)
        }
        expect(s.calls.map((c) => c.args[1])).toEqual(['get', 'get', 'get'])
        for (const host of [own, 'diiii.localhost', 'localhost:443']) expect((await asHost(s.url, 'PUT', host)).status, host).toBe(200)
        vi.stubEnv('DI_TOOL_RING_CONFIG', '/tmp/a-ring-of-its-own')
        for (const [host, mark] of tests) expect((await asHost(s.url, 'PUT', host, mark)).status).toBe(200)
        await s.close()
    })
    it('is hidden on the dev and prod tiers, and refuses a person who is not an admin', async () => {
        for (const [s, status] of [[await serve('dev'), 404], [await serve('prod'), 404], [await serve(null, { role: 'editor' }), 403]]) {
            for (const [url, method, body] of every(s.url)) expect((await ask(url, method, body)).status).toBe(status)
            expect(s.calls).toEqual([])
            await s.close()
        }
    })
    it(`paces a runaway page: ${CALLS_PER_MIN} a minute, then a named 429`, async () => {
        const s = await serve(null)
        const all = await Promise.all(Array.from({ length: CALLS_PER_MIN + 1 }, () => ask(s.url, 'GET').then((r) => r.status)))
        expect(all.filter((x) => x === 429).length).toBe(1)
        await s.close()
    })
})
