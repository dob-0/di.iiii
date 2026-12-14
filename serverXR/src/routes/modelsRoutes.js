// /api/monitor/models — the owner's models on his Colab, for the Monitor's Models tab (monitorModels.js; owner N9316, N9350).
// Who may: the same door as the chats' terminals (chatTermRoutes.js), because Start spends his Colab units and Colab's terms
// allow his own use only: the LOCAL tier only (dev and prod fall through to the unknown-route 404), an admin (the Monitor's
// gate), a browser on this same machine at di's own address with nothing in between, and di's own page. DI_ALLOW_LAN_DEVICES
// does not open it. A refusal on a local di is a named 403 the page shows, never a silent dead button.
const { requireOwnerPage, hasLocalRuntime, isOwnerAtMachineRequest } = require('../localRuntimeGuard')
const { createModels } = require('../monitorModels')

const ACTIONS_PER_MIN = 12

function registerModelsRoutes(router, { gate, isLocalTier, models = createModels(), now = () => Date.now() }) {
    const localOnly = (req, res, next) => {
        if (!isLocalTier() || !hasLocalRuntime()) { next('route'); return }
        next()
    }
    const sameMachineOnly = (req, res, next) => {
        if (!isOwnerAtMachineRequest(req)) {
            res.status(403).json({ error: 'same machine only', said: 'Your models answer only to di on this computer, at its own address.' })
            return
        }
        next()
    }
    const ownSiteOnly = (req, res, next) => {
        const site = req.headers['sec-fetch-site']
        if (site !== undefined && site !== 'same-origin') { res.status(403).json({ error: 'cross-site request', said: 'Only di’s own page may reach your models.' }); return }
        next()
    }
    // start, stop and try spend units or wait minutes: a runaway page gets a named 429, not a bill
    let stamps = []
    const paced = (req, res, next) => {
        const t = now()
        stamps = stamps.filter((s) => t - s < 60000)
        if (stamps.length >= ACTIONS_PER_MIN) { res.status(429).json({ error: 'too many', said: `At most ${ACTIONS_PER_MIN} starts, stops and tries a minute.` }); return }
        stamps.push(t)
        next()
    }
    const guards = [localOnly, gate, sameMachineOnly, ownSiteOnly, requireOwnerPage]
    const answer = (res, out) => {
        if (out.ok) { res.json(out); return }
        res.status(out.status || 200).json(out) // a refusal di-models explains (ok:false + said) is a plain answer the page shows
    }

    router.get('/api/monitor/models', ...guards, async (req, res) => {
        answer(res, await models.status({ fresh: req.query.fresh === '1' }))
    })
    router.post('/api/monitor/models/:group/start', ...guards, paced, async (req, res) => {
        answer(res, await models.start(req.params.group))
    })
    router.post('/api/monitor/models/:group/stop', ...guards, paced, async (req, res) => {
        answer(res, await models.stop(req.params.group))
    })
    router.post('/api/monitor/models/:group/try', ...guards, paced, async (req, res) => {
        answer(res, await models.tryIt(req.params.group, req.body?.prompt))
    })
}

module.exports = { registerModelsRoutes, ACTIONS_PER_MIN }
