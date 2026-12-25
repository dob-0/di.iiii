'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { resolveTarget } = require('../src/policy')
const h = require('../src/handlers')
const { createMediaStore } = require('../src/mediaStore')

const { allowed } = resolveTarget([], {})

test('permission request: granted on di, refused elsewhere (frame url wins over page url)', () => {
    const { request } = h.createPermissionHandlers(allowed)
    const run = (perm, requestingUrl, pageUrl = 'https://diiii.xyz/') => {
        let result
        request({ getURL: () => pageUrl }, perm, (v) => { result = v }, { requestingUrl })
        return result
    }
    assert.equal(run('midi', 'https://diiii.xyz/'), true)
    assert.equal(run('midi', 'https://evil.com/', 'https://diiii.xyz/'), false)
    assert.equal(run('notifications', 'https://diiii.xyz/'), false)
})

test('permission check handler follows the same policy', () => {
    const { check } = h.createPermissionHandlers(allowed)
    assert.equal(check(null, 'midiSysex', 'https://diiii.xyz'), true)
    assert.equal(check(null, 'midiSysex', 'https://dev.diiii.xyz'), false, 'a prod window does not trust dev')
    assert.equal(check(null, 'midiSysex', 'https://evil.com'), false)
})

const sources = [{ id: 'screen:0', name: 'Screen 1' }, { id: 'window:1', name: 'Window' }]
const display = (request, over = {}) => new Promise((resolve) => {
    const handler = h.createDisplayMediaHandler({
        allowed,
        getSources: async () => sources,
        choose: async (list) => list[1],
        ...over
    })
    handler(request, resolve)
})

test('screen share: denied for a foreign origin without asking for sources', async () => {
    let asked = false
    assert.equal(await display({ securityOrigin: 'https://evil.com' }, { getSources: async () => { asked = true; return sources } }), null)
    assert.equal(asked, false)
})

test('screen share: always asked, even for one source; cancel and errors deny', async () => {
    assert.deepEqual(await display({ securityOrigin: 'https://diiii.xyz' }), { video: sources[1] })
    // one screen: still a question, never shared without one (review r5)
    let asked = 0
    assert.deepEqual(await display({ securityOrigin: 'https://diiii.xyz' }, { getSources: async () => [sources[0]], choose: async (list) => { asked += 1; return list[0] } }), { video: sources[0] })
    assert.equal(asked, 1, 'one source: asked once')
    assert.equal(await display({ securityOrigin: 'https://diiii.xyz' }, { getSources: async () => [sources[0]], choose: async () => null }), null, 'one source, cancelled: nothing shared')
    assert.equal(await display({ securityOrigin: 'https://diiii.xyz' }, { choose: async () => null }), null)
    assert.equal(await display({ securityOrigin: 'https://diiii.xyz' }, { getSources: async () => { throw new Error('picker closed') } }), null)
    assert.equal(await display({ securityOrigin: 'https://diiii.xyz' }, { getSources: async () => [] }), null)
})

test('screen share: a show window or an unknown window is refused with no question; a normal window is asked, even with one screen', async () => {
    const normal = { isShow: () => false }
    const show = { isShow: () => true }
    // the route (main.js routeShare uses it): fail closed
    assert.equal(h.shareRoute({ from: normal }), 'ask', 'a normal di window: asked')
    assert.equal(h.shareRoute({ from: show }), 'refuse', 'a show screen: refused')
    assert.equal(h.shareRoute({ from: null }), 'refuse', 'the window that asked cannot be told: refused, like a show')
    assert.equal(h.shareRoute({}), 'refuse')
    assert.equal(h.shareRoute({ from: {} }), 'refuse', 'not a di window')
    assert.equal(h.shareRoute({ from: { isShow: () => { throw new Error('gone') } } }), 'refuse', 'a window that throws: refused')
    assert.equal(h.shareRoute({ plain: true, from: null }), 'ask', '--plain: its one window is asked')
    // the handler: one screen, through both paths
    const one = (route) => {
        const seen = { sources: 0, asked: 0 }
        return display({ securityOrigin: 'https://diiii.xyz' }, {
            route,
            getSources: async () => { seen.sources += 1; return [sources[0]] },
            choose: async (list) => { seen.asked += 1; return list[0] }
        }).then((result) => ({ result, ...seen }))
    }
    assert.deepEqual(await one(() => h.shareRoute({ from: null })), { result: null, sources: 0, asked: 0 }, 'unknown window, one screen: refused, no question, no sources read')
    assert.deepEqual(await one(() => h.shareRoute({ from: show })), { result: null, sources: 0, asked: 0 }, 'show window, one screen: refused, no question')
    assert.deepEqual(await one(() => h.shareRoute({ from: normal })), { result: { video: sources[0] }, sources: 1, asked: 1 }, 'normal window, one screen: asked first')
    assert.deepEqual(await one(() => 'normal'), { result: null, sources: 0, asked: 0 }, 'any route but ask is refused')
    assert.deepEqual(await one(() => { throw new Error('boom') }), { result: null, sources: 0, asked: 0 }, 'a route that throws is refused')
})

