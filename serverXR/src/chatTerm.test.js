// @vitest-environment node
// The chats' own terminals (chatTerm.js + routes/chatTermRoutes.js), against a REAL tmux on a private
// socket: a throwaway session stands in for a chat, so nothing here touches a real chat.
import { createRequire } from 'node:module'
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const express = require('express')
const { createChatTerm, decodeOutput, oneLine, readSessionFiles } = require('./chatTerm.js')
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

describe('the chat list from tmux output', () => {
    it('reads every field with a printable separator, and a title that holds the separator stays whole', async () => {
        const row = ['lead', '%3', '/home/x/work', '120', '40', '1', '1700000000', '0', '✳ Lead ~|di|~ chat'].join('~|di|~')
        const dead = ['old', '%4', '/tmp', '80', '24', '0', '1700000001', '1', 'Old'].join('~|di|~')
        const asked = []
        // the clients: one terminal window on lead, two page watches (control mode) on lead and one on old
        const clients = ['lead~|di|~0', 'lead~|di|~1', 'lead~|di|~1', 'old~|di|~1'].join('\n')
        const execFileImpl = (bin, args, opts, cb) => { asked.push(args); cb(null, args.includes('list-clients') ? `${clients}\n` : `${row}\n${dead}\n`, '') }
        const out = await createChatTerm({ socket: 'x', execFileImpl, sessionDirs: [] }).list()
        expect(asked.some((a) => [...a.join(' ')].some((ch) => ch.charCodeAt(0) < 32))).toBe(false) // no control character in a format
        expect(out).toEqual({ ok: true, chats: [
            { name: 'lead', pane: '%3', title: 'Lead ~|di|~ chat', sessionId: null, folder: '/home/x/work', cols: 120, rows: 40, watchers: 1, watches: 2, activity: 1700000000, ended: false },
            { name: 'old', pane: '%4', title: 'Old', sessionId: null, folder: '/tmp', cols: 80, rows: 24, watchers: 0, watches: 1, activity: 1700000001, ended: true }
        ] })
    })
})

