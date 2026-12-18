'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const p = require('../src/policy')

test('default target is the public address, channel prod', () => {
    const t = p.resolveTarget([], {})
    assert.equal(t.url, 'https://diiii.xyz/')
    assert.equal(t.channel, 'prod')
})

test('--dev and --local pick their addresses and channels', () => {
    assert.deepEqual([p.resolveTarget(['--dev'], {}).origin, p.resolveTarget(['--dev'], {}).channel], ['https://dev.diiii.xyz', 'dev'])
    assert.deepEqual([p.resolveTarget(['--local'], {}).origin, p.resolveTarget(['--local'], {}).channel], ['http://diiii.localhost', 'local'])
})

test('--url (both spellings) and DI_DESKTOP_URL give the one test channel, flags beat env', () => {
    const a = p.resolveTarget(['--url', 'http://127.0.0.1:5173/x'], {})
    const b = p.resolveTarget(['--url=http://127.0.0.1:5173/y'], {})
    assert.equal(a.channel, 'test')
    // two dev copies are the same test app, not two
    assert.equal(p.resolveTarget(['--url', 'http://a.diiii.localhost/'], {}).channel, p.resolveTarget(['--url', 'http://b.diiii.localhost/'], {}).channel)
    assert.equal(a.channel, b.channel)
    assert.equal(p.resolveTarget([], { DI_DESKTOP_URL: 'http://127.0.0.1:5173' }).channel, a.channel)
    assert.equal(p.resolveTarget(['--dev'], { DI_DESKTOP_URL: 'http://127.0.0.1:5173' }).channel, 'dev')
    assert.equal(p.resolveTarget(['--url', 'https://diiii.xyz/wiki'], {}).channel, 'prod')
})

test('bad or conflicting input is an error, never a silent pick', () => {
    for (const argv of [['--dev', '--local'], ['--url'], ['--url', 'file:///etc/passwd'], ['--url', 'javascript:alert(1)'], ['--url', 'https://u:p@diiii.xyz']]) {
        assert.ok(p.resolveTarget(argv, {}).error, JSON.stringify(argv))
    }
})

test('allowed origins: a window trusts its own target only, exact match', () => {
    const PROD = 'https://diiii.xyz/a'
    const DEV = 'https://dev.diiii.xyz'
    const LOCAL = 'http://diiii.localhost/s'
    const CUSTOM = 'http://127.0.0.1:5173/z'
    const cases = [
        [[], { yes: [PROD], no: [DEV, LOCAL, CUSTOM] }],
        [['--dev'], { yes: [DEV], no: [PROD, LOCAL, CUSTOM] }],
        [['--local'], { yes: [LOCAL], no: [PROD, DEV, CUSTOM] }],
        [['--url', 'http://127.0.0.1:5173'], { yes: [CUSTOM], no: [PROD, DEV, LOCAL] }]
    ]
    for (const [argv, { yes, no }] of cases) {
        const t = p.resolveTarget(argv, {})
        for (const ok of yes) assert.ok(p.isAllowedUrl(ok, t.allowed), `${argv} trusts ${ok}`)
        for (const bad of no) assert.equal(p.isAllowedUrl(bad, t.allowed), false, `${argv} must not trust ${bad}`)
        assert.equal(t.allowed.size, 1, `${argv}: one trusted origin`)
    }
    const t = p.resolveTarget([], {})
    for (const no of ['https://diiii.xyz.evil.com', 'http://diiii.xyz', 'https://evil.com', 'http://127.0.0.1:5174', 'file:///etc/passwd', 'about:blank', 'not a url', '', undefined]) assert.equal(p.isAllowedUrl(no, t.allowed), false, String(no))
})

test('permissions: only the named ones, only on allowed origins', () => {
    const { allowed } = p.resolveTarget([], {})
    for (const perm of ['midi', 'midiSysex']) {
        assert.equal(p.isPermissionGranted(perm, 'https://diiii.xyz', allowed), true, perm)
        assert.equal(p.isPermissionGranted(perm, 'https://evil.com', allowed), false, perm)
        assert.equal(p.isPermissionGranted(perm, 'file:///x.html', allowed), false, perm)
    }
    for (const perm of ['geolocation', 'notifications', 'openExternal', 'hid', 'usb', 'serial', 'clipboard-read', 'media', 'unknown']) {
        assert.equal(p.isPermissionGranted(perm, 'https://diiii.xyz', allowed), false, perm)
    }
})

test('external schemes: web and mail only', () => {
    for (const ok of ['https://a.b', 'http://a.b', 'mailto:a@b.c']) assert.equal(p.canOpenExternal(ok), true, ok)
    for (const no of ['file:///etc/passwd', 'javascript:1', 'smb://x', 'ms-msdt:x', 'data:text/html,x', '']) assert.equal(p.canOpenExternal(no), false, no)
})

test('DevTools port: off by default, valid ports only', () => {
    assert.equal(p.resolveCdpPort({}), null)
    assert.equal(p.resolveCdpPort({ DI_DESKTOP_CDP: '' }), null)
    assert.deepEqual(p.resolveCdpPort({ DI_DESKTOP_CDP: '9333' }), { port: 9333 })
    for (const bad of ['80', '70000', 'abc', '9333.5']) assert.ok(p.resolveCdpPort({ DI_DESKTOP_CDP: bad }).error, bad)
})

