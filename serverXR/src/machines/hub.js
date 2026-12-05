/**
 * Who is in a space, on which machine, and what is waiting for them.
 *
 * Two di.iiii that share a space through a follow are two rooms with one door
 * between them. A browser tab can only speak to its own server, so when a tab on
 * one machine wants to reach a tab on the other (WebRTC signalling: an offer, an
 * answer, a candidate), the servers carry the message. This is the part that
 * holds it while it waits.
 *
 * In memory, per space, and deliberately forgetful: a peer that has not been
 * seen for PEER_TTL_MS is gone, a mailbox holds at most MAX_MESSAGES, and
 * nothing here survives a restart. Signalling is only ever worth something for
 * a few seconds; a tab that reloads says hello again.
 *
 * The routing rule, for a message addressed to a peer:
 *   - the peer is a tab on THIS server          → its own mailbox
 *   - the peer lives on the server we follow    → forward to that server now
 *     (we can reach it; it cannot reach us)
 *   - the peer lives on a server that follows us → the mailbox of that server,
 *     which it drains with a held request of its own
 */

const crypto = require('node:crypto')
const { waitForChange, noteChange } = require('../follow/waiters')

const PEER_TTL_MS = 30_000
const MAX_PEERS = 50
const MAX_MESSAGES = 200
const MAX_PAYLOAD_BYTES = 64 * 1024

const LOCAL = 'local'
const FOLLOWER_VIA = 'link:follower:'
const LINK_VIA = 'link:'

const ID_PATTERN = /^[A-Za-z0-9_.:-]{1,128}$/

const isPeerId = (value) => typeof value === 'string' && ID_PATTERN.test(value)
const cleanText = (value, max) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null)

// What a page says its machine has: cameras, microphones, speakers, screens,
// and the NDI® sources its own serverXR can see on the network. Shown to the
// other machines on the desk, so it is capped and plain — a label and an id,
// never whatever a browser happened to put in the object.
// The last five are read by the machine's own serverXR (things.js), never by a page.
const KIND_ID = /^[a-z][a-z0-9-]{0,47}$/
const THING_SIDES = new Set(['out', 'in', 'none'])
const DEVICE_KINDS = new Set(['camera', 'mic', 'speaker', 'screen', 'midi-in', 'midi-out', 'ndi', 'usb', 'gpu', 'keyboard', 'mouse', 'clipboard'])

// THE CAP IS PER KIND, not for the list as a whole (changed 2026-09-20, when
// `ndi` arrived). It was one shared ceiling of 32, and NDI breaks that: a
// festival LAN can advertise thirty sources, which is a perfectly ordinary
// night and not an attack. Under one shared ceiling those thirty would have
// pushed out whatever came after them — and readMachineDevices appends the
// SCREENS before the NDI sources, so what actually went missing would have
// been the panel sizes the desk lays a wall out from. One kind can no longer
// crowd out another, and the total is still bounded, twice: 32 of each kind
// and 96 in the message, which at the 280 bytes a fat entry costs is about
// 27 KB — small beside the body limit, and a fixed number either way.
const MAX_DEVICES = 32
const MAX_DEVICES_TOTAL = 96
// The projects a page runs picture operators for, and whether it can open a
// camera at all (a page on plain http from another address cannot). A viewer
// asks THAT page for a project's pictures — before 2026-10-02 it asked the
// machine's newest page, and a projector kiosk showing another project
// answered nothing. `null` = not said (an older page): the viewer falls back.
const MAX_PROJECTS = 32
const cleanProjects = (list) => {
    if (!Array.isArray(list)) return null
    const out = []
    for (const id of list) {
        const clean = cleanText(id, 128)
        if (clean && !out.includes(clean)) out.push(clean)
        if (out.length >= MAX_PROJECTS) break
    }
    return out
}
const cleanCapture = (value) => (typeof value === 'boolean' ? value : null)

