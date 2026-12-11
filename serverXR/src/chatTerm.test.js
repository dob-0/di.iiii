// @vitest-environment node
// The chats' own terminals (chatTerm.js + routes/chatTermRoutes.js), against a REAL tmux on a private
// socket: a throwaway session stands in for a chat, so nothing here touches a real chat.
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const express = require('express')
const { createChatTerm, decodeOutput, oneLine } = require('./chatTerm.js')
const { registerMonitorRoutes } = require('./routes/monitorRoutes.js')

const hasTmux = (() => { try { execFileSync('tmux', ['-V']); return true } catch { return false } })()
const SOCKET = `di-chat-test-${process.pid}`
const tmux = (...args) => execFileSync('tmux', ['-L', SOCKET, ...args], { encoding: 'utf8' })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(check, ms = 4000) {
    const end = Date.now() + ms
    while (Date.now() < end) { if (await check()) return true; await wait(50) }
    return false
}
// a stand-in chat: echoes each line, closes itself on /exit like the CLI does
const FAKE_CHAT = 'while IFS= read -r l; do [ "$l" = /exit ] && exit 0; printf "got:%s\\n" "$l"; done'

describe('control-mode output', () => {
    it('turns octal escapes back into bytes and keeps UTF-8', () => {
        expect(decodeOutput('a\\033[1mb\\015\\012').toString('latin1')).toBe('a\u001b[1mb\r\n')
        expect(decodeOutput('x\\134y').toString()).toBe('x\\y')
        expect(decodeOutput(Buffer.from('é', 'utf8').toString('latin1')).toString('utf8')).toBe('é')
    })
    it('a typed line is one line, no control characters', () => {
        expect(oneLine(' yes\r\nand \u0007 more ')).toBe('yes and  more')
    })
})

describe.skipIf(!hasTmux)('a real tmux chat', () => {
    let term
    beforeAll(() => {
        tmux('new-session', '-d', '-s', 'fake', '-x', '90', '-y', '20', FAKE_CHAT)
        term = createChatTerm({ socket: SOCKET, typePauseMs: () => 50, closeWaitMs: 3000 })
    })
    afterAll(() => { try { tmux('kill-server') } catch { /* already gone */ } })

    it('lists the chat with its pane and size', async () => {
        const out = await term.list()
        expect(out.ok).toBe(true)
        expect(out.chats).toEqual([expect.objectContaining({ name: 'fake', cols: 90, rows: 20, ended: false })])
        expect((await createChatTerm({ socket: `${SOCKET}-none` }).list())).toEqual({ ok: true, chats: [] })
    })

    it('types one line into the same pane and presses Enter', async () => {
        const out = await term.typeLine('fake', 'hello there')
        expect(out).toMatchObject({ ok: true, typed: 'hello there' })
        expect(await until(() => tmux('capture-pane', '-p', '-t', '=fake:').includes('got:hello there'))).toBe(true)
        expect((await term.typeLine('nope', 'x')).status).toBe(404)
        expect((await term.typeLine('fake', '  ')).status).toBe(400)
    })

    it('watches the pane: first screen, live bytes, keys in, and the size', async () => {
        let text = ''
        const sizes = []
        let ended = null
        const w = term.attach('fake', { cols: 70, rows: 15, onOut: (b) => { text += b.toString('utf8') }, onSize: (s) => sizes.push(s), onEnd: (why) => { ended = why } })
        expect(await until(() => text.includes('got:hello there'))).toBe(true) // the first screen
        expect(w.lead).toBe(true) // nobody else looks: the page gives the size
        expect(await until(() => sizes.some((s) => s.cols === 70 && s.rows === 15))).toBe(true)
        w.keys('live\r')
        expect(await until(() => text.includes('got:live'))).toBe(true) // its own output, streamed
        w.close()
        expect(await until(() => ended !== null)).toBe(true)
    })

    it('another watcher keeps its size: a second watch does not resize the chat', async () => {
        const sizes = []
        const a = term.attach('fake', { cols: 80, rows: 18, onOut: () => {}, onSize: () => {}, onEnd: () => {} })
        await until(() => a.lead === true)
        await wait(300)
        const b = term.attach('fake', { cols: 40, rows: 10, onOut: () => {}, onSize: (s) => sizes.push(s), onEnd: () => {} })
        expect(await until(() => sizes.length > 0)).toBe(true)
        expect(b.lead).toBe(false)
        expect(sizes[0]).toEqual({ cols: 80, rows: 18 })
        a.close(); b.close()
    })

    it('closes a chat the way it closes itself, and refuses a bad name', async () => {
        tmux('new-session', '-d', '-s', 'closer', FAKE_CHAT)
        expect(await term.close('closer')).toMatchObject({ ok: true, closed: true })
        expect((await term.start({ name: 'bad name', folder: '/' })).status).toBe(400)
        expect((await term.start({ name: 'fresh', folder: '/not/a/chat/folder' })).status).toBe(400)
    })
})

describe.skipIf(!hasTmux)('the door: who may', () => {
    let server
    let base
    const term = createChatTerm({ socket: `${SOCKET}-door` })
    async function start(deployEnv) {
        const app = express()
        app.use(express.json())
        app.use((req, _res, next) => { req.authState = { authenticated: true, role: 'admin', subject: 'owner-1', type: 'session' }; next() })
        const router = express.Router()
        registerMonitorRoutes(router, { hub: { reports: {}, asks: {}, getSnapshot: async () => ({}) }, requireAuth: () => true, deployEnv: () => deployEnv, ownerIds: () => ['owner-1'], chatTerm: term })
        app.use(router)
        app.use((req, res) => res.status(404).json({ error: 'not found' }))
        await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve) })
        base = `http://127.0.0.1:${server.address().port}`
    }
    const stop = () => new Promise((resolve) => { server.closeAllConnections?.(); server.close(() => resolve()) })

    it('answers on the local tier at its own address, from this machine', async () => {
        await start(null)
        const res = await fetch(`${base}/api/monitor/term`)
        expect(res.status).toBe(200)
        expect(await res.json()).toEqual({ ok: true, chats: [] })
        await stop()
    })
    it('refuses another site, a proxy, and a foreign name', async () => {
        await start(null)
        expect((await fetch(`${base}/api/monitor/term/x/type`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: '{"text":"hi"}' })).status).toBe(403)
        expect((await fetch(`${base}/api/monitor/term`, { headers: { 'x-forwarded-for': '10.0.0.9' } })).status).toBe(403)
        // fetch drops a Host header; a raw request carries it the way a rebinding page would
        const http = require('http')
        const status = await new Promise((resolve, reject) => {
            const r = http.request(`${base}/api/monitor/term`, { headers: { host: 'rebound.example' } }, (res) => { res.resume(); resolve(res.statusCode) })
            r.on('error', reject); r.end()
        })
        expect(status).toBe(403)
        await stop()
    })
    it('is hidden on the dev and prod tiers', async () => {
        for (const env of ['dev', 'prod']) {
            await start(env)
            expect((await fetch(`${base}/api/monitor/term`)).status).toBe(404)
            await stop()
        }
    })
})
