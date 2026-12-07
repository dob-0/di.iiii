// @vitest-environment node

import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const express = require('express')
const { createMachineHub, viaLink } = require('./hub.js')
const { registerMachineRoutes } = require('./routes.js')
const { getMachine, forgetMachines } = require('../machineIdentity.js')

const SPACE = 'shared-room'
const HERE = { id: 'machine-here', name: 'main-desk' }
const cleanups = []

afterEach(async () => {
    while (cleanups.length) await cleanups.pop()()
})

const boot = async ({ auth = null, forward = async () => ({ status: 200, payload: { ok: true } }), onThisMachine, machineThings } = {}) => {
    const hub = createMachineHub()
    const forwarded = []
    const app = express()
    app.use(express.json())
    const router = express.Router()
    registerMachineRoutes(router, {
        hub,
        machine: () => HERE,
        requireAuth: () => Boolean(auth),
        getAuthState: () => auth || {},
        hasRequiredAuthRole: (role, required) => required === 'editor' ? ['editor', 'admin'].includes(role) : role === 'admin',
        canAccessSpace: (state, spaceId) => !state.spaces || state.spaces.includes(spaceId),
        normalizeSpaceId: (value) => value,
        spaceExists: async (spaceId) => spaceId !== 'missing',
        forward: async (link, body) => { forwarded.push({ link, body }); return forward(link, body) },
        ...(onThisMachine ? { onThisMachine } : {}),
        ...(machineThings ? { machineThings } : {})
    })
    app.use(router)
    const server = await new Promise((resolve) => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s))
    })
    cleanups.push(() => new Promise((resolve) => server.close(resolve)))
    const base = `http://127.0.0.1:${server.address().port}`
    const call = async (method, route, body) => {
        const response = await fetch(`${base}${route}`, {
            method,
            headers: body ? { 'Content-Type': 'application/json' } : {},
            body: body ? JSON.stringify(body) : undefined
        })
        return { status: response.status, body: await response.json() }
    }
    return { hub, call, forwarded }
}

