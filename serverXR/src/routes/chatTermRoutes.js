// /api/monitor/term — the agent chats' own terminals on the Monitor's Chats tab (chatTerm.js).
// Who may: the LOCAL tier only (a dev or prod server hides it: 404 by falling through), an admin
// (the Monitor's own gate), a browser on this same computer at di's own address with no proxy in
// between (requireSameMachine), and di's own page (requireOwnerPage: no other site, no rebinding; the router's http scheme).
// This door types into agent chats that can run commands on this computer, so it takes the
// lasers' strict rule with one allowance (localRuntimeGuard.isOwnerAtMachineRequest, N9429): the owner's
// address router's X-Forwarded-Proto: http alone; any client mark still refuses. A refusal on a local di is a named 403 the
// page shows ("open your di at http://diiii.localhost/"), never a silent dead button.
const crypto = require('crypto')
const { requireOwnerPage, hasLocalRuntime, isOwnerAtMachineRequest } = require('../localRuntimeGuard')
const { createChatTerm } = require('../chatTerm')

const WATCHES_MAX = 6
const HEARTBEAT_MS = 20000

function registerChatTermRoutes(router, { gate, isLocalTier, term = createChatTerm() }) {
    const watches = new Map() // id -> { name, client, res }

    const localOnly = (req, res, next) => {
        if (!isLocalTier() || !hasLocalRuntime()) { next('route'); return }
        next()
    }
    // Same machine STRICTLY: unlike the lasers' rule, DI_ALLOW_LAN_DEVICES (di up --lan) does not open this
    // door — typing into a chat runs commands, and no switch makes that reachable from the network.
    const sameMachineOnly = (req, res, next) => {
        if (!isOwnerAtMachineRequest(req)) {
            res.status(403).json({ error: 'same machine only', detail: 'The chats answer only to a browser on the computer they run on, at di’s own address, with nothing in between.' })
            return
        }
        next()
    }
    // A browser says where a request comes from (Sec-Fetch-Site, Fetch Metadata): anything but di's own page
    // is refused, so another site cannot open watches with an image tag that sends no Origin and no Referer.
    const ownSiteOnly = (req, res, next) => {
        const site = req.headers['sec-fetch-site']
        if (site !== undefined && site !== 'same-origin') { res.status(403).json({ error: 'cross-site request', detail: 'Only di’s own page may reach the chats.' }); return }
        next()
    }
    const guards = [localOnly, gate, sameMachineOnly, ownSiteOnly, requireOwnerPage]
    const answer = (res, out) => {
        if (out.ok) res.json(out)
        else res.status(out.status || 502).json({ error: out.error, detail: out.detail })
    }

    router.get('/api/monitor/term', ...guards, async (req, res) => {
        const out = await term.list()
        if (!out.ok) { res.status(502).json({ error: out.error }); return }
        res.json({ ok: true, chats: out.chats })
    })

    router.get('/api/monitor/term/stacks', ...guards, async (req, res) => {
        answer(res, await term.stacks())
    })

    router.post('/api/monitor/term/stacks/:tree/up', ...guards, async (req, res) => {
        answer(res, await term.stackUp(req.params.tree))
    })

    router.post('/api/monitor/term/start', ...guards, async (req, res) => {
        const body = req.body || {}
        answer(res, await term.start({ name: body.name, folder: body.folder, first: body.first }))
    })

    router.post('/api/monitor/term/:name/type', ...guards, async (req, res) => {
        answer(res, await term.typeLine(req.params.name, req.body?.text))
    })

    router.post('/api/monitor/term/:name/close', ...guards, async (req, res) => {
        answer(res, await term.close(req.params.name))
    })

    router.post('/api/monitor/term/:name/keys', ...guards, (req, res) => {
        const watch = watches.get(String(req.body?.id || ''))
        if (!watch || watch.name !== req.params.name) { res.status(404).json({ error: 'this watch is closed: reopen the chat' }); return }
        res.json({ ok: watch.client.keys(req.body?.data) })
    })

    router.post('/api/monitor/term/:name/size', ...guards, (req, res) => {
        const watch = watches.get(String(req.body?.id || ''))
        if (!watch || watch.name !== req.params.name) { res.status(404).json({ error: 'this watch is closed: reopen the chat' }); return }
        res.json({ ok: true, sized: watch.client.resize(req.body?.cols, req.body?.rows) })
    })

    // Watch: a Server-Sent Events stream of the pane's bytes (base64), its size, and its end.
    router.get('/api/monitor/term/:name/watch', ...guards, async (req, res) => {
        if (watches.size >= WATCHES_MAX) { res.status(429).json({ error: `at most ${WATCHES_MAX} chats watched at once` }); return }
        // the page may leave while the chat is looked up: listen first, so nothing is attached for nobody
        let gone = false
        req.on('close', () => { gone = true })
        const chat = await term.find(req.params.name)
        if (gone || req.destroyed || res.destroyed) return
        if (!chat) { res.status(404).json({ error: 'no such chat' }); return }
        const id = crypto.randomBytes(12).toString('hex')
        res.status(200).set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' })
        res.flushHeaders?.()
        const send = (msg) => { if (!res.writableEnded) res.write(`data: ${JSON.stringify(msg)}\n\n`) }
        let beat = null
        const finish = () => {
            clearInterval(beat)
            const watch = watches.get(id)
            watches.delete(id)
            watch?.client.close()
            if (!res.writableEnded) res.end()
        }
        let client = null
        client = term.attach(chat.name, {
            cols: req.query.cols,
            rows: req.query.rows,
            onOut: (buf) => send({ t: 'out', d: buf.toString('base64') }),
            onSize: (size) => send({ t: 'size', ...size, lead: client?.lead ?? null }),
            onEnd: (why) => { send({ t: 'end', why }); finish() }
        })
        watches.set(id, { name: chat.name, client, res })
        send({ t: 'hello', id, chat: chat.name, title: chat.title })
        beat = setInterval(() => { if (!res.writableEnded) res.write(': beat\n\n') }, HEARTBEAT_MS)
        beat.unref?.()
        req.on('close', finish)
    })

    const closeAll = () => { for (const [, w] of [...watches]) { w.client.close(); if (!w.res.writableEnded) w.res.end() } watches.clear() }
    return { closeAll, watches }
}

module.exports = { registerChatTermRoutes, WATCHES_MAX }
