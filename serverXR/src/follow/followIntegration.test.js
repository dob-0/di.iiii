// @vitest-environment node

import http from 'node:http'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import net from 'node:net'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { spawnServerUntilReady } from '../testSupport/spawnServer.mjs'

const require = createRequire(import.meta.url)
const { side, startFollowing, startCursorAt } = require('./follower.js')
const { sceneStream } = require('./streams.js')
const { httpRequest, httpDownloadToFile, httpUploadFile } = require('../httpClient.js')
const { CONVERGE_CLIENT } = require('./followConverge.js')

// Two real serverXR processes, real HTTP between them, and the real follower
// running in this process — nothing here is stubbed, because the thing under
// test IS the wire: the op log, the version check, the 409, the held request.
// A unit test of followPlan.js already proves the rule (followPlan.test.js);
// only two servers can prove the rule is wired to anything.
//
// The budget is generous, though no deadline below is a sleep: the loop parks
// its read on the other install for WAIT_SECONDS (20s), and an edit that was
// not woken would sit out a whole park before it travelled. wake() abandons a
// parked read, and since 2026-10-04 a wake that lands mid-tick is latched — the
// last describe block holds every crossing under three seconds.
vi.setConfig({ testTimeout: 45_000, hookTimeout: 60_000 })

const SERVER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const SERVER_ENTRY = path.join(SERVER_ROOT, 'src/index.js')
const API_TOKEN = 'follow-test-token'
const SPACE = 'shared-room'

const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms))


/**
 * One install. `port` and `dataRoot` can be handed back in, which is how the
 * outage case restarts the SAME install rather than a fresh one — a follower
 * that only works against a machine that lost its disk proves nothing.
 */
const startServer = async ({ port = null, dataRoot = null, requireAuth = false } = {}) => {
    const sandboxCwd = await mkdtemp(path.join(os.tmpdir(), 'dii-follow-cwd-'))
    const sandboxDataRoot = dataRoot || await mkdtemp(path.join(os.tmpdir(), 'dii-follow-data-'))
    const childEnv = {
        ...process.env,
        NODE_ENV: 'test',
        APP_BASE_PATH: '/serverXR',
        DATA_ROOT: sandboxDataRoot,
        API_TOKEN,
        CORS_ORIGINS: '*',
        AUTH_SESSION_SECRET: 'test-session-secret',
        REQUIRE_AUTH: requireAuth ? 'true' : '',
        ...(requireAuth ? { AUTH_SESSION_COOKIE_SECURE: 'false', AUTH_HUB_URL: 'off' } : {})
    }
    delete childEnv.SPACES_DIR
    delete childEnv.UPLOADS_DIR

    // The child says it is listening on a port nobody else held at that moment; a lost race is retried on a new port (testSupport/spawnServer.mjs).
    const { child, port: listenPort, logs: readLogs } = await spawnServerUntilReady({ entry: SERVER_ENTRY, cwd: sandboxCwd, env: childEnv, port })

    const baseUrl = `http://127.0.0.1:${listenPort}/serverXR`
    const stop = async ({ keepData = false } = {}) => {
        if (child.exitCode === null) {
            child.kill('SIGTERM')
            const exited = await Promise.race([
                new Promise(resolve => child.once('exit', resolve)),
                wait(3000).then(() => false)
            ])
            if (exited === false && child.exitCode === null) {
                child.kill('SIGKILL')
                await new Promise(resolve => child.once('exit', resolve))
            }
        }
        await rm(sandboxCwd, { recursive: true, force: true })
        if (!keepData) await rm(sandboxDataRoot, { recursive: true, force: true })
    }

    return { baseUrl, port: listenPort, dataRoot: sandboxDataRoot, logs: readLogs, stop }
}

const authHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${API_TOKEN}`
}

const createSpace = async (server, spaceId) => {
    const response = await fetch(`${server.baseUrl}/api/spaces`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ slug: spaceId, label: spaceId, permanent: true })
    })
    expect(response.status).toBe(201)
}

const readOps = async (server, spaceId = SPACE) => {
    const response = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/ops`, { headers: authHeaders })
    expect(response.status).toBe(200)
    return response.json()
}