const cleanDevices = (list) => {
    const perKind = new Map()
    const out = []
    for (const device of Array.isArray(list) ? list : []) {
        // A kind is an add-on (src/project/installation/kinds.js): the hub keeps
        // any well-formed kind, the panel draws the ones it has registered.
        if (!device || !(DEVICE_KINDS.has(device.kind) || KIND_ID.test(device.kind))) continue
        const kept = perKind.get(device.kind) || 0
        if (kept >= MAX_DEVICES) continue
        perKind.set(device.kind, kept + 1)
        out.push({
            kind: device.kind,
            id: cleanText(device.id, 200) || '',
            label: cleanText(device.label, 80) || '',
            ...(cleanText(device.detail, 40) ? { detail: cleanText(device.detail, 40) } : {}),
            // A machine may say, per thing, which side it is on and what it
            // carries: how the panel wires a kind no code knows (kinds.js
            // unknownKind; the panel falls back to a data port out).
            ...(THING_SIDES.has(device.side) ? { side: device.side } : {}),
            ...(device.side !== 'none' && KIND_ID.test(device.carries) && device.carries !== 'any' ? { carries: device.carries } : {}),
            // Read by the machine's own di.iiii (things.js), not by a page: kept so a
            // guest's copy can leave the machine's hardware out (routes.js).
            ...(device.from === 'machine' ? { from: 'machine' } : {}),
            ...(Number.isFinite(device.width) ? { width: Math.round(device.width) } : {}),
            ...(Number.isFinite(device.height) ? { height: Math.round(device.height) } : {})
        })
        if (out.length >= MAX_DEVICES_TOTAL) break
    }
    return out
}

const viaFollower = (machineId) => `${FOLLOWER_VIA}${machineId}`
const viaLink = (remoteBase) => `${LINK_VIA}${remoteBase}`
const serverKey = (machineId) => `server:${machineId}`

