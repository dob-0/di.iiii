'use strict'
// Unit tests of round 3 of the di window (2026-12-05): hide, full screen,
// zoom, show mode, restore, move to screen. Plain Node, no Electron.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const p = require('../src/policy')
const t = require('../src/tabs')
const { describeScreens, findScreen, placeWindow, fitInto, centreOn } = require('../src/screens')
const { stepZoom, zoomLabel, siteOf, createZoomStore, ZOOM_STEPS } = require('../src/zoom')
const { cleanSession, readSession, writeSession, createSessionKeeper } = require('../src/session')
const { createQuitGuard } = require('../src/quitGuard')
const { buildMenuTemplate, FULL_SCREEN_LABEL, LEAVE_SHOW_LABEL } = require('../src/menu')

const key = (k, mods = {}) => ({ type: 'keyDown', key: k, control: false, meta: false, alt: false, shift: false, ...mods })
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'di-desktop-unit-'))

// Three screens as the owner has them (hyprctl monitors, 2026-12-05), in the page's pixels.
const SCREENS = [
    { id: 11, label: '', bounds: { x: 0, y: 0, width: 1536, height: 864 }, workArea: { x: 0, y: 0, width: 1536, height: 864 } },
    { id: 22, label: 'DP-5', bounds: { x: 1536, y: 0, width: 1536, height: 864 }, workArea: { x: 1536, y: 0, width: 1536, height: 864 } },
    { id: 33, label: '', bounds: { x: 3072, y: 0, width: 864, height: 1536 }, workArea: { x: 3072, y: 0, width: 864, height: 1536 } }
]

test('keys: F11 full screen, Ctrl+Shift+F11 leaves show mode, zoom keys, Esc is asked about, the rest as before', () => {
    assert.equal(t.keyAction(key('F11')), 'fullScreen')
    assert.equal(t.keyAction(key('f', { meta: true, control: true }), true), 'fullScreen')
    assert.equal(t.keyAction(key('F11', { control: true, shift: true })), 'leaveShow')
    assert.equal(t.keyAction(key('F11', { meta: true, shift: true }), true), 'leaveShow')
    assert.equal(t.keyAction(key('=', { control: true })), 'zoomIn')
    assert.equal(t.keyAction(key('+', { control: true, shift: true })), 'zoomIn')
    assert.equal(t.keyAction(key('-', { control: true })), 'zoomOut')
    assert.equal(t.keyAction(key('0', { control: true })), 'zoomReset')
    assert.equal(t.keyAction(key('=', { meta: true }), true), 'zoomIn')
    assert.equal(t.keyAction(key('Escape')), 'escape')
    assert.equal(t.keyAction(key('Escape', { shift: true })), null, 'Shift+Esc stays the page\'s')
    assert.equal(t.keyAction(key('0')), null, 'a plain 0 is the page\'s')
    assert.equal(t.keyAction(key('-', { alt: true, control: true })), null)
    assert.equal(t.keyAction({ ...key('F11'), type: 'keyUp' }), null)
    assert.equal(t.keyAction(key('B', { control: true, shift: true })), 'toggleBar')
    assert.equal(t.keyAction(key('l', { control: true })), 'focusAddress')
})

test('show mode refuses what a stray key could do; quit, the leave key and the desk unlock still work', () => {
    for (const action of ['reload', 'back', 'closeTab', 'newTab', 'navigate', 'focusAddress', 'toggleBar', 'fullScreen', 'zoomIn', 'zoomOut', 'zoomReset', 'moveToScreen', 'reveal', 'overlay', 'activate']) {
        assert.equal(t.showAllows(action), false, action)
    }
    for (const action of ['quit', 'leaveShow', 'unlockDesk', 'ready', 'focusPage']) assert.equal(t.showAllows(action), true, action)
})

