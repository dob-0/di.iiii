import { describe, expect, it } from 'vitest'
import {
    syncMark,
    FOLLOWER_STALE_MS, STALE_MS, clashesToday, displayName, formatAgo, formatLatency, formatSince, syncLight, syncPanel
} from './syncLight.js'

const NOW = 1_800_000_000_000
const live = (over = {}, files = {}) => ({
    spaceId: 'moxir',
    follows: {
        host: { name: 'show-laptop' }, status: 'following', hostAnswering: true, hostRefused: false, lastAnswerAt: NOW - 1000,
        latencyMs: 120, lastEditAt: NOW - 4000, clashes: 0, clashTimes: [], lastError: null,
        files: { pending: 0, failed: 0, carried: 5, bytesPending: 0, ...files }, ...over
    },
    followers: []
})

describe('the words of the light (the owner-approved sketch)', () => {
    it('SYNCED · SHOW-LAPTOP · 0.1 S when the host answers and nothing is waiting', () => {
        expect(syncLight(live(), NOW)).toEqual({ tone: 'ok', state: 'synced', text: 'SYNCED · SHOW-LAPTOP · 0.1 S', short: 'SYNCED · 0.1 S' })
    })

    it('SHOW-LAPTOP NOT ANSWERING · 2 MIN when the host went silent two minutes ago', () => {
        const status = live({ hostAnswering: false, status: 'waiting', lastAnswerAt: NOW - 120_000 })
        expect(syncLight(status, NOW)).toEqual({ tone: 'warn', state: 'silent', text: 'SHOW-LAPTOP NOT ANSWERING · 2 MIN', short: 'HOST NOT ANSWERING · 2 MIN' })
    })

    it('counts seconds, minutes, hours and days in the light’s own units', () => {
        expect(formatSince(42_000)).toBe('42 S')
        expect(formatSince(120_000)).toBe('2 MIN')
        expect(formatSince(3 * 3600_000)).toBe('3 H')
        expect(formatSince(2 * 86_400_000)).toBe('2 D')
        expect(formatAgo(4000)).toBe('4 s ago')
        expect(formatAgo(120_000)).toBe('2 min ago')
    })

    it('says how fast without rounding a very fast answer up into a claim', () => {
        expect(formatLatency(120)).toBe('0.1 S')
        expect(formatLatency(1234)).toBe('1.2 S')
        expect(formatLatency(12_345)).toBe('12 S')
        expect(formatLatency(12)).toBe('<0.1 S')
        expect(formatLatency(null)).toBeNull()
        expect(syncLight(live({ latencyMs: null }), NOW).text).toBe('SYNCED · SHOW-LAPTOP')
    })

    it('shows no light at all when this install neither follows nor is followed', () => {
        expect(syncLight(null, NOW)).toBeNull()
        expect(syncLight({ follows: null, followers: [] }, NOW)).toBeNull()
        expect(syncLight({ spaceId: 'x' }, NOW)).toBeNull()
    })

    it('names an unnamed machine and cuts a long name', () => {
        expect(displayName('')).toBe('A MACHINE')
        expect(displayName('x'.repeat(60)).length).toBe(24)
        expect(syncLight(live({ host: { name: null } }), NOW).text).toBe('SYNCED · A MACHINE · 0.1 S')
    })
})