const createMachineHub = ({
    now = () => Date.now(),
    peerTtlMs = PEER_TTL_MS,
    maxPeers = MAX_PEERS,
    maxMessages = MAX_MESSAGES,
    maxPayloadBytes = MAX_PAYLOAD_BYTES
} = {}) => {
    // Held requests park in the shared waiter table (follow/waiters.js) under a
    // key no space id can spell, so an op write never wakes a signal read and
    // two hubs in one process (tests) never wake each other.
    const instance = crypto.randomUUID()
    const spaces = new Map()
    // The server this install follows, per space: where to forward to.
    const links = new Map()

    const spaceFor = (spaceId, create = false) => {
        let space = spaces.get(spaceId)
        if (!space && create) {
            space = { peers: new Map(), mailboxes: new Map(), servers: new Map() }
            spaces.set(spaceId, space)
        }
        return space || null
    }

    const waitKey = (spaceId, key) => `machines|${instance}|${spaceId}|${key}`

    /** Forget peers nobody has seen, and every mailbox nobody can drain. */
    const prune = (spaceId) => {
        const space = spaces.get(spaceId)
        if (!space) return null
        const at = now()
        for (const [peerId, peer] of space.peers) {
            if (at - peer.seenAt > peerTtlMs) space.peers.delete(peerId)
        }
        for (const [machineId, seenAt] of space.servers) {
            if (at - seenAt > peerTtlMs) space.servers.delete(machineId)
        }
        for (const key of space.mailboxes.keys()) {
            const owner = key.startsWith('server:')
                ? space.servers.has(key.slice('server:'.length))
                : space.peers.get(key)?.via === LOCAL
            if (!owner) space.mailboxes.delete(key)
        }
        if (!space.peers.size && !space.mailboxes.size && !space.servers.size) {
            spaces.delete(spaceId)
            return null
        }
        return space
    }

    const publicPeer = (peer) => ({
        peerId: peer.peerId,
        machineId: peer.machineId,
        machineName: peer.machineName,
        role: peer.role,
        scripts: peer.scripts === true,
        devices: peer.devices || [],
        projects: peer.projects ?? null,
        capture: peer.capture ?? null,
        away: peer.away === true,
        seenAt: peer.seenAt,
        via: peer.via
    })

    /**
     * A tab on this server says it is here. Refreshes a peer that already is.
     * @returns {{ peer } | { error, status }}
     */
    const hello = (spaceId, { peerId, role = null, devices = [], projects = null, capture = null, away = false, machine }) => {
        if (!isPeerId(peerId)) return { error: 'peerId must be 1-128 letters, digits, _ . : -', status: 400 }
        prune(spaceId)
        const space = spaceFor(spaceId, true)
        if (!space.peers.has(peerId) && space.peers.size >= maxPeers) {
            return { error: 'too many peers in this space', status: 429 }
        }
        const peer = {
            peerId,
            machineId: machine.id,
            machineName: machine.name,
            role: cleanText(role, 40),
            scripts: machine.scripts === true,
            // A page whose browser is on another computer (onThisMachine.js)
            // lists none of this machine's devices: they are not here.
            devices: away === true ? [] : cleanDevices(devices),
            projects: cleanProjects(projects),
            capture: cleanCapture(capture),
            away: away === true,
            seenAt: now(),
            via: LOCAL
        }
        space.peers.set(peerId, peer)
        return { peer: publicPeer(peer) }
    }

    /** A local peer is still here (it asked for its mail). */
    const touch = (spaceId, peerId) => {
        const peer = spaceFor(spaceId)?.peers.get(peerId)
        if (!peer || peer.via !== LOCAL) return false
        peer.seenAt = now()
        return true
    }

    const isLocal = (spaceId, peerId) => {
        prune(spaceId)
        return spaceFor(spaceId)?.peers.get(peerId)?.via === LOCAL
    }

    const listPeers = (spaceId, { excludeVia = null, excludeMachineId = null } = {}) => {
        const space = prune(spaceId)
        if (!space) return []
        return [...space.peers.values()]
            .filter(peer => peer.via !== excludeVia && (!excludeMachineId || peer.machineId !== excludeMachineId))
            .map(publicPeer)
    }

    const localPeers = (spaceId) => listPeers(spaceId).filter(peer => peer.via === LOCAL)

    /**
     * Replace everything learned through one route (`via`) with what that route
     * says now. A peer that left the other machine disappears here on the next
     * sync, not thirty seconds later. A tab of our own is never overwritten by
     * a rumour about it.
     */
    const recordRemotePeers = (spaceId, via, peers = []) => {
        if (!via || via === LOCAL) return 0
        prune(spaceId)
        const space = spaceFor(spaceId, true)
        const incoming = new Map()
        for (const raw of Array.isArray(peers) ? peers : []) {
            if (!isPeerId(raw?.peerId) || !isPeerId(raw?.machineId)) continue
            incoming.set(raw.peerId, raw)
        }
        for (const [peerId, peer] of space.peers) {
            if (peer.via === via && !incoming.has(peerId)) space.peers.delete(peerId)
        }
        let recorded = 0
        for (const raw of incoming.values()) {
            const existing = space.peers.get(raw.peerId)
            if (existing?.via === LOCAL) continue
            if (!existing && space.peers.size >= maxPeers) break
            space.peers.set(raw.peerId, {
                peerId: raw.peerId,
                machineId: raw.machineId,
                machineName: cleanText(raw.machineName, 80) || raw.machineId,
                role: cleanText(raw.role, 40),
                scripts: raw.scripts === true,
                devices: cleanDevices(raw.devices),
                projects: cleanProjects(raw.projects),
                capture: cleanCapture(raw.capture),
                away: raw.away === true,
                seenAt: now(),
                via
            })
            recorded += 1
        }
        if (!space.peers.size && !space.mailboxes.size && !space.servers.size) spaces.delete(spaceId)
        return recorded
    }

    /**
     * Which machines follow this space, and when each last called in — for the
     * sync light on the HOST (the host is never told anything else about them).
     * Kept apart from `spaces`, which prunes a machine nobody has heard from in
     * thirty seconds: "show-laptop has not answered for two minutes" needs the machine
     * to be remembered after it went quiet. In memory, so a restart forgets;
     * bounded, so a space cannot grow it.
     */
    const followers = new Map()
    const MAX_FOLLOWERS = 32
    const noteFollower = (spaceId, machineId, name = null) => {
        if (!isPeerId(machineId)) return false
        let known = followers.get(spaceId)
        if (!known) { known = new Map(); followers.set(spaceId, known) }
        if (!known.has(machineId) && known.size >= MAX_FOLLOWERS) {
            const oldest = [...known.entries()].sort((a, b) => a[1].seenAt - b[1].seenAt)[0]
            if (oldest) known.delete(oldest[0])
        }
        known.set(machineId, { machineId, name: cleanText(name, 80), seenAt: now() })
        return true
    }
    const followersOf = (spaceId) => [...(followers.get(spaceId)?.values() || [])]
        .map((entry) => ({ ...entry }))
        .sort((a, b) => b.seenAt - a.seenAt)
    const forgetFollower = (spaceId, machineId) => followers.get(spaceId)?.delete(machineId) || false

    /** A follower server called in — its mailbox stays alive while it does. */
    const noteServer = (spaceId, machineId) => {
        if (!isPeerId(machineId)) return false
        spaceFor(spaceId, true).servers.set(machineId, now())
        return true
    }

    /**
     * Where a message for `to` has to go.
     * @returns {null | { kind: 'local', key } | { kind: 'server', key, machineId } | { kind: 'forward', link, remote }}
     */
    const route = (spaceId, to) => {
        const peer = prune(spaceId)?.peers.get(to)
        if (!peer) return null
        if (peer.via === LOCAL) return { kind: 'local', key: peer.peerId }
        if (peer.via.startsWith(FOLLOWER_VIA)) {
            const machineId = peer.via.slice(FOLLOWER_VIA.length)
            return { kind: 'server', key: serverKey(machineId), machineId }
        }
        return { kind: 'forward', link: links.get(spaceId) || null, remote: peer.via.slice(LINK_VIA.length) }
    }

    /** Bytes the payload takes on the wire, or null when it is not JSON. */
    const payloadBytes = (payload) => {
        if (payload === undefined) return null
        try {
            return Buffer.byteLength(JSON.stringify(payload))
        } catch {
            return null
        }
    }

    /** @returns {{ ok: true } | { error, status }} */
    const checkPayload = (payload) => {
        const bytes = payloadBytes(payload)
        if (bytes === null) return { error: 'payload must be JSON', status: 400 }
        if (bytes > maxPayloadBytes) return { error: `payload is over ${maxPayloadBytes} bytes`, status: 413 }
        return { ok: true }
    }

    /** Leave a message in a mailbox and wake whoever is waiting on it. */
    const deliver = (spaceId, key, { from, to, payload, at = now() }) => {
        const space = spaceFor(spaceId, true)
        const box = space.mailboxes.get(key) || []
        box.push({ from, to, payload, at })
        // Oldest out: a candidate from a minute ago is worth less than the
        // offer that just arrived.
        if (box.length > maxMessages) box.splice(0, box.length - maxMessages)
        space.mailboxes.set(key, box)
        noteChange(waitKey(spaceId, key))
        return box.length
    }

    /** Take everything waiting in a mailbox. */
    const drain = (spaceId, key) => {
        const space = spaceFor(spaceId)
        const box = space?.mailboxes.get(key)
        if (!box?.length) return []
        space.mailboxes.delete(key)
        return box
    }

    /** Resolves when a message lands in this mailbox, or after `ms`. */
    const wait = (spaceId, key, ms, { signal = null } = {}) => waitForChange(waitKey(spaceId, key), ms, { signal })

    const setLink = (spaceId, link) => { links.set(spaceId, link) }
    const linkFor = (spaceId) => links.get(spaceId) || null

    /** The follow ended: forget where to forward, and everyone we heard of there. */
    const forgetLink = (spaceId) => {
        const link = links.get(spaceId)
        links.delete(spaceId)
        if (link?.base) recordRemotePeers(spaceId, viaLink(link.base), [])
    }

    return {
        hello,
        touch,
        isLocal,
        listPeers,
        localPeers,
        recordRemotePeers,
        noteServer,
        noteFollower,
        followersOf,
        forgetFollower,
        route,
        checkPayload,
        deliver,
        drain,
        wait,
        setLink,
        linkFor,
        forgetLink
    }
}

module.exports = {
    cleanDevices,
    createMachineHub,
    isPeerId,
    viaFollower,
    viaLink,
    serverKey,
    PEER_TTL_MS,
    MAX_PEERS,
    MAX_MESSAGES,
    MAX_PAYLOAD_BYTES,
    MAX_DEVICES,
    MAX_DEVICES_TOTAL
}