const fakeContents = () => {
    const listeners = {}
    return {
        listeners,
        on: (name, fn) => { listeners[name] = fn },
        setWindowOpenHandler: (fn) => { listeners.open = fn }
    }
}

test('navigation: off-di links are blocked and sent to the system browser, web and mail only', () => {
    const external = []
    const contents = fakeContents()
    let clock = 0
    h.attachNavigationGuards(contents, { allowed, openExternal: (u) => external.push(u), now: () => clock })
    const click = () => { clock += 1500; contents.listeners['input-event']({}, { type: 'mouseDown' }) }
    const nav = (url, isMainFrame = true) => { const e = { url, isMainFrame, prevented: false, preventDefault() { this.prevented = true } }; contents.listeners['will-navigate'](e); return e.prevented }
    assert.equal(nav('https://diiii.xyz/wiki'), false)
    click()
    assert.equal(nav('https://evil.com/'), true)
    assert.equal(nav('file:///etc/passwd'), true)
    assert.deepEqual(external, ['https://evil.com/'])
    assert.equal(contents.listeners.open({ url: 'https://diiii.xyz/x' }).action, 'allow')
    click()
    assert.equal(contents.listeners.open({ url: 'https://example.org/' }).action, 'deny')
    assert.equal(contents.listeners.open({ url: 'javascript:alert(1)' }).action, 'deny')
    assert.deepEqual(external, ['https://evil.com/', 'https://example.org/'])
    click()
    const redirect = { url: 'https://evil.com/r', isMainFrame: true, prevented: false, preventDefault() { this.prevented = true } }
    contents.listeners['will-redirect'](redirect)
    assert.equal(redirect.prevented, true)
    assert.deepEqual(external, ['https://evil.com/', 'https://example.org/', 'https://evil.com/r'])
})

const gated = () => {
    const external = []
    const logs = []
    const contents = fakeContents()
    const clock = { t: 10000 }
    h.attachNavigationGuards(contents, { allowed, openExternal: (u) => external.push(u), now: () => clock.t, log: (l) => logs.push(l) })
    const click = () => contents.listeners['input-event']({}, { type: 'mouseDown' })
    const open = (url = 'https://example.org/x') => contents.listeners.open({ url }).action
    return { external, logs, clock, click, open }
}

test('external open: a press inside a frame of the page counts as one', () => {
    const external = []
    const contents = fakeContents()
    const ipc = {}
    contents.ipc = { on: (name, fn) => { ipc[name] = fn } }
    h.attachNavigationGuards(contents, { allowed, openExternal: (u) => external.push(u), now: () => 10000, log: () => {} })
    contents.listeners.open({ url: 'https://example.org/script' })
    ipc['di-page-input']()
    contents.listeners.open({ url: 'https://example.org/click' })
    contents.listeners.open({ url: 'https://example.org/again' })
    assert.deepEqual(external, ['https://example.org/click'])
})

test('external open: 3 scripted window.open calls with no input open 0 and log the host once', () => {
    const g = gated()
    for (let i = 0; i < 3; i++) assert.equal(g.open(), 'deny')
    assert.deepEqual(g.external, [])
    assert.equal(g.logs.length, 1)
    assert.match(g.logs[0], /example\.org/)
    assert.doesNotMatch(g.logs[0], /\/x/)
})