test('--show, --screen, DI_DESKTOP_SHOW, --fresh: what they give and what they refuse', () => {
    assert.deepEqual(p.resolveShow([], {}), { show: false, screen: null })
    assert.deepEqual(p.resolveShow(['--show'], {}), { show: true, screen: null })
    assert.deepEqual(p.resolveShow([], { DI_DESKTOP_SHOW: '1' }), { show: true, screen: null })
    assert.deepEqual(p.resolveShow(['--show', '--screen', '2'], {}), { show: true, screen: '2' })
    assert.deepEqual(p.resolveShow(['--show', '--screen=HDMI-A-1'], {}), { show: true, screen: 'HDMI-A-1' })
    assert.deepEqual(p.resolveShow(['--show'], { DI_DESKTOP_SCREEN: 'DP-5' }), { show: true, screen: 'DP-5' })
    assert.match(p.resolveShow(['--screen', '2'], {}).error, /with --show/)
    assert.match(p.resolveShow(['--show', '--screen'], {}).error, /needs a screen/)
    assert.match(p.resolveShow(['--show', '--screen', '--local'], {}).error, /needs a screen/)
    assert.match(p.resolveShow(['--show', '--plain'], {}).error, /without --plain/)
    assert.equal(p.resolveFresh(['--fresh'], {}), true)
    assert.equal(p.resolveFresh([], { DI_DESKTOP_FRESH: '1' }), true)
    assert.equal(p.resolveFresh([], {}), false)
})

test('screens: readable names, left to right; --screen by name or number; unknown is null', () => {
    const named = describeScreens(SCREENS, { primaryId: 11, currentId: 22 })
    // a connector code (DP-5) is not a name: "Screen N"
    assert.deepEqual(named.map((s) => [s.name, s.size, s.primary, s.current]), [['Screen 1', '1536×864', true, false], ['Screen 2', '1536×864', false, true], ['Screen 3', '864×1536', false, false]])
    // review r3 (2026-12-06): plain names. Built-in = "Laptop" (internal, or an
    // eDP/LVDS/DSI connector); a monitor's own name stays; a turned screen says so.
    const owner = [
        { id: 1, label: 'eDP-1', bounds: { x: 0, y: 0, width: 1536, height: 864 } },
        { id: 2, label: 'DP-5', bounds: { x: 1536, y: 0, width: 1536, height: 864 } },
        { id: 3, label: 'HDMI-A-1', rotation: 90, bounds: { x: 3072, y: 0, width: 864, height: 1536 } },
        { id: 4, label: 'DELL U2720Q', rotation: 0, bounds: { x: 3936, y: 0, width: 2560, height: 1440 } },
        { id: 5, label: '', internal: true, bounds: { x: -1280, y: 0, width: 1280, height: 800 } },
        { id: 6, label: 'Virtual-1', rotation: 270, bounds: { x: 6496, y: 0, width: 800, height: 1280 } }
    ]
    assert.deepEqual(describeScreens(owner).map((s) => s.name), ['Laptop', 'Laptop', 'Screen 3', 'Screen 4, turned', 'DELL U2720Q', 'Screen 6, turned'])
    assert.equal(describeScreens(owner)[1].label, 'eDP-1', 'the system label is kept for --screen')
    // --screen takes the plain name (with or without ", turned") or the system label
    assert.equal(findScreen(owner, 'hdmi-a-1').id, 3)
    assert.equal(findScreen(owner, 'Screen 4').id, 3)
    assert.equal(findScreen(owner, 'screen 4, turned').id, 3)
    assert.equal(findScreen(owner, 'Dell U2720Q').id, 4)
    assert.equal(findScreen(SCREENS, 'dp-5').id, 22)
    assert.equal(findScreen(SCREENS, 'Screen 2').id, 22)
    assert.equal(findScreen(SCREENS, 'Screen 3').id, 33)
    assert.equal(findScreen(SCREENS, '1').id, 11)
    assert.equal(findScreen(SCREENS, '3').id, 33)
    assert.equal(findScreen(SCREENS, '4'), null)
    assert.equal(findScreen(SCREENS, 'HDMI-A-9'), null)
    assert.equal(findScreen(SCREENS, ''), null)
    // the order is by place, not by the list the system gives
    assert.equal(findScreen([SCREENS[2], SCREENS[0], SCREENS[1]], '1').id, 11)
})

