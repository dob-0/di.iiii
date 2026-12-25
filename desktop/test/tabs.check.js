'use strict'
// The di window's tabs (tabs.js), the toolbar's scheme (appProtocol.js), the
// copy family of the allow-list (policy.js) and the menu of the di window.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const p = require('../src/policy')
const t = require('../src/tabs')
const { serveApp, FILES, TOOLBAR_URL } = require('../src/appProtocol')
const { buildMenuTemplate, SHOW_TOOLBAR_LABEL } = require('../src/menu')
const { PAGE_PREFERENCES } = require('../src/diWindow')

const LOCAL = 'http://diiii.localhost'

test('allow-list: a local di trusts its dev copies, <tree>.diiii.localhost, and nothing more', () => {
    const { allowed } = p.resolveTarget(['--local'], {})
    for (const ok of ['http://diiii.localhost/x', 'http://landing-signature.diiii.localhost/', 'http://a.diiii.localhost/light/', 'http://a1-b2.diiii.localhost']) {
        assert.ok(p.isAllowedUrl(ok, allowed), ok)
    }
    for (const no of ['https://landing.diiii.localhost/', 'http://a.b.diiii.localhost/', 'http://-a.diiii.localhost/', 'http://a-.diiii.localhost/',
        'http://a.diiii.localhost:8080/', 'http://diiii.localhost.evil.com/', 'http://evildiiii.localhost/', 'http://a.diiii.localhost.evil.com/',
        'https://diiii.xyz/', 'https://dev.diiii.xyz/', 'http://127.0.0.1/', 'file:///etc/passwd', 'not a url']) {
        assert.equal(p.isAllowedUrl(no, allowed), false, no)
    }
    assert.equal(allowed.copies, 'http://*.diiii.localhost')
    assert.equal(allowed.has('http://a.diiii.localhost/path'), false, 'an origin, never a whole URL')
    assert.equal(allowed.has(undefined), false)
})

test('allow-list: prod, dev and any other address trust no copies (the family is for a local di only)', () => {
    for (const argv of [[], ['--dev'], ['--url', 'http://127.0.0.1:5173'], ['--url', 'https://landing.diiii.xyz']]) {
        const { allowed } = p.resolveTarget(argv, {})
        assert.equal(allowed.copies, null, String(argv))
        for (const no of ['http://landing.diiii.localhost/', 'https://dev.diiii.xyz/', 'https://x.diiii.xyz/']) {
            if (argv[0] === '--dev' && no === 'https://dev.diiii.xyz/') continue
            assert.equal(p.isAllowedUrl(no, allowed), false, `${argv} ${no}`)
        }
    }
    // the same local di on another port keeps the port for its copies
    const port = p.resolveTarget(['--url', 'http://diiii.localhost:5180'], {}).allowed
    assert.ok(port.has('http://tree.diiii.localhost:5180'))
    assert.equal(port.has('http://tree.diiii.localhost'), false)
})

test('--plain and DI_DESKTOP_PLAIN=1 give the plain window; the default is the toolbar', () => {
    assert.equal(p.resolvePlain([], {}), false)
    assert.equal(p.resolvePlain(['--plain'], {}), true)
    assert.equal(p.resolvePlain([], { DI_DESKTOP_PLAIN: '1' }), true)
    assert.equal(p.resolvePlain([], { DI_DESKTOP_PLAIN: '0' }), false)
    assert.equal(p.resolveTarget(['--plain', '--local'], {}).origin, LOCAL, '--plain does not change the address')
    const plainLocal = p.resolveTarget(['--plain', '--local'], {}).allowed
    assert.equal(plainLocal.copies, null, '--plain trusts its own address only, as before')
    assert.equal(p.isAllowedUrl('http://tree.diiii.localhost/', plainLocal), false)
})