test('external open: a click then one window.open opens 1 (the input is used up); input too old opens 0', () => {
    const g = gated()
    g.click()
    g.clock.t += 500
    g.open()
    g.open()
    assert.deepEqual(g.external, ['https://example.org/x'])
    g.clock.t += 5000
    g.open('https://example.org/y')
    assert.deepEqual(g.external, ['https://example.org/x'])
    g.click()
    g.clock.t += 2500
    g.open('https://example.org/z')
    assert.equal(g.external.length, 1, 'a click 2.5 s ago is too old')
    g.click()
    g.clock.t += 100
    g.open('https://example.org/w')
    assert.equal(g.external.length, 2)
})

test('external open: at most 1 per second and 5 per minute', () => {
    const g = gated()
    g.click(); g.open('https://a.test/1')
    g.clock.t += 500; g.click(); g.open('https://a.test/2')
    assert.equal(g.external.length, 1, 'second one inside a second is refused')
    for (let i = 0; i < 4; i++) { g.clock.t += 1100; g.click(); g.open(`https://a.test/n${i}`) }
    assert.equal(g.external.length, 5)
    g.clock.t += 1100; g.click(); g.open('https://a.test/6')
    assert.equal(g.external.length, 5, 'a sixth inside a minute is refused')
    g.clock.t += 60000; g.click(); g.open('https://a.test/7')
    assert.equal(g.external.length, 6, 'a minute later it opens again')
})

test('navigation: a subframe is left alone (navigate and redirect), only the main frame is guarded', () => {
    const external = []
    const contents = fakeContents()
    h.attachNavigationGuards(contents, { allowed, openExternal: (u) => external.push(u) })
    for (const name of ['will-navigate', 'will-redirect']) {
        const e = { url: 'https://evil.com/frame', isMainFrame: false, prevented: false, preventDefault() { this.prevented = true } }
        contents.listeners[name](e)
        assert.equal(e.prevented, false, name)
    }
    assert.deepEqual(external, [])
})

test('window settings keep the sandbox: main.js sets the three flags and never touches webSecurity', () => {
    const src = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8')
    for (const needle of ['contextIsolation: true', 'sandbox: true', 'nodeIntegration: false']) assert.ok(src.includes(needle), needle)
    assert.equal(/webSecurity|allowRunningInsecureContent|no-sandbox/.test(src), false)
})

const mediaSetup = (answers = {}) => {
    const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'di-media-test-'))
    const file = path.join(dir, 'media-permissions.json')
    const store = createMediaStore({ file })
    const asked = []
    const handlers = h.createPermissionHandlers(allowed, {
        mediaStore: store,
        askMedia: async (origin, kinds) => { asked.push(`${origin} ${kinds.join('+')}`); return kinds.every((kind) => answers[kind] ?? true) }
    })
    const request = (details, pageUrl = 'https://diiii.xyz/') => new Promise((resolve) => handlers.request({ getURL: () => pageUrl }, 'media', resolve, details))
    return { dir, file, store, asked, handlers, request }
}

test('media: asked once per origin and kind (names the origin), the answer is kept, camera and microphone are separate', async () => {
    const m = mediaSetup({ microphone: false })
    assert.equal(await m.request({ requestingUrl: 'https://diiii.xyz/p', mediaTypes: ['video'] }), true)
    assert.equal(await m.request({ requestingUrl: 'https://diiii.xyz/q', mediaTypes: ['video'] }), true)
    assert.deepEqual(m.asked, ['https://diiii.xyz camera'])
    assert.equal(await m.request({ requestingUrl: 'https://diiii.xyz/', mediaTypes: ['audio'] }), false)
    assert.equal(await m.request({ requestingUrl: 'https://diiii.xyz/', mediaTypes: ['audio'] }), false)
    assert.deepEqual(m.asked, ['https://diiii.xyz camera', 'https://diiii.xyz microphone'])
    assert.equal(await m.request({ requestingUrl: 'https://diiii.xyz/', mediaTypes: ['video', 'audio'] }), false, 'camera yes + microphone no is a no, and nothing more is asked')
    assert.equal(m.asked.length, 2)
    fs.rmSync(m.dir, { recursive: true, force: true })
})

