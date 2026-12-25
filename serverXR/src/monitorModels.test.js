// @vitest-environment node
// The Monitor's Models tab, server side (monitorModels.js + routes/modelsRoutes.js): a fake di-models stands in, so nothing
// here reaches Colab, ssh or a model.
import { createRequire } from 'node:module'
import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const express = require('express')
const { createModels, PROMPT_MAX } = require('./monitorModels.js')
const { registerMonitorRoutes } = require('./routes/monitorRoutes.js')
const { ACTIONS_PER_MIN } = require('./routes/modelsRoutes.js')
const { isOwnerAtMachineRequest, ownPageRefusal } = require('./localRuntimeGuard.js')

// a fake execFile: records argv and stdin, answers with one JSON line
function fakeExec(answer = (args) => ({ ok: true, args })) {
    const calls = []
    const impl = (bin, args, opts, cb) => {
        const child = new EventEmitter()
        let input = ''
        child.stdin = { end: (s) => { input = s; setImmediate(() => { calls.push({ bin, args, input, opts }); const a = answer(args, input); cb(a.error || null, a.raw ?? `${JSON.stringify(a)}\n`, '') }) } }
        return child
    }
    return { impl, calls }
}

describe('monitorModels: one program, fixed verbs', () => {
    it('status runs `di-models status` and keeps the answer for a few seconds', async () => {
        const f = fakeExec(() => ({ ok: true, unitsLeft: 1803.8, groups: [] }))
        let t = 0
        const m = createModels({ bin: '/x/di-models', execFileImpl: f.impl, now: () => t })
        expect(await m.status()).toMatchObject({ ok: true, unitsLeft: 1803.8 })
        t = 5000; await m.status()
        expect(f.calls.length).toBe(1)
        t = 9000; await m.status()
        expect(f.calls.length).toBe(2)
        await m.status({ fresh: true })
        expect(f.calls.map((c) => c.args)).toEqual([['status'], ['status'], ['status']])
    })
    it('try sends the words on stdin, capped, never as an argument', async () => {
        const f = fakeExec(() => ({ ok: true, text: 'Ready.' }))
        const m = createModels({ bin: 'di-models', execFileImpl: f.impl })
        expect(await m.tryIt('text', `  say Ready ${'x'.repeat(5000)} `)).toEqual({ ok: true, text: 'Ready.' })
        const c = f.calls[0]
        expect(c.args).toEqual(['try', 'text'])
        expect(JSON.parse(c.input).prompt.length).toBe(PROMPT_MAX)
        expect(await m.tryIt('text', '   ')).toMatchObject({ ok: false, status: 400 })
    })
    it('a group outside the allow-list never runs anything', async () => {
        const f = fakeExec()
        const m = createModels({ bin: 'di-models', execFileImpl: f.impl })
        expect(await m.start('a;rm -rf /')).toMatchObject({ ok: false, status: 404 })
        expect(await m.stop('--help')).toMatchObject({ ok: false, status: 404 })
        expect(f.calls).toEqual([])
    })
    it('no JSON back is a named 502; a missing program says to install it', async () => {
        const bad = createModels({ execFileImpl: fakeExec(() => ({ raw: 'boom' })).impl })
        expect(await bad.status()).toMatchObject({ ok: false, status: 502, said: 'di-models gave no answer' })
        const gone = createModels({ execFileImpl: fakeExec(() => ({ raw: '', error: Object.assign(new Error('x'), { code: 'ENOENT' }) })).impl })
        expect((await gone.start('text')).said).toMatch(/not installed/)
    })
})