test('copy: <tree>.diiii.localhost next to a local di, dev.diiii.xyz next to local or prod; your di is never a copy', () => {
    assert.equal(t.copyName('http://landing-signature.diiii.localhost/', LOCAL), 'landing-signature')
    assert.equal(t.copyName('http://diiii.localhost/light/', LOCAL), null)
    assert.equal(t.copyName('https://dev.diiii.xyz/', LOCAL), 'dev')
    assert.equal(t.copyName('https://dev.diiii.xyz/', 'https://diiii.xyz'), 'dev')
    assert.equal(t.copyName('https://dev.diiii.xyz/', 'https://dev.diiii.xyz'), null, 'the dev tier is not a copy of itself')
    assert.equal(t.copyName('http://landing.diiii.localhost/', 'https://diiii.xyz'), null)
    assert.equal(t.copyName('https://diiii.xyz/', LOCAL), null)
    assert.equal(t.copyName('nonsense', LOCAL), null)
})

test('live desk: /light on the window\'s own address, never on a copy or a look-alike path', () => {
    assert.ok(t.isLiveDesk('http://diiii.localhost/light', LOCAL))
    assert.ok(t.isLiveDesk('http://diiii.localhost/light/?x=1', LOCAL))
    assert.ok(t.isLiveDesk('https://diiii.xyz/light/desk', 'https://diiii.xyz'))
    for (const no of ['http://diiii.localhost/lights', 'http://diiii.localhost/', 'http://tree.diiii.localhost/light/', 'https://dev.diiii.xyz/light/']) assert.equal(t.isLiveDesk(no, LOCAL), false, no)
})

test('titles drop the trailing " — di.iiii"; an empty title shows the host', () => {
    assert.equal(t.tabTitle('Spaces — di.iiii', 'http://diiii.localhost/s'), 'Spaces')
    assert.equal(t.tabTitle('Wiki - di.iiii', ''), 'Wiki')
    assert.equal(t.tabTitle('di.iiii — public spaces on the open web', ''), 'di.iiii — public spaces on the open web')
    assert.equal(t.tabTitle('', 'http://diiii.localhost/x'), 'diiii.localhost')
})

test('address: the copy\'s name is the white part on a copy, the whole host on your di', () => {
    assert.deepEqual(t.addressParts('http://landing-signature.diiii.localhost/', LOCAL), { before: '', bright: 'landing-signature', after: '.diiii.localhost/', whole: 'landing-signature.diiii.localhost/' })
    assert.deepEqual(t.addressParts('http://diiii.localhost/light/', LOCAL), { before: '', bright: 'diiii.localhost', after: '/light/', whole: 'diiii.localhost/light/' })
    assert.equal(t.addressParts('https://dev.diiii.xyz/a?b#c', LOCAL).bright, 'dev.diiii.xyz')
})

test('address box input: full addresses, paths on your di, bare hosts; anything else is nothing', () => {
    assert.equal(t.addressFromInput('http://a.diiii.localhost/x', LOCAL), 'http://a.diiii.localhost/x')
    assert.equal(t.addressFromInput('/light/', LOCAL), 'http://diiii.localhost/light/')
    assert.equal(t.addressFromInput('tree.diiii.localhost/s', LOCAL), 'http://tree.diiii.localhost/s')
    assert.equal(t.addressFromInput('localhost:5173', LOCAL), 'http://localhost:5173/')
    assert.equal(t.addressFromInput('example.com', LOCAL), 'https://example.com/')
    for (const no of ['', '  ', 'two words', 'javascript:alert(1)', 'file:///etc/passwd', 'word']) assert.equal(t.addressFromInput(no, LOCAL), null, no)
})

