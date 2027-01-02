// /api/monitor/usage — the owner's AI use for the Monitor's Usage tab (monitorUsage.js; owner N9814, N9820, N9828).
// Who may: the same door as the Models tab (modelsRoutes.js): chat titles, logins and credits are his alone. The LOCAL tier only (dev
// and prod fall through to the unknown-route 404), an admin (the Monitor's gate), a browser on this same machine at di's own address
// with nothing in between, and di's own page. DI_ALLOW_LAN_DEVICES does not open it. Reading only.
const { requireOwnerPage, hasLocalRuntime, isOwnerAtMachineRequest } = require('../localRuntimeGuard')
const { createUsage } = require('../monitorUsage')

function registerUsageRoutes(router, { gate, isLocalTier, usage = createUsage() }) {
    const localOnly = (req, res, next) => {
        if (!isLocalTier() || !hasLocalRuntime()) { next('route'); return }
        next()
    }
    const sameMachineOnly = (req, res, next) => {
        if (!isOwnerAtMachineRequest(req)) {
            res.status(403).json({ error: 'same machine only', said: 'Your usage answers only to di on this computer, at its own address.' })
            return
        }
        next()
    }
    const ownSiteOnly = (req, res, next) => {
        const site = req.headers['sec-fetch-site']
        if (site !== undefined && site !== 'same-origin') { res.status(403).json({ error: 'cross-site request', said: 'Only di’s own page may read your usage.' }); return }
        next()
    }
    router.get('/api/monitor/usage', localOnly, gate, sameMachineOnly, ownSiteOnly, requireOwnerPage, async (req, res) => {
        const out = await usage.status({ fresh: req.query.fresh === '1' })
        res.status(out.ok ? 200 : out.status || 200).json(out)
    })
}

module.exports = { registerUsageRoutes }
