// /api/monitor/ring — the tool ring at the owner's pointer, for Admin → Tool ring (toolRing.js; owner N11507).
// Who may: the same door as his models and his chats' terminals (modelsRoutes.js), because the settings choose what a button of his
// mouse does: the LOCAL tier only (dev and prod fall through to the unknown-route 404), an admin (the Monitor's gate), a browser
// on this same computer at di's own address with nothing in between, and di's own page. DI_ALLOW_LAN_DEVICES does not open it.
const { requireOwnerPage, hasLocalRuntime, isOwnerAtMachineRequest } = require('../localRuntimeGuard')
const { createToolRing } = require('../toolRing')

const CALLS_PER_MIN = 240 // a picture per change of the page; a runaway page gets a named 429

function registerToolRingRoutes(router, { gate, isLocalTier, ring = createToolRing(), now = () => Date.now() }) {
    const localOnly = (req, res, next) => {
        if (!isLocalTier() || !hasLocalRuntime()) { next('route'); return }
        next()
    }
    const sameMachineOnly = (req, res, next) => {
        if (!isOwnerAtMachineRequest(req)) {
            res.status(403).json({ error: 'same machine only', said: 'The ring is set only from di on this computer, at its own address.' })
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
    router.put('/api/monitor/ring', ...guards, async (req, res) => { answer(res, await ring.save(req.body?.settings)) })
    router.post('/api/monitor/ring/draw', ...guards, async (req, res) => { answer(res, await ring.draw(req.body?.settings, req.body?.sel)) })
    router.post('/api/monitor/ring/back', ...guards, async (req, res) => { answer(res, await ring.back()) })
}

module.exports = { registerToolRingRoutes, CALLS_PER_MIN }