test('keys: the window\'s own keys; Ctrl+Shift+B folds the toolbar; other keys stay with the page', () => {
    const k = (key, mods = {}, isMac = false) => t.keyAction({ type: 'keyDown', key, control: false, meta: false, alt: false, shift: false, ...mods }, isMac)
    assert.equal(k('B', { control: true, shift: true }), 'toggleBar')
    assert.equal(k('b', { meta: true, shift: true }, true), 'toggleBar')
    assert.equal(k('b'), null, 'B alone is the studio box select')
    assert.equal(k('b', { control: true }), null)
    assert.equal(k('r', { control: true }), 'reload')
    assert.equal(k('F5'), 'reload')
    assert.equal(k('ArrowLeft', { alt: true }), 'back')
    assert.equal(k('ArrowRight', { alt: true }), 'forward')
    assert.equal(k('[', { meta: true }, true), 'back')
    assert.equal(k('w', { control: true }), 'closeTab')
    assert.equal(k('F4', { control: true }), 'closeTab')
    assert.equal(k('t', { control: true }), 'newTab')
    assert.equal(k('l', { control: true }), 'focusAddress')
    assert.equal(k('q', { control: true }), 'quit')
    assert.equal(k('ArrowLeft'), null)
    assert.equal(k('a', { control: true }), null)
    assert.equal(t.keyAction({ type: 'keyUp', key: 'F5' }), null)
})

const home = `${LOCAL}/`
const model = () => t.createTabs({ mainOrigin: LOCAL, homeUrl: home })

test('tab model: open, switch, close; closing the open tab shows its neighbour; the last close leaves none', () => {
    const m = model()
    const a = m.open()
    const b = m.open('http://tree.diiii.localhost/')
    const c = m.open(`${LOCAL}/spaces`)
    assert.equal(m.activeId(), c)
    assert.ok(m.activate(a))
    assert.equal(m.activate(99), false)
    assert.equal(m.close(a), b, 'closing the open first tab opens the next one')
    assert.equal(m.close(c), b)
    assert.equal(m.close(b), null)
    assert.deepEqual(m.ids(), [])
    assert.equal(m.close(b), false)
})

test('tab model view: copy mark, tag words, address parts, the live desk first in the row', () => {
    const m = model()
    m.open(`${LOCAL}/spaces`)
    m.titled(1, 'Spaces — di.iiii')
    const copy = m.open('http://landing-signature.diiii.localhost/')
    m.titled(copy, 'di.iiii — public spaces on the open web')
    m.open(`${LOCAL}/light/`, { activate: false })
    m.titled(3, 'Light')
    const v = m.view()
    assert.deepEqual(v.tabs.map((tab) => [tab.title, tab.copy, tab.live, tab.locked, tab.active]), [
        ['Light', false, true, true, false],
        ['Spaces', false, false, false, false],
        ['di.iiii — public spaces on the open web', true, false, false, true]
    ])
    assert.equal(v.open.tag.short, 'dev copy')
    assert.equal(v.open.tag.rest, " · your di's data")
    assert.equal(v.open.address.bright, 'landing-signature')
    assert.equal(v.tabs[0].hover, 'Light · your di, the live desk · locked')
    assert.equal(v.tabs[2].hover, "di.iiii — public spaces on the open web · dev copy · landing-signature · your di's data")
    assert.equal(v.tabs[1].hover, 'Spaces — di.iiii · your di')
    m.activate(1)
    assert.equal(m.view().open.tag, null, 'your di carries no amber')
})

test('lock: the live desk refuses reload, back, forward, close, quit and the address box until unlocked', () => {
    const m = model()
    const desk = m.open(`${LOCAL}/light/`)
    m.navigated(desk, `${LOCAL}/light/`, { canBack: true, canForward: true })
    for (const action of t.LOCKED_REFUSES) assert.equal(m.allows(action, desk), false, action)
    assert.equal(m.allows('toggleBar', desk), true, 'folding the toolbar is not refused')
    assert.equal(m.allows('focusAddress', desk), false, 'the address key takes no focus on the locked desk')
    assert.equal(m.allows('newTab', desk), true)
    assert.equal(m.close(desk), false)
    const view = m.view().open
    assert.deepEqual([view.locked, view.canBack, view.canForward, view.canReload], [true, false, false, false])
    // another tab may close; quit asks every tab
    const other = m.open(`${LOCAL}/spaces`)
    assert.equal(m.allows('reload', other), true)
    assert.equal(m.allows('quit'), false)
    assert.equal(m.close(other), desk)
    // unlocking ends the lock; leaving the desk and coming back locks it again
    assert.ok(m.unlock(desk))
    assert.equal(m.unlock(desk), false)
    assert.equal(m.allows('reload', desk), true)
    assert.equal(m.allows('quit'), true)
    m.navigated(desk, `${LOCAL}/light/scene`)
    assert.equal(m.isLocked(desk), false, 'moving inside the desk keeps it unlocked')
    m.navigated(desk, `${LOCAL}/spaces`)
    m.navigated(desk, `${LOCAL}/light/`)
    assert.equal(m.isLocked(desk), true, 'back on the desk: locked again')
})