test('media: camera + microphone is ONE dialog naming both, answered for both kinds', async () => {
    const m = mediaSetup()
    assert.equal(await m.request({ requestingUrl: 'https://diiii.xyz/', mediaTypes: ['video', 'audio'] }), true)
    assert.deepEqual(m.asked, ['https://diiii.xyz camera+microphone'])
    assert.equal(m.store.get('https://diiii.xyz', 'camera'), true)
    assert.equal(m.store.get('https://diiii.xyz', 'microphone'), true)
    const n = mediaSetup({ camera: false })
    const [x, y] = await Promise.all([n.request({ requestingUrl: 'https://diiii.xyz/', mediaTypes: ['video'] }), n.request({ requestingUrl: 'https://diiii.xyz/', mediaTypes: ['video', 'audio'] })])
    assert.deepEqual([x, y], [false, false])
    assert.deepEqual(n.asked, ['https://diiii.xyz camera', 'https://diiii.xyz microphone'], 'a kind already answered is not asked again')
    fs.rmSync(m.dir, { recursive: true, force: true })
    fs.rmSync(n.dir, { recursive: true, force: true })
})

test('media: a null (or other non-object) entry in the store is "never asked": the request is answered and asked again', async () => {
    const m = mediaSetup()
    for (const bad of [null, 'yes', 5, [true]]) {
        fs.writeFileSync(m.file, JSON.stringify({ 'https://diiii.xyz': bad }))
        const fresh = createMediaStore({ file: m.file })
        assert.equal(fresh.get('https://diiii.xyz', 'camera'), undefined, JSON.stringify(bad))
        const asked = []
        const handlers = h.createPermissionHandlers(allowed, { mediaStore: fresh, askMedia: async (o, kinds) => { asked.push(kinds.join('+')); return true } })
        const answer = await Promise.race([
            new Promise((r) => handlers.request({ getURL: () => 'https://diiii.xyz/' }, 'media', r, { requestingUrl: 'https://diiii.xyz/', mediaTypes: ['video'] })),
            new Promise((r) => setTimeout(() => r('no answer'), 1000))
        ])
        assert.equal(answer, true, `callback called for ${JSON.stringify(bad)}`)
        assert.deepEqual(asked, ['camera'])
        assert.equal(handlers.check(null, 'media', 'https://diiii.xyz', { mediaType: 'video' }), true)
    }
    fs.rmSync(m.dir, { recursive: true, force: true })
})

test('media: an unknown type, a non-web origin and a missing dialog are refused without asking', async () => {
    const m = mediaSetup()
    assert.equal(await m.request({ requestingUrl: 'file:///etc/passwd', mediaTypes: ['video'] }, 'file:///etc/passwd'), false)
    assert.equal(await m.request({ requestingUrl: 'https://diiii.xyz/', mediaTypes: [] }), false)
    assert.equal(await m.request({ requestingUrl: 'https://diiii.xyz/' }), false)
    assert.deepEqual(m.asked, [])
    const bare = h.createPermissionHandlers(allowed)
    assert.equal(await new Promise((r) => bare.request({ getURL: () => 'https://diiii.xyz/' }, 'media', r, { requestingUrl: 'https://diiii.xyz/', mediaTypes: ['video'] })), false)
    fs.rmSync(m.dir, { recursive: true, force: true })
})

test('media: two calls at once show one dialog; a throwing dialog is a no and is not remembered', async () => {
    const m = mediaSetup()
    const [a, b] = await Promise.all([1, 2].map(() => m.request({ requestingUrl: 'https://diiii.xyz/', mediaTypes: ['video'] })))
    assert.deepEqual([a, b, m.asked.length], [true, true, 1])
    const failing = h.createPermissionHandlers(allowed, { mediaStore: m.store, askMedia: async () => { throw new Error('boom') } })
    const r = await new Promise((res) => failing.request({ getURL: () => 'https://diiii.xyz/' }, 'media', res, { requestingUrl: 'https://diiii.xyz/', mediaTypes: ['audio'] }))
    assert.equal(r, false)
    fs.rmSync(m.dir, { recursive: true, force: true })
})