describe('machine routes', () => {
    it('hello adds what the machine itself has (screens, graphics…) to what the page listed', async () => {
        const machineThings = async () => [
            { kind: 'screen', id: 'DP-3', label: 'MT5531 · DP-3', width: 1360, height: 768 },
            { kind: 'gpu', id: '0000:01:00.0', label: 'NVIDIA GeForce RTX 3080 Mobile' }
        ]
        const { call } = await boot({ machineThings })
        const devices = [{ kind: 'screen', id: 'screen-0', label: 'Screen', width: 2560, height: 1440 }, { kind: 'camera', id: 'cam', label: 'Webcam' }]
        const answer = await call('POST', `/api/spaces/${SPACE}/machines/hello`, { peerId: 'tab', devices })
        expect(answer.status).toBe(200)
        expect(answer.body.peers.find((peer) => peer.peerId === 'tab').devices).toEqual([
            { kind: 'camera', id: 'cam', label: 'Webcam' },
            { kind: 'screen', id: 'DP-3', label: 'MT5531 · DP-3', width: 1360, height: 768 },
            { kind: 'gpu', id: '0000:01:00.0', label: 'NVIDIA GeForce RTX 3080 Mobile' }
        ])
    })

    it('a page on another computer adds none of the machine things: they are not where that person is', async () => {
        const machineThings = async () => [{ kind: 'gpu', id: 'g', label: 'NVIDIA' }]
        const { call } = await boot({ machineThings, onThisMachine: () => false })
        const answer = await call('POST', `/api/spaces/${SPACE}/machines/hello`, { peerId: 'visitor', devices: [] })
        expect(answer.body.peers.find((peer) => peer.peerId === 'visitor').devices).toEqual([])
    })

    it('hello answers with this machine and every live peer', async () => {
        const { hub, call } = await boot()
        hub.recordRemotePeers(SPACE, viaLink('http://host'), [{ peerId: 'there', machineId: 'h', machineName: 'team-laptop' }])
        const answer = await call('POST', `/api/spaces/${SPACE}/machines/hello`, { peerId: 'tab', role: 'viewer' })
        expect(answer.status).toBe(200)
        expect(answer.body.machine).toEqual(HERE)
        expect(answer.body.peers.map(peer => [peer.peerId, peer.machineName]).sort()).toEqual([['tab', 'main-desk'], ['there', 'team-laptop']])
        expect((await call('GET', `/api/spaces/${SPACE}/machines`)).body.peers).toHaveLength(2)
    })

    // 2026-10-02: main-desk's browser opened team-laptop's di by address, became "team-laptop"
    // with main-desk's screen on team-laptop's card, and ran team-laptop's camera itself.
    it('a page whose browser is on another computer is away: no devices, and it is told so', async () => {
        const { call } = await boot({ onThisMachine: () => false })
        const devices = [{ kind: 'screen', id: 'screen-0', label: 'Screen', width: 2561, height: 1440 }]
        const answer = await call('POST', `/api/spaces/${SPACE}/machines/hello`, { peerId: 'visitor', role: 'runner', devices })
        expect(answer.body.away).toBe(true)
        expect(answer.body.peers).toMatchObject([{ peerId: 'visitor', away: true, devices: [] }])
    })

    it('a page on this machine is not away and keeps its devices', async () => {
        const { call } = await boot()
        const devices = [{ kind: 'camera', id: 'cam-1', label: 'USB2.0 HD UVC WebCam' }]
        const answer = await call('POST', `/api/spaces/${SPACE}/machines/hello`, { peerId: 'kiosk', role: 'runner', devices })
        expect(answer.body.away).toBe(false)
        expect(answer.body.peers[0]).toMatchObject({ away: false, devices: [{ kind: 'camera', label: 'USB2.0 HD UVC WebCam' }] })
    })

    it('delivers to a local tab, and the tab collects it', async () => {
        const { call } = await boot()
        await call('POST', `/api/spaces/${SPACE}/machines/hello`, { peerId: 'a' })
        await call('POST', `/api/spaces/${SPACE}/machines/hello`, { peerId: 'b' })
        const sent = await call('POST', `/api/spaces/${SPACE}/signal`, { from: 'a', to: 'b', payload: { type: 'offer' } })
        expect(sent).toEqual({ status: 200, body: { ok: true, delivered: 'local' } })
        const got = await call('GET', `/api/spaces/${SPACE}/signal?peer=b&wait=0`)
        expect(got.body.messages).toMatchObject([{ from: 'a', to: 'b', payload: { type: 'offer' } }])
        expect(typeof got.body.messages[0].at).toBe('number')
    })

    it('forwards to the host with the link, and queues for a follower', async () => {
        const { hub, call, forwarded } = await boot()
        const link = { base: 'http://host/serverXR', spaceId: 'room-there', token: 'dii_sync_k' }
        hub.setLink(SPACE, link)
        hub.recordRemotePeers(SPACE, viaLink(link.base), [{ peerId: 'on-host', machineId: 'h', machineName: 'team-laptop' }])
        const synced = await call('POST', `/api/spaces/${SPACE}/machines/sync`, {
            machine: { id: 'f1', name: 'team-laptop-follower' },
            peers: [{ peerId: 'on-follower', machineId: 'lies', machineName: 'lies' }]
        })
        expect(synced.status).toBe(200)
        expect(synced.body.peers.map(peer => peer.peerId)).toEqual(['on-host'])

        const up = await call('POST', `/api/spaces/${SPACE}/signal`, { from: 'x', to: 'on-host', payload: 1 })
        expect(up.body).toEqual({ ok: true, delivered: 'forwarded' })
        expect(forwarded).toEqual([{ link, body: { from: 'x', to: 'on-host', payload: 1, hops: 1 } }])

        const down = await call('POST', `/api/spaces/${SPACE}/signal`, { from: 'x', to: 'on-follower', payload: 2 })
        expect(down.body).toEqual({ ok: true, delivered: 'queued' })
        const mail = await call('GET', `/api/spaces/${SPACE}/signal?server=f1&wait=0`)
        expect(mail.body.messages.map(message => message.payload)).toEqual([2])
        const peers = (await call('GET', `/api/spaces/${SPACE}/machines`)).body.peers
        expect(peers.find(peer => peer.peerId === 'on-follower')).toMatchObject({ machineId: 'f1', machineName: 'team-laptop-follower' })
    })

    it('carries what a follower machine has to the host — its cameras and screens, cleaned', async () => {
        // The stage machine is the follower, and the desk is on the host: if its
        // devices stop here, the desk lists a machine with nothing on it and can
        // never tell whether the wall can show a named input.
        const { call } = await boot()
        await call('POST', `/api/spaces/${SPACE}/machines/sync`, {
            machine: { id: 'f1', name: 'win' },
            peers: [{ peerId: 'wall', role: 'runner', scripts: true, devices: [
                { kind: 'camera', id: 'c1', label: 'OBS Virtual Camera', secret: 'dropped' },
                { kind: 'screen', id: 's1', label: 'Screen', width: 1920, height: 1080 },
                { kind: 'Not a kind', id: 't1', label: 'not a device kind' }
            ] }]
        })
        const wall = (await call('GET', `/api/spaces/${SPACE}/machines`)).body.peers.find(peer => peer.peerId === 'wall')
        expect(wall.machineName).toBe('win')
        expect(wall.scripts).toBe(true)
        expect(wall.devices).toEqual([
            { kind: 'camera', id: 'c1', label: 'OBS Virtual Camera' },
            { kind: 'screen', id: 's1', label: 'Screen', width: 1920, height: 1080 }
        ])
    })

    it('remembers which machine followed and when — but never on a guest\'s word', async () => {
        // The host's sync light says "followed by show-laptop". An anonymous visitor to a
        // public space is an editor and may call /machines/sync, so it must not be
        // able to make machines up.
        const follower = await boot({ auth: { authenticated: true, type: 'sync-key', role: 'editor', subject: 'sync-key:k1', spaces: [SPACE] } })
        await follower.call('POST', `/api/spaces/${SPACE}/machines/sync`, { machine: { id: 'f1', name: 'show-laptop' }, peers: [] })
        expect(follower.hub.followersOf(SPACE).map(one => [one.machineId, one.name])).toEqual([['f1', 'show-laptop']])

        const guest = await boot({ auth: { authenticated: true, type: 'guest', role: 'editor', subject: 'guest:abc', spaces: [SPACE] } })
        await guest.call('POST', `/api/spaces/${SPACE}/machines/sync`, { machine: { id: 'made-up', name: 'liar' }, peers: [] })
        expect(guest.hub.followersOf(SPACE)).toEqual([])
    })

    it('says 404 for nobody, 413 for too much, 502 when the host is gone', async () => {
        const { hub, call } = await boot({ forward: async () => ({ status: 0, payload: null }) })
        await call('POST', `/api/spaces/${SPACE}/machines/hello`, { peerId: 'a' })
        expect((await call('POST', `/api/spaces/${SPACE}/signal`, { from: 'a', to: 'nobody', payload: 1 })).status).toBe(404)
        expect((await call('POST', `/api/spaces/${SPACE}/signal`, { from: 'a', to: 'a', payload: 'x'.repeat(70_000) })).status).toBe(413)
        expect((await call('GET', `/api/spaces/${SPACE}/signal?peer=nobody`)).status).toBe(404)
        hub.setLink(SPACE, { base: 'http://host', spaceId: SPACE, token: null })
        hub.recordRemotePeers(SPACE, viaLink('http://host'), [{ peerId: 'on-host', machineId: 'h', machineName: 'team-laptop' }])
        expect((await call('POST', `/api/spaces/${SPACE}/signal`, { from: 'a', to: 'on-host', payload: 1 })).status).toBe(502)
        expect((await call('POST', `/api/spaces/${SPACE}/signal`, { from: 'a', to: 'on-host', payload: 1, hops: 3 })).status).toBe(508)
        expect((await call('GET', `/api/spaces/missing/machines`)).status).toBe(404)
    })

    it('holds a read open until a message lands', async () => {
        const { call } = await boot()
        await call('POST', `/api/spaces/${SPACE}/machines/hello`, { peerId: 'b' })
        const startedAt = Date.now()
        const held = call('GET', `/api/spaces/${SPACE}/signal?peer=b&wait=10`)
        await new Promise(resolve => setTimeout(resolve, 150))
        await call('POST', `/api/spaces/${SPACE}/signal`, { from: 'a', to: 'b', payload: 'answer' })
        const got = await held
        expect(got.body.messages.map(message => message.payload)).toEqual(['answer'])
        expect(Date.now() - startedAt).toBeLessThan(5000)
    })

    it('is editor-only on the space when auth is on — reads included', async () => {
        const viewer = await boot({ auth: { authenticated: true, role: 'viewer' } })
        expect((await viewer.call('GET', `/api/spaces/${SPACE}/machines`)).status).toBe(403)
        const nobody = await boot({ auth: { authenticated: false } })
        expect((await nobody.call('GET', `/api/spaces/${SPACE}/signal?peer=x`)).status).toBe(401)
        const elsewhere = await boot({ auth: { authenticated: true, role: 'editor', spaces: ['other'] } })
        expect((await elsewhere.call('POST', `/api/spaces/${SPACE}/machines/hello`, { peerId: 'a' })).status).toBe(403)
        const syncKey = await boot({ auth: { authenticated: true, role: 'editor', spaces: [SPACE] } })
        expect((await syncKey.call('POST', `/api/spaces/${SPACE}/machines/hello`, { peerId: 'a' })).status).toBe(200)
    })

    // Audit 2026-09-28 ("the kit"): a signed-out stranger reached a public
    // space's Projection desk and read the serving machine's own chosen name
    // off the Machines panel. A visitor without an account is auto-issued a
    // guest session with editor rights on a public space — that grant is by
    // design (it is how a stranger gets to try the tools at all) — but the
    // name a person picked for their own machine is not part of what a guest
    // needs to see. An owner, or any other real (non-guest) editor, still
    // reads the name unchanged.
    it('a guest never sees what a machine read of its own hardware; the owner does', async () => {
        const devices = [
            { kind: 'camera', id: 'cam', label: 'Webcam' },
            { kind: 'keyboard', id: 'k', label: 'DELL Technologies Keyboard', from: 'machine' },
            { kind: 'usb', id: 'u', label: 'ARTURIA MiniFuse 1', from: 'machine' }
        ]
        const guest = await boot({ auth: { authenticated: true, type: 'guest', role: 'editor', spaces: [SPACE] } })
        guest.hub.recordRemotePeers(SPACE, viaLink('http://host'), [{ peerId: 'peer-tab', machineId: 'peer-1', devices }])
        const listAsGuest = await guest.call('GET', `/api/spaces/${SPACE}/machines`)
        expect(listAsGuest.body.peers[0].devices).toEqual([{ kind: 'camera', id: 'cam', label: 'Webcam' }])

        const owner = await boot({ auth: { authenticated: true, type: 'session', subject: 'account-1', role: 'editor', spaces: [SPACE] } })
        owner.hub.recordRemotePeers(SPACE, viaLink('http://host'), [{ peerId: 'peer-tab', machineId: 'peer-1', devices }])
        expect((await owner.call('GET', `/api/spaces/${SPACE}/machines`)).body.peers[0].devices.map((d) => d.kind)).toEqual(['camera', 'keyboard', 'usb'])
    })

    it('hides the machine name from a guest, and shows it to everyone else', async () => {
        const guest = await boot({ auth: { authenticated: true, type: 'guest', role: 'editor', spaces: [SPACE] } })
        guest.hub.recordRemotePeers(SPACE, viaLink('http://host'), [{ peerId: 'peer-tab', machineId: 'peer-1', machineName: 'peer-box' }])

        const helloAsGuest = await guest.call('POST', `/api/spaces/${SPACE}/machines/hello`, { peerId: 'tab' })
        expect(helloAsGuest.body.machine).toEqual({ ...HERE, name: null })
        expect(helloAsGuest.body.peers.map(peer => [peer.peerId, peer.machineName]).sort()).toEqual([
            ['peer-tab', null],
            ['tab', null]
        ])
        const listAsGuest = await guest.call('GET', `/api/spaces/${SPACE}/machines`)
        expect(listAsGuest.body.machine.name).toBeNull()
        expect(listAsGuest.body.peers.every(peer => peer.machineName === null)).toBe(true)

        // A guest identified only by a 'guest:' subject prefix (a returning
        // guest whose session was re-read from the cookie as type 'session')
        // is redacted the same way — the prefix is the tell, not the type.
        const guestSubject = await boot({ auth: { authenticated: true, type: 'session', subject: 'guest:abc123', role: 'editor', spaces: [SPACE] } })
        expect((await guestSubject.call('GET', `/api/spaces/${SPACE}/machines`)).body.machine.name).toBeNull()

        // A real account, and a local install with auth off, both keep the name.
        const owner = await boot({ auth: { authenticated: true, type: 'session', subject: 'account-1', role: 'editor', spaces: [SPACE] } })
        expect((await owner.call('POST', `/api/spaces/${SPACE}/machines/hello`, { peerId: 'tab' })).body.machine.name).toBe(HERE.name)
        const localInstall = await boot()
        expect((await localInstall.call('POST', `/api/spaces/${SPACE}/machines/hello`, { peerId: 'tab' })).body.machine.name).toBe(HERE.name)
    })
})