describe('"synced" is said in one case only — never while files are still coming', () => {
    it('files still coming: SYNCING, with the count, in both singular and plural', () => {
        expect(syncLight(live({}, { pending: 1 }), NOW).text).toBe('SYNCING · SHOW-LAPTOP · 1 FILE COMING')
        expect(syncLight(live({}, { pending: 3 }), NOW).text).toBe('SYNCING · SHOW-LAPTOP · 3 FILES COMING')
    })

    it('files that could not come are not "synced" either', () => {
        expect(syncLight(live({}, { failed: 2 }), NOW).text).toBe('2 FILES FAILED · SHOW-LAPTOP')
    })

    it('catching up on edits, a pending clash notice, a refused key and a not-yet-answered start are not "synced"', () => {
        expect(syncLight(live({ status: 'catching up' }), NOW).state).toBe('catching-up')
        expect(syncLight(live({ lastError: 'one side replaced a whole scene' }), NOW).state).toBe('attention')
        expect(syncLight(live({ hostRefused: true }), NOW).text).toBe('SHOW-LAPTOP REFUSED THIS MACHINE')
        expect(syncLight(live({ status: 'starting', hostAnswering: null, lastAnswerAt: null }), NOW).text).toBe('CONNECTING · SHOW-LAPTOP')
    })

    it('a host that answered once but has been quiet past the net is NOT ANSWERING even if it never said so', () => {
        const status = live({ lastAnswerAt: NOW - STALE_MS - 1000 })
        expect(syncLight(status, NOW).state).toBe('silent')
    })

    it('over every combination of the inputs, SYNCED appears only when everything is clear', () => {
        let synced = 0
        let checked = 0
        for (const status of ['starting', 'following', 'catching up', 'waiting']) {
            for (const hostAnswering of [null, true, false]) {
                for (const hostRefused of [false, true]) {
                    for (const lastAnswerAgo of [null, 1000, STALE_MS + 1]) {
                        for (const pending of [0, 2]) {
                            for (const failed of [0, 1]) {
                                for (const lastError of [null, 'x']) {
                                    for (const latencyMs of [null, 90]) {
                                        const view = live({
                                            status, hostAnswering, hostRefused, latencyMs, lastError,
                                            lastAnswerAt: lastAnswerAgo === null ? null : NOW - lastAnswerAgo
                                        }, { pending, failed })
                                        const light = syncLight(view, NOW)
                                        checked += 1
                                        const allClear = status === 'following' && hostAnswering === true && !hostRefused
                                            && lastAnswerAgo !== STALE_MS + 1 && pending === 0 && failed === 0 && !lastError
                                        expect(/SYNCED/.test(light.text), JSON.stringify([status, hostAnswering, hostRefused, lastAnswerAgo, pending, failed, lastError])).toBe(allClear)
                                        if (allClear) synced += 1
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
        expect(checked).toBe(4 * 3 * 2 * 3 * 2 * 2 * 2 * 2)
        expect(synced).toBeGreaterThan(0)
    })
})

describe('the host’s light — it cannot know about files or clashes, so it never says "synced"', () => {
    const hosted = (followers) => ({ follows: null, followers })

    it('LIVE · +NAME (or +2 MACHINES) while followers call in: the noun stays, on every width', () => {
        expect(syncLight(hosted([{ machineId: 'm', name: 'team-laptop', seenAt: NOW - 3000 }]), NOW)).toEqual({ tone: 'ok', state: 'shared', text: 'LIVE · +TEAM-LAPTOP', short: 'LIVE · +1 MACHINE' })
        const two = syncLight(hosted([{ machineId: 'a', name: 'team-laptop', seenAt: NOW }, { machineId: 'b', name: 'win', seenAt: NOW }]), NOW)
        expect(two.text).toBe('LIVE · +2 MACHINES')
        // the laptop-wide bar says the same words (review #4 of #1430, S5: "SHARED WITH 2" had no noun)
        expect(two.short).toBe('LIVE · +2 MACHINES')
    })

    it('NAME NOT ANSWERING · 2 MIN once a follower has not called in for longer than it ever waits', () => {
        const light = syncLight(hosted([{ machineId: 'm', name: 'team-laptop', seenAt: NOW - 120_000 }]), NOW)
        expect(light).toEqual({ tone: 'warn', state: 'silent', text: 'TEAM-LAPTOP NOT ANSWERING · 2 MIN', short: '1 MACHINE NOT ANSWERING · 2 MIN' })
        expect(syncLight(hosted([{ machineId: 'm', name: 'team-laptop', seenAt: NOW - FOLLOWER_STALE_MS + 1 }]), NOW).tone).toBe('ok')
        expect(syncLight(hosted([
            { machineId: 'a', name: 'team-laptop', seenAt: NOW - 90_000 }, { machineId: 'b', name: 'win', seenAt: NOW - 60_000 }
        ]), NOW).text).toBe('2 MACHINES NOT ANSWERING')
    })

    it('never contains "synced"', () => {
        for (const seenAgo of [0, 5000, 25_000, 300_000]) {
            expect(syncLight(hosted([{ machineId: 'm', name: 'team-laptop', seenAt: NOW - seenAgo }]), NOW).text).not.toMatch(/SYNCED/)
        }
    })

    it('a machine that both follows and is followed shows the follower’s light', () => {
        const both = { ...live(), followers: [{ machineId: 'm', name: 'team-laptop', seenAt: NOW }] }
        expect(syncLight(both, NOW).text).toBe('SYNCED · SHOW-LAPTOP · 0.1 S')
    })
})

describe('the panel under the light (the sketch’s rows and words)', () => {
    it('lists the host, files still coming and clashes today, with the sketch’s own sentences', () => {
        const day = new Date(NOW); day.setHours(0, 0, 0, 0)
        const status = live({ clashTimes: [day.getTime() - 5000, NOW - 60_000] })
        const panel = syncPanel(status, NOW)
        expect(panel.title).toBe('THIS SPACE IS ALSO ON')
        expect(panel.rows).toEqual([
            ['show-laptop — host', 'live · last edit 4 s ago'],
            ['files still coming', '0'],
            ['clashes today', "1 — host's version kept"]
        ])
        expect(panel.canStopFollowing).toBe(true)
        expect(panel.note).toBeNull()
    })

    it('counts a clash on the viewer’s calendar day only, and not one in the future', () => {
        const day = new Date(NOW); day.setHours(0, 0, 0, 0)
        expect(clashesToday([day.getTime() - 1, day.getTime(), NOW, NOW + 1000], NOW)).toBe(2)
        expect(clashesToday(undefined, NOW)).toBe(0)
    })

    it('when the host is silent it says what happens to edits, in the sketch’s sentence', () => {
        const panel = syncPanel(live({ hostAnswering: false, status: 'waiting', lastAnswerAt: NOW - 120_000 }), NOW)
        expect(panel.rows[0]).toEqual(['show-laptop — host', 'not answering · 2 min'])
        expect(panel.note).toBe('Edits made here wait and cross when show-laptop is back. Nothing is lost; nothing needs doing.')
    })

    it('shows the files that are coming, and the ones that failed', () => {
        expect(syncPanel(live({}, { pending: 3, failed: 1 }), NOW).rows[1]).toEqual(['files still coming', '3 · 1 failed'])
    })

    it('on the host: who follows, live or not, and no "stop following" (it follows nothing)', () => {
        const panel = syncPanel({ follows: null, followers: [{ machineId: 'm', name: 'team-laptop', seenAt: NOW - 3000 }, { machineId: 'n', name: 'win', seenAt: NOW - 300_000 }] }, NOW)
        expect(panel.rows).toEqual([
            ['team-laptop — follows this space', 'live · seen 3 s ago'],
            ['win — follows this space', 'not answering · seen 5 min ago']
        ])
        expect(panel.canStopFollowing).toBe(false)
    })
})

describe('the short form: what the light says when the bar is too full (round 7g of #1430)', () => {
    const hosted = (followers) => ({ follows: null, followers })
    const long = 'machine d in the far back room of the hall'

    it('1 MACHINE NOT ANSWERING · 21 S: the name gives way, what is wrong and for how long stay', () => {
        const light = syncLight(hosted([{ machineId: 'd', name: 'Machine D', seenAt: NOW - 21_000 }, { machineId: 'b', name: 'Machine B', seenAt: NOW }]), NOW)
        expect(light.text).toBe('MACHINE D NOT ANSWERING · 21 S')
        expect(light.short).toBe('1 MACHINE NOT ANSWERING · 21 S')
        expect(syncLight(hosted([{ machineId: 'd', name: long, seenAt: NOW - 21_000 }]), NOW).short).toBe('1 MACHINE NOT ANSWERING · 21 S')
        const two = syncLight(hosted([{ machineId: 'a', name: long, seenAt: NOW - 90_000 }, { machineId: 'b', name: 'win', seenAt: NOW - 60_000 }]), NOW)
        expect(two.text).toBe('2 MACHINES NOT ANSWERING')
        expect(two.short).toBe('2 MACHINES NOT ANSWERING')
    })

    it('every state has a short form, no longer than the full words and never with the name in it', () => {
        const states = [
            live(), live({ hostRefused: true }), live({ hostAnswering: false, lastAnswerAt: NOW - 120_000 }), live({ hostAnswering: null }),
            live({}, { failed: 2 }), live({}, { pending: 3 }), live({ status: 'catching up' }), live({ lastError: 'x' }), live({ status: 'paused' }),
            live({ host: { name: long } }),
            hosted([{ machineId: 'm', name: long, seenAt: NOW }]), hosted([{ machineId: 'a', name: long, seenAt: NOW }, { machineId: 'b', name: 'win', seenAt: NOW }])
        ]
        const shorts = states.map((one) => syncLight(one, NOW))
        expect(shorts.map((l) => l.short)).toEqual([
            'SYNCED · 0.1 S', 'REFUSED THIS MACHINE', 'HOST NOT ANSWERING · 2 MIN', 'CONNECTING',
            '2 FILES FAILED', '3 FILES COMING', 'SYNCING', 'NEEDS A LOOK', 'WAITING',
            'SYNCED · 0.1 S',
            'LIVE · +1 MACHINE', 'LIVE · +2 MACHINES'
        ])
        for (const light of shorts) {
            expect(light.short.length).toBeLessThanOrEqual(light.text.length)
            expect(light.short).not.toMatch(/SHOW-LAPTOP|MACHINE D IN/)
            expect(light.short.length).toBeLessThanOrEqual(26)
        }
    })

    it('the short form says SYNCED only when the full words do', () => {
        for (const one of [live({}, { pending: 1 }), live({}, { failed: 1 }), live({ hostAnswering: false }), live({ lastError: 'x' })]) {
            expect(syncLight(one, NOW).short).not.toMatch(/SYNCED/)
        }
    })
})

describe('the mark: the light\'s last step (round 7h of #1430, review #8 S3)', () => {
    const NOW2 = 1_800_000_000_000
    const hostedAt = (followers) => ({ now: NOW2, follows: null, code: null, followers })
    it('counts the machines not answering, else +N linked; a follower counts its files', () => {
        expect(syncMark(hostedAt([{ machineId: 'd', name: 'x'.repeat(200), seenAt: NOW2 - 31_000 }, { machineId: 'b', seenAt: NOW2 }]), NOW2)).toBe('1')
        expect(syncMark(hostedAt([{ machineId: 'b', seenAt: NOW2 }, { machineId: 'c', seenAt: NOW2 }]), NOW2)).toBe('+2')
        expect(syncMark({ follows: { files: { failed: 2, pending: 5 } } }, NOW2)).toBe('2')
        expect(syncMark({ follows: { files: { pending: 5 } } }, NOW2)).toBe('5')
        expect(syncMark({ follows: { files: {} } }, NOW2)).toBe('')
        expect(syncMark(null, NOW2)).toBe('')
    })
})
