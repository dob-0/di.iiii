// @vitest-environment node
//
// Topic 12 (2026-12-07): every merged change reaches the laptop by itself, but a tick never darkens a
// room in use. The guard reads the desk's own summary; the hand update queues behind a running one.
import { afterEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { deskLit, logFile, readDeskSummary, runAutoUpdate } from './autoupdate.mjs'
import { readState, writeState } from './state.mjs'
import { lockFile, takeUpdateLock, waitForUpdateLock } from './updateLock.mjs'

const homes = []
const makeHome = async (state = {}) => {
    const home = await fsp.mkdtemp(path.join(os.tmpdir(), 'di-desk-'))
    homes.push(home)
    await writeState(home, state)
    return home
}
afterEach(async () => { while (homes.length) await fsp.rm(homes.pop(), { recursive: true, force: true }) })

// The shape GET /light/api/summary gave on aylmo 2026-12-07 17:56 (desk resumed cue 106 after a restart, no rig answering).
const summary = (over = {}) => ({
    master: 255, blackout: false, activeScene: null, chase: { enabled: false },
    layers: [{ id: 'cue', name: 'Cues', on: true, level: 1, lookId: 'reika-v3b-11-mint-lines-mirrored' }],
    cues: { name: '106 27 Mint lines mirrored', autoplay: false, running: true },
    output: { driver: 'artnet', enabled: true, connected: true, answering: 0,
        bus: { status: 'ok', routes: [{ id: 'main', driver: 'artnet', status: 'ok' }, { id: 'u2', driver: 'enttec', status: 'off' }] } },
    ...over
})
const at = new Date('2026-12-07T14:00:00Z')

describe('deskLit — is the light desk lighting a rig', () => {
    it('a held cue with no rig answering is NOT lit (the desk resumes its last cue at every start)', () => {
        expect(deskLit(summary()).lit).toBe(false)
    })
    it('a look on and an Art-Net node answering is lit, and says why in words', () => {
        const r = deskLit(summary({ output: { ...summary().output, answering: 2 } }))
        expect(r.lit).toBe(true)
        expect(r.why).toBe('the light desk is lighting the rig (2 Art-Net nodes answering) (cue 106 27 Mint lines mirrored)')
    })
    it('an open ENTTEC counts as a rig', () => {
        const out = summary().output
        const r = deskLit(summary({ output: { ...out, bus: { routes: [{ driver: 'enttec', status: 'ok' }] } } }))
        expect(r.lit).toBe(true)
        expect(r.why).toContain('an ENTTEC open')
    })
    it('a cue list playing by itself on a rig is lit, even with every layer off', () => {
        const r = deskLit(summary({ layers: [], cues: { name: '3 Wake', autoplay: true, running: true }, output: { ...summary().output, answering: 1 } }))
        expect(r).toEqual({ lit: true, why: 'the light desk is playing its cue list by itself on the rig (1 Art-Net node answering) (cue 3 Wake)' })
    })
    it('a cue list on autoplay with NO rig is not lit (resumed at every start; it would hold updates forever at home)', () => {
        expect(deskLit(summary({ cues: { name: '3 Wake', autoplay: true, running: true } })).lit).toBe(false)
    })
    it('an sACN route that is sending counts as a rig (multicast: nothing ever answers)', () => {
        const r = deskLit(summary({ output: { enabled: true, answering: 0, bus: { routes: [{ driver: 'sacn', status: 'ok' }] } } }))
        expect(r.lit).toBe(true)
        expect(r.why).toContain('sACN sending')
    })
    it('blackout, master at 0, output off, or every layer off is dark even with a rig', () => {
        const rig = { ...summary().output, answering: 3 }
        expect(deskLit(summary({ output: rig, blackout: true })).lit).toBe(false)
        expect(deskLit(summary({ output: rig, master: 0 })).lit).toBe(false)
        expect(deskLit(summary({ output: { ...rig, enabled: false } })).lit).toBe(false)
        expect(deskLit(summary({ output: rig, layers: [{ on: true, level: 0 }, { on: false, level: 1 }] })).lit).toBe(false)
    })
    it('a scene or a chase alone lights the rig too', () => {
        const rig = { ...summary().output, answering: 1 }
        expect(deskLit(summary({ output: rig, layers: [], activeScene: 's1' })).lit).toBe(true)
        expect(deskLit(summary({ output: rig, layers: [], chase: { enabled: true } })).lit).toBe(true)
    })
    it('no desk (null, not an object) is not lit', () => {
        expect(deskLit(null).lit).toBe(false)
        expect(deskLit('x').lit).toBe(false)
    })
})

describe('readDeskSummary', () => {
    const desk = { master: 1, output: { enabled: true } }
    it('asks diiii.localhost on loopback port 80 first (the one link every machine answers; on aylmo a proxy holds 80 and 443)', async () => {
        let asked
        const got = await readDeskSummary({ port: 443, name: 'x.l.diiii.xyz', getLocal: async (o) => { asked = o; return desk }, fetchImpl: async () => { throw new Error('not reached') } })
        expect([asked.host, asked.port, asked.path]).toEqual(['diiii.localhost', 80, '/light/api/summary'])
        expect(got).toEqual(desk)
    })
    it('then the install\'s https name, then loopback on its port; a page that is not a desk summary does not count', async () => {
        const asked = []
        const got = await readDeskSummary({ port: 443, name: 'x.l.diiii.xyz', getLocal: async () => ({ title: 'dev stacks' }),
            fetchImpl: async (url) => { asked.push(url); return url.startsWith('http://127.0.0.1') ? { ok: true, json: async () => desk } : { ok: true, json: async () => ({ html: 1 }) } } })
        expect(asked).toEqual(['https://x.l.diiii.xyz/light/api/summary', 'http://127.0.0.1:443/light/api/summary'])
        expect(got).toEqual(desk)
    })
    it('nothing answers: null, never a throw', async () => {
        expect(await readDeskSummary({ port: 1, getLocal: async () => { throw new Error('ECONNREFUSED') }, fetchImpl: async () => { throw new Error('ECONNREFUSED') } })).toBe(null)
        expect(await readDeskSummary({ port: 1, getLocal: async () => null, fetchImpl: async () => ({ ok: false }) })).toBe(null)
    })
})

describe('the tick waits while the desk is lit', () => {
    it('lit: no update is attempted, one held-live log line, counts kept, exit not failed', async () => {
        const home = await makeHome({ channel: 'dev', version: 'v1', autoupdate: { hubDownRuns: 2, heatSkipRuns: 1, lastUpdate: 'x' } })
        let called = false
        const out = await runAutoUpdate({ home, now: () => at, temp: () => 50,
            desk: async () => summary({ output: { ...summary().output, answering: 1 } }),
            update: async () => { called = true; return { code: 0, output: 'x' } } })
        expect(called).toBe(false)
        expect(out.outcome).toBe('held-live')
        expect(out.failed).toBe(false)
        const lines = fs.readFileSync(logFile(home), 'utf8').trim().split('\n')
        expect(lines).toHaveLength(1)
        expect(lines[0]).toMatch(/held-live channel=dev the light desk is lighting the rig .* installs at the first tick after the desk goes dark/)
        const a = readState(home).autoupdate
        expect([a.lastOutcome, a.hubDownRuns, a.heatSkipRuns, a.lastUpdate]).toEqual(['held-live', 2, 1, 'x'])
    })
    it('held for 6 hours or more: every line says HELD and how long (never quiet), and a real run resets the count', async () => {
        const home = await makeHome({ channel: 'dev', version: 'v1', autoupdate: { liveHeldRuns: 71 } })
        const lit = async () => summary({ output: { ...summary().output, answering: 1 } })
        await runAutoUpdate({ home, now: () => at, temp: () => 50, desk: lit, update: async () => ({ code: 0, output: 'x' }) })
        expect(fs.readFileSync(logFile(home), 'utf8')).toContain('(HELD 6 h — blackout or di update installs it)')
        expect(readState(home).autoupdate.liveHeldRuns).toBe(72)
        await runAutoUpdate({ home, now: () => at, temp: () => 50, desk: async () => summary(), update: async () => ({ code: 0, output: 'v1 → v2' }) })
        expect(readState(home).autoupdate.liveHeldRuns ?? 0).toBe(0)
    })
    it('the desk lit up while the update staged (held-live: from di update --auto): logged as held-live, not as a step-back hold', async () => {
        const home = await makeHome({ channel: 'dev', version: 'v1' })
        const out = await runAutoUpdate({ home, now: () => at, temp: () => 50, desk: async () => summary(),
            update: async () => ({ code: 0, output: 'staging\nheld-live: the light desk is lighting the rig (1 Art-Net node answering) — it lit up while this update was staging' }) })
        expect(out.outcome).toBe('held-live')
    })
    it('dark: the update runs as before', async () => {
        const home = await makeHome({ channel: 'dev', version: 'v1' })
        const out = await runAutoUpdate({ home, now: () => at, temp: () => 50, desk: async () => summary(),
            update: async () => ({ code: 0, output: 'v1 → v2' }) })
        expect(out.outcome).toBe('updated')
    })
    it('no desk reader given (old callers): the update runs as before', async () => {
        const home = await makeHome({ channel: 'dev', version: 'v1' })
        const out = await runAutoUpdate({ home, now: () => at, temp: () => 50, update: async () => ({ code: 0, output: 'v1 → v2' }) })
        expect(out.outcome).toBe('updated')
    })
})

describe('one install queue: a hand update waits, never fails at once', () => {
    it('free lock: taken at once, waited false, onWait never called', async () => {
        const home = await makeHome()
        let told = 0
        const lock = await waitForUpdateLock({ home, onWait: () => { told += 1 } })
        expect(lock.ok).toBe(true)
        expect(lock.waited).toBe(false)
        expect(told).toBe(0)
        await lock.release()
    })
    it('held lock: says once whom it waits for, then takes it when the other install ends', async () => {
        const home = await makeHome()
        const other = await takeUpdateLock({ home })   // this process holds it: alive, same start, so not stale
        expect(other.ok).toBe(true)
        const said = []
        let t = 0
        const sleeps = []
        const ticks = []
        const lock = await waitForUpdateLock({ home, pollMs: 2000, now: () => t,
            onWait: (holder) => said.push(holder?.pid), onTick: (ms) => ticks.push(ms),
            sleep: async (ms) => { sleeps.push(ms); t += ms; if (sleeps.length === 3) await other.release() } })
        expect(lock.ok).toBe(true)
        expect(lock.waited).toBe(true)
        expect(said).toEqual([process.pid])
        expect(sleeps).toEqual([2000, 2000, 2000])
        expect(ticks).toEqual([2000, 4000, 6000])
        expect(fs.existsSync(lockFile(home))).toBe(true)
        await lock.release()
    })
    it('a lock that never frees: gives up after the timeout, ok false, nothing taken', async () => {
        const home = await makeHome()
        const other = await takeUpdateLock({ home })
        let t = 0
        const lock = await waitForUpdateLock({ home, timeoutMs: 10000, pollMs: 4000, now: () => t, sleep: async (ms) => { t += ms } })
        expect(lock.ok).toBe(false)
        expect(lock.waited).toBe(true)
        expect(lock.waitedMs).toBeGreaterThanOrEqual(10000)
        await other.release()
    })
})