test('lock: a copy\'s Light desk and the dev tier\'s are not locked (only your di\'s live desk)', () => {
    const m = model()
    const copy = m.open('http://tree.diiii.localhost/light/')
    assert.equal(m.isLocked(copy), false)
    assert.equal(m.view().tabs[0].live, false)
})

test('toolbar scheme: only its own files, with a CSP that allows only itself', () => {
    const read = (name) => fs.readFileSync(path.join(__dirname, '../src/chrome', name))
    assert.equal(TOOLBAR_URL, 'di-app://chrome/toolbar.html')
    for (const name of Object.keys(FILES)) {
        const r = serveApp(`di-app://chrome/${name}`, read)
        assert.equal(r.status, 200, name)
        assert.match(r.headers['content-security-policy'], /default-src 'none'/)
    }
    for (const bad of ['di-app://chrome/preload.js', 'di-app://chrome/../main.js', 'di-app://other/toolbar.html', 'di-offline://chrome/toolbar.html', 'di-app://chrome/', 'nope']) {
        assert.notEqual(serveApp(bad, read).status, 200, bad)
    }
})

test('toolbar page: token colours only, no remote fetch, page text drawn as text (no innerHTML)', () => {
    const dir = path.join(__dirname, '../src/chrome')
    const css = fs.readFileSync(path.join(dir, 'toolbar.css'), 'utf8')
    const js = fs.readFileSync(path.join(dir, 'toolbar.js'), 'utf8')
    const html = fs.readFileSync(path.join(dir, 'toolbar.html'), 'utf8')
    const rootEnd = css.indexOf('}', css.indexOf(':root'))
    assert.deepEqual(css.slice(rootEnd).match(/#[0-9a-f]{3,8}\b|rgba?\(/gi) || [], [], 'colours only from the tokens in :root')
    assert.equal(/https?:\/\//.test((css + js + html).replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '')), false, 'no remote address')
    assert.equal(/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(js), false)
    assert.match(css, /\.tabs\{height:28px/)
    assert.match(css, /\.tools\{height:36px/)
})

test('di window: pages keep the sandbox flags; the toolbar takes actions only from its own page', () => {
    assert.deepEqual({ ...PAGE_PREFERENCES }, { contextIsolation: true, sandbox: true, nodeIntegration: false })
    const src = fs.readFileSync(path.join(__dirname, '../src/diWindow.js'), 'utf8')
    assert.ok(src.includes('({ ...PAGE_PREFERENCES, preload: path.join(__dirname, \'pageInput.js\'), nodeIntegrationInSubFrames: true })'))
    const preload = fs.readFileSync(path.join(__dirname, '../src/pageInput.js'), 'utf8')
    assert.equal(/contextBridge|ipcRenderer\.(on|invoke)/.test(preload), false)
    assert.ok(src.includes('event.sender !== toolbar.webContents'))
    assert.equal(/webSecurity|allowRunningInsecureContent|nodeIntegration: true|sandbox: false|contextIsolation: false/.test(src), false)
})

test('menu of the di window: its items go through the tab actions; the plain menu is unchanged', () => {
    const calls = []
    const items = (template) => template.flatMap((top) => top.submenu || [])
    const di = items(buildMenuTemplate({ isMac: false, actions: (name) => calls.push(name) }))
    for (const label of ['New tab', 'Close tab', 'Reload', 'Force reload', SHOW_TOOLBAR_LABEL, 'Back', 'Forward', 'Quit']) {
        const item = di.find((i) => i.label === label)
        assert.ok(item, label)
        item.click()
    }
    assert.deepEqual(calls, ['newTab', 'closeTab', 'reload', 'forceReload', 'toggleBar', 'back', 'forward', 'quit'])
    assert.equal(di.find((i) => i.label === SHOW_TOOLBAR_LABEL).accelerator, 'CmdOrCtrl+Shift+B')
    const plain = items(buildMenuTemplate({ isMac: false }))
    assert.ok(plain.some((i) => i.role === 'reload'))
    assert.ok(plain.some((i) => i.role === 'quit'))
    assert.equal(plain.some((i) => i.label === 'New tab'), false)
})

test('window.open in the di window: a plain new tab becomes a tab; pop-outs and outputs stay windows', () => {
    const h = require('../src/handlers')
    let handler
    const opened = []
    const contents = { on: () => {}, setWindowOpenHandler: (f) => { handler = f } }
    const { allowed } = p.resolveTarget([], {})
    h.attachNavigationGuards(contents, { allowed, openExternal: () => {}, openTab: (u) => opened.push(u) })
    const di = 'https://diiii.xyz/x'
    assert.deepEqual(handler({ url: di, disposition: 'foreground-tab', frameName: '', features: '' }), { action: 'deny' })
    assert.deepEqual(opened, [di])
    assert.deepEqual(handler({ url: di, disposition: 'new-window', frameName: '', features: 'width=800,height=600' }), { action: 'allow' }, 'pop-out')
    assert.deepEqual(handler({ url: di, disposition: 'foreground-tab', frameName: 'di-output-1', features: '' }), { action: 'allow' }, 'named output')
    assert.equal(opened.length, 1)
})

test('window.open with only noopener/noreferrer is a tab (how di pages open a file); size, popup or a name is a window', () => {
    const h = require('../src/handlers')
    let handler
    const opened = []
    const contents = { on: () => {}, setWindowOpenHandler: (f) => { handler = f } }
    const { allowed } = p.resolveTarget(['--url', 'http://diiii.localhost/research/p/all-files'], {})
    h.attachNavigationGuards(contents, { allowed, openExternal: () => {}, openTab: (u) => opened.push(u) })
    const file = 'http://diiii.localhost/serverXR/api/spaces/s1/assets/abc123'
    // window.open(url, '_blank', 'noopener,noreferrer'): src/SelectableObject.jsx, ViewPanel.jsx, StudioEditor.jsx
    for (const features of ['noopener,noreferrer', 'noopener', 'noreferrer', ' noopener , noreferrer ', 'NOOPENER', 'noopener=yes']) {
        assert.deepEqual(handler({ url: file, disposition: 'foreground-tab', frameName: '', features }), { action: 'deny' }, `"${features}" opens a tab`)
    }
    assert.deepEqual(handler({ url: file, disposition: 'background-tab', frameName: '', features: 'noopener' }), { action: 'deny' }, 'a background tab too')
    assert.equal(opened.length, 7)
    assert.ok(opened.every((u) => u === file))
    // pop-outs and outputs stay windows
    for (const [disposition, frameName, features, why] of [
        ['new-window', '', 'noopener,width=800,height=600', 'a size'],
        ['foreground-tab', '', 'noopener,left=0', 'a place'],
        ['new-window', '', 'popup=yes', 'popup=yes'],
        ['new-window', '', 'popup', 'popup'],
        ['foreground-tab', 'di-output-1', 'noopener', 'a frame name'],
        ['new-window', '', 'noopener', 'a new-window disposition']
    ]) assert.deepEqual(handler({ url: file, disposition, frameName, features }), { action: 'allow' }, `${why}: a window`)
    assert.equal(opened.length, 7, 'no tab for a pop-out')
    assert.equal(h.opensAsTab({ disposition: 'foreground-tab', frameName: '', features: '' }), true)
    assert.equal(h.opensAsTab({ disposition: 'foreground-tab', frameName: '', features: 'noopener,noreferrer' }), true)
    assert.equal(h.opensAsTab({ disposition: 'foreground-tab', frameName: '', features: 'width=400' }), false)
    assert.equal(h.opensAsTab(), false)
})

test('pop-out window: Ctrl+W (Ctrl+F4, Cmd+W) closes it and is kept from the menu; other keys pass', () => {
    const h = require('../src/handlers')
    const on = {}
    const contents = { on: (name, f) => { on[name] = f }, setWindowOpenHandler: () => {} }
    const { allowed } = p.resolveTarget([], {})
    h.attachNavigationGuards(contents, { allowed, openExternal: () => {}, openTab: () => {} })
    const keys = {}
    const closed = []
    const child = { isDestroyed: () => false, close: () => closed.push(1), setMenuBarVisibility: () => {}, webContents: { on: (name, f) => { keys[name] = f } } }
    on['did-create-window'](child, {})
    assert.equal(typeof keys['before-input-event'], 'function', 'the pop-out listens for its close key')
    const press = (input) => { const e = { prevented: false, preventDefault() { this.prevented = true } }; keys['before-input-event'](e, { type: 'keyDown', ...input }); return e.prevented }
    assert.equal(press({ key: 'r', control: true }), false, 'Ctrl+R is the page\'s')
    assert.deepEqual(closed, [])
    assert.equal(press({ key: 'w', control: true }), true, 'Ctrl+W is kept from the menu (no di tab behind it closes)')
    assert.deepEqual(closed, [1], 'Ctrl+W closed the pop-out')
    assert.equal(press({ key: 'F4', control: true }), true)
    assert.deepEqual(closed, [1, 1])
    const mac = []
    const macKey = h.closeKeyFor({ isDestroyed: () => false, close: () => mac.push(1) }, true)
    macKey({ preventDefault: () => {} }, { type: 'keyDown', key: 'w', meta: true })
    assert.deepEqual(mac, [1], 'Cmd+W on macOS')
    const gone = h.closeKeyFor({ isDestroyed: () => true, close: () => assert.fail('closed a destroyed window') }, false)
    gone({ preventDefault: () => {} }, { type: 'keyDown', key: 'w', control: true })
})

test('a named output window (projector, perform screen) does not close on a stray Ctrl+W', () => {
    const h = require('../src/handlers')
    const on = {}
    const contents = { on: (name, f) => { on[name] = f }, setWindowOpenHandler: () => {} }
    const { allowed } = p.resolveTarget([], {})
    h.attachNavigationGuards(contents, { allowed, openExternal: () => {}, openTab: () => {} })
    const keys = {}
    const output = { isDestroyed: () => false, close: () => assert.fail('an output closed on Ctrl+W'), setMenuBarVisibility: () => {}, webContents: { on: (name, f) => { keys[name] = f } } }
    on['did-create-window'](output, { url: 'https://diiii.xyz/x', frameName: 'di-map-out-1' })
    assert.equal(keys['before-input-event'], undefined, 'no close key on a named output window')
})

test('pop-out window: no File Edit View row, not even with Alt; every window the page opens', () => {
    const h = require('../src/handlers')
    const on = {}
    let handler
    const contents = { on: (name, f) => { on[name] = f }, setWindowOpenHandler: (f) => { handler = f } }
    const { allowed } = p.resolveTarget([], {})
    h.attachNavigationGuards(contents, { allowed, openExternal: () => {}, openTab: () => {} })
    // a pop-out (size features) is allowed as its own window ...
    assert.deepEqual(handler({ url: 'https://diiii.xyz/x', disposition: 'new-window', frameName: '', features: 'width=800,height=600' }), { action: 'allow' })
    // ... and the window Electron makes for it has its menu row hidden at once
    assert.equal(typeof on['did-create-window'], 'function', 'the guard hooks every window the page creates')
    const calls = []
    const popout = { autoHideMenuBar: true, isDestroyed: () => false, setMenuBarVisibility: (v) => calls.push(v) }
    on['did-create-window'](popout, { url: 'https://diiii.xyz/x', frameName: 'di-output-1' })
    assert.deepEqual(calls, [false], 'setMenuBarVisibility(false)')
    assert.equal(popout.autoHideMenuBar, false, 'Alt does not bring the row back')
    // a gone window or one with no menu row (macOS) is left alone, no throw
    assert.equal(h.hideMenuRow({ isDestroyed: () => true, setMenuBarVisibility: () => assert.fail('destroyed') }), false)
    assert.equal(h.hideMenuRow({}), false)
    assert.equal(h.hideMenuRow(null), false)
})

test('no trap: the menu has "Unlock the live desk", which unlocks every locked tab, open or not', () => {
    const { UNLOCK_LABEL } = require('../src/menu')
    const calls = []
    const view = buildMenuTemplate({ isMac: false, actions: (name) => calls.push(name) }).find((top) => top.label === 'View')
    const item = view.submenu.find((x) => x.label === UNLOCK_LABEL)
    assert.ok(item, 'View > Unlock the live desk')
    item.click()
    assert.deepEqual(calls, ['unlockDesk'])
    assert.equal(buildMenuTemplate({ isMac: false }).find((top) => top.label === 'View').submenu.some((x) => x.label === UNLOCK_LABEL), false, 'the plain menu is unchanged')
    const m = t.createTabs({ mainOrigin: LOCAL, homeUrl: `${LOCAL}/` })
    const desk = m.open(`${LOCAL}/light/`)
    m.open(`${LOCAL}/spaces`)
    assert.equal(m.anyLocked(), true)
    assert.equal(m.allows('quit'), false)
    assert.equal(m.unlockAll(), 1)
    assert.equal(m.isLocked(desk), false)
    assert.equal(m.allows('quit'), true)
    assert.equal(m.unlockAll(), 0)
})

test('scratch copy: the tag says "dev copy · SCRATCH data, thrown away" when the copy\'s page tag says scratch', () => {
    const m = t.createTabs({ mainOrigin: LOCAL, homeUrl: `${LOCAL}/` })
    const copy = m.open('http://space-test.diiii.localhost/space/perform/night-2026-11-28?layout=touch&quality=high')
    assert.equal(m.view().open.tag.rest, " · your di's data", 'until the page says otherwise')
    assert.equal(m.setCopyMode(copy, 'scratch'), true)
    assert.equal(m.setCopyMode(copy, 'scratch'), false, 'no change, no redraw')
    assert.equal(m.view().open.tag.rest, ' · SCRATCH data, thrown away')
    assert.equal(m.view().open.tag.hover, 'dev copy · space-test · SCRATCH data, thrown away')
    assert.match(m.view().tabs[0].hover, /SCRATCH data, thrown away$/)
    assert.equal(m.setCopyMode(copy, '<b>x</b>'), true, 'an unknown word is no mode')
    assert.equal(m.view().open.tag.rest, " · your di's data")
    m.setCopyMode(copy, 'scratch')
    m.navigated(copy, 'http://landing-signature.diiii.localhost/')
    assert.equal(m.view().open.tag.rest, " · your di's data", 'another copy: the mode is read again')
    const mine = m.open(`${LOCAL}/spaces`)
    assert.equal(m.setCopyMode(mine, 'scratch'), false, 'your di is never a copy')
})

// Owner 2026-12-21 (N11015): a full browser, so words in the address field search.
test('address field: words that are not an address become a web search; an address stays an address', () => {
    assert.equal(t.addressFromInput('weather yerevan', LOCAL), null)
    assert.equal(t.searchUrlFor('weather yerevan'), 'https://www.google.com/search?q=weather%20yerevan')
    assert.equal(t.searchUrlFor('a&b=c#d'), 'https://www.google.com/search?q=a%26b%3Dc%23d')
    assert.equal(t.searchUrlFor('   '), null)
    assert.equal(t.searchUrlFor('x'.repeat(2001)), null)
    assert.equal(t.addressFromInput('mail.google.com', LOCAL), 'https://mail.google.com/')
})