test('restore place: the same screen when it is there; the primary, fitted, when it is gone', () => {
    const same = placeWindow({ bounds: { x: 1600, y: 40, width: 1200, height: 700 }, display: { id: 22, label: 'DP-5', bounds: SCREENS[1].bounds } }, SCREENS, SCREENS[0])
    assert.deepEqual([same.display.id, same.fellBack, same.bounds], [22, false, { x: 1600, y: 40, width: 1200, height: 700 }])
    // the turned screen is gone: the window comes to the primary, smaller than it, inside it
    const gone = placeWindow({ bounds: { x: 3100, y: 100, width: 800, height: 1400 }, display: { id: 33, label: '', bounds: SCREENS[2].bounds } }, SCREENS.slice(0, 2), SCREENS[0])
    assert.equal(gone.display.id, 11)
    assert.equal(gone.fellBack, true)
    const b = gone.bounds
    assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.width <= 1536 && b.y + b.height <= 864, JSON.stringify(b))
    assert.equal(b.height, 864, 'as tall as the primary allows')
    // a screen with a new id but the same name and size is the same screen
    const renamed = placeWindow({ bounds: { x: 1600, y: 0, width: 900, height: 600 }, display: { id: 99, label: 'DP-5', bounds: { width: 1536, height: 864 } } }, SCREENS, SCREENS[0])
    assert.equal(renamed.display.id, 22)
    // never under the app's minimum, never bigger than the screen
    assert.deepEqual(fitInto({ x: 10, y: 10, width: 100, height: 100 }, SCREENS[0].workArea), { x: 10, y: 10, width: 480, height: 360 })
    assert.deepEqual(fitInto({ x: 0, y: 0, width: 4000, height: 4000 }, SCREENS[2].workArea), { x: 3072, y: 0, width: 864, height: 1536 })
    // Move to screen: the window's size, in the middle of the chosen screen
    assert.deepEqual(centreOn(SCREENS[2], { width: 1440, height: 900 }), { x: 3072, y: 318, width: 864, height: 900 })
})

test('zoom: the browser steps, "110 %" only when not 100, per site, kept in a file', () => {
    assert.equal(stepZoom(1, 1), 1.1)
    assert.equal(stepZoom(1, -1), 0.9)
    assert.equal(stepZoom(1.1, 1), 1.25)
    assert.equal(stepZoom(5, 1), 5)
    assert.equal(stepZoom(0.25, -1), 0.25)
    assert.equal(stepZoom(1.2, 1), 1.25, 'from any factor to the next step')
    assert.equal(zoomLabel(1), null)
    assert.equal(zoomLabel(1.1), '110 %')
    assert.equal(zoomLabel(0.67), '67 %')
    assert.equal(siteOf('http://diiii.localhost/light/'), 'http://diiii.localhost')
    assert.equal(siteOf('di-offline://app/x'), null)
    const dir = tmpDir()
    const file = path.join(dir, 'zoom.json')
    const store = createZoomStore({ file })
    assert.equal(store.set('http://diiii.localhost/a', 1.25), true)
    assert.equal(store.set('http://space.diiii.localhost/b', 0.9), true)
    assert.equal(store.set('http://diiii.localhost/c', 1.3), false, 'only a step')
    assert.equal(createZoomStore({ file }).get('http://diiii.localhost/other/page'), 1.25, 'kept per site, read back')
    assert.equal(createZoomStore({ file }).get('http://landing.diiii.localhost/'), 1, 'another site: 100 %')
    store.set('http://diiii.localhost/', 1)
    assert.deepEqual(createZoomStore({ file }).all(), { 'http://space.diiii.localhost': 0.9 })
    fs.writeFileSync(file, '{broken')
    assert.equal(createZoomStore({ file }).get('http://space.diiii.localhost/'), 1, 'a broken file is no zoom, not a crash')
    assert.ok(ZOOM_STEPS.includes(1))
    fs.rmSync(dir, { recursive: true, force: true })
})

