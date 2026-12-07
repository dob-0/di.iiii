import { describe, expect, it } from 'vitest'
import { NOT_ANSWERING_MS, notAnsweringMachines, silentFor } from './answering.js'
import { FOLLOWER_STALE_MS, syncLight } from './syncLight.js'
import { MACHINE_TYPE, installationCount, installationCountText, installationEyebrow, isJoinedRecently } from '../project/installation/installation.js'

// One rule for "not answering" (round 7h of #1430, review #8 S1): the light, the
// card and the count read the same answer through the same rule, so at any
// moment they say the same thing.
const NOW = 1_800_000_000_000
const machine = (id, extra = {}) => ({ id: `machine-${id}`, typeId: MACHINE_TYPE, label: id, values: { machineId: id, online: true, joinedAt: NOW - 60_000, portDefs: [], ...extra } })
const nodes = [machine('a'), machine('b'), machine('c'), machine('d')]
const status = (dSeenAgo) => ({ now: NOW, follows: null, code: null, followers: [
    { machineId: 'b', name: 'Machine B', seenAt: NOW - 1000 },
    { machineId: 'c', name: 'Machine C', seenAt: NOW - 2000 },
    { machineId: 'd', name: 'Machine D', seenAt: NOW - dSeenAgo }
] })
const read = (st) => {
    const quiet = notAnsweringMachines(st, NOW)
    const d = nodes[3]
    return {
        light: syncLight(st, NOW),
        card: installationEyebrow(d, NOW, quiet),
        joined: isJoinedRecently(d, NOW, quiet),
        count: installationCountText(installationCount(nodes, 'a', quiet))
    }
}

describe('one rule for not answering', () => {
    it('is the light\'s own threshold', () => {
        expect(FOLLOWER_STALE_MS).toBe(NOT_ANSWERING_MS)
        expect(silentFor(NOW - NOT_ANSWERING_MS, NOW)).toBeNull()
        expect(silentFor(NOW - NOT_ANSWERING_MS - 1, NOW)).toBe(NOT_ANSWERING_MS + 1)
        expect(silentFor(undefined, NOW)).toBeNull()
    })

    it('lists the silent machines, longest first', () => {
        const st = { followers: [{ machineId: 'x', seenAt: NOW - 25_000 }, { machineId: 'y', seenAt: NOW - 90_000 }, { machineId: 'z', seenAt: NOW - 3000 }] }
        expect([...notAnsweringMachines(st, NOW).entries()]).toEqual([['y', 90_000], ['x', 25_000]])
        expect(notAnsweringMachines(null, NOW).size).toBe(0)
    })

    it('light, card and count agree on each side of the threshold (the 12 s of review #8 S1 included)', () => {
        // Answering: the light is LIVE, Machine D's card is joined, 4 machines.
        const before = read(status(NOT_ANSWERING_MS))
        expect(before.light.state).toBe('shared')
        expect(before.card).toBe('machine · joined 1 min ago')
        expect(before.joined).toBe(true)
        expect(before.count).toBe('4 machines')
        // One millisecond past it, and at 31 s (the picture of review #8): all three say it.
        for (const ago of [NOT_ANSWERING_MS + 1, 31_000, 120_000]) {
            const after = read(status(ago))
            expect(after.light.state).toBe('silent')
            expect(after.light.text).toMatch(/^MACHINE D NOT ANSWERING · /)
            expect(after.card).toBe('machine · not answering')
            expect(after.joined).toBe(false)
            expect(after.count).toBe('3 machines')
        }
    })

    it('the card keeps the light\'s words after the presence let the machine go', () => {
        const quiet = notAnsweringMachines(status(45_000), NOW)
        expect(installationEyebrow(machine('d', { online: false }), NOW, quiet)).toBe('machine · not answering')
        // A machine that is not a follower keeps the presence's word.
        expect(installationEyebrow(machine('e', { online: false }), NOW, quiet)).toBe('machine · not linked now')
    })
})