const readScene = async (server, spaceId = SPACE) => {
    const response = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/scene`, { headers: authHeaders })
    expect(response.status).toBe(200)
    return response.json()
}

const addObject = (id, opId) => ({
    opId,
    type: 'addObject',
    payload: { object: { id, type: 'box', name: id } }
})

/** Write an op the way a browser does: state the version you were looking at. */
const writeOp = async (server, op, { baseVersion, spaceId = SPACE } = {}) => {
    const version = baseVersion ?? (await readOps(server, spaceId)).latestVersion
    const response = await fetch(`${server.baseUrl}/api/spaces/${spaceId}/ops`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ baseVersion: version, ops: [op] })
    })
    return { status: response.status, payload: await response.json() }
}

const objectIds = (scene) => (scene?.scene?.objects || []).map(object => object.id)
const opIds = (log) => (log.ops || []).map(op => op.opId)

/**
 * Poll until a condition holds. Never a fixed sleep: replication latency here
 * is the machine's and the follower's backoff together, so a sleep long enough
 * to be safe would be long enough to hide a regression.
 */
const settle = async (label, probe, { timeout = 30_000, every = 120 } = {}) => {
    const deadline = Date.now() + timeout
    let last = null
    while (Date.now() < deadline) {
        last = await probe()
        if (last) return last
        await wait(every)
    }
    throw new Error(`${label} — never became true within ${timeout}ms (last saw: ${JSON.stringify(last)})`)
}

const hasOp = (server, opId, spaceId = SPACE) => async () => {
    const log = await readOps(server, spaceId)
    return opIds(log).includes(opId) ? log : false
}

describe('a space that lives on two di.iiii at once', () => {
    let hosting = null   // A — the install that hosts the space
    let following = null // B — the install that follows it
    let follower = null
    let downloadGate = Promise.resolve()
    let downloadsStarted = 0

    beforeAll(async () => {
        hosting = await startServer()
        following = await startServer()
        // The space has to exist on BOTH sides before ops can land: a write to
        // a space this install has never heard of is a 500, not a 404 (the op
        // history row has a foreign key to the space). `di follow` creates it
        // for exactly this reason — the fixture does what the command does.
        await createSpace(hosting, SPACE)
        await createSpace(following, SPACE)

        follower = startFollowing({
            local: side({ base: following.baseUrl, spaceId: SPACE, token: API_TOKEN }),
            remote: side({ base: hosting.baseUrl, spaceId: SPACE, token: API_TOKEN }),
            log: { warn: () => {}, info: () => {} },
            // The real transport, with one door in it: a test can hold a
            // download shut to stand in for a two-gigabyte video on venue wifi,
            // which no fixture file can do reliably on loopback.
            files: {
                backoffMs: [300, 300, 300],
                io: {
                    request: httpRequest,
                    upload: httpUploadFile,
                    download: async (...args) => {
                        downloadsStarted += 1
                        await downloadGate
                        return httpDownloadToFile(...args)
                    }
                }
            }
        })
    })

    afterAll(async () => {
        follower?.stop()
        await Promise.all([hosting?.stop(), following?.stop()])
    })

    it('carries an edit made on the host into the follower, log and scene', async () => {
        const written = await writeOp(hosting, addObject('lamp', 'op-host-lamp'))
        expect(written.status).toBe(200)

        const log = await settle('the host edit reaching the follower', hasOp(following, 'op-host-lamp'))

        // The op log is the transport, but the point is the WORK: an install
        // that stored the op and never applied it would pass a log-only check
        // and still show an empty room.
        expect(objectIds(await readScene(following))).toContain('lamp')
        // Its version is the follower's own counter, minted by the follower's
        // own write route — never the number it had on the host.
        expect(log.ops.find(op => op.opId === 'op-host-lamp').version).toBeGreaterThan(0)
        expect(log.latestVersion).toBeGreaterThan(0)
    })

    // The direction worth watching: the loop has parked its read on the host,
    // and this edit leaves only because wake() abandons that read.
    it('carries an edit made on the follower back to the host', async () => {
        const written = await writeOp(following, addObject('chair', 'op-follower-chair'))
        expect(written.status).toBe(200)
        follower.wake() // what nudgeFollow() does inside a real install

        await settle('the follower edit reaching the host', hasOp(hosting, 'op-follower-chair'))
        expect(objectIds(await readScene(hosting))).toContain('chair')
    })

    // A short name chosen on one machine reaches the other with no human in between
    // (2026-10-08: the MOXIR links). Both directions, over the real wire.
    it('carries a project short name set on either side to the other', async () => {
        const listing = async (server) => (await (await fetch(`${server.baseUrl}/api/spaces/${SPACE}/projects`, { headers: authHeaders })).json()).projects || []
        const slugOn = (server, id) => async () => (await listing(server)).find(row => row.id === id)?.slug || false
        const make = (server, id) => fetch(`${server.baseUrl}/api/spaces/${SPACE}/projects`, { method: 'POST', headers: authHeaders, body: JSON.stringify({ slug: id, title: id }) })
        const patch = (server, id, slug) => fetch(`${server.baseUrl}/api/projects/${id}`, { method: 'PATCH', headers: authHeaders, body: JSON.stringify({ slug }) })

        expect((await make(hosting, 'slug-proj-up')).status).toBeLessThan(300)
        expect((await make(hosting, 'slug-proj-down')).status).toBeLessThan(300)
        const arrived = (id) => async () => (await listing(following)).some(row => row.id === id)
        await settle('the projects reaching the follower', arrived('slug-proj-up'))
        await settle('the projects reaching the follower', arrived('slug-proj-down'))

        // follower -> host
        expect((await patch(following, 'slug-proj-up', 'brief-up')).status).toBe(200)
        follower.wake()
        expect(await settle('the follower short name reaching the host', slugOn(hosting, 'slug-proj-up'))).toBe('brief-up')

        // host -> follower
        expect((await patch(hosting, 'slug-proj-down', 'brief-down')).status).toBe(200)
        follower.wake()
        expect(await settle('the host short name reaching the follower', slugOn(following, 'slug-proj-down'))).toBe('brief-down')
    }, 150_000)

    it('converges when both sides edit at the same version at the same moment', async () => {
        // Both write against the version they are looking at, which is the
        // same op history on both sides — the case a single-leader design
        // would have to refuse and this one has to absorb.
        const [hostBase, followerBase] = await Promise.all([
            readOps(hosting).then(log => log.latestVersion),
            readOps(following).then(log => log.latestVersion)
        ])
        const [onHost, onFollower] = await Promise.all([
            writeOp(hosting, addObject('rug', 'op-host-rug'), { baseVersion: hostBase }),
            writeOp(following, addObject('door', 'op-follower-door'), { baseVersion: followerBase })
        ])
        expect(onHost.status).toBe(200)
        expect(onFollower.status).toBe(200)
        follower.wake()

        await settle('both edits reaching the host', async () => {
            const ids = opIds(await readOps(hosting))
            return ids.includes('op-host-rug') && ids.includes('op-follower-door')
        })
        await settle('both edits reaching the follower', async () => {
            const ids = opIds(await readOps(following))
            return ids.includes('op-host-rug') && ids.includes('op-follower-door')
        })

        // Convergence is about the room, not the log: neither object may have
        // been dropped by the side that was writing its own at the time.
        const [hostScene, followerScene] = await Promise.all([readScene(hosting), readScene(following)])
        expect(objectIds(hostScene).sort()).toEqual(['chair', 'door', 'lamp', 'rug'])
        expect(objectIds(followerScene).sort()).toEqual(['chair', 'door', 'lamp', 'rug'])
    })

    it('never applies the same op twice, on either side', async () => {
        // Every op above has now crossed the wire at least once and been read
        // back by the side that made it. Without the receiving route's opId
        // dedupe — or without the follower's own seen set — an op would land
        // again each pass and the log would grow on its own, forever.
        //
        // Counted as EDITS: the rug and the door landed in a different order on
        // each side, so the follower may by now have taken the host's copy of
        // the scene (followConverge.js) — its own write, made once, never
        // carried. Whether it is there yet is only a matter of how fast the
        // follow went quiet.
        const edits = (log) => opIds(log).filter(id => !String(id).startsWith(CONVERGE_CLIENT))
        for (const [name, server] of [['host', hosting], ['follower', following]]) {
            const ids = edits(await readOps(server))
            const counts = ids.reduce((acc, id) => ({ ...acc, [id]: (acc[id] || 0) + 1 }), {})
            const repeated = Object.entries(counts).filter(([, count]) => count > 1)
            expect(`${name}: ${JSON.stringify(repeated)}`).toBe(`${name}: []`)
            expect(ids.length).toBe(4)
        }

        // And the same four edits, not four different ones each.
        const [hostIds, followerIds] = await Promise.all([
            readOps(hosting).then(log => edits(log).sort()),
            readOps(following).then(log => edits(log).sort())
        ])
        expect(followerIds).toEqual(hostIds)
    })

    // ── Files ───────────────────────────────────────────────────────────────
    // An upsertAsset op names a file; until the chase (follow/assets.js) the
    // bytes stayed where they were uploaded and the other machine showed a
    // dead frame. These go through the real upload route on one install and
    // read the real asset route on the other.

    const PROJECT = 'stage-show'
    // Not text: a transport that passed through a string would survive text.
    const fileBytes = (seed, length = 300_000) => Buffer.from(Array.from({ length }, (_, i) => (i * seed + 11) % 256))

    /** What the editor does: upload the file, then name it in the project. */
    const placeFile = async (server, bytes, name) => {
        const form = new FormData()
        form.append('asset', new Blob([bytes], { type: 'video/mp4' }), name)
        const uploaded = await fetch(`${server.baseUrl}/api/projects/${PROJECT}/assets`, {
            method: 'POST', headers: { Authorization: authHeaders.Authorization }, body: form
        })
        expect(uploaded.status).toBe(200)
        const { asset } = await uploaded.json()
        expect(asset.id).toBe(createHash('sha256').update(bytes).digest('hex'))

        const log = await (await fetch(`${server.baseUrl}/api/projects/${PROJECT}/ops`, { headers: authHeaders })).json()
        const named = await fetch(`${server.baseUrl}/api/projects/${PROJECT}/ops`, {
            method: 'POST',
            headers: authHeaders,
            body: JSON.stringify({ baseVersion: log.latestVersion, ops: [{ opId: `op-file-${asset.id.slice(0, 8)}`, type: 'upsertAsset', payload: { asset } }] })
        })
        expect(named.status).toBe(200)
        return asset
    }

    const servedBytes = (server, id) => async () => {
        const response = await fetch(`${server.baseUrl}/api/projects/${PROJECT}/assets/${id}`, { headers: authHeaders })
        if (response.status !== 200) return false
        return Buffer.from(await response.arrayBuffer())
    }

    it('carries a file placed on the host to the follower, byte for byte', async () => {
        const made = await fetch(`${hosting.baseUrl}/api/spaces/${SPACE}/projects`, {
            method: 'POST', headers: authHeaders, body: JSON.stringify({ slug: PROJECT, title: PROJECT })
        })
        expect(made.status).toBe(201)

        const bytes = fileBytes(31)
        const asset = await placeFile(hosting, bytes, 'opening.mp4')

        const arrived = await settle('the host file being served by the follower', servedBytes(following, asset.id))
        expect(arrived.equals(bytes)).toBe(true)
        // named in the follower's document too — the op and the bytes both crossed
        const document = await (await fetch(`${following.baseUrl}/api/projects/${PROJECT}/document`, { headers: authHeaders })).json()
        expect(document.document.assets.map(a => a.id)).toContain(asset.id)
        await settle('the follower saying so', () => follower.state.files.carried >= 1 && follower.state.files.pending === 0)
        expect(follower.state.files).toMatchObject({ failed: 0, notCarried: 0 })
    })

    it('carries a file placed on the follower back to the host, byte for byte', async () => {
        const bytes = fileBytes(57)
        const asset = await placeFile(following, bytes, 'from-the-stage.mp4')
        follower.wake()

        const arrived = await settle('the follower file being served by the host', servedBytes(hosting, asset.id))
        expect(arrived.equals(bytes)).toBe(true)
    })

    it('keeps carrying edits while a file is still on its way', async () => {
        let open = null
        downloadGate = new Promise(resolve => { open = resolve })
        const before = downloadsStarted
        try {
            const bytes = fileBytes(83)
            const asset = await placeFile(hosting, bytes, 'the-long-one.mp4')
            await settle('the transfer having started', () => downloadsStarted > before)

            // The file is stuck. An edit made now must not wait for it.
            const written = await writeOp(hosting, addObject('spotlight', 'op-host-spotlight'))
            expect(written.status).toBe(200)
            await settle('an edit crossing while the file is stuck', hasOp(following, 'op-host-spotlight'))
            expect(follower.state.files.pending).toBe(1)
            expect(follower.state.files.bytesPending).toBe(bytes.length)
            expect(await servedBytes(following, asset.id)()).toBe(false)

            open()
            const arrived = await settle('the file arriving once it can', servedBytes(following, asset.id))
            expect(arrived.equals(bytes)).toBe(true)
        } finally {
            open?.()
            downloadGate = Promise.resolve()
        }
    })

    it('survives the other install going down, and delivers what was made meanwhile', async () => {
        const port = hosting.port
        const dataRoot = hosting.dataRoot
        await hosting.stop({ keepData: true })
        hosting = null

        // A follower that cannot reach the other side must say so plainly and
        // keep running — not throw, not stop, and not claim to be following.
        await settle('the follower noticing the outage', () => {
            const state = follower.state
            return state.status === 'waiting' && Boolean(state.lastError)
        }, { timeout: 30_000 })

        const written = await writeOp(following, addObject('window', 'op-follower-window'))
        expect(written.status).toBe(200)

        // Same port, same disk: the host comes BACK, it is not replaced.
        hosting = await startServer({ port, dataRoot })
        expect(opIds(await readOps(hosting))).not.toContain('op-follower-window')
        follower.wake()

        await settle('the offline edit reaching the host once it is back', hasOp(hosting, 'op-follower-window'))
        expect(objectIds(await readScene(hosting))).toContain('window')
        expect(follower.state.status).toBe('following')
        expect(follower.state.lastError).toBeNull()
    })
})

// The held request is what makes a followed room feel like one room, and it is
// used by a follower on a machine this suite cannot start — so it is checked
// here directly, over HTTP, on a space nobody is following.
describe('GET ops with ?wait=', () => {
    const PROBE = 'wait-probe'
    let server = null

    beforeAll(async () => {
        server = await startServer()
        await createSpace(server, PROBE)
    })

    afterAll(async () => {
        await server?.stop()
    })

    it('comes back the moment a write lands, not when the wait runs out', async () => {
        const { latestVersion } = await readOps(server, PROBE)
        const startedAt = Date.now()
        const held = fetch(`${server.baseUrl}/api/spaces/${PROBE}/ops?since=${latestVersion}&wait=10`, { headers: authHeaders })

        await wait(300)
        const written = await writeOp(server, addObject('bell', 'op-probe-bell'), { spaceId: PROBE })
        expect(written.status).toBe(200)

        const response = await held
        const elapsed = Date.now() - startedAt
        expect(response.status).toBe(200)
        const payload = await response.json()
        // Woken, not timed out — and carrying the op it was woken for, which
        // only happens if the route re-reads the log after the wake.
        expect(elapsed).toBeLessThan(5000)
        expect(opIds(payload)).toEqual(['op-probe-bell'])
        expect(payload.latestVersion).toBeGreaterThan(latestVersion)
    })

    it('waits out the timeout and answers empty when nothing happens', async () => {
        const { latestVersion } = await readOps(server, PROBE)
        const startedAt = Date.now()
        const response = await fetch(`${server.baseUrl}/api/spaces/${PROBE}/ops?since=${latestVersion}&wait=1`, { headers: authHeaders })
        const elapsed = Date.now() - startedAt

        expect(response.status).toBe(200)
        expect((await response.json()).ops).toEqual([])
        // It really held: a route that ignored `wait` would answer in a few
        // milliseconds, and a quiet room would be polled to death.
        expect(elapsed).toBeGreaterThanOrEqual(900)
    })

    it('answers a caller that is already behind at once, wait or no wait', async () => {
        // The wait is only ever entered when there is nothing to send. A
        // follower catching up after an outage must not be parked for 10s
        // holding the very ops it asked for.
        const startedAt = Date.now()
        const response = await fetch(`${server.baseUrl}/api/spaces/${PROBE}/ops?since=0&wait=10`, { headers: authHeaders })
        const elapsed = Date.now() - startedAt

        expect(response.status).toBe(200)
        expect(opIds(await response.json())).toContain('op-probe-bell')
        expect(elapsed).toBeLessThan(1000)
    })
})

// The gaps closed on 2026-10-01 (docs/architecture/SPEC_follow.md "What a follow
// guarantees"): two installs that edit the same thing at the same moment end up
// showing the same thing, and a follow that is restarted picks up where it was.
describe('a followed space stays one space', () => {
    let hosting = null
    let following = null
    const quiet = { warn: () => {}, info: () => {} }
    const follow = (extra = {}) => startFollowing({
        local: side({ base: following.baseUrl, spaceId: SPACE, token: API_TOKEN }),
        remote: side({ base: hosting.baseUrl, spaceId: SPACE, token: API_TOKEN }),
        log: quiet,
        ...extra
    })
    const objectNamed = (scene, id) => (scene?.scene?.objects || []).find(object => object.id === id)?.name
    const update = (id, name, opId) => ({ opId, type: 'updateObject', payload: { objectId: id, patch: { name } } })
    // A refused write says why, with both servers' logs: a CI-only 409 here
    // once read "expected 409 to be 200" and nothing else (2026-10-13).
    const landed = (written, label) => expect(written.status, `${label}: ${JSON.stringify(written.payload)}
--- hosting log ---
${hosting.logs()}
--- following log ---
${following.logs()}`).toBe(200)

    beforeAll(async () => {
        hosting = await startServer()
        following = await startServer()
        await createSpace(hosting, SPACE)
        await createSpace(following, SPACE)
    })

    afterAll(async () => {
        await Promise.all([hosting?.stop(), following?.stop()])
    })

    it("agrees on the host's value when both sides change the same field at the same moment", async () => {
        let follower = follow()
        expect((await writeOp(hosting, addObject('box', 'op-box'))).status).toBe(200)
        await settle('the box reaching the follower', hasOp(following, 'op-box'))
        follower.stop()

        // Same object, same field, different value, made on each side while
        // they could not see each other. Each side then receives the other's
        // edit AFTER its own, so "last applied" is the other person's edit on
        // each machine — the two rooms would show different names for good.
        landed(await writeOp(hosting, update('box', 'named on the host', 'op-name-host')), 'the host edit')
        landed(await writeOp(following, update('box', 'named on the follower', 'op-name-follower')), 'the follower edit')

        // No saved cursors here, so this restart would start from now — and a
        // start from now by design carries nothing from the time apart. This
        // test is about the ops crossing and then the host's value winning, so
        // it asks for the old start (`start: 'replay'`, `di follow --replay`).
        follower = follow({ start: 'replay' })
        try {
            await settle('both name edits on both sides', async () => {
                const [h, f] = await Promise.all([readOps(hosting), readOps(following)])
                return ['op-name-host', 'op-name-follower'].every(id => opIds(h).includes(id) && opIds(f).includes(id))
            })
            const agreed = await settle('the two rooms showing the same name', async () => {
                const [h, f] = await Promise.all([readScene(hosting), readScene(following)])
                const names = [objectNamed(h, 'box'), objectNamed(f, 'box')]
                return names[0] && names[0] === names[1] ? names : false
            })
            // The host's order is the order (followConverge.js): whatever the
            // host shows is what both show.
            expect(agreed[1]).toBe(objectNamed(await readScene(hosting), 'box'))
            // The rooms agree the moment the host's value is written here; the
            // follow counts it when its whole round has ended, a moment later.
            await settle('the follow counting the clash it settled', async () => follower.state.converged > 0)
        } finally {
            follower.stop()
        }
    })

    // The race behind the CI-only 409 above (dev deploy run 38414913477): stop()
    // used to leave the read parked on the host open, the host's next edit ended
    // that park, and the STOPPED follow carried the edit into this install —
    // moving its version between the test's read of it and its write. A proxy
    // in front of the host counts the parked reads, so the test knows the park
    // is out before it stops the follow instead of hoping it is.
    it('a stopped follow carries nothing, even the edit that ends its parked read', async () => {
        let parked = 0
        const proxy = http.createServer((req, res) => {
            const isPark = /[?&]wait=/.test(req.url)
            if (isPark) parked += 1
            let open = isPark
            const done = () => { if (open) { open = false; parked -= 1 } }
            // `res` closes when the answer is sent OR the follow hangs up on it.
            res.on('close', () => { done(); upstream.destroy() })
            const upstream = http.request({ host: '127.0.0.1', port: hosting.port, path: req.url, method: req.method, headers: req.headers }, (answer) => {
                res.writeHead(answer.statusCode, answer.headers)
                answer.pipe(res)
            })
            upstream.on('error', () => { done(); res.destroy() })
            req.pipe(upstream)
        })
        await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve))
        const viaProxy = `http://127.0.0.1:${proxy.address().port}/serverXR`
        const follower = follow({ remote: side({ base: viaProxy, spaceId: SPACE, token: API_TOKEN }) })
        try {
            landed(await writeOp(hosting, addObject('stool', 'op-stool')), 'the stool')
            await settle('the stool reaching the follower', hasOp(following, 'op-stool'))
            await settle('the follow parked on the host', async () => parked > 0)

            follower.stop()
            landed(await writeOp(hosting, addObject('crate', 'op-after-stop')), 'the edit after stop')
            await settle('the parked read ending', async () => parked === 0)
            // Give a carry that should not happen every chance to land.
            const deadline = Date.now() + 2000
            while (Date.now() < deadline) {
                expect(opIds(await readOps(following))).not.toContain('op-after-stop')
                await wait(100)
            }
        } finally {
            follower.stop()
            proxy.closeAllConnections()
            await new Promise(resolve => proxy.close(resolve))
        }
    })

    it('resumes from where it was after a restart, and never applies an old edit twice', async () => {
        let saved = null
        let follower = follow({ onSave: (state) => { saved = state } })
        expect((await writeOp(hosting, addObject('lamp', 'op-lamp-once'))).status).toBe(200)
        await settle('the lamp reaching the follower', hasOp(following, 'op-lamp-once'))
        await settle('the follower saving where it got to', async () => saved && saved.seen.includes('op-lamp-once'))
        follower.stop()

        // Push the lamp's op out of the FOLLOWER's retained window (500 ops):
        // its dedupe can no longer recognise it. A follower that forgot where
        // it was would read the host's window again, find the lamp's op there,
        // and the follower's server would apply it a second time.
        expect((await writeOp(following, addObject('pad', 'op-pad'))).status).toBe(200)
        for (let batch = 0; batch < 3; batch += 1) {
            const ops = Array.from({ length: 170 }, (_, i) => update('pad', `pad ${batch}-${i}`, `op-pad-${batch}-${i}`))
            const base = (await readOps(following)).latestVersion
            const response = await fetch(`${following.baseUrl}/api/spaces/${SPACE}/ops`, { method: 'POST', headers: authHeaders, body: JSON.stringify({ baseVersion: base, ops }) })
            expect(response.status).toBe(200)
        }
        expect(opIds(await readOps(following))).not.toContain('op-lamp-once')

        follower = follow({ saved, onSave: (state) => { saved = state } })
        try {
            expect(follower.state.resumed).toBe(true)
            await settle('the pad edits reaching the host', hasOp(hosting, 'op-pad-2-169'), { timeout: 40_000 })
            expect(opIds(await readOps(following))).not.toContain('op-lamp-once')
        } finally {
            follower.stop()
        }
    })
})