test('session: tabs on allowed addresses only, the open tab kept, never show mode, a broken file is empty', () => {
    const allowed = p.resolveTarget(['--local'], {}).allowed
    const raw = {
        v: 1,
        show: true,
        windows: [
            { bounds: { x: 10, y: 20, width: 1200, height: 800 }, display: { id: 22, label: 'DP-5', bounds: SCREENS[1].bounds }, folded: true, fullScreen: true, show: true, active: 2,
                tabs: [{ url: 'http://diiii.localhost/light/' }, { url: 'https://example.com/' }, { url: 'http://space.diiii.localhost/spaces', title: 'Spaces' }, { url: 'di-offline://app/offline.html' }] },
            { tabs: [{ url: 'https://evil.example/' }] }
        ]
    }
    const clean = cleanSession(raw, allowed)
    assert.equal(clean.windows.length, 1, 'a window with no allowed tab is dropped')
    const w = clean.windows[0]
    assert.deepEqual(w.tabs, [{ url: 'http://diiii.localhost/light/', title: '' }, { url: 'http://space.diiii.localhost/spaces', title: 'Spaces' }])
    assert.equal(w.active, 1, 'the open tab is still the open one')
    assert.deepEqual([w.folded, w.fullScreen], [true, true])
    assert.equal('show' in w, false)
    assert.equal('show' in clean, false)
    assert.deepEqual(cleanSession({ v: 2, windows: [] }, allowed).windows, [])
    const dir = tmpDir()
    const file = path.join(dir, 'session.json')
    writeSession(file, clean)
    assert.deepEqual(readSession(file, allowed), clean)
    fs.writeFileSync(file, 'nope')
    assert.deepEqual(readSession(file, allowed).windows, [])
    // a prod window does not take a local session's tabs
    writeSession(file, clean)
    assert.deepEqual(readSession(file, p.resolveTarget([], {}).allowed).windows, [])
    fs.rmSync(dir, { recursive: true, force: true })
})

test('session keeper: written at most once a second, once for good at quit, never with no window, never in show mode', async () => {
    const dir = tmpDir()
    const file = path.join(dir, 'session.json')
    let windows = [{ tabs: [{ url: 'http://diiii.localhost/' }], active: 0 }]
    const keeper = createSessionKeeper({ file, snapshot: () => windows, delayMs: 50 })
    keeper.changed()
    keeper.changed()
    assert.equal(fs.existsSync(file), false, 'not at once')
    await new Promise((r) => setTimeout(r, 120))
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).windows.length, 1)
    assert.equal(keeper.final(), true)
    windows = []
    keeper.changed()
    assert.equal(keeper.save(), false, 'after the last write nothing more (windows closing at quit do not empty it)')
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).windows.length, 1)
    const empty = createSessionKeeper({ file: path.join(dir, 'b.json'), snapshot: () => [] })
    assert.equal(empty.final(), false)
    assert.equal(fs.existsSync(path.join(dir, 'b.json')), false, 'no window: no file')
    const show = createSessionKeeper({ file: path.join(dir, 'c.json'), snapshot: () => [{ tabs: [] }], enabled: false })
    show.changed()
    assert.equal(show.final(), false)
    assert.equal(fs.existsSync(path.join(dir, 'c.json')), false, 'show mode writes nothing')
    fs.rmSync(dir, { recursive: true, force: true })
})

test('quit guard: locked asks once, a second try within 2 s goes, Quit in the question goes, a quit from outside always goes', async () => {
    let quits = 0
    let clock = 0
    const asked = []
    const app = { quit: () => { quits += 1 } }
    const g = createQuitGuard({ app, confirmQuit: (win, reason) => { asked.push(reason); return Promise.resolve(false) }, now: () => clock })
    assert.equal(g.mayQuit(false, null), true, 'nothing locked: goes')
    assert.equal(g.mayQuit(true, null, 'show'), false, 'locked: no')
    await new Promise((r) => setImmediate(r))
    assert.deepEqual(asked, ['show'])
    clock = 1500
    assert.equal(g.mayQuit(true, null, 'show'), true, 'a second try within 2 s')
    assert.equal(g.isLeaving(), true)
    // a window's close: Quit in the question closes that window, not the app
    const g2 = createQuitGuard({ app, confirmQuit: () => Promise.resolve(true), now: () => 0 })
    let closed = 0
    assert.equal(g2.mayClose(true, null, 'desk', () => { closed += 1 }), false)
    await new Promise((r) => setImmediate(r))
    assert.equal(closed, 1)
    assert.equal(quits, 0)
    // before-quit from outside (SIGTERM, log out): passes at once, no question
    const g3 = createQuitGuard({ app, confirmQuit: () => { throw new Error('must not ask') } })
    assert.equal(g3.beforeQuit(true, null, 'show'), true)
    // before-quit of a person's Ctrl+Q: asks
    const g4 = createQuitGuard({ app: { quit: () => assert.equal(g4.beforeQuit(true, null, 'desk'), false) }, confirmQuit: () => Promise.resolve(false) })
    g4.quitByPerson()
})