test('DevTools port guard: packaged macOS and Windows refuse it, Linux keeps it, the force switch tightens', () => {
    const asks = [{ env: { DI_DESKTOP_CDP: '9333' } }, { argv: ['--remote-debugging-port=9333'] }, { argv: ['--remote-debugging-pipe'] }]
    for (const ask of asks) {
        for (const platform of ['darwin', 'win32']) {
            assert.match(p.refuseCdp({ ...ask, isPackaged: true, platform }), /does not open a debugging port/, `${platform} ${JSON.stringify(ask)}`)
            assert.equal(p.refuseCdp({ ...ask, isPackaged: false, platform }), null, 'unpackaged dev run keeps it')
        }
        assert.equal(p.refuseCdp({ ...ask, isPackaged: true, platform: 'linux' }), null, 'Linux (CI) keeps its port')
        assert.match(p.refuseCdp({ ...ask, isPackaged: true, platform: 'linux', env: { ...ask.env, DI_DESKTOP_REFUSE_CDP: '1' } }), /debugging port/, 'forced on')
    }
    assert.equal(p.refuseCdp({ isPackaged: true, platform: 'darwin' }), null, 'no port asked, nothing to refuse')
    assert.equal(p.refuseCdp({ isPackaged: true, platform: 'darwin', env: { DI_DESKTOP_CDP: '' } }), null)
})

test('DevTools port guard: any switch spelling Chromium accepts is refused', () => {
    for (const arg of ['-remote-debugging-port=9333', '--REMOTE-Debugging-Port=9333', '-remote-debugging-pipe', '--Remote-Debugging-Pipe']) {
        assert.match(p.refuseCdp({ argv: [arg], isPackaged: true, platform: 'win32' }), /debugging port/, arg)
    }
    assert.match(p.refuseCdp({ argv: ['/remote-debugging-port=9333'], isPackaged: true, platform: 'win32' }), /debugging port/, '/x on win32')
    assert.match(p.refuseCdp({ argv: ['-x'], hasSwitch: (n) => n === 'remote-debugging-port', isPackaged: true, platform: 'darwin' }), /debugging port/, "Chromium's own parser")
    assert.equal(p.refuseCdp({ argv: ['--remote-debugging-portal'], isPackaged: true, platform: 'win32' }), null, 'a longer name is another switch')
})

test('build stamp: CI file, test double, none', () => {
    const fs = require('node:fs')
    const os = require('node:os')
    const path = require('node:path')
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'di-build-')), 'build.json')
    fs.writeFileSync(f, JSON.stringify({ commit: 'abc', time: '2026-12-18T20:00:00Z' }))
    assert.deepEqual(p.readBuild({ env: {}, file: f }), { commit: 'abc', time: '2026-12-18T20:00:00Z' })
    assert.deepEqual(p.readBuild({ env: { DI_DESKTOP_BUILD: '{"commit":"x","time":"2026-12-19T00:00:00Z"}' }, file: f }).commit, 'x')
    assert.equal(p.readBuild({ env: {}, file: f + '.none' }), null)
    assert.equal(p.readBuild({ env: { DI_DESKTOP_BUILD: '{"time":"not a time"}' } }), null)
})

test('takeover: a newer main app replaces the running one; the same or older is handed over', () => {
    const old = { commit: 'a', time: '2026-12-18T19:00:00Z' }
    const neu = { commit: 'b', time: '2026-12-18T20:00:00Z' }
    const wish = (build, url = 'http://diiii.localhost/') => ({ build, url, exe: '/x/di.AppImage', args: ['--local'] })
    const o = 'http://diiii.localhost'
    assert.equal(p.takeoverOf({ channel: 'local', mine: old, wish: wish(neu), mineOrigin: o }).take, true)
    assert.equal(p.takeoverOf({ channel: 'local', mine: neu, wish: wish(old), mineOrigin: o }).take, false)
    assert.equal(p.takeoverOf({ channel: 'local', mine: neu, wish: wish(neu), mineOrigin: o }).take, false)
    assert.equal(p.takeoverOf({ channel: 'local', mine: null, wish: wish(neu), mineOrigin: o }).take, true, 'a stamped build beats one from the source tree')
    assert.equal(p.takeoverOf({ channel: 'local', mine: old, wish: wish(null), mineOrigin: o }).take, false)
    // a live desk or a show: never replaced, said so
    const held = p.takeoverOf({ channel: 'local', mine: old, wish: wish(neu), mineOrigin: o, held: true })
    assert.equal(held.take, false)
    assert.match(held.why, /was not started/)
    // an older app as the new start (no exe in its wish): handed over as before
    assert.equal(p.takeoverOf({ channel: 'local', mine: old, wish: { url: o }, mineOrigin: o }).take, false)
})

test('takeover: each new test start replaces the test app; the same one again is handed over', () => {
    const b = { commit: 'a', time: '2026-12-18T19:00:00Z' }
    const w = (build, url) => ({ build, url, exe: '/x/di.AppImage', args: ['--url', url] })
    const o = 'http://one.diiii.localhost'
    assert.equal(p.takeoverOf({ channel: 'test', mine: b, wish: w(b, 'http://two.diiii.localhost/'), mineOrigin: o }).take, true, 'another address')
    assert.equal(p.takeoverOf({ channel: 'test', mine: b, wish: w({ commit: 'c', time: '2026-12-18T18:00:00Z' }, o + '/'), mineOrigin: o }).take, true, 'another build, even an older one')
    assert.equal(p.takeoverOf({ channel: 'test', mine: b, wish: w(b, o + '/space/x'), mineOrigin: o }).take, false, 'same build, same address')
    assert.equal(p.takeoverOf({ channel: 'test', mine: null, wish: w(null, o + '/'), mineOrigin: o }).take, false, 'two starts from the source tree')
    assert.equal(p.takeoverOf({ channel: 'test', mine: b, wish: w(b, 'http://two.diiii.localhost/'), mineOrigin: o, held: true }).take, false)
})