test('media: a show page is refused with no question and nothing kept, even when its address is already allowed', async () => {
    const m = mediaSetup()
    // the address is allowed from a normal window first
    assert.equal(await m.request({ requestingUrl: 'https://diiii.xyz/', mediaTypes: ['video', 'audio'] }), true)
    assert.deepEqual(m.asked, ['https://diiii.xyz camera+microphone'])
    const before = fs.readFileSync(m.file, 'utf8')
    const showPage = { getURL: () => 'https://diiii.xyz/t/show' }
    const why = []
    const handlers = h.createPermissionHandlers(allowed, {
        mediaStore: m.store,
        askMedia: async () => { throw new Error('a show page is never asked') },
        refuse: (contents, kind) => { why.push(kind); return contents === showPage }
    })
    const ask = (contents, types) => new Promise((resolve) => handlers.request(contents, 'media', resolve, { requestingUrl: 'https://diiii.xyz/t/show', mediaTypes: types }))
    assert.equal(await ask(showPage, ['video']), false, 'camera refused for the show page')
    assert.equal(await ask(showPage, ['audio']), false, 'microphone refused for the show page')
    assert.equal(handlers.check(showPage, 'media', 'https://diiii.xyz', { securityOrigin: 'https://diiii.xyz', mediaType: 'video' }), false, 'the check is a no for the show page')
    assert.equal(handlers.check({ getURL: () => 'https://diiii.xyz/' }, 'media', 'https://diiii.xyz', { securityOrigin: 'https://diiii.xyz', mediaType: 'video' }), true, 'a normal page keeps its yes')
    assert.equal(fs.readFileSync(m.file, 'utf8'), before, 'nothing kept for the show page')
    assert.deepEqual(why, ['request', 'request', 'check', 'check'])
    // a refuse that throws refuses
    const broken = h.createPermissionHandlers(allowed, { mediaStore: m.store, askMedia: async () => true, refuse: () => { throw new Error('gone') } })
    assert.equal(await new Promise((resolve) => broken.request({ getURL: () => 'https://diiii.xyz/' }, 'media', resolve, { requestingUrl: 'https://diiii.xyz/', mediaTypes: ['video'] })), false)
    assert.equal(broken.check(null, 'media', 'https://diiii.xyz', { securityOrigin: 'https://diiii.xyz', mediaType: 'video' }), false)
    fs.rmSync(m.dir, { recursive: true, force: true })
})

test('media refusal (main.js refuseMedia): an unknown window and a show window are refused; a normal di window and --plain are asked', () => {
    const win = (show) => ({ isShow: () => show })
    assert.equal(h.mediaRefusedFor(null), true, 'not a di window (a pop-out, an output, unknown): refused, fails closed')
    assert.equal(h.mediaRefusedFor(undefined), true, 'unknown')
    assert.equal(h.mediaRefusedFor(win(true)), true, 'a show window: refused')
    assert.equal(h.mediaRefusedFor(win(false)), false, 'a normal di window: asked')
    assert.equal(h.mediaRefusedFor(null, { plain: true }), false, '--plain: one window, asked')
    assert.equal(h.mediaRefusedFor(win(true), { plain: true }), false, '--plain has no show mode')
    // main.js decides through this rule (not a copy of it)
    const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8')
    assert.match(main, /const refuseMedia = \(contents, why\) => \{\s+const from = plain \? null : ofContents\(contents\)\s+if \(!mediaRefusedFor\(from, \{ plain \}\)\) return false/)
})

test('media: the check handler answers only from a stored yes; forgetting the answers makes it a no again', async () => {
    const m = mediaSetup({ microphone: false })
    const check = (type, origin = 'https://diiii.xyz') => m.handlers.check(null, 'media', origin, { securityOrigin: origin, mediaType: type, isMainFrame: true })
    assert.equal(check('video'), false, 'never asked is a no')
    await m.request({ requestingUrl: 'https://diiii.xyz/', mediaTypes: ['video'] })
    await m.request({ requestingUrl: 'https://diiii.xyz/', mediaTypes: ['audio'] })
    assert.equal(check('video'), true)
    assert.equal(check('audio'), false, 'a stored no is a no')
    assert.equal(check('unknown'), false, 'unknown type needs both')
    assert.equal(check('video', 'https://evil.com'), false)
    m.store.clear()
    assert.equal(check('video'), false)
    assert.equal(m.asked.length, 2)
    await m.request({ requestingUrl: 'https://diiii.xyz/', mediaTypes: ['video'] })
    assert.equal(m.asked.length, 3, 'asked again after forgetting')
    fs.rmSync(m.dir, { recursive: true, force: true })
})

test('media store: one JSON file, atomic write (no temp left), survives a restart, a corrupt file reads as empty', () => {
    const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'di-media-store-'))
    const file = path.join(dir, 'sub', 'media-permissions.json')
    const a = createMediaStore({ file })
    assert.equal(a.get('https://diiii.xyz', 'camera'), undefined)
    a.set('https://diiii.xyz', 'camera', true)
    a.set('https://diiii.xyz', 'microphone', false)
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { 'https://diiii.xyz': { camera: true, microphone: false } })
    assert.deepEqual(fs.readdirSync(path.dirname(file)), ['media-permissions.json'])
    const b = createMediaStore({ file })
    assert.equal(b.get('https://diiii.xyz', 'camera'), true)
    assert.equal(b.get('https://diiii.xyz', 'microphone'), false)
    assert.throws(() => b.set('https://diiii.xyz', 'screen', true))
    fs.writeFileSync(file, '{not json')
    assert.equal(createMediaStore({ file }).get('https://diiii.xyz', 'camera'), undefined)
    assert.equal(createMediaStore({ file }).get('constructor', 'camera'), undefined)
    fs.rmSync(dir, { recursive: true, force: true })
})