test('menu: Full screen (F11), zoom on the open tab, Leave show mode; no zoom or full-screen role in the di window', () => {
    const calls = []
    const view = buildMenuTemplate({ isMac: false, actions: (name) => calls.push(name) }).find((top) => top.label === 'View').submenu
    const byLabel = (label) => view.find((i) => i.label === label)
    assert.equal(byLabel(FULL_SCREEN_LABEL).accelerator, 'F11')
    assert.equal(byLabel(LEAVE_SHOW_LABEL).accelerator, 'CmdOrCtrl+Shift+F11')
    for (const label of [FULL_SCREEN_LABEL, 'Zoom in', 'Zoom out', 'Actual size', LEAVE_SHOW_LABEL]) byLabel(label).click()
    assert.deepEqual(calls, ['fullScreen', 'zoomIn', 'zoomOut', 'zoomReset', 'leaveShow'])
    assert.equal(view.some((i) => ['zoomIn', 'zoomOut', 'resetZoom', 'togglefullscreen'].includes(i.role)), false, 'the roles would zoom the toolbar too')
    const mac = buildMenuTemplate({ isMac: true, actions: () => {} }).find((top) => top.label === 'View').submenu
    assert.equal(mac.find((i) => i.label === FULL_SCREEN_LABEL).accelerator, 'Ctrl+Cmd+F')
})

test('no native menu row and no system menu in toolbar mode: the window hides the row for good; every list is drawn', () => {
    const win = fs.readFileSync(path.join(__dirname, '../src/diWindow.js'), 'utf8')
    const js = fs.readFileSync(path.join(__dirname, '../src/chrome/toolbar.js'), 'utf8')
    assert.match(win, /autoHideMenuBar: false/)
    assert.match(win, /setMenuBarVisibility\(false\)/)
    assert.equal(/\.popup\(|Menu\.buildFromTemplate/.test(win), false, 'no system popup menu in the di window')
    for (const drawn of ['showMore', 'showTabMenu', 'Move to screen', "bar.send('moveToScreen'"]) assert.ok(js.includes(drawn), drawn)
})

test('tab model: a tab moved out leaves whatever its lock; a tab moved in keeps its page, title and lock', () => {
    const a = t.createTabs({ mainOrigin: 'http://diiii.localhost', homeUrl: 'http://diiii.localhost/' })
    const desk = a.open('http://diiii.localhost/light/')
    a.open('http://diiii.localhost/spaces')
    assert.equal(a.close(desk), false, 'the locked desk does not close')
    const tab = a.get(desk)
    assert.equal(a.remove(desk), a.activeId(), 'but it can move out')
    assert.equal(a.count(), 1)
    const b = t.createTabs({ mainOrigin: 'http://diiii.localhost', homeUrl: 'http://diiii.localhost/' })
    const id = b.adopt({ ...tab, title: 'Light' })
    assert.equal(b.activeId(), id)
    assert.equal(b.isLocked(id), true, 'still locked in its new window')
    assert.equal(b.isLive(), true)
    assert.equal(b.view().tabs[0].title, 'Light')
})

// The Esc rule, at both settings of its one switch (escRule.js).
test('Esc rule: the shipped switch is "a tap leaves full screen" (owner 2026-12-06); both settings', () => {
    const { ESC_TAP_LEAVES_FULL_SCREEN, ESC_HOLD_MS, escLeavesFullScreen } = require('../src/escRule')
    assert.equal(ESC_TAP_LEAVES_FULL_SCREEN, true)
    assert.equal(ESC_HOLD_MS, 1000)
    const full = { appFull: true, show: false, htmlFull: false, live: false, revealed: false, heldMs: 0 }
    for (const tapLeaves of [false, true]) {
        const at = (s) => escLeavesFullScreen({ ...full, ...s, tapLeaves })
        assert.equal(at({}), tapLeaves, `a tap, bar away (tapLeaves ${tapLeaves})`)
        assert.equal(at({ revealed: true }), true, 'a tap at the revealed bar leaves')
        assert.equal(at({ heldMs: 999 }), tapLeaves, 'held under 1 s')
        assert.equal(at({ heldMs: 1000 }), true, 'held 1 s leaves')
        // never: the live desk, the page's own full screen, show mode, not full screen
        for (const no of [{ live: true }, { htmlFull: true }, { show: true }, { appFull: false }]) {
            assert.equal(at({ ...no, revealed: true, heldMs: 5000 }), false, JSON.stringify(no))
        }
    }
    // the default is the constant
    assert.equal(escLeavesFullScreen(full), ESC_TAP_LEAVES_FULL_SCREEN)
})

test('Esc from the toolbar: never on the live desk, in show mode or the page\'s own full screen; a normal page leaves', () => {
    const { toolbarEscLeavesFullScreen, ESC_TAP_LEAVES_FULL_SCREEN } = require('../src/escRule')
    const full = { appFull: true, show: false, htmlFull: false, live: false }
    for (const tapLeaves of [false, true]) {
        const at = (s) => toolbarEscLeavesFullScreen({ ...full, ...s, tapLeaves })
        assert.equal(at({}), true, `a normal page in full screen: Esc in the toolbar leaves (tapLeaves ${tapLeaves})`)
        assert.equal(at({ live: true }), false, '/light (the live desk) in full screen: stays')
        assert.equal(at({ show: true }), false, 'show mode: stays')
        assert.equal(at({ htmlFull: true }), false, 'the page\'s own full screen: stays')
        assert.equal(at({ appFull: false }), false, 'not full screen: nothing to leave')
    }
    assert.equal(toolbarEscLeavesFullScreen(full), true, 'the shipped switch')
    assert.equal(ESC_TAP_LEAVES_FULL_SCREEN, true)
    // the toolbar's "escape" action runs through this rule, with the window's state
    const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'diWindow.js'), 'utf8')
    const block = src.slice(src.indexOf("case 'escape':"), src.indexOf("case 'leaveShow':"))
    assert.match(block, /if \(toolbarEscLeavesFullScreen\(\{ appFull, show, htmlFull: htmlFull\(\), live: model\.isLive\(\), tapLeaves: escTapLeaves \}\)\) setFull\(false\)/)
    assert.doesNotMatch(block, /setFull\(false\)[\s\S]*setFull\(false\)/, 'one way out only')
    // and the toolbar sends "escape" only when it had nothing of its own to close
    const bar = fs.readFileSync(path.join(__dirname, '..', 'src', 'chrome', 'toolbar.js'), 'utf8')
    assert.match(bar, /if \(!\$\('ask'\)\.hidden\) return bar\.send\('answer', false\)\s+if \(menuOpen\) return closeMenu\(\)\s+if \(editing\) \{ endEdit\(\); return bar\.send\('focusPage'\) \}\s+if \(finding\(\)\) return bar\.send\('findClose'\)\s+return bar\.send\('escape'\)/)
})