// Measured on real machines on 2026-10-04 (main-desk following dev.diiii.xyz): after
// a quiet spell an edit crossed in half a second, but an edit made RIGHT AFTER
// one had been carried waited out the whole twenty-second park, in either
// direction. A tick reads every project, then parks on the scene's log; an edit
// that lands between the two was lost — the local wake found nothing to wake,
// and the host's release came before anyone was parked. On loopback that gap
// is microseconds and nothing shows, so the follow here reaches the host
// through a proxy that holds every byte for DELAY_MS each way, the way the
// internet does. It runs as it runs in an install — inside the following
// server, from its follows.json, woken by that server's own write routes — and
// each edit is made the moment the last has landed, which is what a person
// working on both screens does.
const DELAY_MS = 80

/** A TCP proxy to `port` that delays every chunk, both ways, by `ms`. */
const startDelayProxy = async (port, ms) => {
    const sockets = new Set()
    const later = (fn) => setTimeout(fn, ms)
    let chunks = 0
    const server = net.createServer((client) => {
        const upstream = net.connect(port, '127.0.0.1')
        sockets.add(client)
        sockets.add(upstream)
        // Same delay for every chunk, so timers keep the bytes in order.
        client.on('data', chunk => { chunks += 1; later(() => upstream.write(chunk)) })
        upstream.on('data', chunk => { chunks += 1; later(() => client.write(chunk)) })
        client.on('end', () => later(() => upstream.end()))
        upstream.on('end', () => later(() => client.end()))
        const drop = () => later(() => { client.destroy(); upstream.destroy() })
        client.on('close', drop)
        upstream.on('close', drop)
        client.on('error', () => {})
        upstream.on('error', () => {})
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    return {
        port: server.address().port,
        get chunks() { return chunks },
        stop: () => new Promise(resolve => {
            for (const socket of sockets) socket.destroy()
            server.close(() => resolve())
        })
    }
}

describe('a followed space answers at once, edit after edit', () => {
    let hosting = null
    let following = null
    let proxy = null
    const FOLLOWED = 'answer-space'
    const PIECE = 'answer-piece'

    const projectOps = async (server) => (await fetch(`${server.baseUrl}/api/projects/${PIECE}/ops`, { headers: authHeaders })).json()
    const writeProjectOp = async (server, opId) => {
        const { latestVersion } = await projectOps(server)
        const response = await fetch(`${server.baseUrl}/api/projects/${PIECE}/ops`, {
            method: 'POST',
            headers: authHeaders,
            body: JSON.stringify({ baseVersion: latestVersion, ops: [{ opId, type: 'createEntity', payload: { entity: { id: opId, name: opId } } }] })
        })
        expect(response.status).toBe(200)
    }
    const projectHasOp = (server, opId) => async () => {
        const response = await fetch(`${server.baseUrl}/api/projects/${PIECE}/ops`, { headers: authHeaders })
        if (response.status !== 200) return false
        return opIds(await response.json()).includes(opId)
    }
    /** How long an edit made on `from` takes to be in `to`'s log. */
    const crossing = async (from, to, opId) => {
        const startedAt = Date.now()
        await writeProjectOp(from, opId)
        await settle(`${opId} crossing`, projectHasOp(to, opId), { timeout: 30_000, every: 25 })
        return Date.now() - startedAt
    }

    beforeAll(async () => {
        hosting = await startServer()
        proxy = await startDelayProxy(hosting.port, DELAY_MS)
        await createSpace(hosting, FOLLOWED)
        const made = await fetch(`${hosting.baseUrl}/api/spaces/${FOLLOWED}/projects`, {
            method: 'POST', headers: authHeaders, body: JSON.stringify({ slug: PIECE, title: PIECE })
        })
        expect(made.status).toBe(201)
        // A second project, read after the first in every tick (streams are
        // in id order) — a busy production space holds several, and each one read
        // after the edited project is one more round trip of gap.
        const another = await fetch(`${hosting.baseUrl}/api/spaces/${FOLLOWED}/projects`, {
            method: 'POST', headers: authHeaders, body: JSON.stringify({ slug: `${PIECE}-later`, title: `${PIECE}-later` })
        })
        expect(another.status).toBe(201)

        // What `di follow` writes: the follow is in the install's own data dir
        // before it starts, so the server runs it, not this test.
        const dataRoot = await mkdtemp(path.join(os.tmpdir(), 'dii-follow-data-'))
        await writeFile(path.join(dataRoot, 'follows.json'), JSON.stringify({
            format: 'di.follows',
            version: 1,
            follows: { [FOLLOWED]: { remote: `http://127.0.0.1:${proxy.port}/serverXR`, token: API_TOKEN, label: null, followedAt: new Date().toISOString() } }
        }))
        following = await startServer({ dataRoot })
        await settle('the project reaching the follower', async () => (await fetch(`${following.baseUrl}/api/projects/${PIECE}/ops`, { headers: authHeaders })).status === 200)
        // One edit across, so every crossing below starts from a follow that
        // has carried something and settled.
        await crossing(hosting, following, 'op-answer-warm')
    })

    afterAll(async () => {
        await Promise.all([hosting?.stop(), following?.stop(), proxy?.stop()])
    })

    it('carries each edit in well under one park, in both directions, one after another', async () => {
        const times = []
        for (let round = 0; round < 3; round += 1) {
            times.push(['follower→host', await crossing(following, hosting, `op-answer-out-${round}`)])
            times.push(['host→follower', await crossing(hosting, following, `op-answer-in-${round}`)])
        }
        // A park is 20s. An edit that waited one out was not woken; a few
        // round trips through the proxy is the follow doing its job.
        const slow = times.filter(([, ms]) => ms >= 3000)
        expect(`${JSON.stringify(slow)} of ${JSON.stringify(times)}`).toBe(`[] of ${JSON.stringify(times)}`)
    }, 200_000)

    // The latch must not cost the quiet: a follow that goes round "at once"
    // too often never parks, and hammers the other machine all night.
    it('parks again once the space is quiet, rather than going round and round', async () => {
        await wait(2000) // let the last crossing's extra rounds finish
        const before = proxy.chunks
        await wait(3000)
        // One held read is a handful of chunks at most; a loop that stopped
        // parking would be hundreds in three seconds through this proxy.
        expect(proxy.chunks - before).toBeLessThan(12)
    }, 20_000)
})

// A work whose log holds a whole-work op — a restore, or a pull made with
// `di sync` — and holds it on BOTH sides, with the same result. Seen on main-desk
// following dev.diiii.xyz (2026-10-04): every project of the space `wcc` had
// one, the copies were equal, and the follow said "one side replaced a whole
// scene" for good. Its cursor stood before the op, because an older log can hold
// a whole-work op with no opId at all and the cursor only passed ops it could
// name. Both shapes of log are held here: ids minted, and ids absent.
describe.each([
    ['whole-work ops with ids', false],
    ['whole-work ops from an older log, with no opId', true]
])('a followed space whose copies already agree past a whole-work op (%s)', (_label, stripIds) => {
    let hosting = null
    let following = null
    const FOLLOWED = 'replaced-space'
    const PIECE = 'replaced-piece'
    const document = { entities: [{ id: 'chair', name: 'chair' }], nodes: [], assets: [] }

    const projectOps = async (server) => (await fetch(`${server.baseUrl}/api/projects/${PIECE}/ops`, { headers: authHeaders })).json()
    const writeProjectOps = async (server, ops) => {
        const { latestVersion } = await projectOps(server)
        const response = await fetch(`${server.baseUrl}/api/projects/${PIECE}/ops`, {
            method: 'POST', headers: authHeaders, body: JSON.stringify({ baseVersion: latestVersion, ops })
        })
        expect(response.status).toBe(200)
    }
    const hasProjectOp = (server, opId) => async () => opIds(await projectOps(server)).includes(opId)
    const createEntity = (opId) => ({ opId, type: 'createEntity', payload: { entity: { id: opId, name: opId } } })
    const followState = async () => {
        const response = await fetch(`${following.baseUrl}/api/follows`, { headers: authHeaders })
        return (await response.json()).follows?.find(follow => follow.spaceId === FOLLOWED) || null
    }
    // What an older di.iiii left in a log: a replaceDocument with no opId.
    // Written into the install's own database while it is stopped.
    const stripReplaceIds = (dataRoot) => {
        const db = new DatabaseSync(path.join(dataRoot, 'di.db'))
        try {
            for (const row of db.prepare('SELECT seq, data FROM project_ops').all()) {
                const op = JSON.parse(row.data)
                if (op.type !== 'replaceDocument') continue
                delete op.opId
                db.prepare('UPDATE project_ops SET data = ? WHERE seq = ?').run(JSON.stringify(op), row.seq)
            }
        } finally {
            db.close()
        }
    }

    beforeAll(async () => {
        hosting = await startServer()
        following = await startServer()
        for (const [tag, server] of [['host', hosting], ['follower', following]]) {
            await createSpace(server, FOLLOWED)
            const made = await fetch(`${server.baseUrl}/api/spaces/${FOLLOWED}/projects`, {
                method: 'POST', headers: authHeaders, body: JSON.stringify({ slug: PIECE, title: PIECE })
            })
            expect(made.status).toBe(201)
            // Each side replaced the work with the same document, more than
            // once, between edits of its own, before any follow exists.
            for (let round = 0; round < 3; round += 1) {
                await writeProjectOps(server, [createEntity(`op-${tag}-before-${round}`)])
                await writeProjectOps(server, [{ opId: `op-${tag}-gone-${round}`, type: 'deleteEntity', payload: { entityId: `op-${tag}-before-${round}` } }])
                const put = await fetch(`${server.baseUrl}/api/projects/${PIECE}/document`, {
                    method: 'PUT', headers: authHeaders, body: JSON.stringify(document)
                })
                expect(put.status).toBe(200)
            }
        }
        if (stripIds) {
            const [hostRoot, hostPort] = [hosting.dataRoot, hosting.port]
            await hosting.stop({ keepData: true })
            stripReplaceIds(hostRoot)
            hosting = await startServer({ dataRoot: hostRoot, port: hostPort })
        }
        // What `di follow` writes: the follow is in the install's own data dir,
        // and the server — not this test — runs it, so a local write wakes it
        // the way it does for a person.
        const { dataRoot, port } = following
        await following.stop({ keepData: true })
        if (stripIds) stripReplaceIds(dataRoot)
        await writeFile(path.join(dataRoot, 'follows.json'), JSON.stringify({
            format: 'di.follows',
            version: 1,
            follows: { [FOLLOWED]: { remote: hosting.baseUrl, token: API_TOKEN, label: null, followedAt: new Date().toISOString() } }
        }))
        following = await startServer({ dataRoot, port })
    })

    afterAll(async () => {
        await Promise.all([hosting?.stop(), following?.stop()])
    })

    it('says which work differs, and does not overwrite it, when only one side replaced it', async () => {
        // The first pass of a follow compares the copies once and finds them
        // equal; only then is a replacement made on one side alone.
        await settle('the follow settled', async () => (await followState())?.status === 'following', { timeout: 10_000 })
        await wait(1500)
        const other = { entities: [{ id: 'table', name: 'table' }], nodes: [], assets: [] }
        await writeProjectOps(hosting, [{ opId: 'op-replaced-host-only', type: 'replaceDocument', payload: { document: other } }])
        const told = await settle('the follow naming the work that differs', async () => {
            const error = (await followState())?.lastError || ''
            return error.includes(`project:${PIECE}`) ? error : false
        }, { timeout: 5000 })
        expect(told).toMatch(/use di sync/)
        // Still said a few ticks later, and the follower's copy is untouched.
        await wait(2500)
        expect((await followState())?.lastError).toContain(`project:${PIECE}`)
        const doc = await (await fetch(`${following.baseUrl}/api/projects/${PIECE}/document`, { headers: authHeaders })).json()
        expect(JSON.stringify(doc)).not.toContain('table')
        // The other side makes the same replacement — now they agree, and the
        // follow lets go of it without anyone running anything.
        await writeProjectOps(following, [{ opId: 'op-replaced-follower-too', type: 'replaceDocument', payload: { document: other } }])
        await settle('the follow letting go once the copies agree', async () => (await followState())?.lastError === null, { timeout: 5000 })
    })

    it('carries an edit made after it, both ways, and stops reporting a replacement', async () => {
        await writeProjectOps(hosting, [createEntity('op-after-host')])
        await settle('the host edit reaching the follower', hasProjectOp(following, 'op-after-host'), { timeout: 5000, every: 25 })
        await writeProjectOps(following, [createEntity('op-after-follower')])
        await settle('the follower edit reaching the host', hasProjectOp(hosting, 'op-after-follower'), { timeout: 5000, every: 25 })
        await settle('the follow no longer reporting a replaced work', async () => (await followState())?.lastError === null, { timeout: 5000 })
    })
})

// "A project made on either appears on both" — including one with nothing in
// it yet. Seen 2026-10-04 (main-desk following dev.diiii.xyz): six projects made
// on the follower and never edited (documentVersion 0, no ops) never reached
// the host, because a project is only ever made on the other side from its
// ops, and an empty one has none.
describe('a project made empty on either side appears on both', () => {
    let hosting = null
    let following = null
    let follower = null
    const warned = []

    const makeProject = async (server, slug, title) => {
        const response = await fetch(`${server.baseUrl}/api/spaces/${SPACE}/projects`, {
            method: 'POST', headers: authHeaders, body: JSON.stringify({ slug, title })
        })
        expect(response.status).toBe(201)
    }
    const projectRow = (server, slug) => async () => {
        const response = await fetch(`${server.baseUrl}/api/spaces/${SPACE}/projects`, { headers: authHeaders })
        const { projects } = await response.json()
        return projects.find(project => project.id === slug) || false
    }

    beforeAll(async () => {
        // The host is a real one: auth on, and the follower holds what `di
        // follow` holds — a per-space sync key (editor, scoped to this space),
        // never the install's own token. A follow that only worked with an
        // admin token passed here and did nothing on a real machine.
        hosting = await startServer({ requireAuth: true })
        following = await startServer()
        await createSpace(hosting, SPACE)
        await createSpace(following, SPACE)
        const minted = await fetch(`${hosting.baseUrl}/api/spaces/${SPACE}/sync-keys`, {
            method: 'POST', headers: authHeaders, body: JSON.stringify({ label: 'follows the host' })
        })
        expect(minted.status).toBe(201)
        const syncKey = (await minted.json()).token
        follower = startFollowing({
            local: side({ base: following.baseUrl, spaceId: SPACE, token: API_TOKEN }),
            remote: side({ base: hosting.baseUrl, spaceId: SPACE, token: syncKey }),
            log: { warn: message => warned.push(message), info: () => {} }
        })
    })

    afterAll(async () => {
        follower?.stop()
        await Promise.all([hosting?.stop(), following?.stop()])
    })

    it('carries an empty project made on the follower to the host, with its title', async () => {
        await makeProject(following, 'empty-bar', 'The Bar')
        follower.wake()
        const row = await settle('the follower project reaching the host', projectRow(hosting, 'empty-bar'), { timeout: 10_000 })
        expect(row.title).toBe('The Bar')
    })

    it('carries an empty project made on the host to the follower, with its title', async () => {
        await makeProject(hosting, 'empty-studio', 'The Studio')
        const row = await settle('the host project reaching the follower', projectRow(following, 'empty-studio'), { timeout: 10_000 })
        expect(row.title).toBe('The Studio')
    })

    // A project made before the create route refused reserved words: `privacy` in
    // the space `main` on dev is one. The follower makes a project the other side
    // has through the RECEIVING server's own create route (follower.js, makeMissing),
    // so that route has to let it keep the id it already has. Without that, a new
    // install following the space is refused the project (400, said once in the log)
    // and never gets it. `carried: true` here stands for the older create.
    const makeOlderProject = async (server, slug, title) => {
        const response = await fetch(`${server.baseUrl}/api/spaces/${SPACE}/projects`, {
            method: 'POST', headers: authHeaders, body: JSON.stringify({ slug, title, carried: true })
        })
        expect(response.status).toBe(201)
    }

    it('carries a project whose id is a reserved word, made on the host before the rule, to the follower', async () => {
        await makeOlderProject(hosting, 'privacy', 'Privacy Policy')
        const row = await settle('the reserved-id host project reaching the follower', projectRow(following, 'privacy'), { timeout: 10_000 })
        expect(row.title).toBe('Privacy Policy')
        expect(warned.filter(line => line.includes('privacy'))).toEqual([])
    })

    it('carries a project whose id is a reserved word, made on the follower before the rule, to the host', async () => {
        await makeOlderProject(following, 'terms', 'Terms')
        follower.wake()
        const row = await settle('the reserved-id follower project reaching the host', projectRow(hosting, 'terms'), { timeout: 10_000 })
        expect(row.title).toBe('Terms')
        expect(warned.filter(line => line.includes('terms'))).toEqual([])
    })

    // A trash is never undone by the other side's copy: a project in one side's
    // trash is not made there again.
    const trash = async (server, slug) => {
        const response = await fetch(`${server.baseUrl}/api/projects/${slug}`, { method: 'DELETE', headers: authHeaders })
        expect(response.status).toBe(200)
    }
    const trashedHere = async (server, slug) => {
        const response = await fetch(`${server.baseUrl}/api/trash?space=${SPACE}`, { headers: authHeaders })
        return (await response.json()).projects.some(project => project.id === slug)
    }
    const tick = async () => { follower.wake(); await wait(1500) }

    // Since 2026-10-07 the host's trash is carried here (followProjects.js) once
    // both sides held the project; it is never made again on the host. Waits for
    // the pairing first, so the test does not race the follow's next pass (#760).
    it('carries a project trashed on the host to the trash here, and never makes it again there', async () => {
        await makeProject(hosting, 'both-a', 'A')
        await settle('both-a on the follower', projectRow(following, 'both-a'), { timeout: 10_000 })
        await settle('both-a held on both sides', () => (follower.state.projects?.paired || []).includes('both-a'), { timeout: 10_000 })
        await trash(hosting, 'both-a')
        await settle('both-a in the trash here', () => trashedHere(following, 'both-a'), { timeout: 10_000 })
        await tick(); await tick()
        expect(await trashedHere(hosting, 'both-a')).toBe(true)
        expect(await projectRow(hosting, 'both-a')()).toBe(false)
        expect(await projectRow(following, 'both-a')()).toBe(false)
    })

    it('does not make again, on the follower, a project trashed there', async () => {
        await makeProject(following, 'both-b', 'B')
        follower.wake()
        await settle('both-b on the host', projectRow(hosting, 'both-b'), { timeout: 10_000 })
        await trash(following, 'both-b')
        await tick(); await tick()
        expect(await trashedHere(following, 'both-b')).toBe(true)
        expect(await projectRow(following, 'both-b')()).toBe(false)
    })
})

// Audit F4 (docs/ai/audits/follow-audit-2026-10-04.md), owner 2026-10-04: a
// follow that starts on an install with a long local history must not replay
// that history onto the host, and a host-wins comparison must not erase work
// that exists only here. Real servers, real wire.
describe('a follow starts from now and never silently erases work only the follower has', () => {
    let hosting = null
    let following = null
    const warnings = []
    const quiet = { warn: (line) => warnings.push(String(line)), info: () => {} }
    const open = (space, extra = {}) => startFollowing({
        local: side({ base: following.baseUrl, spaceId: space, token: API_TOKEN }),
        remote: side({ base: hosting.baseUrl, spaceId: space, token: API_TOKEN }),
        log: quiet,
        ...extra
    })
    const sceneOf = (ids) => ({ objects: ids.map(id => ({ id, type: 'box', name: id })) })
    const replaceScene = (ids, opId) => ({ opId, type: 'replaceScene', payload: { scene: sceneOf(ids) } })
    const snapshots = async (server, space) => (await (await fetch(`${server.baseUrl}/api/spaces/${space}/snapshots`, { headers: authHeaders })).json()).snapshots || []

    /** Host holds `h1`; the follower holds a, b, c that came through a whole-scene write, which a follow never carries. */
    const aheadFollower = async (space) => {
        await createSpace(hosting, space)
        await createSpace(following, space)
        expect((await writeOp(hosting, addObject('h1', `op-h1-${space}`), { spaceId: space })).status).toBe(200)
        expect((await writeOp(following, replaceScene(['a', 'b', 'c'], `op-abc-${space}`), { spaceId: space })).status).toBe(200)
    }

    beforeAll(async () => {
        hosting = await startServer()
        following = await startServer()
    })

    afterAll(async () => {
        await Promise.all([hosting?.stop(), following?.stop()])
    })

    it('does not replay this install\'s history onto the host on a first start', async () => {
        const space = 'fromnow-history'
        await createSpace(hosting, space)
        await createSpace(following, space)
        expect((await writeOp(hosting, addObject('h1', 'op-h1-hist'), { spaceId: space })).status).toBe(200)
        for (let i = 1; i <= 30; i += 1) {
            expect((await writeOp(following, addObject(`l${i}`, `op-local-${i}`), { spaceId: space })).status).toBe(200)
        }
        const hostOpsBefore = (await readOps(hosting, space)).ops.length

        const follower = open(space)
        try {
            // The copies differ and this one is ahead: said, not resolved.
            await settle('the refusal being said', async () => /host lacks/.test(follower.state.lastError || ''))
            const hostLog = await readOps(hosting, space)
            expect(hostLog.ops.length).toBe(hostOpsBefore)
            expect(opIds(hostLog).filter(id => id.startsWith('op-local-'))).toEqual([])
            expect(objectIds(await readScene(hosting, space))).toEqual(['h1'])
            expect(objectIds(await readScene(following, space)).length).toBe(30)
        } finally {
            follower.stop()
        }
    })

    it('refuses, visibly, a difference where the follower holds work the host lacks', async () => {
        const space = 'fromnow-refuse'
        await aheadFollower(space)
        const follower = open(space)
        try {
            await settle('the refusal being said', async () => /host lacks/.test(follower.state.lastError || ''))
            expect(follower.state.lastError).toContain('3 objects')
            expect(follower.state.lastError).toContain('--take-host')
            expect(warnings.some(line => line.includes(space) && line.includes('3 objects') && line.includes('scene:'))).toBe(true)
            // Nothing was written: the follower still shows its own work.
            expect(objectIds(await readScene(following, space)).sort()).toEqual(['a', 'b', 'c'])
            expect(objectIds(await readScene(hosting, space))).toEqual(['h1'])
            // And it stays said on later ticks, not only on the one that refused (F7).
            await wait(1800)
            expect(follower.state.lastError).toContain('3 objects')
        } finally {
            follower.stop()
        }
    })

    it('--take-host: the host wins, a restore point is taken first and named, the direction is spent', async () => {
        const space = 'fromnow-take-host'
        await aheadFollower(space)
        const spent = vi.fn()
        const follower = open(space, { direction: 'take-host', onDirectionDone: spent })
        try {
            await settle('the follower showing the host\'s copy', async () => objectIds(await readScene(following, space)).join() === 'h1')
            await settle('the direction being spent', async () => spent.mock.calls.length > 0)
            expect(spent).toHaveBeenCalledWith('take-host')
            const points = await snapshots(following, space)
            const before = points.find(point => point.reason === 'before-whole-replace-op')
            expect(before).toBeTruthy()
            // The log names it, so a person can find it.
            expect(warnings.some(line => line.includes(space) && line.includes('--take-host') && line.includes(before.id))).toBe(true)
            // Nothing travelled to the host from this: it is the host's own copy.
            expect(objectIds(await readScene(hosting, space))).toEqual(['h1'])
        } finally {
            follower.stop()
        }
    })

    it('--take-mine: this copy becomes the host\'s, with a restore point on the host', async () => {
        const space = 'fromnow-take-mine'
        await aheadFollower(space)
        const spent = vi.fn()
        const follower = open(space, { direction: 'take-mine', onDirectionDone: spent })
        try {
            await settle('the host showing this copy', async () => objectIds(await readScene(hosting, space)).sort().join() === 'a,b,c')
            await settle('the direction being spent', async () => spent.mock.calls.length > 0)
            expect(spent).toHaveBeenCalledWith('take-mine')
            const before = (await snapshots(hosting, space)).find(point => point.reason === 'before-whole-replace-op')
            expect(before).toBeTruthy()
            expect(warnings.some(line => line.includes(space) && line.includes('--take-mine') && line.includes(before.id))).toBe(true)
            expect(objectIds(await readScene(following, space)).sort()).toEqual(['a', 'b', 'c'])
        } finally {
            follower.stop()
        }
    })

    it('after a start from now, an edit made on either side afterwards crosses as usual', async () => {
        const space = 'fromnow-then-edits'
        await createSpace(hosting, space)
        await createSpace(following, space)
        expect((await writeOp(hosting, addObject('h1', 'op-h1-then'), { spaceId: space })).status).toBe(200)
        const follower = open(space)
        try {
            // The event that matters: this copy shows the host's. Which path got it
            // there is not fixed: the first comparison writes the host's copy, but
            // an op stamped in the same millisecond as the start is carried as an
            // op instead (startCursorAt's `>=`, by design: dropping it would lose an
            // edit made at the start; carrying it twice is dropped by its opId).
            // Waiting on `converged > 0` failed whenever the op path won (#800).
            await settle('this copy showing the host\'s', async () => objectIds(await readScene(following, space)).join() === 'h1')
            expect((await writeOp(following, addObject('late', 'op-late'), { spaceId: space })).status).toBe(200)
            follower.wake()
            await settle('the later edit reaching the host', hasOp(hosting, 'op-late', space))
        } finally {
            follower.stop()
        }
    })
})

// "From now" is the moment the follow starts, not the moment its first pass
// reaches a stream (seen in CI 2026-10-04/05: an edit written straight after
// startFollowing() was folded into the history and never carried). No waiting
// for the follow to settle here — that wait is exactly what hid the race.
describe('an edit made the instant a follow starts is carried', () => {
    let hosting = null
    let following = null
    let follower = null

    beforeAll(async () => {
        hosting = await startServer()
        following = await startServer()
        await createSpace(hosting, SPACE)
        await createSpace(following, SPACE)
    })

    afterAll(async () => {
        follower?.stop()
        await Promise.all([hosting?.stop(), following?.stop()])
    })

    // The exact rule, independent of how fast the machine is: the starting
    // point sits just before the first op stamped at or after the start.
    it('starts just before the first op made after the start, however late it looks', async () => {
        expect(typeof startCursorAt).toBe('function')
        const before = await writeOp(hosting, addObject('before-start', 'op-before-start'))
        expect(before.status).toBe(200)
        await new Promise(resolve => setTimeout(resolve, 30))
        const at = Date.now()
        await new Promise(resolve => setTimeout(resolve, 30))
        const after = await writeOp(hosting, addObject('after-start', 'op-after-start'))
        expect(after.status).toBe(200)
        const log = await readOps(hosting)
        const versionOf = (opId) => log.ops.find(op => op.opId === opId).version
        const host = side({ base: hosting.baseUrl, spaceId: SPACE, token: API_TOKEN })
        const cursor = await startCursorAt(host, sceneStream(SPACE), at)
        expect(cursor.reachable).toBe(true)
        expect(cursor.latestVersion).toBe(versionOf('op-after-start') - 1)
        expect(cursor.latestVersion).toBeGreaterThanOrEqual(versionOf('op-before-start'))
    })

    it('carries both sides\' first edits, made before the follow\'s first pass', async () => {
        follower = startFollowing({
            local: side({ base: following.baseUrl, spaceId: SPACE, token: API_TOKEN }),
            remote: side({ base: hosting.baseUrl, spaceId: SPACE, token: API_TOKEN }),
            log: { warn: () => {}, info: () => {} }
        })
        const [onHost, onFollower] = await Promise.all([
            writeOp(hosting, addObject('first-host', 'op-first-host')),
            writeOp(following, addObject('first-follower', 'op-first-follower'))
        ])
        expect(onHost.status).toBe(200)
        expect(onFollower.status).toBe(200)
        await settle('the host\'s first edit reaching the follower', hasOp(following, 'op-first-host'))
        await settle('the follower\'s first edit reaching the host', hasOp(hosting, 'op-first-follower'))
        expect(objectIds(await readScene(following))).toContain('first-host')
        expect(objectIds(await readScene(hosting))).toContain('first-follower')
    })
})

// Gap 5 (2026-10-05, seen on the owner's install: 5 projects in space `open`).
// A project that exists only on the follower is made EMPTY on the host from the
// listing. Its content is not a stream of ops a follow carries (it came in as a
// whole document: an import, a restore), so the host's new copy stayed empty and
// the comparison refused: "the host's copy is empty and this one is not".
describe('a project only the follower holds fills the host\'s new copy, with no refusal', () => {
    let hosting = null
    let following = null
    const ONLY = 'only-here'
    const document = { entities: [{ id: 'chair', name: 'chair' }, { id: 'table', name: 'table' }], nodes: [{ id: 'n1' }], assets: [] }
    const warned = []

    beforeAll(async () => {
        hosting = await startServer()
        following = await startServer()
        await createSpace(hosting, SPACE)
        await createSpace(following, SPACE)
        const made = await fetch(`${following.baseUrl}/api/spaces/${SPACE}/projects`, {
            method: 'POST', headers: authHeaders, body: JSON.stringify({ slug: ONLY, title: 'Only Here' })
        })
        expect(made.status).toBe(201)
        const put = await fetch(`${following.baseUrl}/api/projects/${ONLY}/document`, {
            method: 'PUT', headers: authHeaders, body: JSON.stringify(document)
        })
        expect(put.status).toBe(200)
    })

    afterAll(async () => {
        await Promise.all([hosting?.stop(), following?.stop()])
    })

    const entityIds = async (server) => {
        const response = await fetch(`${server.baseUrl}/api/projects/${ONLY}/document`, { headers: authHeaders })
        if (response.status !== 200) return []
        return ((await response.json()).document?.entities || []).map(entity => entity.id).sort()
    }

    it('writes this copy into the host\'s empty one, once, and says nothing is wrong', async () => {
        const follower = startFollowing({
            local: side({ base: following.baseUrl, spaceId: SPACE, token: API_TOKEN }),
            remote: side({ base: hosting.baseUrl, spaceId: SPACE, token: API_TOKEN }),
            log: { warn: line => warned.push(String(line)), info: () => {} }
        })
        try {
            await settle('the host holding the follower\'s project, with its content', async () => {
                const ids = await entityIds(hosting)
                return ids.length === 2 ? ids : false
            }, { timeout: 15_000 })
            expect(await entityIds(hosting)).toEqual(['chair', 'table'])
            // nothing refused, nothing owed
            await settle('the follow saying nothing is wrong', () => follower.state.lastError === null, { timeout: 10_000 })
            expect(warned.filter(line => /empty and this one is not/.test(line))).toEqual([])
            // and the copy on this side is the one it was
            expect(await entityIds(following)).toEqual(['chair', 'table'])
        } finally {
            follower.stop()
        }
    })
})

// Gap 4 (2026-10-05): label, isPublic and the front door (publishedProjectId)
// differed between dev and the local install for the same space. Host to
// follower, never more public (followSettings.js).
describe('a follow carries the space\'s own settings from the host, and never makes it more public', () => {
    let hosting = null
    let following = null
    let follower = null
    const FRONT = 'front-door'

    const patchSpace = async (server, body) => {
        const response = await fetch(`${server.baseUrl}/api/spaces/${SPACE}`, { method: 'PATCH', headers: authHeaders, body: JSON.stringify(body) })
        expect(response.status).toBe(200)
    }
    const spaceOf = async (server) => (await (await fetch(`${server.baseUrl}/api/spaces/${SPACE}`, { headers: authHeaders })).json()).space

    beforeAll(async () => {
        hosting = await startServer()
        following = await startServer()
        await createSpace(hosting, SPACE)
        await createSpace(following, SPACE)
        const made = await fetch(`${hosting.baseUrl}/api/spaces/${SPACE}/projects`, {
            method: 'POST', headers: authHeaders, body: JSON.stringify({ slug: FRONT, title: 'Front' })
        })
        expect(made.status).toBe(201)
        await patchSpace(hosting, { label: 'The Laser Room', publishedProjectId: FRONT, isPublic: false })
        // this copy was made public on its own
        await patchSpace(following, { isPublic: true })
        follower = startFollowing({
            local: side({ base: following.baseUrl, spaceId: SPACE, token: API_TOKEN }),
            remote: side({ base: hosting.baseUrl, spaceId: SPACE, token: API_TOKEN }),
            log: { warn: () => {}, info: () => {} }
        })
    })

    afterAll(async () => {
        follower?.stop()
        await Promise.all([hosting?.stop(), following?.stop()])
    })

    it('takes the host\'s label and front door, and a private host makes this copy private', async () => {
        const mine = await settle('the settings arriving', async () => {
            const space = await spaceOf(following)
            return space.label === 'The Laser Room' && space.publishedProjectId === FRONT ? space : false
        }, { timeout: 20_000 })
        expect(mine.isPublic).toBe(false)
    })

    it('does not make a private copy public because the host is', async () => {
        await patchSpace(hosting, { isPublic: true })
        // Settings are looked at on each pass, and a host's settings change does
        // not end the held read, so this may take up to one park (20 s).
        await settle('the follow saying why', () => (follower.state.settings?.notes || []).some(note => /left private/.test(note)), { timeout: 32_000 })
        expect((await spaceOf(following)).isPublic).toBe(false)
    })

    it('carries a changed label later, and clears the front door when the host does', async () => {
        await patchSpace(hosting, { label: 'Laser, renamed', publishedProjectId: null })
        const mine = await settle('the change arriving', async () => {
            const space = await spaceOf(following)
            return space.label === 'Laser, renamed' && !space.publishedProjectId ? space : false
        }, { timeout: 20_000 })
        expect(mine.isPublic).toBe(false)
    })
})

// Gap 3 (2026-10-05, di.laser): the document listed 101 files, the follow said
// "79 files still coming", di was restarted twice and afterwards the host held
// 29 with nothing said. A restart forgot what was owed; the files named by a
// document the follow never saw ops for are only known from the listing.
describe('an interrupted file transfer is resumed after a restart, and says what is owed', () => {
    let hosting = null
    let following = null
    const PIECE = 'laser-show'
    const COUNT = 6
    const bytesOf = (seed) => Buffer.from(Array.from({ length: 50_000 }, (_, i) => (i * seed + 3) % 256))
    const files = []

    const holds = async (server, id) => (await fetch(`${server.baseUrl}/api/projects/${PIECE}/assets/${id}/meta`, { headers: authHeaders })).status === 200
    const heldCount = async (server) => (await Promise.all(files.map(file => holds(server, file.id)))).filter(Boolean).length

    beforeAll(async () => {
        hosting = await startServer()
        following = await startServer()
        await createSpace(hosting, SPACE)
        await createSpace(following, SPACE)
        // The project and its files exist on the follower only, named in its document.
        const made = await fetch(`${following.baseUrl}/api/spaces/${SPACE}/projects`, {
            method: 'POST', headers: authHeaders, body: JSON.stringify({ slug: PIECE, title: PIECE })
        })
        expect(made.status).toBe(201)
        for (let n = 1; n <= COUNT; n += 1) {
            const bytes = bytesOf(n * 7)
            const form = new FormData()
            form.append('asset', new Blob([bytes], { type: 'video/mp4' }), `clip-${n}.mp4`)
            const uploaded = await fetch(`${following.baseUrl}/api/projects/${PIECE}/assets`, { method: 'POST', headers: { Authorization: authHeaders.Authorization }, body: form })
            expect(uploaded.status).toBe(200)
            files.push((await uploaded.json()).asset)
        }
        const document = { entities: [], nodes: [], assets: files.map(file => ({ ...file, url: '' })) }
        const put = await fetch(`${following.baseUrl}/api/projects/${PIECE}/document`, { method: 'PUT', headers: authHeaders, body: JSON.stringify(document) })
        expect(put.status).toBe(200)
    })

    afterAll(async () => {
        await Promise.all([hosting?.stop(), following?.stop()])
    })

    it('carries what the first run did not, after a restart, and shows it in the follow\'s state', async () => {
        let uploads = 0
        let saved = null
        const first = startFollowing({
            local: side({ base: following.baseUrl, spaceId: SPACE, token: API_TOKEN }),
            remote: side({ base: hosting.baseUrl, spaceId: SPACE, token: API_TOKEN }),
            log: { warn: () => {}, info: () => {} },
            onSave: (state) => { saved = state },
            // Two files cross, then the install is "restarted" with the rest still owed.
            files: { backoffMs: [200, 200, 200], io: { request: httpRequest, download: httpDownloadToFile, upload: async (...args) => { uploads += 1; if (uploads > 2) return new Promise(() => {}); return httpUploadFile(...args) } } }
        })
        await settle('two files having crossed', async () => (await heldCount(hosting)) === 2, { timeout: 20_000 })
        first.stop()
        expect(await heldCount(hosting)).toBe(2)

        const second = startFollowing({
            local: side({ base: following.baseUrl, spaceId: SPACE, token: API_TOKEN }),
            remote: side({ base: hosting.baseUrl, spaceId: SPACE, token: API_TOKEN }),
            log: { warn: () => {}, info: () => {} },
            saved,
            // slowed a little, so what is still owed can be seen while it is owed
            files: { backoffMs: [200, 200, 200], io: { request: httpRequest, download: httpDownloadToFile, upload: async (...args) => { await wait(500); return httpUploadFile(...args) } } }
        })
        try {
            // Said while it is owed, in the state `di follows` prints …
            await settle('the restart saying what is owed', () => second.state.files.listed === COUNT && second.state.files.missing > 0, { timeout: 10_000 })
            // … and carried.
            // Before the first park on the quiet room (20 s), not after it.
            await settle('every listed file on the host', async () => (await heldCount(hosting)) === COUNT, { timeout: 12_000 })
            await settle('nothing owed any more', () => second.state.files.pending === 0 && second.state.files.missing === 0, { timeout: 10_000 })
        } finally {
            second.stop()
        }
    })
})

// Item 6a (2026-10-07, SPEC_follow.md "A project trashed, restored, renamed or
// moved"): what happens TO a project is not an op, and before this none of it
// crossed. The host is a real one — auth on, the follower holding a per-space
// sync key — because the host's own gates (trash, move and visibility are
// owner-or-admin) are what decide which way each change may travel. Every wait
// is a poll on the result, never a sleep; the times are printed at the end.
describe('a project\'s life crosses a follow: trash, restore, rename, private, move', () => {
    const OTHER = 'second-room'
    let hosting = null
    let following = null
    const followers = []
    const warned = []
    const measured = []

    const api = async (server, route, { method = 'GET', body = null } = {}) => {
        const response = await fetch(`${server.baseUrl}${route}`, { method, headers: authHeaders, ...(body ? { body: JSON.stringify(body) } : {}) })
        return { status: response.status, payload: await response.json().catch(() => null) }
    }
    const make = async (server, spaceId, slug, title) => {
        expect((await api(server, `/api/spaces/${spaceId}/projects`, { method: 'POST', body: { slug, title } })).status).toBe(201)
    }
    const live = async (server, spaceId, id) => ((await api(server, `/api/spaces/${spaceId}/projects`)).payload?.projects || []).find(row => row.id === id) || null
    const inTrash = async (server, spaceId, id) => ((await api(server, `/api/trash?space=${spaceId}`)).payload?.projects || []).some(row => row.id === id)
    /** Time from the change on one side to it showing on the other, polled every 25 ms. */
    const timed = async (kind, change, probe, { timeout = 15_000 } = {}) => {
        const at = Date.now()
        await change()
        const result = await settle(kind, probe, { timeout, every: 25 })
        measured.push({ kind, ms: Date.now() - at })
        return result
    }
    const startFollow = async (spaceId) => {
        const minted = await api(hosting, `/api/spaces/${spaceId}/sync-keys`, { method: 'POST', body: { label: `follows ${spaceId}` } })
        expect(minted.status).toBe(201)
        const follower = startFollowing({
            local: side({ base: following.baseUrl, spaceId, token: API_TOKEN }),
            remote: side({ base: hosting.baseUrl, spaceId, token: minted.payload.token }),
            log: { warn: message => warned.push(message), info: () => {} },
            // Both spaces are followed here from this host (index.js answers this from follows.json).
            sameHostFollows: (other) => [SPACE, OTHER].includes(other) && other !== spaceId
        })
        followers.push(follower)
        return follower
    }

    beforeAll(async () => {
        hosting = await startServer({ requireAuth: true })
        following = await startServer()
        for (const spaceId of [SPACE, OTHER]) {
            await createSpace(hosting, spaceId)
            await createSpace(following, spaceId)
        }
        // On both sides before the follows start: the base is what is live on both.
        for (const server of [hosting, following]) {
            await make(server, SPACE, 'keep-me', 'Keep me')
            await make(server, SPACE, 'to-rename', 'Old title')
            await make(server, SPACE, 'to-trash', 'To trash')
            await make(server, SPACE, 'trash-here', 'Trash here')
            await make(server, SPACE, 'to-hide', 'To hide')
            await make(server, SPACE, 'to-move', 'To move')
            await make(server, OTHER, 'other-keep', 'Other keep')
        }
        await startFollow(SPACE)
        await startFollow(OTHER)
        // Both follows have read the four lists once (their base is set).
        await settle('both follows running', () => followers.every(f => f.state.status === 'following'), { timeout: 15_000 })
    })

    afterAll(async () => {
        for (const follower of followers) follower.stop()
        await Promise.all([hosting?.stop(), following?.stop()])
        // The measured times, for SPEC_follow.md and the report.
        // FOLLOW_MEASURE_FILE=<path> keeps them (one JSON line per run).
        if (process.env.FOLLOW_MEASURE_FILE) await writeFile(process.env.FOLLOW_MEASURE_FILE, `${JSON.stringify(measured)}\n`, { flag: 'a' })
    })

    it('a rename on the host reaches this install', async () => {
        const row = await timed('rename host->follower', () => api(hosting, '/api/projects/to-rename', { method: 'PATCH', body: { title: 'New title' } }),
            async () => { const r = await live(following, SPACE, 'to-rename'); return r?.title === 'New title' ? r : false })
        expect(row.title).toBe('New title')
    })

    it('a rename made here reaches the host', async () => {
        // The follow runs in this test, not inside the following server, so the
        // wake the server's own PATCH route gives it in an install (tellFollows
        // -> nudgeFollow) is given here by hand.
        const row = await timed('rename follower->host', async () => { await api(following, '/api/projects/to-rename', { method: 'PATCH', body: { title: 'Mine now' } }); followers[0].wake() },
            async () => { const r = await live(hosting, SPACE, 'to-rename'); return r?.title === 'Mine now' ? r : false })
        expect(row.title).toBe('Mine now')
    })

    it('a project trashed on the host goes to the trash here — restorable, never purged', async () => {
        await timed('trash host->follower', () => api(hosting, '/api/projects/to-trash', { method: 'DELETE' }),
            async () => (await inTrash(following, SPACE, 'to-trash')) && !(await live(following, SPACE, 'to-trash')))
        // Still restorable here, with its row.
        expect(await inTrash(following, SPACE, 'to-trash')).toBe(true)
    })

    it('taken out of the host\'s trash, it comes back here', async () => {
        await timed('restore host->follower', () => api(hosting, '/api/projects/to-trash/restore', { method: 'POST' }),
            async () => Boolean(await live(following, SPACE, 'to-trash')))
        expect(await inTrash(following, SPACE, 'to-trash')).toBe(false)
    })

    it('a project trashed here stays on the host, and the follow says why', async () => {
        expect((await api(following, '/api/projects/trash-here', { method: 'DELETE' })).status).toBe(200)
        followers[0].wake()
        await settle('the follow saying it', () => (followers[0].state.projects?.notes || []).some(note => note.includes('trash-here') && /cannot trash on the host/.test(note)), { timeout: 15_000 })
        expect(await live(hosting, SPACE, 'trash-here')).toBeTruthy()
        expect(await inTrash(following, SPACE, 'trash-here')).toBe(true)
    })

    it('a project made private on the host is private here', async () => {
        const row = await timed('private host->follower', () => api(hosting, '/api/projects/to-hide', { method: 'PATCH', body: { visibility: 'private' } }),
            async () => { const r = await live(following, SPACE, 'to-hide'); return r?.visibility === 'private' ? r : false })
        expect(row.visibility).toBe('private')
    })

    it('a project the host moves between two spaces both followed here moves here too, and its log is not replayed', async () => {
        const before = (await api(following, '/api/projects/to-move/ops')).payload.ops.length
        await timed('move host->follower (both spaces followed)', () => api(hosting, '/api/projects/to-move/move', { method: 'POST', body: { toSpace: OTHER } }),
            async () => Boolean(await live(following, OTHER, 'to-move')) && !(await live(following, SPACE, 'to-move')))
        // An edit after the move crosses, in the new space's follow.
        const version = (await api(hosting, '/api/projects/to-move/ops')).payload.latestVersion
        const write = await api(hosting, '/api/projects/to-move/ops', { method: 'POST', body: { baseVersion: version, ops: [{ opId: 'after-move-1', type: 'addEntity', payload: { entity: { id: 'after-move', type: 'box' } } }] } })
        expect(write.status).toBe(200)
        await settle('an edit after the move', async () => ((await api(following, '/api/projects/to-move/ops')).payload.ops || []).some(op => op.opId === 'after-move-1'), { timeout: 15_000 })
        const after = (await api(following, '/api/projects/to-move/ops')).payload.ops
        // Exactly one op more: nothing from before the move was applied twice.
        expect(after.length).toBe(before + 1)
        expect(followers.every(f => !f.state.lastError)).toBe(true)
    })

    it('a second rename on the host, once the follow is settled, reaches this install too', async () => {
        await timed('rename host->follower (settled)', () => api(hosting, '/api/projects/to-rename', { method: 'PATCH', body: { title: 'Third title' } }),
            async () => (await live(following, SPACE, 'to-rename'))?.title === 'Third title')
    })

    it('the host\'s space label still reaches this install (space settings, measured)', async () => {
        await timed('space label host->follower', () => api(hosting, `/api/spaces/${SPACE}`, { method: 'PATCH', body: { label: 'Renamed room' } }),
            async () => (await api(following, `/api/spaces/${SPACE}`)).payload?.space?.label === 'Renamed room')
    })

    it('a page tool\'s save on the host reaches this install: edits, not a whole replace (N1282)', async () => {
        const { saveDocument } = await import('../../../scripts/space/pages-lib.mjs')
        const call = async (method, route, body) => {
            const answer = await api(hosting, route, { method, body })
            if (answer.status >= 300) throw new Error(`${method} ${route}: ${answer.status}`)
            return answer.payload
        }
        const read = await call('GET', '/api/projects/to-rename/document')
        const page = read.document
        const html = '<a href="/moved-room/hall">into the hall</a>'
        const door = { id: 'door-n1282', name: 'Into the hall', type: 'portal', components: {} }
        await timed('tool save host->follower', () => saveDocument(call, 'to-rename', {
            ...page,
            entities: [...(page.entities || []), door],
            presentationState: { ...page.presentationState, codeHtml: html }
        }, { from: read }), async () => {
            const there = (await api(following, '/api/projects/to-rename/document')).payload?.document
            return there?.presentationState?.codeHtml === html && (there.entities || []).some(e => e.id === 'door-n1282')
        })
        expect(followers.every(f => !f.state.lastError)).toBe(true)
    })

    it('the host\'s space address reaches this install too (N1279)', async () => {
        await timed('space address host->follower', () => api(hosting, `/api/spaces/${SPACE}`, { method: 'PATCH', body: { slug: 'moved-room' } }),
            async () => (await api(following, `/api/spaces/${SPACE}`)).payload?.space?.slug === 'moved-room')
    })
})

describe('a follow never empties this copy, and keeps a project moved to a space it does not follow', () => {
    const AWAY = 'not-followed-here'
    let hosting = null
    let following = null
    let follower = null
    const warned = []
    const api = async (server, route, { method = 'GET', body = null } = {}) => {
        const response = await fetch(`${server.baseUrl}${route}`, { method, headers: authHeaders, ...(body ? { body: JSON.stringify(body) } : {}) })
        return { status: response.status, payload: await response.json().catch(() => null) }
    }
    const live = async (server, id) => ((await api(server, `/api/spaces/${SPACE}/projects`)).payload?.projects || []).find(row => row.id === id) || null
    let syncKey = null
    let saved = null
    // The follow's saved state, as index.js keeps it in follow-state/<space>.json.
    const begin = (resume) => startFollowing({
        local: side({ base: following.baseUrl, spaceId: SPACE, token: API_TOKEN }),
        remote: side({ base: hosting.baseUrl, spaceId: SPACE, token: syncKey }),
        log: { warn: message => warned.push(message), info: () => {} },
        saved: resume,
        onSave: (state) => { saved = JSON.parse(JSON.stringify(state)) }
    })

    beforeAll(async () => {
        hosting = await startServer({ requireAuth: true })
        following = await startServer()
        await createSpace(hosting, SPACE)
        await createSpace(following, SPACE)
        await createSpace(hosting, AWAY)
        for (const server of [hosting, following]) {
            for (const slug of ['one', 'two', 'leaves']) {
                expect((await api(server, `/api/spaces/${SPACE}/projects`, { method: 'POST', body: { slug, title: slug } })).status).toBe(201)
            }
        }
        const minted = await api(hosting, `/api/spaces/${SPACE}/sync-keys`, { method: 'POST', body: { label: 'follows' } })
        syncKey = minted.payload.token
        follower = begin(null)
        await settle('the base saved with all three', () => Object.keys(saved?.projectBase || {}).length === 3, { timeout: 15_000 })
    })

    afterAll(async () => {
        follower?.stop()
        await Promise.all([hosting?.stop(), following?.stop()])
    })

    it('the host trashing every project this copy holds is not carried, and is said', async () => {
        // Stopped while the host trashes all three, so the follow sees them all
        // gone at once (as after a host that lost its projects in one go), then
        // resumed from its saved state — the base survives a restart.
        follower.stop()
        for (const id of ['one', 'two', 'leaves']) expect((await api(hosting, `/api/projects/${id}`, { method: 'DELETE' })).status).toBe(200)
        follower = begin(saved)
        await settle('the refusal said', () => (follower.state.projects?.notes || []).some(note => /not carried/.test(note)), { timeout: 15_000 })
        for (const id of ['one', 'two', 'leaves']) expect(await live(following, id)).toBeTruthy()
        expect(warned.filter(message => /would empty this copy/.test(message))).toHaveLength(1)
    })

    it('moved on the host to a space not followed here: kept here, said, and the follow does not fail on it', async () => {
        expect((await api(hosting, '/api/projects/leaves/restore', { method: 'POST' })).status).toBe(200)
        expect((await api(hosting, '/api/projects/leaves/move', { method: 'POST', body: { toSpace: AWAY } })).status).toBe(200)
        await settle('the follow saying it left', () => (follower.state.projects?.notes || []).some(note => note.includes('leaves') && /left this space on the host/.test(note)), { timeout: 15_000 })
        expect(await live(following, 'leaves')).toBeTruthy()
        follower.wake()
        await settle('a pass after', () => follower.state.status === 'following', { timeout: 15_000 })
        expect(follower.state.lastError).toBe(null)
        // Never made again on the host's space.
        expect(await live(hosting, 'leaves')).toBe(null)
    })
})

// 2026-10-09, main-desk: the other di.iiii sat behind a Cloudflare tunnel that was
// down, and every request was answered 530 for hours; the files went on being
// asked about one by one, thousands of times a minute. Here a small server
// stands where the tunnel's edge would, on the host's own port, and answers 530
// to everything; then the host comes back on that port with its disk. The
// chase's own first wait is set to a minute, so files crossing within seconds
// of the host's return can only be the op loop telling it (noteAnswered).
describe('a follow whose other side stops answering waits as one, and carries once it is back', () => {
    let hosting = null
    let following = null
    let edge = null
    let port = null
    let dataRoot = null
    const PIECE = 'hall'
    const COUNT = 3
    const bytesOf = (seed) => Buffer.from(Array.from({ length: 40_000 }, (_, i) => (i * seed + 11) % 256))
    const files = []

    const holds = async (server, id) => (await fetch(`${server.baseUrl}/api/projects/${PIECE}/assets/${id}/meta`, { headers: authHeaders })).status === 200
    const heldCount = async (server) => (await Promise.all(files.map(file => holds(server, file.id)))).filter(Boolean).length

    /** Answers 530 to everything, as Cloudflare does for a tunnel with nothing behind it (error 1033). */
    const standInEdge = (onPort) => new Promise((resolve, reject) => {
        const asks = []
        const server = http.createServer((req, res) => {
            asks.push(req.url)
            req.resume()
            res.writeHead(530, { 'Content-Type': 'text/html' })
            res.end('<html><body>error code: 1033</body></html>')
        })
        server.on('error', reject)
        server.listen(onPort, '127.0.0.1', () => resolve({ server, asks }))
    })
    const closeEdge = async () => {
        if (!edge) return
        edge.server.closeAllConnections()
        await new Promise(resolve => edge.server.close(resolve))
        edge = null
    }

    beforeAll(async () => {
        hosting = await startServer()
        following = await startServer()
        await createSpace(hosting, SPACE)
        await createSpace(following, SPACE)
        // The project and its files exist on the follower only, named in its document.
        const made = await fetch(`${following.baseUrl}/api/spaces/${SPACE}/projects`, {
            method: 'POST', headers: authHeaders, body: JSON.stringify({ slug: PIECE, title: PIECE })
        })
        expect(made.status).toBe(201)
        for (let n = 1; n <= COUNT; n += 1) {
            const form = new FormData()
            form.append('asset', new Blob([bytesOf(n * 13)], { type: 'video/mp4' }), `hall-${n}.mp4`)
            const uploaded = await fetch(`${following.baseUrl}/api/projects/${PIECE}/assets`, { method: 'POST', headers: { Authorization: authHeaders.Authorization }, body: form })
            expect(uploaded.status).toBe(200)
            files.push((await uploaded.json()).asset)
        }
        const document = { entities: [], nodes: [], assets: files.map(file => ({ ...file, url: '' })) }
        const put = await fetch(`${following.baseUrl}/api/projects/${PIECE}/document`, { method: 'PUT', headers: authHeaders, body: JSON.stringify(document) })
        expect(put.status).toBe(200)

        // The host goes away, and something answers 530 in its place.
        port = hosting.port
        dataRoot = hosting.dataRoot
        await hosting.stop({ keepData: true })
        hosting = null
        edge = await standInEdge(port)
    })

    afterAll(async () => {
        await closeEdge()
        await Promise.all([hosting?.stop(), following?.stop()])
    })

    it('says so once, asks nothing more while it waits, downloads nothing — and carries every file on the op loop\'s first answer', async () => {
        const lines = { warn: [], info: [] }
        let downloads = 0
        const follower = startFollowing({
            local: side({ base: following.baseUrl, spaceId: SPACE, token: API_TOKEN }),
            remote: side({ base: `http://127.0.0.1:${port}/serverXR`, spaceId: SPACE, token: API_TOKEN }),
            log: { warn: (line) => lines.warn.push(line), info: (line) => lines.info.push(line) },
            files: {
                backoffMs: [200, 200, 200],
                waitFirstMs: 60_000,
                io: { request: httpRequest, upload: httpUploadFile, download: async (...args) => { downloads += 1; return httpDownloadToFile(...args) } }
            }
        })
        // The chase's own asks: documents, files, and its one small question.
        const chaseAsks = () => edge.asks.filter(url => /\/document$|\/assets\/|\/api\/health$/.test(url)).length
        try {
            await settle('the follower saying, once, that the other side is not answering', () => lines.warn.some(line => /not answering \(530\)/.test(line)), { timeout: 15_000 })
            const askedWhenItSaidSo = chaseAsks()
            await wait(4000)
            expect(chaseAsks()).toBe(askedWhenItSaidSo)
            expect(askedWhenItSaidSo).toBeLessThanOrEqual(3)
            expect(downloads).toBe(0)

            // Same port, same disk: the host is back.
            await closeEdge()
            hosting = await startServer({ port, dataRoot })
            // The chase's own next ask is still most of a minute away.
            await settle('every file on the host, well before the chase\'s own minute is up', async () => (await heldCount(hosting)) === COUNT, { timeout: 25_000 })
            expect(lines.warn.filter(line => /not answering \(530\)/.test(line))).toHaveLength(1)
            expect(lines.warn.filter(line => /could not be carried/.test(line))).toEqual([])
            expect(lines.info.filter(line => /answers again/.test(line))).toHaveLength(1)
        } finally {
            follower.stop()
        }
    }, 60_000)
})

// SPEC_follow.md "With a manage key" / SPEC_space_sync_keys.md §13: a key the
// host's owner minted as `manage` (from a signed-in session) carries a trash,
// restore, making private and a move made on THIS install to the host. The
// same changes with an ordinary key stay notes, as before.
describe('with a manage key, a project\'s life made here reaches the host', () => {
    const OTHER = 'second-room'
    const EDIT_ROOM = 'edit-key-room'
    let hosting = null
    let following = null
    const followers = {}
    const warned = []
    const { createAuthSessionValue } = require('../authSession.js')
    // The host's owner, signed in: the only one who may mint a manage key.
    const ownerCookie = `dii_serverxr_session=${createAuthSessionValue({ secret: 'test-session-secret', session: { subject: 'host-owner', label: 'Owner', role: 'admin', spaces: [], tokenVersion: 0, via: 'signin' } }).value}`

    const api = async (server, route, { method = 'GET', body = null } = {}) => {
        const response = await fetch(`${server.baseUrl}${route}`, { method, headers: authHeaders, ...(body ? { body: JSON.stringify(body) } : {}) })
        return { status: response.status, payload: await response.json().catch(() => null) }
    }
    const live = async (server, spaceId, id) => ((await api(server, `/api/spaces/${spaceId}/projects`)).payload?.projects || []).find(row => row.id === id) || null
    const inTrash = async (server, spaceId, id) => ((await api(server, `/api/trash?space=${spaceId}`)).payload?.projects || []).some(row => row.id === id)
    const mint = async (spaceId, manage) => {
        const response = await fetch(`${hosting.baseUrl}/api/spaces/${spaceId}/sync-keys`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
            body: JSON.stringify({ label: `follows ${spaceId}`, ...(manage ? { manage: true } : {}) })
        })
        expect(response.status).toBe(201)
        return (await response.json()).token
    }
    const keys = {}
    const startFollow = (spaceId) => {
        followers[spaceId] = startFollowing({
            local: side({ base: following.baseUrl, spaceId, token: API_TOKEN }),
            remote: side({ base: hosting.baseUrl, spaceId, token: keys[spaceId] }),
            log: { warn: message => warned.push(message), info: () => {} },
            // As index.js answers them from follows.json: the two manage spaces follow the same host.
            sameHostFollows: (other) => [SPACE, OTHER].includes(other) && other !== spaceId,
            sameHostSides: () => [SPACE, OTHER].filter(other => other !== spaceId).map(other => ({ spaceId: other, token: keys[other] }))
        })
    }
    // The follow runs in this test, not inside the following server, so the
    // wake its own routes give it in an install (tellFollows -> nudgeFollow)
    // is given here by hand, as in the block above.
    const wakeAll = () => Object.values(followers).forEach(follower => follower.wake())

    beforeAll(async () => {
        hosting = await startServer({ requireAuth: true })
        following = await startServer()
        // The host's owner is a real account (a manage key is minted only by a
        // person who signed in), and owns the spaces: a key moves a project only
        // between two spaces of one owner (SPEC_space_sync_keys.md §13.2).
        const db = new DatabaseSync(path.join(hosting.dataRoot, 'di.db'))
        const now = Date.now()
        db.prepare('INSERT INTO users (id, provider, provider_id, email, display_name, role, spaces, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
            .run('host-owner', 'github', 'host-owner', 'host-owner@example.com', 'Owner', 'admin', '[]', now, now)
        db.close()
        for (const spaceId of [SPACE, OTHER, EDIT_ROOM]) {
            await createSpace(hosting, spaceId)
            await createSpace(following, spaceId)
            expect((await api(hosting, `/api/spaces/${spaceId}`, { method: 'PATCH', body: { ownerUserId: 'host-owner' } })).status).toBe(200)
        }
        for (const server of [hosting, following]) {
            for (const [spaceId, slug] of [[SPACE, 'keep-a'], [SPACE, 'keep-b'], [SPACE, 'trash-me'], [SPACE, 'hide-me'], [SPACE, 'move-me'], [OTHER, 'other-keep'], [EDIT_ROOM, 'edit-keep'], [EDIT_ROOM, 'edit-trash']]) {
                expect((await api(server, `/api/spaces/${spaceId}/projects`, { method: 'POST', body: { slug, title: slug } })).status).toBe(201)
            }
        }
        keys[SPACE] = await mint(SPACE, true)
        keys[OTHER] = await mint(OTHER, true)
        keys[EDIT_ROOM] = await mint(EDIT_ROOM, false)
        for (const spaceId of [SPACE, OTHER, EDIT_ROOM]) startFollow(spaceId)
        // Every follow has read its four lists once, and knows its key's scope.
        await settle('all three follows running, with their key\'s scope', () => Object.values(followers).every(f => f.state.status === 'following' && f.state.key?.scope), { timeout: 20_000 })
    })

    afterAll(async () => {
        for (const follower of Object.values(followers)) follower.stop()
        await Promise.all([hosting?.stop(), following?.stop()])
    })

    it('each follow knows its key\'s scope, for di follows', () => {
        expect(followers[SPACE].state.key.scope).toBe('manage')
        expect(followers[EDIT_ROOM].state.key.scope).toBe('edit')
    })

    it('a project moved to the trash here goes to the host\'s trash — restorable there', async () => {
        expect((await api(following, '/api/projects/trash-me', { method: 'DELETE' })).status).toBe(200)
        wakeAll()
        await settle('trashed on the host', async () => (await inTrash(hosting, SPACE, 'trash-me')) && !(await live(hosting, SPACE, 'trash-me')), { timeout: 15_000 })
    })

    it('taken out of the trash here, it comes back on the host', async () => {
        // In both trashes first, so the restore below is the one carried.
        expect(await inTrash(hosting, SPACE, 'trash-me')).toBe(true)
        expect((await api(following, '/api/projects/trash-me/restore', { method: 'POST' })).status).toBe(200)
        wakeAll()
        await settle('restored on the host', async () => Boolean(await live(hosting, SPACE, 'trash-me')), { timeout: 15_000 })
        expect(await inTrash(hosting, SPACE, 'trash-me')).toBe(false)
    })

    it('made private here, it is private on the host', async () => {
        // Settled first: the base must hold its visibility (the pass after it was paired).
        await settle('the base knows hide-me\'s visibility', () => followers[SPACE].state.projects?.paired?.includes('hide-me'), { timeout: 15_000 })
        expect((await api(following, '/api/projects/hide-me', { method: 'PATCH', body: { visibility: 'private' } })).status).toBe(200)
        wakeAll()
        await settle('private on the host', async () => (await live(hosting, SPACE, 'hide-me'))?.visibility === 'private', { timeout: 15_000 })
    })

    it('moved here between two spaces both followed with manage keys, it moves on the host too, and its log is not replayed', async () => {
        const before = (await api(hosting, '/api/projects/move-me/ops')).payload.ops.length
        expect((await api(following, '/api/projects/move-me/move', { method: 'POST', body: { toSpace: OTHER } })).status).toBe(200)
        wakeAll()
        await settle('moved on the host', async () => Boolean(await live(hosting, OTHER, 'move-me')) && !(await live(hosting, SPACE, 'move-me')), { timeout: 15_000 })
        // An edit made here after the move crosses, in the new space's follow.
        const version = (await api(following, '/api/projects/move-me/ops')).payload.latestVersion
        const write = await api(following, '/api/projects/move-me/ops', { method: 'POST', body: { baseVersion: version, ops: [{ opId: 'after-move-here-1', type: 'addEntity', payload: { entity: { id: 'after-move-here', type: 'box' } } }] } })
        expect(write.status).toBe(200)
        wakeAll()
        await settle('the edit after the move on the host', async () => ((await api(hosting, '/api/projects/move-me/ops')).payload.ops || []).some(op => op.opId === 'after-move-here-1'), { timeout: 15_000 })
        expect((await api(hosting, '/api/projects/move-me/ops')).payload.ops.length).toBe(before + 1)
    })

    it('every one of them is in the host\'s key log', async () => {
        const response = await fetch(`${hosting.baseUrl}/api/spaces/${SPACE}/sync-keys/actions`, { headers: { Cookie: ownerCookie } })
        const actions = (await response.json()).actions.filter(row => row.outcome === 'done').map(row => `${row.action}:${row.projectId}`)
        expect(actions).toEqual(expect.arrayContaining(['trash:trash-me', 'restore:trash-me', 'private:hide-me', 'move:move-me']))
    })

    it('with an edit key the same trash stays a note: the host keeps the project', async () => {
        expect((await api(following, '/api/projects/edit-trash', { method: 'DELETE' })).status).toBe(200)
        wakeAll()
        await settle('the follow saying it', () => (followers[EDIT_ROOM].state.projects?.notes || []).some(note => note.includes('edit-trash') && /cannot trash on the host/.test(note)), { timeout: 15_000 })
        expect(await live(hosting, EDIT_ROOM, 'edit-trash')).toBeTruthy()
        expect(await inTrash(hosting, EDIT_ROOM, 'edit-trash')).toBe(false)
        expect(Object.values(followers).every(f => !f.state.lastError)).toBe(true)
    })
})

// Review L3: a host that answers "trashed" and keeps the project live (lying,
// or a man in the middle) must not get this install to take its own trash
// back on the next pass. Here a small proxy in front of a real host answers
// every project DELETE with 200 and forwards nothing; everything else passes.
describe('a host that only says it trashed a project never undoes this install\'s trash', () => {
    let hosting = null
    let following = null
    let proxy = null
    let follower = null
    let passes = 0
    const warned = []
    const { createAuthSessionValue } = require('../authSession.js')
    const ownerCookie = `dii_serverxr_session=${createAuthSessionValue({ secret: 'test-session-secret', session: { subject: 'host-owner', label: 'Owner', role: 'admin', spaces: [], tokenVersion: 0, via: 'signin' } }).value}`
    const api = async (server, route, { method = 'GET', body = null } = {}) => {
        const response = await fetch(`${server.baseUrl}${route}`, { method, headers: authHeaders, ...(body ? { body: JSON.stringify(body) } : {}) })
        return { status: response.status, payload: await response.json().catch(() => null) }
    }
    const live = async (server, id) => ((await api(server, `/api/spaces/${SPACE}/projects`)).payload?.projects || []).find(row => row.id === id) || null
    const inTrash = async (server, id) => ((await api(server, `/api/trash?space=${SPACE}`)).payload?.projects || []).some(row => row.id === id)
    /** Wake the follow and wait until it has finished `n` more whole passes. */
    const passesMore = async (n) => {
        const target = passes + n
        while (passes < target) {
            const next = passes + 1
            follower.wake()
            await settle(`pass ${next} of ${target}`, () => passes >= next, { timeout: 15_000, every: 50 })
        }
    }

    beforeAll(async () => {
        hosting = await startServer({ requireAuth: true })
        following = await startServer()
        const db = new DatabaseSync(path.join(hosting.dataRoot, 'di.db'))
        const now = Date.now()
        db.prepare('INSERT INTO users (id, provider, provider_id, email, display_name, role, spaces, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
            .run('host-owner', 'github', 'host-owner', 'host-owner@example.com', 'Owner', 'admin', '[]', now, now)
        db.close()
        await createSpace(hosting, SPACE)
        await createSpace(following, SPACE)
        for (const server of [hosting, following]) {
            for (const slug of ['lie-a', 'lie-b', 'lie-c']) expect((await api(server, `/api/spaces/${SPACE}/projects`, { method: 'POST', body: { slug, title: slug } })).status).toBe(201)
        }
        const minted = await fetch(`${hosting.baseUrl}/api/spaces/${SPACE}/sync-keys`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: ownerCookie }, body: JSON.stringify({ label: 'lying host', manage: true }) })
        expect(minted.status).toBe(201)
        const key = (await minted.json()).token
        const target = new URL(hosting.baseUrl)
        proxy = http.createServer((req, res) => {
            if (req.method === 'DELETE' && /^\/serverXR\/api\/projects\/[^/]+$/.test(req.url)) {
                req.resume()
                res.writeHead(200, { 'Content-Type': 'application/json' })
                res.end(JSON.stringify({ ok: true, trashed: true }))
                return
            }
            const upstream = http.request({ host: target.hostname, port: target.port, path: req.url, method: req.method, headers: req.headers }, (answer) => {
                res.writeHead(answer.statusCode, answer.headers)
                answer.pipe(res)
            })
            upstream.on('error', () => { res.writeHead(502); res.end() })
            req.pipe(upstream)
        })
        await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve))
        follower = startFollowing({
            local: side({ base: following.baseUrl, spaceId: SPACE, token: API_TOKEN }),
            remote: side({ base: `http://127.0.0.1:${proxy.address().port}/serverXR`, spaceId: SPACE, token: key }),
            log: { warn: message => warned.push(message), info: () => {} },
            onState: () => { passes += 1 }
        })
        await settle('the follow running with its manage key', () => follower.state.status === 'following' && follower.state.key?.scope === 'manage', { timeout: 20_000 })
    })

    afterAll(async () => {
        follower?.stop()
        await new Promise(resolve => (proxy ? proxy.close(resolve) : resolve()))
        await Promise.all([hosting?.stop(), following?.stop()])
    })

    it('says the trash was not confirmed, and keeps the project in this install\'s trash', async () => {
        expect((await api(following, '/api/projects/lie-a', { method: 'DELETE' })).status).toBe(200)
        follower.wake()
        await settle('the follow saying the host did not confirm it', () => warned.some(message => /trash does not list it/.test(message)), { timeout: 15_000 })
        // Two more whole passes: still in the trash here, never restored from a host that "took it out".
        await passesMore(2)
        expect(await inTrash(following, 'lie-a')).toBe(true)
        expect(await live(following, 'lie-a')).toBe(null)
        expect(await live(hosting, 'lie-a')).toBeTruthy()
    })
})