test('menu: File has an item that forgets the camera and microphone answers', () => {
    const { buildMenuTemplate } = require('../src/menu')
    let forgot = 0
    const item = buildMenuTemplate({ isMac: false, onForgetMedia: () => { forgot++ } })[0].submenu.find((i) => /Forget camera and microphone/.test(i.label || ''))
    assert.ok(item)
    item.click()
    assert.equal(forgot, 1)
})

test('offline page: served through the app scheme (not file://), only its two files, query carries the address', () => {
    const { offlineUrl, serveOffline } = require('../src/offlineProtocol')
    const url = offlineUrl('https://diiii.xyz/', -105)
    assert.match(url, /^di-offline:\/\/app\/offline\.html\?target=https%3A%2F%2Fdiiii\.xyz%2F&code=-105$/)
    const read = (name) => Buffer.from(`bytes of ${name}`)
    assert.equal(serveOffline(url, read).status, 200)
    assert.equal(serveOffline(url, read).type, 'text/html; charset=utf-8')
    assert.equal(serveOffline('di-offline://app/offline.js', read).type, 'text/javascript; charset=utf-8')
    for (const bad of ['di-offline://app/main.js', 'di-offline://app/../src/policy.js', 'di-offline://app/', 'file:///etc/passwd', 'di-offline://app/constructor']) {
        assert.equal(serveOffline(bad, read).status, 404, bad)
    }
    assert.equal(serveOffline('not a url', read).status, 400)
    for (const name of ['offline.html', 'offline.js']) assert.ok(fs.existsSync(path.join(__dirname, '../src', name)), name)
})

test('media dialog: the detail names a place the person can see (drawn tab menu in the di window, File in --plain)', () => {
    const { mediaDialogDetail, buildMenuTemplate } = require('../src/menu')
    for (const isMac of [true, false]) {
        // the di window has no menu row (review r3): the drawn tab menu
        assert.equal(mediaDialogDetail(isMac, { drawn: true }), 'Your answer is remembered for this address. To be asked again: right-click a tab, then Forget camera & mic answers.', `drawn, isMac ${isMac}`)
        assert.ok(!/File >|View >|Go >/.test(mediaDialogDetail(isMac, { drawn: true })))
        assert.equal(mediaDialogDetail(isMac), 'Your answer is remembered for this address. To be asked again: File > Forget camera and microphone answers.', `isMac ${isMac}`)
        const file = buildMenuTemplate({ isMac }).find((top) => top.label === 'File')
        assert.ok(file.submenu.some((item) => item.label === 'Forget camera and microphone answers'), `the item is in File, isMac ${isMac}`)
    }
    const src = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8')
    assert.ok(src.includes("detail: mediaDialogDetail(process.platform === 'darwin', { drawn: !plain })"), 'main.js uses it, drawn unless --plain')
    // the drawn item exists: the toolbar's tab menu sends forgetMedia, the window clears the store
    const bar = fs.readFileSync(path.join(__dirname, '../src/chrome/toolbar.js'), 'utf8')
    assert.ok(bar.includes("label: 'Forget camera & mic answers'") && bar.includes("hover: 'Forget camera and microphone answers: each address asks again next time'") && bar.includes("bar.send('forgetMedia')"), 'toolbar.js: the drawn row')
    assert.ok(fs.readFileSync(path.join(__dirname, '../src/diWindow.js'), 'utf8').includes("case 'forgetMedia': onForgetMedia()"), 'diWindow.js acts on it')
    // no words anywhere a person reads point into the hidden menu row
    for (const rel of ['../README.md', '../src/chrome/toolbar.js', '../src/chrome/toolbar.html', '../src/offline.html', '../src/offline.js']) {
        const words = fs.readFileSync(path.join(__dirname, rel), 'utf8')
        assert.ok(!/\b(File|View|Go|Edit|Window) > /.test(words), `${rel} names no hidden-menu path`)
    }
})