test('Esc rule: a held Esc counts without isAutoRepeat; a keyUp ends it', () => {
    const { createEscTracker } = require('../src/escRule')
    let now = 0
    const esc = createEscTracker(() => now)
    const down = (extra = {}) => esc.feed({ type: 'keyDown', key: 'Escape', ...extra })
    assert.equal(down(), 0)
    now = 600; assert.equal(down({ isAutoRepeat: true }), 600)
    now = 1150; assert.equal(down(), 1150, 'a repeat not marked isAutoRepeat still counts')
    esc.feed({ type: 'keyUp', key: 'Escape' })
    now = 3000; assert.equal(down(), 0, 'a new press starts again')
    assert.equal(esc.feed({ type: 'keyDown', key: 'a' }), 0, 'other keys do not count')
    esc.reset(); now = 4000; assert.equal(down(), 0)
})

test('session keeper: enabled may be a function (show mode alone keeps nothing; a normal window beside it does)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'di-keeper-'))
    const file = path.join(dir, 'session.json')
    let normal = false
    const keeper = createSessionKeeper({ file, enabled: () => normal, snapshot: () => [{ bounds: { x: 0, y: 0, width: 800, height: 600 }, tabs: [{ url: 'http://diiii.localhost/' }], active: 0 }] })
    assert.equal(keeper.save(), false, 'only a show window: nothing written')
    assert.equal(fs.existsSync(file), false)
    normal = true
    assert.equal(keeper.save(), true, 'a normal window: written')
    assert.equal(fs.existsSync(file), true)
    fs.rmSync(dir, { recursive: true, force: true })
})
