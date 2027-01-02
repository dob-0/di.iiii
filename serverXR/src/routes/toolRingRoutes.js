// /api/monitor/ring — the tool ring at the owner's pointer, for Admin → Tool ring (toolRing.js; owner N11507).
// Who may: the same door as his models and his chats' terminals (modelsRoutes.js), because the settings choose what a button of his
// mouse does: the LOCAL tier only (dev and prod fall through to the unknown-route 404), an admin (the Monitor's gate), a browser
// on this same computer at di's own address with nothing in between, and di's own page. DI_ALLOW_LAN_DEVICES does not open it.
const { requireOwnerPage, hasLocalRuntime, isOwnerAtMachineRequest } = require('../localRuntimeGuard')
const { createToolRing } = require('../toolRing')

// A test may not save over the real ring of the person at this computer (a page test did, 2027-01-02): refused are a page a
// program drives (navigator.webdriver, sent by the page; a headless browser) and a test copy of the page, served on another
// port than this server's. A server with a ring folder of its own (DI_TOOL_RING_CONFIG: a throwaway one) takes every save.
const isATest = (req) => {
    if (process.env.DI_TOOL_RING_CONFIG) return false
    const port = /:(\d+)$/.exec(String(req.headers.host || ''))?.[1]
    const copy = port !== undefined && Number(port) !== req.socket?.localPort && port !== '80' && port !== '443'
    return copy || req.headers['x-di-driven'] === '1' || /HeadlessChrome/.test(String(req.headers['user-agent'] || ''))
}
const noTest = (req, res, next) => {
    if (isATest(req)) { res.status(403).json({ error: 'a test', said: 'A test page cannot save over the real ring.' }); return }
    next()
}

const CALLS_PER_MIN = 240 // a picture per change of the page; a runaway page gets a named 429

function registerToolRingRoutes(router, { gate, isLocalTier, ring = createToolRing(), now = () => Date.now() }) {
    const localOnly = (req, res, next) => {
        if (!isLocalTier() || !hasLocalRuntime()) { next('route'); return }
        next()
    }
    const sameMachineOnly = (req, res, next) => {
        if (!isOwnerAtMachineRequest(req)) {
            res.status(403).json({ error: 'same machine only', said: 'This address cannot set the ring.' })
            return
        }
        next()
    }
    const ownSiteOnly = (req, res, next) => {
        const site = req.headers['sec-fetch-site']
        if (site !== undefined && site !== 'same-origin') { res.status(403).json({ error: 'cross-site request', said: 'Only di’s own page may set the ring.' }); return }
        next()
    }
    let stamps = []
    const paced = (req, res, next) => {
        const t = now()
        stamps = stamps.filter((s) => t - s < 60000)
        if (stamps.length >= CALLS_PER_MIN) { res.status(429).json({ error: 'too many', said: 'Too many changes in one minute: wait a little.' }); return }
        stamps.push(t)
        next()
    }
    const guards = [localOnly, gate, sameMachineOnly, ownSiteOnly, requireOwnerPage, paced]
    // a refusal the ring explains (ok:false + said) is a plain answer the page shows
    const answer = (res, out) => { res.status(out.ok ? 200 : out.status || 200).json(out) }

    router.get('/api/monitor/ring', ...guards, async (req, res) => { answer(res, await ring.read()) })
    router.put('/api/monitor/ring', ...guards, noTest, async (req, res) => { answer(res, await ring.save(req.body?.settings)) })
    router.post('/api/monitor/ring/draw', ...guards, async (req, res) => { answer(res, await ring.draw(req.body?.settings, req.body?.sel)) })
    router.post('/api/monitor/ring/back', ...guards, noTest, async (req, res) => { answer(res, await ring.back()) })
}

module.exports = { registerToolRingRoutes, CALLS_PER_MIN }