test('offline page: brand tokens, display weight 700, no raw colours, no font fetch', () => {
    const html = fs.readFileSync(path.join(__dirname, '../src/offline.html'), 'utf8')
    const rules = html.slice(html.indexOf('* { border-radius'), html.indexOf('</style>'))
    assert.match(rules, /h1 \{[^}]*font-weight: 700/)
    assert.equal(/#[0-9a-fA-F]{3,6}\b|rgba?\(/.test(rules), false, 'no raw colour outside the :root tokens')
    assert.equal(/@font-face|@import|url\(|https?:\/\//.test(html), false, 'no font or network fetch')
})

// Owner 2026-12-21 (N11015): "build the di app to full that we not have any limit on it".
test('full browser: a tab that may open the web keeps any http/https page inside; the rest still goes out', () => {
    const external = []
    const contents = fakeContents()
    let clock = 0
    h.attachNavigationGuards(contents, { allowed, openExternal: (u) => external.push(u), now: () => clock, webOk: () => true, openTab: (u) => external.push(`tab ${u}`) })
    const click = () => { clock += 1500; contents.listeners['input-event']({}, { type: 'mouseDown' }) }
    const nav = (url, kind = 'will-navigate') => { const e = { url, isMainFrame: true, prevented: false, preventDefault() { this.prevented = true } }; contents.listeners[kind](e); return e.prevented }
    assert.equal(nav('https://mail.google.com/'), false, 'a web page opens inside')
    assert.equal(nav('https://accounts.google.com/signin', 'will-redirect'), false, 'and its redirect too (the black Gmail page, N10965)')
    assert.equal(nav('http://example.org/'), false)
    click()
    assert.equal(nav('file:///etc/passwd'), true, 'not a web page: still blocked')
    assert.equal(nav('https://user:pw@example.org/'), true, 'an address with a password in it: still blocked')
    assert.equal(contents.listeners.open({ url: 'https://example.org/blocked', disposition: 'foreground-tab' }).action, 'deny', 'no click or key: blocked (a popup blocker)')
    click()
    assert.equal(contents.listeners.open({ url: 'https://example.org/n', disposition: 'foreground-tab' }).action, 'deny', 'a plain new tab becomes a tab')
    assert.equal(contents.listeners.open({ url: 'https://example.org/again', disposition: 'foreground-tab' }).action, 'deny', 'one per press: the second is blocked')
    click()
    assert.equal(contents.listeners.open({ url: 'https://accounts.google.com/o', disposition: 'new-window', features: 'width=500,height=600' }).action, 'allow', 'a sign-in popup on a click is its own window')
    click()
    assert.equal(contents.listeners.open({ url: 'mailto:a@b.c' }).action, 'deny')
    assert.deepEqual(external, ['https://user:pw@example.org/', 'tab https://example.org/n', 'mailto:a@b.c'], 'a password address goes out as before')
})

test('full browser: webOk false or throwing keeps the di-only rule (show window, toolbar, --plain, unknown)', () => {
    for (const webOk of [() => false, () => { throw new Error('x') }, () => 'yes', undefined]) {
        const external = []
        const contents = fakeContents()
        h.attachNavigationGuards(contents, { allowed, openExternal: (u) => external.push(u), now: () => 5000, ...(webOk ? { webOk } : {}) })
        contents.listeners['input-event']({}, { type: 'mouseDown' })
        const e = { url: 'https://mail.google.com/', isMainFrame: true, prevented: false, preventDefault() { this.prevented = true } }
        contents.listeners['will-navigate'](e)
        assert.equal(e.prevented, true)
        assert.deepEqual(external, ['https://mail.google.com/'])
    }
})

test('full browser permissions: other sites get full screen, pointer lock, copy; never MIDI, notifications or camera without asking', () => {
    const { request, check } = h.createPermissionHandlers(allowed)
    const run = (perm, requestingUrl) => { let r; request({ getURL: () => requestingUrl }, perm, (v) => { r = v }, { requestingUrl }); return r }
    for (const perm of ['fullscreen', 'pointerLock', 'clipboard-sanitized-write']) {
        assert.equal(run(perm, 'https://example.org/'), true, perm)
        assert.equal(check(null, perm, 'https://example.org'), true, perm)
    }
    for (const perm of ['notifications', 'geolocation', 'midi', 'midiSysex']) assert.equal(run(perm, 'https://example.org/'), false, perm)
    assert.equal(run('fullscreen', 'file:///x'), false)
    assert.equal(run('midi', 'https://diiii.xyz/'), true, 'di keeps MIDI with no question')
})

test('full browser permissions: another site asks for camera and for MIDI by name, once, and the answer is kept', async () => {
    const m = mediaSetup({ midi: false })
    assert.equal(await m.request({ requestingUrl: 'https://meet.example.org/r', mediaTypes: ['video'] }, 'https://meet.example.org/r'), true)
    assert.equal(m.handlers.check(null, 'media', 'https://meet.example.org', { mediaType: 'video' }), true)
    const midi = (perm) => new Promise((r) => m.handlers.request({ getURL: () => 'https://synth.example.org/' }, perm, r, { requestingUrl: 'https://synth.example.org/' }))
    assert.equal(await midi('midi'), false)
    assert.equal(await midi('midiSysex'), true, 'sysex is its own question (it can change firmware)')
    assert.equal(await midi('midi'), false, 'the MIDI answer is kept: not asked again')
    assert.deepEqual(m.asked, ['https://meet.example.org camera', 'https://synth.example.org midi', 'https://synth.example.org midiSysex'])
    assert.equal(m.handlers.check(null, 'midi', 'https://synth.example.org'), false)
    m.store.set('https://synth.example.org', 'midi', true)
    assert.equal(m.handlers.check(null, 'midi', 'https://synth.example.org'), true)
    fs.rmSync(m.dir, { recursive: true, force: true })
})

test('full browser: screen share from another site is asked when web is on, refused when off (--plain)', async () => {
    const asked = []
    const on = await display({ securityOrigin: 'https://meet.example.org' }, { web: true, choose: async (list) => { asked.push('asked'); return list[0] } })
    assert.deepEqual(on, { video: sources[0] })
    const off = await display({ securityOrigin: 'https://meet.example.org' }, { choose: async () => { asked.push('off asked'); return sources[0] } })
    assert.equal(off, null)
    assert.deepEqual(asked, ['asked'])
})

test('full browser: a di page framed by another site gets only what any site gets (MIDI asked, no free sysex)', async () => {
    const m = mediaSetup()
    const framed = (perm, top = 'https://other.example.org/', url = 'https://diiii.xyz/frame') => new Promise((r) => m.handlers.request({ getURL: () => top }, perm, r, { requestingUrl: url }))
    assert.equal(await framed('midiSysex'), false, 'refused: not granted silently, and a frame of another origin asks nothing')
    assert.equal(await framed('midi', 'https://diiii.xyz/', 'https://other.example.org/frame'), false, 'another site framed in di: refused, no question')
    assert.equal(await new Promise((r) => m.handlers.request({ getURL: () => 'https://other.example.org/' }, 'media', r, { requestingUrl: 'https://third.example.org/f', mediaTypes: ['video'] })), false, 'a framed site gets no camera question')
    assert.deepEqual(m.asked, [], 'nothing was asked')
    assert.equal(m.handlers.check(null, 'midi', 'https://diiii.xyz', { embeddingOrigin: 'https://other.example.org' }), false, 'no MIDI for the framed di page')
    m.store.set('https://diiii.xyz', 'camera', true)
    assert.equal(m.handlers.check(null, 'media', 'https://diiii.xyz', { mediaType: 'video', embeddingOrigin: 'https://other.example.org' }), false, 'the stored camera yes is not shown to a di frame in another site')
    assert.equal(m.handlers.check(null, 'media', 'https://diiii.xyz', { mediaType: 'video' }), true, 'di itself keeps it')
    assert.equal(m.handlers.check(null, 'midi', 'https://diiii.xyz', { embeddingOrigin: 'https://diiii.xyz' }), true, 'di in di keeps MIDI')
    assert.equal(m.handlers.check(null, 'midi', 'https://diiii.xyz'), true)
    fs.rmSync(m.dir, { recursive: true, force: true })
})
