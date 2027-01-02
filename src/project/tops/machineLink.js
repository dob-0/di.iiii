// This page's place in a space shared across machines.
//
// A page cannot talk to another machine's server (one is https on a
// certificate, the other plain http, and a browser refuses the mix), so every
// message goes through THIS page's own server, which relays it along the link
// the two installs already share for sync. See serverXR/src/machines.
//
//   hello     every few seconds: "a page of mine is here, doing <role>"
//   peers     every page on every linked machine, with that machine's name
//   send      a message to one page, on whichever machine it is
//   listen    a long-poll that hands over each message addressed to this page
//
// Only signalling travels this way — offers, answers, candidates, "I want that
// picture". The pictures themselves go browser to browser (picturePeers.js).

import { apiFetch } from '../../services/apiClient.js'

const HELLO_EVERY_MS = 5000
const WAIT_SECONDS = 20
const RETRY_MS = 3000

const newPeerId = () => (
    globalThis.crypto?.randomUUID?.() || `peer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
)

/**
 * @param {object} options
 * @param {string} options.spaceId
 * @param {string} [options.role]   'runner' for a page that runs picture operators
 */
export const createMachineLink = ({ spaceId, role = 'runner' }) => {
    const peerId = newPeerId()
    const base = `/api/spaces/${encodeURIComponent(spaceId)}`
    const listeners = new Set()
    const peerListeners = new Set()
    let machine = null
    let peers = []
    let devices = []
    // The projects this page runs operators for (one count per user of the
    // link), and whether it can open a camera — so another machine asks the
    // page that has the picture, not merely the newest page (see runnerOn).
    const projects = new Map()
    const capture = canCapture()
    let stopped = false
    let helloTimer = null
    let controller = null

    const setPeers = (next) => {
        peers = Array.isArray(next) ? next : []
        for (const listener of peerListeners) listener(peers, machine)
    }

    const hello = async () => {
        try {
            const answer = await apiFetch(`${base}/machines/hello`, { method: 'POST', body: { peerId, role, devices, projects: [...projects.keys()], capture } })
            // `away`: this browser is not on the machine that served it
            // (serverXR machines/onThisMachine.js) — it must not act as it.
            if (answer?.machine) machine = { ...answer.machine, away: answer.away === true }
            setPeers(answer?.peers)
            if (!stopped && othersLinked()) listen()
        } catch {
            // The server may be restarting, or older than this page. Try again
            // on the next beat; a page that cannot link still runs locally.
        }
    }

    // The long poll holds one of the six connections a browser gives a site,
    // for as long as the page lives. Two pages of one show (stage and tool),
    // each with its event streams, filled all six and every click, save and
    // clip then waited in a queue (measured 2026-11-10). Messages only ever
    // come from ANOTHER machine, so the poll runs only while one is linked;
    // the hello beat (5 s) notices one arriving, and its messages wait in this
    // page's mailbox on the server until then.
    const othersLinked = () => peers.some((peer) => peer?.peerId !== peerId && peer?.machineId && peer.machineId !== machine?.id)
    let listening = false
    const listen = async () => {
        if (listening) return
        listening = true
        try { await poll() } finally { listening = false }
    }
    const poll = async () => {
        while (!stopped && othersLinked()) {
            controller = new AbortController()
            try {
                const answer = await apiFetch(`${base}/signal?peer=${encodeURIComponent(peerId)}&wait=${WAIT_SECONDS}`, { signal: controller.signal })
                for (const message of answer?.messages || []) {
                    for (const listener of listeners) listener(message)
                }
            } catch {
                if (stopped) return
                await new Promise((resolve) => setTimeout(resolve, RETRY_MS))
            }
        }
    }

    // A page that just opened on the other machine is not known here until its
    // server's next sync (every few seconds), and the answer to its first
    // message is usually faster than that. Found 2026-09-14: team-laptop answered a
    // new page's first request in 0.1s with its WebRTC offer, got "no such
    // peer", and the offer was never sent again — the picture stayed dark
    // forever while every later, smaller message arrived. So a 404 waits and
    // tries again; anything else is final.
    const RETRY_404_MS = [800, 1600, 2400, 3200]
    const sendWithRetry = async (to, payload) => {
        for (let attempt = 0; ; attempt += 1) {
            try {
                return await apiFetch(`${base}/signal`, { method: 'POST', body: { from: peerId, to, payload } })
            } catch (error) {
                if (stopped || error?.status !== 404 || attempt >= RETRY_404_MS.length) return null
                await new Promise((resolve) => setTimeout(resolve, RETRY_404_MS[attempt]))
            }
        }
    }

    hello()
    helloTimer = setInterval(hello, HELLO_EVERY_MS)

    return {
        peerId,
        get machine() { return machine },
        get peers() { return peers },
        send: (to, payload) => sendWithRetry(to, payload),
        onMessage: (listener) => { listeners.add(listener); return () => listeners.delete(listener) },
        onPeers: (listener) => { peerListeners.add(listener); listener(peers, machine); return () => peerListeners.delete(listener) },
        /** What this machine has; told to the others on the next hello, which is now. */
        setDevices: (next) => { devices = Array.isArray(next) ? next : []; hello() },
        /** This page now runs `projectId`'s operators; the returned function stops saying so. */
        runProject: (projectId) => {
            if (!projectId) return () => {}
            projects.set(projectId, (projects.get(projectId) || 0) + 1)
            hello()
            let done = false
            return () => {
                if (done) return
                done = true
                const left = (projects.get(projectId) || 1) - 1
                if (left > 0) projects.set(projectId, left)
                else projects.delete(projectId)
                if (!stopped) hello()
            }
        },
        stop() {
            stopped = true
            clearInterval(helloTimer)
            controller?.abort()
            listeners.clear()
            peerListeners.clear()
        }
    }
}

// One link per space per page. The editor's runner, the Desk panel and the
// projector page all ask for it; one peer answers for the page, so the other
// machines see one page, not three.
const shared = new Map()
export const acquireMachineLink = (spaceId) => {
    let entry = shared.get(spaceId)
    if (!entry) {
        entry = { link: createMachineLink({ spaceId, role: 'runner' }), count: 0 }
        shared.set(spaceId, entry)
    }
    entry.count += 1
    let released = false
    return {
        link: entry.link,
        release() {
            if (released) return
            released = true
            entry.count -= 1
            if (entry.count > 0) return
            // A moment's grace: a component that remounts (a route change, a
            // strict-mode double effect) keeps the same peer instead of leaving
            // a ghost page on the other machine for thirty seconds.
            setTimeout(() => {
                if (entry.count > 0 || shared.get(spaceId) !== entry) return
                entry.link.stop()
                shared.delete(spaceId)
            }, 1500)
        }
    }
}

/** Whether this page can open a camera at all: a secure page with the API. */
export const canCapture = (scope = globalThis) => (
    scope?.isSecureContext !== false && typeof scope?.navigator?.mediaDevices?.getUserMedia === 'function'
)

/**
 * The page on `machineId` to ask for pictures.
 *
 * Until 2026-10-02 this was simply that machine's newest runner page — and a
 * machine often has two: team-laptop's projector kiosk showed project `wall` while a
 * viewer wanted project `test`'s Camera In, the kiosk was asked, and it had
 * nothing to send. So, among the machine's runners:
 *   - a page that says it runs `projectId` comes first; a page that says it
 *     runs OTHER projects only is never asked (it cannot have the picture);
 *   - with `needsCapture`, a page that says it cannot open a camera is never
 *     asked;
 *   - a page that says nothing (an older install) stays a candidate, after
 *     the ones that said yes — so two old installs behave as before.
 * Newest first within each rank.
 */
export const runnerOn = (peers, machineId, selfPeerId = null, { projectId = null, needsCapture = false } = {}) => {
    const rank = (peer) => {
        // A page whose browser is on another computer is not on this machine.
        if (peer.away === true) return -1
        if (needsCapture && peer.capture === false) return -1
        const list = Array.isArray(peer.projects) ? peer.projects : null
        if (!projectId || !list) return 1
        return list.includes(projectId) ? 2 : -1
    }
    return (peers || [])
        .filter((peer) => peer.machineId === machineId && peer.role === 'runner' && peer.peerId !== selfPeerId)
        .map((peer) => ({ peer, rank: rank(peer) }))
        .filter(({ rank: r }) => r > 0)
        .sort((a, b) => (b.rank - a.rank) || ((b.peer.seenAt || 0) - (a.peer.seenAt || 0)))[0]?.peer || null
}

/** Every machine a space can see, this one first, each once. */
export const machinesIn = (peers, self, selfDevices = []) => {
    const byId = new Map()
    // An away page (its browser on another computer) is not that machine: no
    // "this machine" card, and away pages add no devices and count as no page.
    if (self?.id && !self.away) byId.set(self.id, { id: self.id, name: self.name || 'this machine', self: true, scripts: self.scripts === true, devices: [...selfDevices], pages: 1 })
    for (const peer of peers || []) {
        if (!peer.machineId || peer.away === true) continue
        const known = byId.get(peer.machineId)
        if (known) {
            // This machine's own card takes what its server read (screens by
            // monitor name, capture cards, MIDI, USB, graphics — things.js) from
            // this page's own echo; other pages of it are not counted as pages.
            if (!known.self) known.pages += 1
            // Two pages on one machine may see different things (a camera
            // unplugged between them); the union is what the machine has.
            for (const device of peer.devices || []) {
                if (!known.devices.some((d) => d.kind === device.kind && (d.id === device.id || (d.label && d.label === device.label)))) known.devices.push(device)
            }
            continue
        }
        byId.set(peer.machineId, { id: peer.machineId, name: peer.machineName || peer.machineId.slice(0, 8), self: false, scripts: peer.scripts === true, devices: [...(peer.devices || [])], pages: 1 })
    }
    // Once the machine itself named its screens, the page's "screen-0" (the
    // one screen a browser may know) is the same screen twice.
    for (const entry of byId.values()) {
        if (entry.devices.some((d) => d.kind === 'screen' && !PAGE_SCREEN.test(d.id))) {
            entry.devices = entry.devices.filter((d) => !(d.kind === 'screen' && PAGE_SCREEN.test(d.id)))
        }
    }
    return [...byId.values()]
}

const PAGE_SCREEN = /^screen-\d+$/
