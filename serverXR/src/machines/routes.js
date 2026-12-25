/**
 * The HTTP face of the machine hub: tabs say hello, send signals and collect
 * them; a follower server syncs who is where and collects what is for its tabs.
 *
 * Every route here is editor-only on its space, GET included. The rest of the
 * space API lets anyone read a PUBLIC space; a mailbox is not the space, and a
 * visitor must not be able to read or drain the handshakes of the people
 * editing it. A per-space sync key is an editor on exactly that space, so the
 * follower's own credential is what opens these on the host. With auth off (a
 * local install) the check passes, as it does everywhere else.
 *
 * "Editor on the space" still includes a GUEST — an unauthenticated visitor to
 * a public space is auto-issued a guest session with editor rights (that is
 * how a stranger gets to try Nodes/Raw at all). So being let through this gate
 * is not the same as being the owner: a machine's chosen NAME (whatever the
 * person at that desk called their own box) is answered to every editor,
 * guest included, unless it is redacted per response. See `redactForGuest`
 * below.
 */

const { onThisMachine: onThisMachineDefault } = require('./onThisMachine')
const { httpRequest } = require('../httpClient')
const { viaFollower, isPeerId, serverKey } = require('./hub')
const { isGuestSubject } = require('../authAccess')
const { mergeThings } = require('./things')

// Same test the rest of the server uses to tell a stranger from an owner or a
// trusted collaborator (see authAccess.js, index.js) — never invented fresh
// here. `type: 'guest'` covers a session not yet re-read from the cookie;
// `isGuestSubject` covers one that has been (its subject carries the
// `guest:` prefix either way). Auth off (a local install: `type: 'disabled'`,
// or the default `{}` a test/boot with no auth passes) is never a guest — the
// only person who could be at a local install's keyboard is its owner.
const isGuestActor = (authState) => Boolean(authState) && (authState.type === 'guest' || isGuestSubject(authState.subject))

// What a guest gets back instead of a chosen name: `null` for "this machine"
// (the client already reads `self.name || 'this machine'`) and `null` for a
// peer's name (the client already reads `peer.machineName || peer.machineId.slice(0, 8)`,
// its existing fallback for "no name was ever given" — a guest sees that same
// honest shrug, never the name a person picked).
// The same for what a machine read of its own hardware (screens by name,
// keyboards, USB, graphics, …): an anonymous visitor to a public space is an
// "editor" here, and never needs to know what is plugged into the owner's
// machines. What the page itself listed (its cameras, mics, its one screen)
// travels as before.
const redactForGuest = ({ machine, peers, ...rest }) => ({
    ...rest,
    machine: machine ? { ...machine, name: null } : machine,
    peers: (peers || []).map((peer) => ({
        ...peer,
        machineName: null,
        ...(Array.isArray(peer.devices) ? { devices: peer.devices.filter((device) => device?.from !== 'machine') } : {})
    }))
})

const MAX_WAIT_SECONDS = 25
const FORWARD_TIMEOUT_MS = 8000
// A relay that forwards to a server that forwards back is a loop. One hop is
// the whole design (follower → host); a little room for a chain, no more.
const MAX_HOPS = 3

const readWait = (value) => {
    const seconds = Number(value)
    if (!Number.isFinite(seconds) || seconds <= 0) return 0
    return Math.min(seconds, MAX_WAIT_SECONDS)
}

/**
 * The default way to hand a signal to the server this install follows.
 * Through httpClient, never global fetch — see follow/follower.js for why.
 */
const forwardOverHttp = async (link, body) => {
    const text = JSON.stringify(body)
    try {
        const response = await httpRequest(`${link.base}/api/spaces/${encodeURIComponent(link.spaceId)}/signal`, {
            method: 'POST',
            timeoutMs: FORWARD_TIMEOUT_MS,
            servername: link.servername || null,
            address: link.address || null,
            headers: {
                Accept: 'application/json',
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(text),
                ...(link.token ? { Authorization: `Bearer ${link.token}` } : {})
            },
            body: text
        })
        return { status: response.status, payload: response.json() }
    } catch (error) {
        return { status: 0, payload: null, error: String(error?.message || error) }
    }
}