describe('the chat\'s own name (12-14: a window marker stood in the pane title)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'di-sessions-'))
    afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))
    const sid = '0123abcd-4567-89ef-0123-456789abcdef'
    fs.writeFileSync(path.join(dir, `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: sid, name: 'Models build', tmux: 'models:@3.%7' }))
    fs.writeFileSync(path.join(dir, '999999999.json'), JSON.stringify({ pid: 999999999, sessionId: 'dead0000', name: 'Gone', tmux: 'old:@1.%2' })) // no such process
    fs.writeFileSync(path.join(dir, '12.json'), '{ not json')
    const pane = (name, id, title) => [name, id, '/w', '80', '24', '0', '1', '0', title].join('~|di|~')
    const execFileImpl = (bin, args, opts, cb) => cb(null, args.includes('list-clients') ? '' : [
        pane('models', '%7', 'dishow-mark-1366649-12452'), pane('old', '%2', 'dishow-mark-804005-13418'), pane('plain', '%9', '✳ Plain chat')
    ].join('\n'), '')

    it('reads live session files only, keyed by tmux session and pane', () => {
        const m = readSessionFiles([dir, path.join(dir, 'missing')])
        expect([...m.keys()]).toEqual(['models %7'])
        expect(m.get('models %7')).toEqual({ name: 'Models build', sessionId: sid })
    })
    it('names a chat by its session, never by a marker; a plain pane title stays', async () => {
        const out = await createChatTerm({ socket: 'x', execFileImpl, sessionDirs: [dir] }).list()
        expect(out.chats.map((c) => [c.name, c.title, c.sessionId])).toEqual([
            ['models', 'Models build', sid],
            ['old', 'old', null], // a marker and no live session: the tmux session name
            ['plain', 'Plain chat', null]
        ])
    })
})

describe.skipIf(!hasTmux)('a real tmux chat', () => {
    let term
    beforeAll(() => {
        tmux('new-session', '-d', '-s', 'fake', '-x', '90', '-y', '20', FAKE_CHAT)
        term = createChatTerm({ socket: SOCKET, typePauseMs: () => 50, closeWaitMs: 3000 })
    })
    afterAll(() => {
        try { tmux('kill-server') } catch { /* already gone */ }
        // a killed tmux server leaves its socket file behind: 15 of them had piled up in the tmux folder (12-14)
        const dir = path.join(process.env.TMUX_TMPDIR || '/tmp', `tmux-${process.getuid?.() ?? ''}`)
        for (const name of [SOCKET, `${SOCKET}-none`, `${SOCKET}-door`]) fs.rmSync(path.join(dir, name), { force: true })
    })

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

    it('a terminal window keeps its size: a watch then does not resize the chat; other watches do not count as one', async () => {
        const a = term.attach('fake', { cols: 80, rows: 18, onOut: () => {}, onSize: () => {}, onEnd: () => {} })
        await until(() => a.lead === true)
        await wait(300)
        // a second page watch (control mode) is no terminal window: it leads too (12-14: stuck watches made chats look held)
        const b = term.attach('fake', { cols: 70, rows: 16, onOut: () => {}, onSize: () => {}, onEnd: () => {} })
        expect(await until(() => b.lead === true)).toBe(true)
        expect((await term.list()).chats[0]).toMatchObject({ watchers: 0, watches: 2 })
        a.close(); b.close()
        // a real terminal client on its own pty, as his window would be
        const win = spawn('script', ['-qfc', `tmux -L ${SOCKET} attach -t =fake`, '/dev/null'], { stdio: ['pipe', 'ignore', 'ignore'], env: { ...process.env, TERM: 'xterm' } })
        try {
            expect(await until(async () => (await term.list()).chats[0]?.watchers === 1)).toBe(true)
            const sizes = []
            const c = term.attach('fake', { cols: 40, rows: 10, onOut: () => {}, onSize: (s) => sizes.push(s), onEnd: () => {} })
            expect(await until(() => sizes.length > 0)).toBe(true)
            expect(c.lead).toBe(false)
            c.close()
        } finally { win.kill() }
    })

    it('a chat line that looks like a reply end does not shift the replies', async () => {
        tmux('new-session', '-d', '-s', 'echoer', '-x', '80', '-y', '10', 'cat')
        tmux('send-keys', '-t', '=echoer:', '-l', '%end 1797029476 316 1')
        tmux('send-keys', '-t', '=echoer:', 'Enter')
        await wait(200)
        let text = ''
        const sizes = []
        const w = term.attach('echoer', { cols: 80, rows: 10, onOut: (b) => { text += b.toString('utf8') }, onSize: (s) => sizes.push(s), onEnd: () => {} })
        expect(await until(() => text.includes('%end 1797029476 316 1'))).toBe(true)
        expect(sizes[0]).toEqual({ cols: 80, rows: 10 }) // the size reply was not taken for the screen
        w.keys('after\r')
        expect(await until(() => text.includes('after'))).toBe(true)
        w.close()
        tmux('kill-session', '-t', '=echoer')
    })

    it('a chat that vanishes mid-watch ends the watch; keys after it never crash di', async () => {
        tmux('new-session', '-d', '-s', 'goner', FAKE_CHAT)
        let ended = null
        const w = term.attach('goner', { cols: 80, rows: 10, onOut: () => {}, onSize: () => {}, onEnd: (why) => { ended = why } })
        await wait(300)
        tmux('kill-session', '-t', '=goner')
        for (let i = 0; i < 20; i++) { w.keys('x'); await wait(10) }
        expect(await until(() => ended !== null)).toBe(true)
        expect(w.keys('y')).toBe(false)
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
        expect(await res.json()).toEqual({ ok: true, host: os.hostname().split('.')[0], chats: [] })
        await stop()
    })
    it('refuses another site, a proxy, and a foreign name', async () => {
        await start(null)
        expect((await fetch(`${base}/api/monitor/term/x/type`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: '{"text":"hi"}' })).status).toBe(403)
        expect((await fetch(`${base}/api/monitor/term`, { headers: { 'x-forwarded-for': '10.0.0.9' } })).status).toBe(403)
        // the owner's address router: a scheme note alone passes (N9429); with any client mark it is still a proxy
        expect((await fetch(`${base}/api/monitor/term`, { headers: { 'x-forwarded-proto': 'http' } })).status).toBe(200)
        expect((await fetch(`${base}/api/monitor/term`, { headers: { 'x-forwarded-proto': 'https' } })).status).toBe(403) // a TLS-offload door, not the router
        for (const mark of [{ 'x-forwarded-host': 'local.example' }, { 'x-forwarded-for': '127.0.0.1' }, { via: '1.1 caddy' }, { 'cf-connecting-ip': '203.0.113.9' }]) {
            expect((await fetch(`${base}/api/monitor/term`, { headers: { 'x-forwarded-proto': 'https', ...mark } })).status).toBe(403)
        }
        // fetch drops a Host header; a raw request carries it the way a rebinding page would
        const http = require('http')
        const status = await new Promise((resolve, reject) => {
            const r = http.request(`${base}/api/monitor/term`, { headers: { host: 'rebound.example' } }, (res) => { res.resume(); resolve(res.statusCode) })
            r.on('error', reject); r.end()
        })
        expect(status).toBe(403)
        await stop()
    })
    it('the network switch of the lasers does not open it, and a cross-site browser request is refused', async () => {
        process.env.DI_ALLOW_LAN_DEVICES = '1'
        try {
            await start(null)
            expect((await fetch(`${base}/api/monitor/term`, { headers: { 'x-forwarded-for': '10.0.0.9' } })).status).toBe(403)
            expect((await fetch(`${base}/api/monitor/term/lead/watch`, { headers: { 'sec-fetch-site': 'cross-site' } })).status).toBe(403)
            expect((await fetch(`${base}/api/monitor/term`, { headers: { 'sec-fetch-site': 'same-origin' } })).status).toBe(200)
            await stop()
        } finally { delete process.env.DI_ALLOW_LAN_DEVICES }
    })
    it('a watch whose page leaves during the lookup attaches nothing', async () => {
        const { registerChatTermRoutes } = require('./routes/chatTermRoutes.js')
        let attached = 0
        const slow = { find: () => new Promise((r) => setTimeout(() => r({ name: 'x', title: 'x' }), 300)), attach: () => { attached += 1; return { keys() {}, resize() {}, close() {}, lead: true } } }
        const app = express()
        const router = express.Router()
        const routes = registerChatTermRoutes(router, { gate: (req, res, next) => next(), isLocalTier: () => true, term: slow })
        app.use(router)
        await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve) })
        const ctl = new AbortController()
        const pending = fetch(`http://127.0.0.1:${server.address().port}/api/monitor/term/x/watch`, { signal: ctl.signal }).catch(() => null)
        await wait(50); ctl.abort(); await pending; await wait(400)
        expect(attached).toBe(0)
        expect(routes.watches.size).toBe(0)
        await stop()
    })
    it('a full set of watches makes room (the oldest is told why), and unwatch ends one at once (12-14: 429 dead end)', async () => {
        const { registerChatTermRoutes, WATCHES_MAX } = require('./routes/chatTermRoutes.js')
        let closed = 0
        const fake = { find: async (n) => ({ name: n, title: n }), attach: () => ({ keys() {}, resize() {}, close() { closed += 1 }, lead: true }) }
        const app = express()
        app.use(express.json())
        const router = express.Router()
        const routes = registerChatTermRoutes(router, { gate: (req, res, next) => next(), isLocalTier: () => true, term: fake })
        app.use(router)
        await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve) })
        const url = `http://127.0.0.1:${server.address().port}/api/monitor/term`
        const firstMessages = async (res, n) => {
            const reader = res.body.getReader()
            let text = ''
            while ((text.match(/\n\n/g) || []).length < n) { const { value, done } = await reader.read(); if (done) break; text += new TextDecoder().decode(value) }
            return { reader, text }
        }
        // the proxy that kept streams open: the client never closes these
        const held = []
        for (let i = 0; i < WATCHES_MAX; i++) {
            const res = await fetch(`${url}/c${i}/watch`)
            expect(res.status).toBe(200)
            held.push(await firstMessages(res, 1))
        }
        expect(routes.watches.size).toBe(WATCHES_MAX)
        const fresh = await fetch(`${url}/c-new/watch`)
        expect(fresh.status).toBe(200) // never 429
        const { text } = await firstMessages(fresh, 1)
        const id = JSON.parse(text.split('\n')[0].slice(6)).id
        // the oldest one heard why it ended
        let oldest = held[0].text
        while (!oldest.includes('"t":"end"')) { const { value, done } = await held[0].reader.read(); if (done) break; oldest += new TextDecoder().decode(value) }
        expect(oldest).toContain('a newer watch took its place')
        expect(routes.watches.size).toBe(WATCHES_MAX)
        const out = await (await fetch(`${url}/c-new/unwatch`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) })).json()
        expect(out).toEqual({ ok: true, closed: true })
        expect(routes.watches.size).toBe(WATCHES_MAX - 1)
        expect(closed).toBe(2)
        expect(await (await fetch(`${url}/c-new/unwatch`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) })).json()).toEqual({ ok: true, closed: false })
        for (const h of held) h.reader.cancel().catch(() => {})
        routes.closeAll()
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
