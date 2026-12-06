import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { createMachineHub } = require('./hub.js')

describe('which machines follow a space (the host’s sync light)', () => {
    it('remembers a follower after it went quiet — "not answering for two minutes" needs it', () => {
        let at = 1000
        const hub = createMachineHub({ now: () => at, peerTtlMs: 30_000 })
        hub.noteServer('sample-show', 'machine-aaaa')
        hub.noteFollower('sample-show', 'machine-aaaa', 'show-laptop')
        at += 120_000
        // the hub forgot it as a live server...
        hub.listPeers('sample-show')
        expect(hub.followersOf('sample-show')).toEqual([{ machineId: 'machine-aaaa', name: 'show-laptop', seenAt: 1000 }])
    })

    it('updates last seen and name on each call, newest first, per space', () => {
        let at = 1
        const hub = createMachineHub({ now: () => at })
        hub.noteFollower('sample-show', 'machine-aaaa', 'show-laptop')
        at = 5
        hub.noteFollower('sample-show', 'machine-bbbb', 'team-laptop')
        at = 9
        hub.noteFollower('sample-show', 'machine-aaaa', 'show-laptop')
        expect(hub.followersOf('sample-show').map((one) => [one.machineId, one.seenAt])).toEqual([['machine-aaaa', 9], ['machine-bbbb', 5]])
        expect(hub.followersOf('elsewhere')).toEqual([])
    })

    it('refuses an id that is not a machine id and bounds how many it keeps', () => {
        const hub = createMachineHub({ now: () => 1 })
        expect(hub.noteFollower('sample-show', 'has spaces', 'x')).toBe(false)
        for (let i = 0; i < 40; i += 1) hub.noteFollower('sample-show', `machine-${String(i).padStart(4, '0')}`, null)
        expect(hub.followersOf('sample-show').length).toBeLessThanOrEqual(32)
    })

    it('a follower can be forgotten', () => {
        const hub = createMachineHub({ now: () => 1 })
        hub.noteFollower('sample-show', 'machine-aaaa', 'show-laptop')
        expect(hub.forgetFollower('sample-show', 'machine-aaaa')).toBe(true)
        expect(hub.followersOf('sample-show')).toEqual([])
    })
})