/**
 * @param {import('express').Router} router
 * @param {object} deps
 * @param {ReturnType<import('./hub').createMachineHub>} deps.hub
 * @param {() => {id: string, name: string}} deps.machine  this server's identity
 * @param {() => boolean} deps.requireAuth
 * @param {(req) => object} deps.getAuthState
 * @param {(role: string, required: string) => boolean} deps.hasRequiredAuthRole
 * @param {(state: object, spaceId: string) => boolean} deps.canAccessSpace
 * @param {(spaceId: string) => string|null} deps.normalizeSpaceId
 * @param {(spaceId: string) => Promise<boolean>} [deps.spaceExists]
 * @param {(link, body) => Promise<{status, payload}>} [deps.forward]
 */
function registerMachineRoutes(router, {
    hub,
    machine,
    requireAuth = () => false,
    getAuthState = (req) => req.authState || {},
    hasRequiredAuthRole = () => false,
    canAccessSpace = () => false,
    normalizeSpaceId = (value) => value,
    spaceExists = null,
    forward = forwardOverHttp,
    onThisMachine = onThisMachineDefault,
    // What this machine itself has (things.js): screens, capture cards, MIDI,
    // USB, graphics, keyboard and mouse. Null on a hosted tier: a server in a
    // data centre has nothing of the owner's to share.
    machineThings = null
}) {
    const requireSpaceEditor = async (req, res, next) => {
        try {
            const spaceId = normalizeSpaceId(req.params.spaceId)
            if (!spaceId) return res.status(400).json({ error: 'Invalid space id.' })
            if (requireAuth()) {
                const state = getAuthState(req) || {}
                if (!state.authenticated) return res.status(401).json({ error: 'Unauthorized', requiredRole: 'editor' })
                if (!hasRequiredAuthRole(state.role, 'editor')) {
                    return res.status(403).json({ error: 'Editor role required.', requiredRole: 'editor' })
                }
                if (!canAccessSpace(state, spaceId)) {
                    return res.status(403).json({ error: 'Space access denied.', requiredSpaceId: spaceId })
                }
            }
            if (spaceExists && !(await spaceExists(spaceId))) {
                return res.status(404).json({ error: 'Space not found.' })
            }
            req.machineSpaceId = spaceId
            next()
        } catch (error) {
            next(error)
        }
    }

    const holdOpen = async (req, spaceId, key, seconds) => {
        let messages = hub.drain(spaceId, key)
        if (messages.length || seconds <= 0) return messages
        const closed = new AbortController()
        req.on('close', () => closed.abort())
        await hub.wait(spaceId, key, seconds * 1000, { signal: closed.signal })
        messages = hub.drain(spaceId, key)
        return messages
    }

    router.post('/api/spaces/:spaceId/machines/hello', requireSpaceEditor, async (req, res) => {
        const spaceId = req.machineSpaceId
        const me = machine()
        const { peerId, role = null, devices = [], projects = null, capture = null } = req.body || {}
        const away = !onThisMachine(req)
        const all = !away && machineThings ? mergeThings(devices, await machineThings()) : devices
        const result = hub.hello(spaceId, { peerId, role, devices: all, projects, capture, away, machine: me })
        if (result.error) return res.status(result.status).json({ error: result.error })
        // `away`: this page's browser is not on this machine — it must not act
        // as this machine (onThisMachine.js).
        const payload = { machine: me, away, peers: hub.listPeers(spaceId) }
        res.json(isGuestActor(getAuthState(req)) ? redactForGuest(payload) : payload)
    })

    router.get('/api/spaces/:spaceId/machines', requireSpaceEditor, (req, res) => {
        const payload = { machine: machine(), peers: hub.listPeers(req.machineSpaceId) }
        res.json(isGuestActor(getAuthState(req)) ? redactForGuest(payload) : payload)
    })

    router.post('/api/spaces/:spaceId/machines/sync', requireSpaceEditor, (req, res) => {
        const spaceId = req.machineSpaceId
        const me = machine()
        const caller = req.body?.machine || {}
        if (!isPeerId(caller.id)) return res.status(400).json({ error: 'machine.id is required' })
        if (caller.id === me.id) return res.status(409).json({ error: 'a machine cannot follow itself' })
        const callerName = typeof caller.name === 'string' && caller.name.trim() ? caller.name.trim().slice(0, 80) : caller.id
        const via = viaFollower(caller.id)
        // Every peer a follower reports is one of ITS tabs, by contract — so the
        // machine is the caller's, whatever the entries claim.
        const peers = (Array.isArray(req.body?.peers) ? req.body.peers : []).map(peer => ({
            peerId: peer?.peerId,
            role: peer?.role ?? null,
            // What that machine HAS travels with it. It was dropped here, so a
            // follower's cameras and screens reached its own desk and never the
            // host's — the host listed the stage machine with nothing on it.
            // recordRemotePeers runs cleanDevices over it, as hello does.
            devices: peer?.devices,
            // Which projects that tab runs and whether it can open a camera,
            // so a viewer here asks the right tab (hub.cleanProjects).
            projects: peer?.projects,
            capture: peer?.capture,
            away: peer?.away === true,
            scripts: peer?.scripts === true,
            machineId: caller.id,
            machineName: callerName
        }))
        hub.noteServer(spaceId, caller.id)
        // Remembered for the host's sync light — but never on a guest's word: an
        // anonymous visitor to a public space is an "editor" and could otherwise
        // make up machines the light then reports as following.
        if (!isGuestActor(getAuthState(req))) hub.noteFollower(spaceId, caller.id, callerName === caller.id ? null : callerName)
        hub.recordRemotePeers(spaceId, via, peers)
        const payload = { machine: me, peers: hub.listPeers(spaceId, { excludeVia: via, excludeMachineId: caller.id }) }
        res.json(isGuestActor(getAuthState(req)) ? redactForGuest(payload) : payload)
    })

    router.post('/api/spaces/:spaceId/signal', requireSpaceEditor, async (req, res, next) => {
        try {
            const spaceId = req.machineSpaceId
            const { from, to, payload } = req.body || {}
            const hops = Number.isInteger(req.body?.hops) && req.body.hops > 0 ? req.body.hops : 0
            if (!isPeerId(from) || !isPeerId(to)) return res.status(400).json({ error: 'from and to must be peer ids' })
            const size = hub.checkPayload(payload)
            if (size.error) return res.status(size.status).json({ error: size.error })

            hub.touch(spaceId, from)
            const target = hub.route(spaceId, to)
            if (!target) return res.status(404).json({ error: 'no such peer' })

            if (target.kind === 'local' || target.kind === 'server') {
                hub.deliver(spaceId, target.key, { from, to, payload })
                return res.json({ ok: true, delivered: target.kind === 'local' ? 'local' : 'queued' })
            }

            if (!target.link) return res.status(404).json({ error: 'no such peer' })
            if (hops >= MAX_HOPS) return res.status(508).json({ error: 'too many hops' })
            const answer = await forward(target.link, { from, to, payload, hops: hops + 1 })
            if (answer.status >= 200 && answer.status < 300) {
                return res.json({ ok: true, delivered: 'forwarded' })
            }
            if (!answer.status) return res.status(502).json({ error: 'the other di.iiii is not answering' })
            res.status(answer.status).json(answer.payload && typeof answer.payload === 'object'
                ? answer.payload
                : { error: 'the other di.iiii refused the signal' })
        } catch (error) {
            next(error)
        }
    })

    router.get('/api/spaces/:spaceId/signal', requireSpaceEditor, async (req, res, next) => {
        try {
            const spaceId = req.machineSpaceId
            const seconds = readWait(req.query.wait)
            const server = req.query.server
            if (typeof server === 'string' && server) {
                if (!isPeerId(server)) return res.status(400).json({ error: 'server must be a machine id' })
                hub.noteServer(spaceId, server)
                const messages = await holdOpen(req, spaceId, serverKey(server), seconds)
                // Held for up to 25s: the follower's mailbox must not lapse
                // while it is the one holding the request.
                hub.noteServer(spaceId, server)
                return res.json({ messages })
            }
            const peer = req.query.peer
            if (!isPeerId(peer)) return res.status(400).json({ error: 'peer or server is required' })
            if (!hub.touch(spaceId, peer)) return res.status(404).json({ error: 'no such peer' })
            const messages = await holdOpen(req, spaceId, peer, seconds)
            hub.touch(spaceId, peer)
            res.json({ messages })
        } catch (error) {
            next(error)
        }
    })
}

module.exports = { registerMachineRoutes, forwardOverHttp, MAX_WAIT_SECONDS, MAX_HOPS }