/**
 * An HTTP proxy to `target` that writes down every request, and can rewrite a
 * JSON answer on its way back. The follow cannot tell it from the server.
 */
const startRecordingProxy = async (target, rewrite = null) => {
    const seen = []
    const upstream = new URL(target.baseUrl)
    const server = http.createServer((req, res) => {
        const chunks = []
        req.on('data', chunk => chunks.push(chunk))
        req.on('end', () => {
            const body = Buffer.concat(chunks)
            seen.push({ method: req.method, url: req.url, body: body.toString('utf8') })
            const forward = http.request({ host: upstream.hostname, port: upstream.port, path: req.url, method: req.method, headers: req.headers }, (answer) => {
                const change = rewrite && req.method === 'GET' ? rewrite(req.url) : null
                if (!change || answer.statusCode !== 200) {
                    res.writeHead(answer.statusCode, answer.headers)
                    answer.pipe(res)
                    return
                }
                const parts = []
                answer.on('data', chunk => parts.push(chunk))
                answer.on('end', () => {
                    const changed = Buffer.from(JSON.stringify(change(JSON.parse(Buffer.concat(parts).toString('utf8')))))
                    const headers = { ...answer.headers, 'content-length': String(changed.length) }
                    delete headers.etag
                    res.writeHead(200, headers)
                    res.end(changed)
                })
            })
            forward.on('error', () => { res.destroy() })
            forward.end(body)
        })
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    return {
        baseUrl: `http://127.0.0.1:${server.address().port}${upstream.pathname}`,
        seen,
        stop: () => new Promise(resolve => { server.closeAllConnections?.(); server.close(() => resolve()) })
    }
}

// Follow audit F18: an id the host lists becomes a path on both machines.
// '..' survives encodeURIComponent and new URL dot-normalises it, so
// /api/projects/../ops is /api/ops. A host that lists one makes no request.
describe('a project id the host lists that this server would never make', () => {
    const ROOM = 'dots-room'
    let hosting = null
    let following = null
    let hostProxy = null
    let hereProxy = null
    let follower = null
    const warned = []
    const dotRow = { id: '..', spaceId: ROOM, title: 'Dots', slug: null, visibility: 'public' }

    beforeAll(async () => {
        hosting = await startServer()
        following = await startServer()
        await createSpace(hosting, ROOM)
        await createSpace(following, ROOM)
        const made = await fetch(`${hosting.baseUrl}/api/spaces/${ROOM}/projects`, {
            method: 'POST', headers: authHeaders, body: JSON.stringify({ slug: 'real-piece', title: 'Real' })
        })
        expect(made.status).toBe(201)
        // The host lists '..' live AND in its trash, every time it is asked.
        hostProxy = await startRecordingProxy(hosting, (url) => {
            if (url.startsWith(`/serverXR/api/spaces/${ROOM}/projects`) || url.startsWith('/serverXR/api/trash')) {
                return (payload) => ({ ...payload, projects: [...(payload.projects || []), dotRow] })
            }
            return null
        })
        hereProxy = await startRecordingProxy(following)
        follower = startFollowing({
            local: side({ base: hereProxy.baseUrl, spaceId: ROOM, token: API_TOKEN }),
            remote: side({ base: hostProxy.baseUrl, spaceId: ROOM, token: API_TOKEN }),
            log: { warn: message => warned.push(message), info: () => {} }
        })
        await settle('the real project reaching the follower', async () => (await fetch(`${following.baseUrl}/api/projects/real-piece/ops`, { headers: authHeaders })).status === 200)
        // Two more passes, each of which reads both lists again.
        follower.wake(); await wait(1500)
        follower.wake(); await wait(1500)
    })

    afterAll(async () => {
        follower?.stop()
        await Promise.all([hostProxy?.stop(), hereProxy?.stop()])
        await Promise.all([hosting?.stop(), following?.stop()])
    })

    it('sends no request for it, on either machine, and counts it as refused', () => {
        const all = [...hostProxy.seen, ...hereProxy.seen]
        // The paths '..' turns into once new URL has read them, and the id itself.
        const forDots = all.filter(({ url, body }) => /\/api\/(ops|document|restore)(\?|$)/.test(url)
            || /\/api\/projects\/(\.\.|%2e%2e)/i.test(url)
            || /\/api\/projects(\?|$)/.test(url)
            || /"slug":"\.\."/.test(body))
        expect(forDots.map(({ method, url }) => `${method} ${url}`)).toEqual([])
        // The real project was carried, so the follow did run.
        expect(all.some(({ url }) => url.includes('/api/projects/real-piece/ops'))).toBe(true)
        expect(follower.state.projects.refusedIds['bad id']).toBe(1)
        expect(warned.some(line => /1 bad id/.test(line))).toBe(true)
    })
})
