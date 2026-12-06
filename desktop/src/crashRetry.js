'use strict'
// A crashed page comes back by itself, but not forever. The live Light desk
// holds about 255 MB of state; a reload loop of it OOM-killed the server on
// 2026-11-28. So a tab is loaded again at most 3 times, 1 s, 5 s and 30 s after
// a crash; the next crash shows the offline page with its "Try again" button.
// The count starts again when the page has stayed up for 2 minutes, or when a
// person asks again (Try again, a new address). No Electron import: unit-tested
// in plain Node (test/crash.check.js).

const CRASH_DELAYS_MS = Object.freeze([1000, 5000, 30000])
const STABLE_MS = 120000

// DI_DESKTOP_CRASH_DELAYS_MS="300,600,900" shortens the waits for the smoke
// test. Only 1 to 5 whole numbers from 0 to 60000 are taken; anything else
// gives the default. It can never make the retries endless.
const crashDelaysFrom = (env = {}) => {
    const raw = String(env.DI_DESKTOP_CRASH_DELAYS_MS || '').trim()
    if (!raw) return CRASH_DELAYS_MS
    const parts = raw.split(',').map((x) => x.trim())
    if (parts.length < 1 || parts.length > 5 || !parts.every((x) => /^\d{1,5}$/.test(x))) return CRASH_DELAYS_MS
    const delays = parts.map(Number)
    return delays.every((ms) => ms <= 60000) ? Object.freeze(delays) : CRASH_DELAYS_MS
}

const createCrashRetry = ({ delays = CRASH_DELAYS_MS, stableMs = STABLE_MS, now = Date.now } = {}) => {
    let tries = 0
    let upSince = null
    return {
        // The page crashed: { reload: <ms to wait> } or { offline: true }.
        crashed: () => {
            if (upSince !== null && now() - upSince >= stableMs) tries = 0
            upSince = null
            if (tries >= delays.length) return { offline: true, tries }
            const reload = delays[tries]
            tries += 1
            return { reload, tries }
        },
        // The page finished loading.
        loaded: () => { upSince = now() },
        // A person asked again.
        reset: () => { tries = 0; upSince = null },
        tries: () => tries
    }
}

module.exports = { createCrashRetry, crashDelaysFrom, CRASH_DELAYS_MS, STABLE_MS }