describe('machine identity', () => {
    const envName = process.env.DI_MACHINE_NAME
    afterEach(() => {
        if (envName === undefined) delete process.env.DI_MACHINE_NAME
        else process.env.DI_MACHINE_NAME = envName
        forgetMachines()
    })

    it('mints an id once, keeps it in machine.json at 0600, and names itself', async () => {
        const dir = await mkdtemp(path.join(os.tmpdir(), 'dii-machine-'))
        cleanups.push(() => rm(dir, { recursive: true, force: true }))
        delete process.env.DI_MACHINE_NAME
        const first = getMachine(dir)
        expect(first.id).toMatch(/^[0-9a-f-]{36}$/)
        expect(first.name).toBe(os.hostname())
        const stored = JSON.parse(await readFile(path.join(dir, 'machine.json'), 'utf8'))
        expect(stored).toEqual({ format: 'di.machine', version: 1, id: first.id })
        expect((await stat(path.join(dir, 'machine.json'))).mode & 0o777).toBe(0o600)

        forgetMachines()
        await writeFile(path.join(dir, 'machine.json'), JSON.stringify({ ...stored, name: 'team-laptop' }))
        delete process.env.DI_DESK_SCRIPTS
        expect(getMachine(dir)).toEqual({ id: first.id, name: 'team-laptop', scripts: false })
        process.env.DI_MACHINE_NAME = 'stage-left'
        expect(getMachine(dir)).toEqual({ id: first.id, name: 'stage-left', scripts: false })
        // Running desk scripts is the machine owner's word in di.env, and only that.
        process.env.DI_DESK_SCRIPTS = '1'
        expect(getMachine(dir).scripts).toBe(true)
        delete process.env.DI_DESK_SCRIPTS
    })

    it('regenerates from a corrupt file instead of throwing', async () => {
        const dir = await mkdtemp(path.join(os.tmpdir(), 'dii-machine-'))
        cleanups.push(() => rm(dir, { recursive: true, force: true }))
        await writeFile(path.join(dir, 'machine.json'), '{nope')
        const machine = getMachine(dir)
        expect(machine.id).toMatch(/^[0-9a-f-]{36}$/)
        expect(JSON.parse(await readFile(path.join(dir, 'machine.json'), 'utf8')).id).toBe(machine.id)
        expect(getMachine(path.join(dir, 'machine.json', 'not-a-dir')).id).toMatch(/^[0-9a-f-]{36}$/)
    })
})