describe('the door: who may', () => {
    async function serve(deployEnv, answer) {
        const f = fakeExec(answer)
        const app = express()
        app.use(express.json())
        app.use((req, _res, next) => { req.authState = { authenticated: true, role: 'admin', subject: 'owner-1', type: 'session' }; next() })
        const router = express.Router()
        registerMonitorRoutes(router, { hub: { reports: {}, asks: {}, getSnapshot: async () => ({}) }, requireAuth: () => true, deployEnv: () => deployEnv, ownerIds: () => ['owner-1'], models: createModels({ execFileImpl: f.impl }) })
        app.use(router)
        app.use((req, res) => res.status(404).json({ error: 'not found' }))
        const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)) })
        return { base: `http://127.0.0.1:${server.address().port}`, calls: f.calls, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()) }) }
    }
    const post = (url, body = {}, headers = {}) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })

    it('answers on the local tier from this machine; a refusal di-models explains is a plain 200', async () => {
        const s = await serve(null, (args) => (args[0] === 'start' ? { ok: false, said: 'not started: the idle stop does not cover text yet' } : { ok: true, groups: [] }))
        const r = await fetch(`${s.base}/api/monitor/models`)
        expect(r.status).toBe(200)
        expect(await r.json()).toEqual({ ok: true, groups: [] })
        // through the owner's address router, which adds only a scheme note (N9429)
        expect((await fetch(`${s.base}/api/monitor/models`, { headers: { 'x-forwarded-proto': 'http' } })).status).toBe(200)
        expect((await fetch(`${s.base}/api/monitor/models`, { headers: { 'x-forwarded-proto': 'https' } })).status).toBe(403) // a TLS-offload door, not the router
        const st = await post(`${s.base}/api/monitor/models/text/start`)
        expect(st.status).toBe(200)
        expect((await st.json()).said).toMatch(/idle stop/)
        const t = await post(`${s.base}/api/monitor/models/code/try`, { prompt: 'hi' })
        expect(t.status).toBe(200)
        expect(s.calls.at(-1)).toMatchObject({ args: ['try', 'code'], input: '{"prompt":"hi"}' })
        await s.close()
    })
    it('refuses another site and a proxy; the network switch does not open it', async () => {
        process.env.DI_ALLOW_LAN_DEVICES = '1'
        try {
            const s = await serve(null)
            expect((await post(`${s.base}/api/monitor/models/text/start`, {}, { origin: 'https://evil.example' })).status).toBe(403)
            expect((await fetch(`${s.base}/api/monitor/models`, { headers: { 'x-forwarded-for': '10.0.0.9' } })).status).toBe(403)
            for (const mark of [{ 'x-forwarded-host': 'local.example' }, { 'x-forwarded-for': '127.0.0.1' }, { forwarded: 'for=203.0.113.9' }, { 'tailscale-user-login': 'a@b' }]) {
                expect((await fetch(`${s.base}/api/monitor/models`, { headers: { 'x-forwarded-proto': 'https', ...mark } })).status).toBe(403)
            }
            expect((await post(`${s.base}/api/monitor/models/text/try`, { prompt: 'x' }, { 'sec-fetch-site': 'cross-site' })).status).toBe(403)
            expect(s.calls).toEqual([])
            await s.close()
        } finally { delete process.env.DI_ALLOW_LAN_DEVICES }
    })
    it(`paces starts, stops and tries: ${ACTIONS_PER_MIN} a minute, then a named 429`, async () => {
        const s = await serve(null)
        for (let i = 0; i < ACTIONS_PER_MIN; i++) expect((await post(`${s.base}/api/monitor/models/text/stop`)).status).toBe(200)
        const r = await post(`${s.base}/api/monitor/models/text/stop`)
        expect(r.status).toBe(429)
        expect((await r.json()).said).toMatch(/a minute/)
        expect((await fetch(`${s.base}/api/monitor/models`)).status).toBe(200) // reading is not paced
        await s.close()
    })
    it('is hidden on the dev and prod tiers', async () => {
        for (const env of ['dev', 'prod']) {
            const s = await serve(env)
            expect((await fetch(`${s.base}/api/monitor/models`)).status).toBe(404)
            expect((await post(`${s.base}/api/monitor/models/text/start`)).status).toBe(404)
            expect(s.calls).toEqual([])
            await s.close()
        }
    })
})

describe('isOwnerAtMachineRequest (the owner at his own address, N9429)', () => {
    const at = (remoteAddress, headers = {}) => isOwnerAtMachineRequest({ socket: { remoteAddress }, headers })
    it('a loopback peer with no mark or the router\'s scheme note passes; another peer, https or TRUST_PROXY refuses', () => {
        expect(at('127.0.0.1')).toBe(true)
        expect(at('::1', { 'x-forwarded-proto': 'http' })).toBe(true)
        expect(at('10.42.0.5', { 'x-forwarded-proto': 'http' })).toBe(false)
        expect(at('127.0.0.1', { 'x-forwarded-proto': 'https' })).toBe(false)
        expect(at('127.0.0.1', { 'x-forwarded-proto': 'http', 'x-forwarded-port': '443' })).toBe(false)
        process.env.TRUST_PROXY = '1'
        try { expect(at('127.0.0.1', { 'x-forwarded-proto': 'http' })).toBe(false) } finally { delete process.env.TRUST_PROXY }
    })
})

describe('ownPageRefusal behind the owner\'s address router (TLS to di, http in the browser; 12-14)', () => {
    const req = (headers) => ({ socket: { remoteAddress: '127.0.0.1', encrypted: true }, headers: { host: 'diiii.localhost', 'x-forwarded-proto': 'http', ...headers } })
    it('di\'s own http page passes with routerScheme only; another site or a client mark still refuses', () => {
        expect(ownPageRefusal(req({ referer: 'http://diiii.localhost/admin' }), { routerScheme: true })).toBe(null)
        expect(ownPageRefusal(req({ origin: 'http://diiii.localhost' }), { routerScheme: true })).toBe(null)
        expect(ownPageRefusal(req({ referer: 'http://diiii.localhost/admin' }))?.error).toBe('cross-site request') // the laser door: unchanged
        expect(ownPageRefusal(req({ origin: 'https://evil.example' }), { routerScheme: true })?.error).toBe('cross-site request')
        expect(ownPageRefusal(req({ referer: 'http://diiii.localhost/admin', 'x-forwarded-for': '203.0.113.9' }), { routerScheme: true })?.error).toBe('cross-site request')
        expect(ownPageRefusal(req({ referer: 'http://diiii.localhost/admin', host: 'rebound.example' }), { routerScheme: true })?.error).toBe('foreign host')
    })
})
