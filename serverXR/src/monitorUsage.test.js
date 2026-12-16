// @vitest-environment node
// The Monitor's Usage tab, server side (monitorUsage.js + routes/usageRoutes.js): a fake di-usage stands in, so nothing here reaches
// ssh, a transcript or a key.
import { createRequire } from 'node:module'
import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const express = require('express')
const { createUsage, STATUS_TTL_MS } = require('./monitorUsage.js')
const { registerMonitorRoutes } = require('./routes/monitorRoutes.js')

function fakeExec(answer = () => ({ ok: true, logins: [] })) {
    const calls = []
    const impl = (bin, args, opts, cb) => {
        const child = new EventEmitter()
        child.stdin = { end: () => { setImmediate(() => { calls.push({ bin, args, opts }); const a = answer(args); cb(a.error || null, a.raw ?? `noise line\n${JSON.stringify(a)}\n`, '') }) } }
        return child
    }
    return { impl, calls }
}

describe('monitorUsage: one program, one verb', () => {
    it('runs `di-usage page`, keeps the answer a minute, one read at a time', async () => {
        const f = fakeExec(() => ({ ok: true, madeAt: 1, logins: [{ nick: 'dob', weeks: [] }] }))
        let t = 0
        const u = createUsage({ bin: '/x/di-usage', execFileImpl: f.impl, now: () => t })
        const [a, b] = await Promise.all([u.status(), u.status()])
        expect(a).toEqual(b)
        expect(a).toMatchObject({ ok: true, logins: [{ nick: 'dob' }] })
        expect(f.calls.length).toBe(1)
        t = STATUS_TTL_MS - 1; await u.status()
        expect(f.calls.length).toBe(1)
        t = STATUS_TTL_MS + 1; await u.status()
        await u.status({ fresh: true })
        expect(f.calls.map((c) => [c.bin, ...c.args])).toEqual([['/x/di-usage', 'page'], ['/x/di-usage', 'page'], ['/x/di-usage', 'page']])
    })
    it('a refusal is not kept; no JSON is a named 502; a missing program says to install it', async () => {
        let n = 0
        const f = fakeExec(() => (++n === 1 ? { ok: false, said: 'the main server did not answer' } : { ok: true }))
        const u = createUsage({ execFileImpl: f.impl })
        expect(await u.status()).toMatchObject({ ok: false, said: 'the main server did not answer' })
        expect(await u.status()).toMatchObject({ ok: true })
        const bad = createUsage({ execFileImpl: fakeExec(() => ({ raw: 'boom' })).impl })
        expect(await bad.status()).toMatchObject({ ok: false, status: 502, said: 'di-usage gave no answer' })
        const gone = createUsage({ execFileImpl: fakeExec(() => ({ raw: '', error: Object.assign(new Error('x'), { code: 'ENOENT' }) })).impl })
        expect((await gone.status()).said).toMatch(/not installed/)
    })
})

describe('the door: who may', () => {
    async function serve(deployEnv, answer) {
        const f = fakeExec(answer)
        const app = express()
        app.use((req, _res, next) => { req.authState = { authenticated: true, role: 'admin', subject: 'owner-1', type: 'session' }; next() })
        const router = express.Router()
        registerMonitorRoutes(router, { hub: { reports: {}, asks: {}, getSnapshot: async () => ({}) }, requireAuth: () => true, deployEnv: () => deployEnv, ownerIds: () => ['owner-1'], usage: createUsage({ execFileImpl: f.impl }) })
        app.use(router)
        app.use((req, res) => res.status(404).json({ error: 'not found' }))
        const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)) })
        return { base: `http://127.0.0.1:${server.address().port}`, calls: f.calls, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()) }) }
    }

    it('answers on the local tier from this machine; the hub down is a named 502 the page shows', async () => {
        const s = await serve(null)
        const r = await fetch(`${s.base}/api/monitor/usage`)
        expect(r.status).toBe(200)
        expect(await r.json()).toEqual({ ok: true, logins: [] })
        await s.close()
        const down = await serve(null, () => ({ raw: '' }))
        const d = await fetch(`${down.base}/api/monitor/usage`)
        expect(d.status).toBe(502)
        expect((await d.json()).said).toBe('di-usage gave no answer')
        await down.close()
    })
    it('refuses another site and a proxy; the network switch does not open it', async () => {
        process.env.DI_ALLOW_LAN_DEVICES = '1'
        try {
            const s = await serve(null)
            expect((await fetch(`${s.base}/api/monitor/usage`, { headers: { 'x-forwarded-for': '10.0.0.9' } })).status).toBe(403)
            expect((await fetch(`${s.base}/api/monitor/usage`, { headers: { 'x-forwarded-proto': 'https' } })).status).toBe(403)
            expect((await fetch(`${s.base}/api/monitor/usage`, { headers: { 'sec-fetch-site': 'cross-site' } })).status).toBe(403)
            expect((await fetch(`${s.base}/api/monitor/usage`, { headers: { origin: 'https://evil.example' } })).status).toBe(403)
            expect(s.calls).toEqual([])
            await s.close()
        } finally { delete process.env.DI_ALLOW_LAN_DEVICES }
    })
    it('is hidden on the dev and prod tiers', async () => {
        for (const env of ['dev', 'prod']) {
            const s = await serve(env)
            expect((await fetch(`${s.base}/api/monitor/usage`)).status).toBe(404)
            expect(s.calls).toEqual([])
            await s.close()
        }
    })
})
