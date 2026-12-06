// @vitest-environment node

import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { onThisMachine } = require('./onThisMachine.js')

// main-desk holds 198.51.100.20 on the wifi and 192.0.2.10 on the tailnet (both documentation addresses, RFC 5737: never one of ours).
const interfaces = {
    lo: [{ address: '127.0.0.1' }, { address: '::1' }],
    wlan0: [{ address: '198.51.100.20' }],
    tailscale0: [{ address: '192.0.2.10' }]
}

describe('is the browser on this machine', () => {
    it('loopback, through a local proxy or not, is this machine', () => {
        expect(onThisMachine({ ip: '127.0.0.1' }, { interfaces })).toBe(true)
        expect(onThisMachine({ ip: '::ffff:127.0.0.1' }, { interfaces })).toBe(true)
        expect(onThisMachine({ ip: '::1' }, { interfaces })).toBe(true)
    })

    it("one of this machine's own addresses is this machine (the front door on :443)", () => {
        expect(onThisMachine({ ip: '192.0.2.10' }, { interfaces })).toBe(true)
        expect(onThisMachine({ ip: '::ffff:198.51.100.20' }, { interfaces })).toBe(true)
    })

    it('another computer is away, and so is a request with no address', () => {
        expect(onThisMachine({ ip: '192.0.2.20' }, { interfaces })).toBe(false)
        expect(onThisMachine({ ip: '198.51.100.31' }, { interfaces })).toBe(false)
        expect(onThisMachine({}, { interfaces })).toBe(false)
    })
})
