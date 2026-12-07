'use strict'
// Crash retries of a tab (crashRetry.js): capped, with backoff, never a loop.
const test = require('node:test')
const assert = require('node:assert/strict')
const { createCrashRetry, crashDelaysFrom, CRASH_DELAYS_MS, STABLE_MS } = require('../src/crashRetry')

test('a crashed page is loaded again 3 times, 1 s, 5 s, 30 s, then the offline page', () => {
    assert.deepEqual([...CRASH_DELAYS_MS], [1000, 5000, 30000])
    let t = 0
    const r = createCrashRetry({ now: () => t })
    const answers = []
    for (let i = 0; i < 6; i++) { answers.push(r.crashed()); r.loaded(); t += 1000 }
    assert.deepEqual(answers.map((a) => a.reload || 'offline'), [1000, 5000, 30000, 'offline', 'offline', 'offline'])
})

test('a page that crashes before it ever loads still stops after 3', () => {
    const r = createCrashRetry({ now: () => 0 })
    assert.deepEqual([r.crashed(), r.crashed(), r.crashed(), r.crashed()].map((a) => a.reload || 'offline'), [1000, 5000, 30000, 'offline'])
})

test('the count starts again after the page stayed up 2 minutes, or when a person asks again', () => {
    let t = 0
    const r = createCrashRetry({ now: () => t })
    r.crashed(); r.crashed(); r.loaded()
    t += STABLE_MS - 1
    assert.equal(r.crashed().reload, 30000, 'up less than 2 minutes: the count goes on')
    r.loaded()
    t += STABLE_MS
    assert.equal(r.crashed().reload, 1000, 'up 2 minutes: a fresh count')
    r.crashed(); r.crashed()
    assert.equal(r.crashed().offline, true)
    r.reset()
    assert.equal(r.crashed().reload, 1000, 'Try again: a fresh count')
})

test('DI_DESKTOP_CRASH_DELAYS_MS shortens the waits, never makes them endless', () => {
    assert.deepEqual([...crashDelaysFrom({ DI_DESKTOP_CRASH_DELAYS_MS: '300,600,900' })], [300, 600, 900])
    for (const bad of ['', 'x', '1,2,3,4,5,6', '-1', '70000', '1.5', '1,,2', 'Infinity']) {
        assert.equal(crashDelaysFrom({ DI_DESKTOP_CRASH_DELAYS_MS: bad }), CRASH_DELAYS_MS, bad)
    }
    assert.equal(crashDelaysFrom({}), CRASH_DELAYS_MS)
})
