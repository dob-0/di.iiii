'use strict'
/* global state -- the toolbar page's own state (toolbar.js), read inside bar.evaluate */
// Smoke test of round 3 of the di window (2026-12-05, owner: "we can hide it
// make full screen and other extended things in our browser"): hide (fold +
// reveal at the top edge), full screen (F11, reveal, Esc rule), zoom, show
// mode, restore after a restart, move a tab to another screen, and no native
// menu row. The real app under Playwright's _electron on a test display (Xvfb
// in CI, a private Xvnc on the build machine); needs a display of 3000x1920.
// DI_DESKTOP_SHOTS=<dir> writes r3-*.png at the owner's three screens at their
// real device scale (hyprctl monitors 2026-12-05: eDP-1 2560x1440 at 1.6667 =
// 1536x864, DP-5 1920x1080 at 1.25 = 1536x864, HDMI-A-1 turned 1080x1920 at
// 1.25 = 864x1536) and at the app's minimum 480x360.
// Several screens: the test display has one X screen, so the app is given the
// owner's screens as DI_DESKTOP_TEST_SCREENS (honoured by an unpacked app
// only). Chromium on X11 reads screens from RandR CRTCs, which Xvnc has one of
// (measured 2026-12-05), so RandR monitors cannot stand in for them.
// No window manager on the test display: full screen keeps the window's size
// (measured), so the test sizes the window to the screen for the pictures.

const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const S = require('./support')

const TOOLBAR = S.TOOLBAR
// [name, width, height] in the page's pixels; the scale is the run's.
const EDP = ['eDP-1', 1536, 864]
const DP5 = ['DP-5', 1536, 864]
const HDMI = ['HDMI-A-1', 864, 1536]
const MIN = ['minimum', 480, 360]
// HDMI-A-1 is turned (rotation 90), as the owner's is.
const screenList = (list) => JSON.stringify(list.map(([label, x, y, width, height], i) => ({ id: 101 + i, label, rotation: label === 'HDMI-A-1' ? 90 : 0, bounds: { x, y, width, height } })))
// The test display is 3000x1920 pixels: 1800x1152 at 1.6667, 2400x1536 at 1.25.
// At 1.25 DP-5 and HDMI-A-1 both lie on it, so a tab can really move there.
const RUNS = [
    { scale: 1.6667, sizes: [EDP, MIN], full: [EDP], screens: screenList([['eDP-1', 0, 0, 1536, 864], ['DP-5', 1536, 0, 1536, 864], ['HDMI-A-1', 3072, 0, 864, 1536]]) },
    { scale: 1.25, sizes: [DP5, HDMI], full: [DP5, HDMI], screens: screenList([['DP-5', 0, 0, 1536, 864], ['HDMI-A-1', 1536, 0, 864, 1536], ['eDP-1', -1536, 0, 1536, 864]]) }
]

const shotName = (feature, [name, w, h], scale) => `r3-${feature}-${name}-${w}x${h}@${scale}x.png`

// The window's views: the toolbar's and the open page's place, shown or not.
const views = (app, winId = 0) => app.evaluate(({ BaseWindow }, id) => {
    const w = (id && BaseWindow.fromId(id)) || BaseWindow.getAllWindows()[0]
    const kids = w.contentView.children
    const bar = kids.find((v) => v.webContents.getURL().startsWith('di-app:'))
    const page = kids.find((v) => v.getVisible() && !v.webContents.getURL().startsWith('di-app:'))
    // a new window whose toolbar page has no URL yet: null, the caller waits
    if (!bar) return null
    return {
        id: w.id,
        full: w.isFullScreen(),
        content: w.getContentBounds(),
        bounds: w.getBounds(),
        barShown: bar.getVisible(),
        bar: bar.getBounds(),
        barOnTop: kids[kids.length - 1] === bar,
        page: page ? page.getBounds() : null,
        pageUrl: page ? page.webContents.getURL() : '',
        pageId: page ? page.webContents.id : null,
        zoom: page ? page.webContents.getZoomFactor() : null,
        barZoom: bar.webContents.getZoomFactor()
    }
}, winId)

// A key as a person types it, to the open page (or the toolbar) of a window.
const key = (app, keyCode, modifiers = [], { to = 'page', winId = 0, type = 'both' } = {}) => app.evaluate(({ BaseWindow }, [k, m, target, id, kind]) => {
    const w = (id && BaseWindow.fromId(id)) || BaseWindow.getAllWindows()[0]
    const kids = w.contentView.children
    const view = target === 'bar' ? kids.find((v) => v.webContents.getURL().startsWith('di-app:')) : kids.find((v) => v.getVisible() && !v.webContents.getURL().startsWith('di-app:'))
    if (kind !== 'up') view.webContents.sendInputEvent({ type: 'keyDown', keyCode: k, modifiers: m })
    if (kind !== 'down') view.webContents.sendInputEvent({ type: 'keyUp', keyCode: k, modifiers: m.filter((x) => x !== 'isAutoRepeat') })
}, [keyCode, modifiers, to, winId, type])

// The pointer, as the system sends it to the toolbar's view (its own coordinates).
const pointer = (app, type, x, y, winId = 0) => app.evaluate(({ BaseWindow }, [t, px, py, id]) => {
    const w = (id && BaseWindow.fromId(id)) || BaseWindow.getAllWindows()[0]
    const bar = w.contentView.children.find((v) => v.webContents.getURL().startsWith('di-app:'))
    bar.webContents.sendInputEvent({ type: t, x: px, y: py })
}, [type, x, y, winId])

// The bar revealed by the pointer at the top edge, as a person does it: the
// pointer leaves first (the toolbar asks at most once per 300 ms, and only
// when the pointer comes in), then comes to the top edge; again if the
// toolbar had not yet heard of full screen. True once the bar is 64 px.
const revealBar = async (app, x, winId = 0) => {
    for (let i = 0; i < 4; i++) {
        await pointer(app, 'mouseLeave', x, 200, winId)
        await S.sleep(350)
        await pointer(app, 'mouseMove', x, 0, winId)
        if (await S.waitFor(async () => (await views(app, winId)).bar.height === 64, 1500)) return true
    }
    return false
}

// JavaScript in the open page (as a person's gesture when asked).
const inPage = (app, code, gesture = false, winId = 0) => app.evaluate(({ BaseWindow }, [c, g, id]) => {
    const w = (id && BaseWindow.fromId(id)) || BaseWindow.getAllWindows()[0]
    const page = w.contentView.children.find((v) => v.getVisible() && !v.webContents.getURL().startsWith('di-app:'))
    return page.webContents.executeJavaScript(c, g)
}, [code, gesture, winId])

// Every pixel of the toolbar's view see-through: no bar and no line.
const barAlpha = (app) => app.evaluate(async ({ BaseWindow }) => {
    const w = BaseWindow.getAllWindows()[0]
    const bar = w.contentView.children.find((v) => v.webContents.getURL().startsWith('di-app:'))
    await new Promise((r) => setTimeout(r, 400))
    const bmp = (await bar.webContents.capturePage()).toBitmap()
    let opaque = 0
    for (let i = 3; i < bmp.length; i += 4) if (bmp[i] !== 0) opaque += 1
    return { pixels: bmp.length / 4, opaque }
})

// The toolbar painted its final state: the slide-in done (no running animation),
// the bar's transform final, two frames drawn (review r3: a reveal picture was
// once the folded one).
const painted = (bar, sel = '#bar') => S.waitFor(() => bar.evaluate(async (s) => {
    const el = document.querySelector(s)
    if (!el || el.hidden) return false
    if (document.getAnimations().some((a) => a.playState === 'running' || a.playState === 'pending')) return false
    const t = getComputedStyle(el).transform
    if (t !== 'none' && t !== 'matrix(1, 0, 0, 1, 0, 0)') return false
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    return true
}, sel), 4000)

const menuClick = (app, label) => app.evaluate(({ Menu }, l) => Menu.getApplicationMenu().items.find((i) => i.label === 'View').submenu.items.find((i) => i.label === l).click(), label)

test('round 3: hide, full screen, zoom, drawn lists, move to screen, show mode, restore; no menu row', async (t) => {
    // A dark page like di's, with a first line at its top edge (the bar lies over it when revealed).
    const server = http.createServer((request, res) => {
        const u = new URL(request.url, `http://${request.headers.host}`)
        res.setHeader('content-type', 'text/html')
        const title = u.pathname.startsWith('/light') ? 'Light' : u.pathname.startsWith('/spaces') ? 'Spaces — di.iiii' : u.pathname.startsWith('/t/') ? decodeURIComponent(u.pathname.slice(3)).replace(/[<>&]/g, '') : 'di.iiii — public spaces on the open web'
        res.end(`<!doctype html><meta charset="utf-8"><title>${title}</title><style>body{margin:0;background:#000;color:#c9ccd2;font:15px system-ui}header{height:40px;display:flex;align-items:center;gap:28px;padding:0 16px;border-bottom:1px solid #1f1f1f}header b{color:#fff}main{padding:24px 16px}h1{margin:0 0 8px;font-size:26px;color:#fff}</style>
<header><b>di.iiii</b><span>Show</span><span>Light</span><span>Laser</span><span>first line of the page: ${u.host}${u.pathname}</span></header>
<main><h1>${title}</h1><p>${u.host}${u.pathname}</p></main>
<script>window.__esc = 0; addEventListener('keydown', (e) => { if (e.key === 'Escape') window.__esc += 1 })</script>`)
    })
    const port = await S.listen(server)
    const runs = []
    const home = 'http://diiii.localhost/'
    const copy = 'http://landing-signature.diiii.localhost'
    const go = async (bar, address) => {
        await bar.click('#ad')
        await bar.fill('#in', address)
        await bar.press('#in', 'Enter')
    }
    const onTitle = (bar, title) => S.waitFor(async () => (await bar.locator('.tab.on .t').textContent()) === title)
    const openTab = async (bar, address, title) => {
        const before = await bar.locator('.tab').count()
        await bar.click('#new')
        await S.waitFor(async () => (await bar.locator('.tab').count()) === before + 1)
        await go(bar, address)
        assert.ok(await onTitle(bar, title), `tab "${title}" at ${address}`)
    }
    const activate = async (bar, title) => {
        await bar.locator('.tab', { has: bar.locator('.t', { hasText: new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) }).first().dispatchEvent('mousedown')
        assert.ok(await onTitle(bar, title), `open "${title}"`)
    }
    const fit = (bar, label, tt) => S.checkFit({ bar }, label, tt)
    const shot = (app, feature, size, scale, winId = 0, quick = false) => S.writeShot(app, shotName(feature, size, scale), [size[1], size[2], scale], winId, quick)
    try {
        for (const run of RUNS) {
            const { scale } = run
            await t.test(`at device scale ${scale}: no menu row; fold and reveal; full screen; zoom; drawn lists; pictures`, async (tt) => {
                // the shipped Esc rule (escRule.js: a tap leaves full screen); the earlier rule has its own run below
                const di = await S.launch(home, { DI_DESKTOP_TEST_SCREENS: run.screens }, [], { scale, proxyPort: port })
                runs.push(di)
                const { app, bar } = di
                assert.ok(await S.waitFor(async () => (await bar.textContent('#u')).includes('diiii.localhost')))
                await go(bar, '/light/')
                assert.ok(await onTitle(bar, 'Light'))
                await openTab(bar, `${copy}/`, 'di.iiii — public spaces on the open web')
                await openTab(bar, '/spaces', 'Spaces')

                // No native menu row, not even with Alt; the menu is there for its keys.
                const row = await S.menuRow(app)
                await key(app, 'Alt', ['alt'])
                await S.sleep(300)
                const afterAlt = await S.menuRow(app)
                tt.diagnostic(`menu row: ${JSON.stringify(row)}; after Alt: visible ${afterAlt.visible}`)
                assert.deepEqual([row.visible, row.autoHide, afterAlt.visible, row.content], [false, false, false, row.window], 'no menu row, before and after Alt')
                assert.ok(await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.some((i) => i.label === 'View')), 'the menu holds the keys')

                for (const size of run.sizes) {
                    const [name, w, h] = size
                    const first = size === run.sizes[0]
                    await S.setSize(app, w, h)
                    await activate(bar, 'di.iiii — public spaces on the open web')

                    // Hide: Ctrl+Shift+B folds the bar to a 3 px line (amber on a copy).
                    // The pointer off the top edge first (the clicks on the tabs left it
                    // there), or the line reveals the bar during the picture.
                    await pointer(app, 'mouseLeave', Math.round(w / 2), 200)
                    await key(app, 'B', ['control', 'shift'])
                    assert.ok(await S.waitFor(async () => (await views(app)).bar.height === 3), 'folded to 3 px')
                    const folded = await views(app)
                    assert.deepEqual([folded.page.y, folded.page.height], [3, h - 3], 'the page under the line')
                    assert.ok(await S.waitFor(() => bar.evaluate(() => document.getElementById('fold').className === 'fold copy')), 'amber line on a copy')
                    await fit(bar, `r3 folded ${name} ${w}x${h}@${scale}`, tt)
                    await shot(app, 'folded', size, scale)
                    assert.equal((await views(app)).bar.height, 3, 'still folded through the picture')

                    // Revealed: the pointer at the top edge brings the bar back OVER the page.
                    await pointer(app, 'mouseMove', Math.round(w / 2), 1)
                    assert.ok(await S.waitFor(async () => (await views(app)).bar.height === 64), 'revealed: the bar is back')
                    const over = await views(app)
                    assert.deepEqual(over.page, folded.page, 'the page did not move (no reflow)')
                    assert.equal(over.barOnTop, true, 'the bar lies over the page')
                    await fit(bar, `r3 revealed ${name} ${w}x${h}@${scale}`, tt)
                    assert.ok(await painted(bar), 'the revealed bar is painted, slide-in done')
                    assert.ok(await bar.evaluate(() => document.getElementById('bar').classList.contains('over')), 'the bar is drawn over the page')
                    await shot(app, 'revealed', size, scale)
                    await pointer(app, 'mouseLeave', Math.round(w / 2), 200)
                    assert.ok(await S.waitFor(async () => (await views(app)).bar.height === 3, 4000), 'the pointer left: back to the line')
                    if (first) {
                        // Ctrl+L reveals it too, for the address; Esc gives the keys back and it goes.
                        await key(app, 'L', ['control'])
                        assert.ok(await S.waitFor(async () => (await views(app)).bar.height === 64 && await bar.isVisible('#in')), 'Ctrl+L: revealed, address open')
                        assert.equal((await views(app)).page.y, 3, 'still no reflow')
                        await bar.keyboard.press('Escape')
                        assert.ok(await S.waitFor(async () => (await views(app)).bar.height === 3, 4000), 'Esc: the address closed, the bar went')
                    }
                    await key(app, 'B', ['control', 'shift'])
                    assert.ok(await S.waitFor(async () => (await views(app)).bar.height === 64), 'shown again')

                    if (run.full.includes(size)) {
                        // Full screen: F11; no bar and no line; the page fills the screen.
                        await key(app, 'F11')
                        assert.ok(await S.waitFor(async () => (await views(app)).full), 'F11: full screen')
                        await S.setSize(app, w, h)
                        const full = await views(app)
                        assert.deepEqual([full.page.y, full.page.height, full.bar.height], [0, h, 2], 'the page from the top; the bar is a 2 px edge')
                        const alpha = await barAlpha(app)
                        tt.diagnostic(`full screen edge: ${alpha.pixels} pixels, ${alpha.opaque} not see-through`)
                        assert.equal(alpha.opaque, 0, 'no bar and no line: the edge is see-through')
                        await shot(app, 'fullscreen', size, scale)
                        await pointer(app, 'mouseMove', Math.round(w / 2), 0)
                        assert.ok(await S.waitFor(async () => (await views(app)).bar.height === 64), 'full screen: revealed at the top edge')
                        assert.equal((await views(app)).page.y, 0, 'the page did not move')
                        assert.equal(await bar.isVisible('#fsx'), true, 'the leave-full-screen button')
                        await fit(bar, `r3 fullscreen-revealed ${name} ${w}x${h}@${scale}`, tt)
                        await shot(app, 'fullscreen-revealed', size, scale)

                        if (first) {
                            // The shipped rule, on a page that is not the live desk.
                            // Esc while the bar is revealed leaves.
                            const escBefore = await inPage(app, 'window.__esc')
                            await key(app, 'Escape')
                            assert.ok(await S.waitFor(async () => !(await views(app)).full), 'Esc at the revealed bar: out of full screen')
                            assert.equal(await inPage(app, 'window.__esc'), escBefore, 'that Esc was the window\'s')
                            // A tap of Esc with the bar away leaves too, and is the window's. The pointer
                            // leaves the top edge first (there, full screen shows the bar at once).
                            await pointer(app, 'mouseLeave', Math.round(w / 2), 200)
                            await key(app, 'F11')
                            assert.ok(await S.waitFor(async () => (await views(app)).full && (await views(app)).bar.height === 2))
                            await key(app, 'Escape')
                            assert.ok(await S.waitFor(async () => !(await views(app)).full), 'a tap of Esc, bar away: out of full screen')
                            assert.equal(await inPage(app, 'window.__esc'), escBefore, 'that Esc was the window\'s too')
                            // Esc pressed in the toolbar (nothing of its own open): a normal page leaves.
                            await key(app, 'F11')
                            assert.ok(await S.waitFor(async () => (await views(app)).full))
                            assert.ok(await revealBar(app, Math.round(w / 2)), 'revealed')
                            await key(app, 'Escape', [], { to: 'bar' })
                            assert.ok(await S.waitFor(async () => !(await views(app)).full), 'Esc in the toolbar: a normal page leaves full screen')
                            // The live desk keeps its Esc: tap, revealed or held, it stays full screen.
                            await activate(bar, 'Light')
                            await menuClick(app, 'Full screen')
                            assert.ok(await S.waitFor(async () => (await views(app)).full), 'View > Full screen')
                            const deskEsc = await inPage(app, 'window.__esc')
                            assert.ok(await revealBar(app, 300), 'the desk in full screen: revealed')
                            await key(app, 'Escape')
                            await key(app, 'Escape', [], { type: 'down' })
                            await S.sleep(1150)
                            await key(app, 'Escape', ['isAutoRepeat'], { type: 'down' })
                            await key(app, 'Escape', [], { type: 'up' })
                            await S.sleep(400)
                            assert.equal((await views(app)).full, true, 'the live desk: Esc stays the desk\'s')
                            assert.equal(await inPage(app, 'window.__esc'), deskEsc + 3, 'the desk got every Esc')
                            // Esc pressed in the toolbar on /light in full screen: stays (review 2026-12-06)
                            assert.ok(await revealBar(app, 300), 'revealed again')
                            await key(app, 'Escape', [], { to: 'bar' })
                            await S.sleep(500)
                            assert.equal((await views(app)).full, true, 'the live desk: Esc in the toolbar does not leave full screen')
                            // The page's own full screen inside the window's: the window stays full screen after.
                            await inPage(app, 'document.documentElement.requestFullscreen()', true)
                            assert.ok(await S.waitFor(async () => !(await views(app)).barShown), 'the page\'s own full screen: no toolbar')
                            await inPage(app, 'document.exitFullscreen()', true)
                            assert.ok(await S.waitFor(async () => (await views(app)).barShown), 'back')
                            assert.equal((await views(app)).full, true, 'the window is still full screen (F11 is the person\'s)')
                            // The drawn button leaves it.
                            await pointer(app, 'mouseMove', 300, 0)
                            assert.ok(await S.waitFor(() => bar.isVisible('#fsx')))
                            await bar.click('#fsx')
                            assert.ok(await S.waitFor(async () => !(await views(app)).full), 'the drawn button leaves full screen')
                            assert.ok(await S.waitFor(async () => (await views(app)).bar.height === 64 && (await views(app)).page.y === 64), 'bar and page as before')
                            await activate(bar, 'di.iiii — public spaces on the open web')
                        } else {
                            await key(app, 'F11')
                            assert.ok(await S.waitFor(async () => !(await views(app)).full), 'F11 again: out')
                        }
                        await S.setSize(app, w, h)
                    }

                    // Zoom: Ctrl+= twice, a drawn "125 %" only when not 100 %; a click gives 100 %.
                    await key(app, '=', ['control'])
                    await key(app, '=', ['control'])
                    assert.ok(await S.waitFor(async () => (await bar.isVisible('#zm')) && (await bar.textContent('#zm')) === '125 %'), 'the readout says 125 %')
                    assert.ok(await S.waitFor(async () => Math.abs((await views(app)).zoom - 1.25) < 0.001), 'the page is at 125 %')
                    assert.equal((await views(app)).barZoom, 1, 'the toolbar never zooms')
                    await fit(bar, `r3 zoom ${name} ${w}x${h}@${scale}`, tt)
                    await shot(app, 'zoom', size, scale)
                    if (first) {
                        await key(app, '-', ['control'])
                        assert.ok(await S.waitFor(async () => (await bar.textContent('#zm')) === '110 %'), 'Ctrl+- : 110 %')
                        await key(app, '0', ['control'])
                        assert.ok(await S.waitFor(async () => !(await bar.isVisible('#zm'))), 'Ctrl+0: 100 %, no readout')
                        // Ctrl+wheel on a page that does not use it zooms it, never the toolbar
                        await app.evaluate(({ BaseWindow }) => {
                            const page = BaseWindow.getAllWindows()[0].contentView.children.find((v) => v.getVisible() && !v.webContents.getURL().startsWith('di-app:'))
                            page.webContents.sendInputEvent({ type: 'mouseWheel', x: 300, y: 300, deltaX: 0, deltaY: 120, wheelTicksY: 1, canScroll: true, modifiers: ['control'] })
                        })
                        assert.ok(await S.waitFor(async () => (await views(app)).zoom > 1.05 && (await bar.isVisible('#zm'))), 'Ctrl+wheel zoomed in, the readout shows')
                        tt.diagnostic(`after one Ctrl+wheel: ${await bar.textContent('#zm')}`)
                        // per site: the other site (your di) is still 100 %
                        await activate(bar, 'Spaces')
                        assert.equal(await bar.isVisible('#zm'), false, 'your di is not zoomed')
                        await activate(bar, 'di.iiii — public spaces on the open web')
                    }
                    await bar.click('#zm')
                    assert.ok(await S.waitFor(async () => !(await bar.isVisible('#zm')) && Math.abs((await views(app)).zoom - 1) < 0.001), 'the click gave 100 %')

                    // A tab's drawn menu: Move to screen ▸ the screens, over the page (the page does not move).
                    const before = await views(app)
                    await bar.locator('.tab.on').click({ button: 'right' })
                    assert.ok(await S.waitFor(() => bar.isVisible('#menu')), 'the tab menu is drawn')
                    await bar.locator('#menu .mi', { hasText: 'Move to screen' }).hover()
                    assert.ok(await S.waitFor(() => bar.isVisible('#sub')), 'the screens list is drawn beside it')
                    const names = await bar.locator('#sub .mi .t').allTextContents()
                    tt.diagnostic(`Move to screen: ${JSON.stringify(names)}`)
                    assert.deepEqual([...names].sort(), ['Laptop', 'Screen 2', 'Screen 3, turned'])
                    // the name is never cut; the size gives way first (review r3: "e.." at 480x360)
                    const rowsFit = await bar.evaluate(() => [...document.querySelectorAll('#sub .mi')].map((r) => {
                        const t = r.querySelector('.t'); const k = r.querySelector('.k')
                        return { name: t.textContent, here: r.title.includes("this window's screen"), nameWhole: t.scrollWidth <= t.clientWidth + 1, size: k && !k.hidden ? k.textContent : '', sizeWhole: !k || k.hidden || k.scrollWidth <= k.clientWidth + 1 }
                    }))
                    tt.diagnostic(`NAMES ${name} ${w}x${h}@${scale}: ${JSON.stringify(rowsFit)}`)
                    for (const r of rowsFit) assert.deepEqual([r.name, r.nameWhole, r.sizeWhole], [r.name, true, true], `"${r.name}" whole, its size whole or dropped`)
                    // this window's screen is always marked: "· this screen", or "here" where that has no room (review r5)
                    const hereRows = rowsFit.filter((r) => r.here)
                    assert.equal(hereRows.length, 1, 'one screen is this window\'s')
                    assert.match(hereRows[0].size, /( · this screen|^here)$/, `"${hereRows[0].name}" says it is this screen`)
                    // the tab menu holds the one place of the forget item: short, whole at 480x360 (review r4); the long text on hover
                    assert.deepEqual(await bar.locator('#menu .mi .t').allTextContents(), ['Reload', 'Open it twice', 'Move to screen', 'Show it full on a screen', 'Reopen closed tab', 'Close the others', 'Forget camera & mic answers'])
                    assert.equal(await bar.locator('#menu .mi', { hasText: 'Forget' }).getAttribute('title'), 'Forget camera and microphone answers: each address asks again next time')
                    const menuRows = await bar.evaluate(() => [...document.querySelectorAll('#menu .mi .t, #menu .mh')].map((t) => ({ text: t.textContent, whole: t.scrollWidth <= t.clientWidth + 1 })))
                    tt.diagnostic(`MENU ${name} ${w}x${h}@${scale}: ${JSON.stringify(menuRows)}`)
                    for (const r of menuRows) assert.equal(r.whole, true, `"${r.text}" whole in the tab menu`)
                    const covered = await views(app)
                    assert.deepEqual([covered.bar.height, covered.page], [h, before.page], 'the list lies over the window; the page did not move')
                    await fit(bar, `r3 tabmenu ${name} ${w}x${h}@${scale}`, tt)
                    await shot(app, 'tabmenu', size, scale)
                    await bar.keyboard.press('Escape')
                    assert.ok(await S.waitFor(async () => !(await bar.isVisible('#menu')) && (await views(app)).bar.height === 64), 'Esc closed it')

                    // "N more" is a drawn list too, checked at every size (review r4): new tabs until it is there
                    const keepIds = await bar.evaluate(() => state.tabs.map((x) => x.id))
                    for (let i = 0; i < 16 && !(await bar.isVisible('#more')); i++) {
                        await bar.click('#new')
                        assert.ok(await S.waitFor(() => bar.evaluate((n) => state.tabs.length === n, keepIds.length + i + 1)), 'a new tab')
                    }
                    tt.diagnostic(`"N more" at ${w}x${h}: ${(await bar.evaluate(() => state.tabs.length)) - keepIds.length} tabs added`)
                    assert.ok(await bar.isVisible('#more'), '"N more" is there')
                    {
                        await bar.click('#more')
                        assert.ok(await S.waitFor(() => bar.isVisible('#menu')), '"N more" list drawn')
                        const items = await bar.locator('#menu .mi .t').allTextContents()
                        tt.diagnostic(`"${(await bar.textContent('#more')).trim()}" lists ${JSON.stringify(items)}`)
                        assert.ok(items.length >= 1)
                        await fit(bar, `r3 more ${name} ${w}x${h}@${scale}`, tt)
                        await shot(app, 'more', size, scale)
                        await bar.locator('#menu .mi').first().click()
                        assert.ok(await onTitle(bar, items[0]), 'a row opens its tab')
                        assert.equal(await bar.isVisible('#menu'), false)
                        // the added tabs go again
                        await bar.evaluate((keep) => { for (const x of state.tabs) if (!keep.includes(x.id)) window.diBar.send('closeTab', x.id) }, keepIds)
                        assert.ok(await S.waitFor(() => bar.evaluate((n) => state.tabs.length === n, keepIds.length)), 'the added tabs closed')
                        await activate(bar, 'di.iiii — public spaces on the open web')
                    }
                }

                if (scale === 1.25) {
                    // Move to screen: the tab goes with its page as it is (no reload, no copy).
                    await S.setSize(app, 1536, 864)
                    await activate(bar, 'Spaces')
                    await inPage(app, 'window.__mark = "kept"')
                    const page = await views(app)
                    await bar.locator('.tab.on').click({ button: 'right' })
                    await bar.locator('#menu .mi', { hasText: 'Move to screen' }).click()
                    assert.ok(await S.waitFor(() => bar.isVisible('#sub')))
                    await bar.locator('#sub .mi', { has: bar.locator('.t', { hasText: /^Screen 3, turned$/ }) }).click()
                    assert.ok(await S.waitFor(async () => (await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().length)) === 2), 'a di window on HDMI-A-1')
                    const second = await app.evaluate(({ BaseWindow }, firstId) => BaseWindow.getAllWindows().find((w) => w.id !== firstId).id, page.id)
                    const there = await S.waitFor(async () => { const v = await views(app, second); return v && v.pageId === page.pageId ? v : null })
                    assert.ok(there, 'the same page (same webContents) is in the new window')
                    tt.diagnostic(`moved: window ${JSON.stringify(there.bounds)}`)
                    assert.ok(there.bounds.x >= 1536 && there.bounds.x + there.bounds.width <= 2400 && there.bounds.y >= 0 && there.bounds.y + there.bounds.height <= 1536, 'inside HDMI-A-1')
                    assert.equal(await inPage(app, 'window.__mark', false, second), 'kept', 'not loaded again')
                    assert.equal(await bar.locator('.tab').count(), 2, 'the first window has the other tabs')
                    assert.equal(await bar.locator('.tab .t', { hasText: /^Spaces$/ }).count(), 0, 'not a copy: the tab left')
                    const bar2 = await S.waitFor(() => app.windows().find((p) => p.url() === TOOLBAR && p !== bar))
                    assert.ok(await S.waitFor(async () => (await bar2.locator('.tab .t').allTextContents()).join() === 'Spaces'), 'the new window shows the tab')
                    await S.writeShot(app, 'r3-moved-HDMI-A-1-window@1.25x.png', null, second)
                    // and back: into the window already on DP-5; the emptied window closes
                    await bar2.locator('.tab.on').click({ button: 'right' })
                    await bar2.locator('#menu .mi', { hasText: 'Move to screen' }).click()
                    await bar2.locator('#sub .mi', { has: bar2.locator('.t', { hasText: /^Screen 2$/ }) }).click()
                    assert.ok(await S.waitFor(async () => (await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().length)) === 1), 'back in one window')
                    assert.ok(await onTitle(bar, 'Spaces'))
                    assert.equal(await inPage(app, 'window.__mark'), 'kept', 'still the same page')
                }
                await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.find((i) => i.label === 'View').submenu.items.find((i) => i.label === 'Unlock the live desk').click())
            })

            await t.test(`show mode at device scale ${scale}: full screen on the screen asked for, no bar, refused keys, asks to quit, a key leaves`, async (tt) => {
                for (const size of run.full) {
                    const [name, w, h] = size
                    const sh = await S.launch(`http://diiii.localhost/t/${encodeURIComponent('Show output')}`, { DI_DESKTOP_TEST_SCREENS: run.screens, DI_DESKTOP_TEST_HOLD_HINT: '1' }, ['--show', '--screen', name], { scale, proxyPort: port })
                    runs.push(sh)
                    const { app, bar } = sh
                    assert.ok(await S.waitFor(async () => (await views(app)).full, 10000), 'full screen')
                    const v0 = await views(app)
                    const want = JSON.parse(run.screens).find((d) => d.label === name).bounds
                    tt.diagnostic(`show on ${name}: window ${JSON.stringify(v0.bounds)}, screen ${JSON.stringify(want)}`)
                    assert.deepEqual([v0.bounds.x, v0.bounds.y], [want.x, want.y], `on ${name}`)
                    // no window manager here: full screen keeps the window's size, so the test gives it the screen's
                    await S.setSize(app, w, h)
                    const v = await views(app)
                    assert.deepEqual([v.page.y, v.page.height, v.bar.height], [0, h, 2], 'the page fills the screen; the toolbar is a 2 px edge')
                    const alpha = await barAlpha(app)
                    assert.equal(alpha.opaque, 0, `no bar and no line (${alpha.pixels} pixels see-through)`)
                    await shot(app, 'show', size, scale)
                    // A stray key does nothing; a short hint says how to leave.
                    for (const [k, m] of [['W', ['control']], ['F11', []], ['L', ['control']], ['B', ['control', 'shift']], ['=', ['control']], ['T', ['control']], ['R', ['control']]]) await key(app, k, m)
                    // Esc pressed in the toolbar view: show mode stays full screen (review 2026-12-06)
                    await key(app, 'Escape', [], { to: 'bar' })
                    await bar.evaluate(() => window.diBar.send('reveal', true))
                    await S.sleep(500)
                    const after = await views(app)
                    assert.equal(after.full, true, 'still full screen (after the stray keys and Esc in the toolbar)')
                    assert.equal(Math.abs(after.zoom - 1) < 0.001, true, 'not zoomed')
                    assert.equal(await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].contentView.children.length), 2, 'still one page (and the toolbar\'s view): no tab opened')
                    assert.equal(await bar.isVisible('#bar'), false, 'no bar')
                    assert.equal(await bar.isVisible('#hint'), true, 'the hint after a refused key')
                    assert.equal((await bar.textContent('#hint')).trim(), 'Ctrl+Shift+F11 leaves show mode')
                    // small, in the bottom right corner, never over the middle of the page (review r3)
                    tt.diagnostic(`show hint box: ${JSON.stringify(after.bar)} in ${w}x${h}`)
                    assert.deepEqual([after.bar.width, after.bar.height], [300, 28], 'a small box')
                    assert.ok(after.bar.x >= w / 2 && after.bar.y >= h / 2 && after.bar.x + after.bar.width <= w && after.bar.y + after.bar.height <= h, 'in the bottom right corner, inside the screen')
                    assert.equal(after.page.y, 0)
                    await fit(bar, `r3 show-hint ${name} ${w}x${h}@${scale}`, tt)
                    await bar.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
                    const hintAlpha = await barAlpha(app)
                    tt.diagnostic(`show hint band: ${hintAlpha.pixels} pixels, ${hintAlpha.opaque} drawn`)
                    assert.ok(hintAlpha.opaque > 0, 'the hint is painted in the toolbar view')
                    // the test holds the hint (DI_DESKTOP_TEST_HOLD_HINT=1) until it lets go: its picture is no race (review r4)
                    assert.ok(await painted(bar, '#hint'), 'the hint is painted')
                    // ...and the compositor has a frame of it at its corner place (a capture of the toolbar view is not empty)
                    assert.ok(await S.waitFor(async () => (await barAlpha(app)).opaque > 0, 3000), 'a frame of the hint is there')
                    const t0 = Date.now()
                    await shot(app, 'show-hint', size, scale, 0, true)
                    tt.diagnostic(`show-hint picture took ${Date.now() - t0} ms`)
                    if (S.SHOTS) {
                        // the picture holds the hint in its corner and nothing in the middle (the page is black there)
                        // read the bytes here: createFromPath takes "@1.25x" in the file name as a scale and halves the size
                        const lit = await app.evaluate(({ nativeImage }, [b64, sf, box]) => {
                            const img = nativeImage.createFromBuffer(Buffer.from(b64, "base64"))
                            const { width } = img.getSize()
                            const bmp = img.toBitmap()
                            const count = (x0, y0, x1, y1) => { let n = 0; for (let y = Math.round(y0 * sf); y < Math.round(y1 * sf); y++) for (let x = Math.round(x0 * sf); x < Math.round(x1 * sf); x++) { const i = (y * width + x) * 4; if (bmp[i] + bmp[i + 1] + bmp[i + 2] > 60) n++ } return n }
                            return { corner: count(box.x, box.y, box.x + box.width, box.y + box.height), middle: count(box.w / 2 - 100, box.h / 2 - 40, box.w / 2 + 100, box.h / 2 + 40) }
                        }, [fs.readFileSync(path.join(S.SHOTS, shotName('show-hint', size, scale))).toString('base64'), scale, { ...after.bar, w, h }])
                        tt.diagnostic(`show-hint picture: ${lit.corner} lit pixels in the corner box, ${lit.middle} in the middle`)
                        assert.ok(lit.corner > 200, 'the hint is in the picture, in its corner')
                        assert.equal(lit.middle, 0, 'nothing over the middle of the page')
                    }
                    // the hint at the other sizes too (review r4: every drawn list at 480x360, 864x1536 and 1536x864)
                    for (const [ow, oh] of scale === 1.25 ? [[480, 360], [864, 1536], [1536, 864]] : [[480, 360], [1536, 864]]) {
                        await S.setSize(app, ow, oh)
                        assert.ok(await S.waitFor(async () => { const b = (await views(app)).bar; return b.width === 300 && b.x === ow - 312 && b.y === oh - 40 }), `the hint in its corner at ${ow}x${oh}`)
                        await fit(bar, `r3 show-hint ${ow}x${oh}@${scale}`, tt)
                    }
                    await S.setSize(app, w, h)
                    assert.equal(await bar.isVisible('#hint'), true, 'held until the test lets go')
                    await bar.evaluate(() => window.diBar.send('releaseHint'))
                    assert.ok(await S.waitFor(async () => (await views(app)).bar.height === 2, 5000), 'the hint goes after 2.5 s')
                    // Quit and close ask (answered "keep" here); the window stays.
                    await key(app, 'Q', ['control'])
                    await S.sleep(2300)
                    await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].close())
                    await S.sleep(800)
                    assert.equal(sh.proc.exitCode, null, 'still open')
                    assert.deepEqual(S.readLog(sh.confirmLog), ['quit-show keep', 'quit-show keep'], 'each stray try asked once')
                    // The documented key leaves show mode: the bar is back, not full screen.
                    await key(app, 'F11', ['control', 'shift'])
                    assert.ok(await S.waitFor(async () => { const x = await views(app); return !x.full && x.bar.height === 64 && x.page.y === 64 }), 'Ctrl+Shift+F11 left show mode')
                    assert.equal(fs.existsSync(path.join(sh.tmp, 'di-desktop-local', 'session.json')), false, 'show mode wrote no session')
                    await S.closeApp(app)
                }
                if (scale === 1.25) {
                    // An unknown screen: said on stderr. The line comes at start, before
                    // Playwright hands over the process (its own reader has taken it by then),
                    // so this start is a plain spawn of the same app that reads stderr from
                    // its first byte. SIGTERM quits at once, no question.
                    const direct = S.spawnApp(home, { DI_DESKTOP_TEST_SCREENS: run.screens }, ['--show', '--screen', 'HDMI-A-9'], { scale, proxyPort: port })
                    runs.push(direct)
                    assert.ok(await S.waitFor(() => /no screen "HDMI-A-9"; screens: 1 Laptop \(eDP-1\) 1536×864; 2 Screen 2 \(DP-5\) 1536×864; 3 Screen 3, turned \(HDMI-A-1\) 864×1536/.test(direct.stderr.join('')), 30000), `said on stderr; it said: ${direct.stderr.join('').slice(-800)}`)
                    await S.sleep(1500)
                    direct.proc.kill('SIGTERM')
                    assert.ok(await S.waitFor(() => direct.proc.exitCode !== null || direct.proc.signalCode !== null, 12000), 'SIGTERM quit show mode')
                    assert.deepEqual(S.readLog(direct.confirmLog), [], 'no question')
                    // ...and it opens on the primary.
                    const sh = await S.launch(home, { DI_DESKTOP_TEST_SCREENS: run.screens }, ['--show', '--screen', 'HDMI-A-9'], { scale, proxyPort: port })
                    runs.push(sh)
                    assert.ok(await S.waitFor(async () => (await views(sh.app)).full, 10000))
                    assert.deepEqual([(await views(sh.app)).bounds.x, (await views(sh.app)).bounds.y], [0, 0], 'on the primary')
                    sh.proc.kill('SIGTERM')
                    assert.ok(await S.waitFor(() => sh.proc.exitCode !== null || sh.proc.signalCode !== null, 12000), 'SIGTERM quit show mode')
                    assert.deepEqual(S.readLog(sh.confirmLog), [], 'no question')
                }
            })
        }

        await t.test('restore: same tabs, open tab, size, place, folded, full screen, zoom; a gone screen falls back; --show and --fresh never take it', async (tt) => {
            const dataDir = fs.mkdtempSync(path.join(process.env.TMPDIR || require('node:os').tmpdir(), 'di-desktop-restore-'))
            const screens = RUNS[1].screens
            const file = path.join(dataDir, 'di-desktop-local', 'session.json')
            const first = await S.launch(home, { DI_DESKTOP_TEST_SCREENS: screens }, [], { scale: 1.25, proxyPort: port, dataDir })
            runs.push(first)
            const { app, bar } = first
            await go(bar, '/light/')
            assert.ok(await onTitle(bar, 'Light'))
            await openTab(bar, `${copy}/`, 'di.iiii — public spaces on the open web')
            await openTab(bar, '/spaces', 'Spaces')
            await activate(bar, 'di.iiii — public spaces on the open web')
            await key(app, '=', ['control'])
            assert.ok(await S.waitFor(async () => (await bar.textContent('#zm')) === '110 %'))
            await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].setBounds({ x: 120, y: 60, width: 1200, height: 700 }))
            await S.sleep(500)
            const placed = await views(app)
            await key(app, 'B', ['control', 'shift'])
            await key(app, 'F11')
            assert.ok(await S.waitFor(async () => (await views(app)).full))
            // unlock the desk so Ctrl+Q quits at once
            await menuClick(app, 'Unlock the live desk')
            await key(app, 'Q', ['control'])
            assert.ok(await S.waitFor(() => first.proc.exitCode !== null || first.proc.signalCode !== null, 12000), 'quit')
            const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
            tt.diagnostic(`session.json: ${JSON.stringify(saved)}`)

            const again = await S.launch(home, { DI_DESKTOP_TEST_SCREENS: screens }, [], { scale: 1.25, proxyPort: port, dataDir })
            runs.push(again)
            const b2 = again.bar
            assert.ok(await S.waitFor(async () => (await b2.locator('.tab').count()) === 3 || (await views(again.app)).full, 10000))
            assert.ok(await S.waitFor(async () => (await views(again.app)).full, 8000), 'full screen again')
            const back = await views(again.app)
            assert.equal(back.bar.height, 2, 'full screen: the edge only')
            // reveal to read the tabs
            await pointer(again.app, 'mouseMove', 300, 0)
            assert.ok(await S.waitFor(() => b2.isVisible('#bar')))
            const tabs = await b2.locator('.tab').evaluateAll((nodes) => nodes.map((n) => `${n.classList.contains('on') ? '*' : ''}${n.querySelector('.lk') ? 'locked ' : ''}${n.querySelector('.t').textContent}`))
            tt.diagnostic(`restored tabs: ${JSON.stringify(tabs)}`)
            assert.deepEqual(tabs, ['locked Light', '*di.iiii — public spaces on the open web', 'Spaces'], 'same tabs, same open tab, the desk locked again')
            assert.equal(await b2.textContent('#zm'), '110 %', 'the copy\'s zoom, per site')
            assert.ok(await S.waitFor(async () => Math.abs((await views(again.app)).zoom - 1.1) < 0.001), 'the page is at 110 %')
            assert.deepEqual([back.bounds.x, back.bounds.y, back.bounds.width, back.bounds.height], [placed.bounds.x, placed.bounds.y, placed.bounds.width, placed.bounds.height], 'same size and place')
            // leave full screen: folded as it was
            await key(again.app, 'F11')
            assert.ok(await S.waitFor(async () => !(await views(again.app)).full && (await views(again.app)).bar.height === 3), 'folded, as it was')
            again.proc.kill('SIGTERM')
            assert.ok(await S.waitFor(() => again.proc.exitCode !== null || again.proc.signalCode !== null, 12000))

            // the server is down at the restart: every load fails (a proxy port nobody listens on), the
            // offline page shows, and the tabs keep their own titles and addresses in session.json (review r5).
            const keptTabs = (json) => json.windows.map((win) => win.tabs.map((tab) => [tab.title, tab.url]))
            const upTabs = keptTabs(JSON.parse(fs.readFileSync(file, 'utf8')))
            const deadServer = require('node:net').createServer()
            const deadPort = await S.listen(deadServer)
            await new Promise((resolve) => deadServer.close(resolve))
            const down = await S.launch(home, { DI_DESKTOP_TEST_SCREENS: screens }, [], { scale: 1.25, proxyPort: deadPort, dataDir })
            runs.push(down)
            assert.ok(await S.waitFor(async () => String((await views(down.app))?.pageUrl).startsWith('di-offline:'), 20000), 'the open tab shows the offline page')
            // it comes back folded (as it was left): reveal the bar to reach the tabs
            const revealDown = async () => {
                await pointer(down.app, 'mouseMove', 300, 0)
                return S.waitFor(async () => (await down.bar.locator('.tab').count()) === 3, 8000)
            }
            assert.ok(await revealDown(), 'three tabs drawn')
            // open each tab, so each one fails its load, then give the keeper time to save
            for (let i = 0; i < 3; i++) {
                assert.ok(await revealDown(), `tab ${i + 1}: the bar revealed`)
                await down.bar.locator('.tab').nth(i).dispatchEvent('mousedown', { button: 0 })
                assert.ok(await S.waitFor(async () => String((await views(down.app))?.pageUrl).startsWith('di-offline:'), 20000), `tab ${i + 1}: the offline page`)
                await S.sleep(800)
            }
            assert.ok(await revealDown(), 'the bar revealed to read the tabs')
            const downTitles = await down.bar.locator('.tab .t').allTextContents()
            tt.diagnostic(`server down: tabs ${JSON.stringify(downTitles)}`)
            await S.sleep(1500)
            down.proc.kill('SIGTERM')
            assert.ok(await S.waitFor(() => down.proc.exitCode !== null || down.proc.signalCode !== null, 12000))
            const downTabs = keptTabs(JSON.parse(fs.readFileSync(file, 'utf8')))
            tt.diagnostic(`server down: session.json tabs ${JSON.stringify(downTabs)}`)
            assert.deepEqual(downTabs, upTabs, 'the saved titles and addresses are unchanged')
            assert.ok(!downTitles.includes('di.iiii'), 'no tab is renamed "di.iiii" by the offline page')

            // The screen it was on is gone: the window comes to the primary, fitted.
            const gone = JSON.parse(fs.readFileSync(file, 'utf8'))
            gone.windows[0].display = { id: 999, label: 'HDMI-A-7', bounds: { x: 5000, y: 0, width: 864, height: 1536 } }
            gone.windows[0].bounds = { x: 5100, y: 100, width: 800, height: 1400 }
            fs.writeFileSync(file, JSON.stringify(gone))
            const fell = await S.launch(home, { DI_DESKTOP_TEST_SCREENS: screens }, [], { scale: 1.25, proxyPort: port, dataDir })
            runs.push(fell)
            const fb = await views(fell.app)
            tt.diagnostic(`gone screen: window ${JSON.stringify(fb.bounds)}`)
            assert.ok(fb.bounds.x >= 0 && fb.bounds.y >= 0 && fb.bounds.x + fb.bounds.width <= 1536 && fb.bounds.y + fb.bounds.height <= 864, 'inside the primary (DP-5)')
            fell.proc.kill('SIGTERM')
            assert.ok(await S.waitFor(() => fell.proc.exitCode !== null || fell.proc.signalCode !== null, 12000))

            // --show and --fresh do not take the tabs of last time; show mode does not write them.
            const kept = fs.readFileSync(file, 'utf8')
            for (const args of [['--show'], ['--fresh']]) {
                const other = await S.launch(home, { DI_DESKTOP_TEST_SCREENS: screens }, args, { scale: 1.25, proxyPort: port, dataDir })
                runs.push(other)
                await S.sleep(1500)
                assert.equal(await other.bar.locator('.tab').count(), args[0] === '--show' ? 0 : 1, `${args[0]}: one home tab (in show mode no bar is drawn)`)
                const tabCount = await other.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].contentView.children.length - 1)
                assert.equal(tabCount, 1, `${args[0]}: one page, not the three of last time`)
                if (args[0] === '--show') assert.equal((await views(other.app)).full, true)
                other.proc.kill('SIGTERM')
                assert.ok(await S.waitFor(() => other.proc.exitCode !== null || other.proc.signalCode !== null, 12000))
                if (args[0] === '--show') assert.equal(fs.readFileSync(file, 'utf8'), kept, 'show mode left the file as it was')
            }
            fs.rmSync(dataDir, { recursive: true, force: true })
        })

        await t.test('the earlier Esc rule (DI_DESKTOP_TEST_ESC_TAP=0): a tap stays the page\'s; held 1 s, the revealed bar or the toolbar leaves; never on the live desk', async () => {
            const di = await S.launch(home, { DI_DESKTOP_TEST_ESC_TAP: '0' }, [], { scale: 1.25, proxyPort: port })
            runs.push(di)
            const { app, bar } = di
            assert.ok(await S.waitFor(async () => (await bar.textContent('#u')).includes('diiii.localhost')))
            await S.setSize(app, 1536, 864)
            const fullAway = async () => {
                await pointer(app, 'mouseLeave', 768, 200)
                await key(app, 'F11')
                assert.ok(await S.waitFor(async () => { const v = await views(app); return v.full && v.bar.height === 2 }), 'F11: full screen, bar away')
            }
            const reveal = async () => assert.ok(await revealBar(app, 768), 'revealed')
            await fullAway()
            const before = await inPage(app, 'window.__esc')
            await key(app, 'Escape')
            await S.sleep(500)
            assert.equal((await views(app)).full, true, 'a tap of Esc does not leave')
            assert.equal(await inPage(app, 'window.__esc'), before + 1, 'the page got its Esc')
            // held 1 s, Esc leaves (as Chrome's "press and hold Esc")
            await key(app, 'Escape', [], { type: 'down' })
            await S.sleep(1150)
            await key(app, 'Escape', ['isAutoRepeat'], { type: 'down' })
            await key(app, 'Escape', [], { type: 'up' })
            assert.ok(await S.waitFor(async () => !(await views(app)).full), 'a held Esc leaves')
            // at the revealed bar, and from the toolbar, Esc leaves
            await fullAway()
            await reveal()
            await key(app, 'Escape')
            assert.ok(await S.waitFor(async () => !(await views(app)).full), 'Esc at the revealed bar leaves')
            await fullAway()
            await reveal()
            await key(app, 'Escape', [], { to: 'bar' })
            assert.ok(await S.waitFor(async () => !(await views(app)).full), 'Esc in the toolbar leaves')
            // the live desk keeps its Esc with this setting too, from the page and from the toolbar
            await openTab(bar, '/light/', 'Light')
            await fullAway()
            const desk = await inPage(app, 'window.__esc')
            await key(app, 'Escape')
            await S.sleep(500)
            assert.equal((await views(app)).full, true, 'the live desk keeps its Esc')
            assert.equal(await inPage(app, 'window.__esc'), desk + 1, 'the desk got its Esc')
            await reveal()
            await key(app, 'Escape', [], { to: 'bar' })
            await S.sleep(500)
            assert.equal((await views(app)).full, true, 'the live desk: Esc in the toolbar does not leave')
            await S.closeApp(app)
        })

        // review r3 (2026-12-06): show mode while di is open, and the other way round
        await t.test('show mode with di already open, and di with a show already open: the second start goes to the first app', async (tt) => {
            const screens = screenList([['DP-5', 0, 0, 1536, 864], ['HDMI-A-1', 1536, 0, 864, 1536]])
            const all = (app) => app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().map((w) => ({ id: w.id, full: w.isFullScreen(), x: w.getBounds().x, y: w.getBounds().y })))
            const second = async (dataDir, args) => {
                const other = S.spawnApp(home, { DI_DESKTOP_TEST_SCREENS: screens }, args, { scale: 1.25, proxyPort: port, dataDir })
                runs.push(other)
                assert.ok(await S.waitFor(() => other.proc.exitCode !== null || other.proc.signalCode !== null, 30000), 'the second start hands over and ends')
                tt.diagnostic(`second start ${JSON.stringify(args)}: exit ${other.proc.exitCode}`)
                assert.equal(other.proc.exitCode, 0)
            }
            // a show screen asks before a quit: SIGTERM quits at once, no question
            const stop = async (r) => {
                r.proc.kill('SIGTERM')
                assert.ok(await S.waitFor(() => r.proc.exitCode !== null || r.proc.signalCode !== null, 12000), 'SIGTERM quit it')
            }
            // 1. di open (normal window), then --show --screen "Screen 2" (the turned one): a show window opens there
            const dataA = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'di-desktop-order-a-'))
            const di = await S.launch(home, { DI_DESKTOP_TEST_SCREENS: screens }, [], { scale: 1.25, proxyPort: port, dataDir: dataA })
            runs.push(di)
            const normal = (await all(di.app))[0]
            assert.equal(normal.full, false)
            await second(dataA, ['--show', '--screen', 'Screen 2'])
            assert.ok(await S.waitFor(async () => (await all(di.app)).length === 2, 15000), 'a show window beside the di window')
            const show = (await all(di.app)).find((w) => w.id !== normal.id)
            assert.ok(await S.waitFor(async () => (await views(di.app, show.id)) && (await views(di.app, show.id)).full, 10000), 'the show window is full screen')
            const sv = await views(di.app, show.id)
            tt.diagnostic(`order 1: di window ${JSON.stringify(normal)}, show window ${JSON.stringify(sv.bounds)} bar ${sv.bar.height}`)
            assert.deepEqual([sv.bounds.x, sv.bounds.y, sv.bar.height], [1536, 0, 2], 'on Screen 2, no bar')
            const nv = await views(di.app, normal.id)
            assert.deepEqual([nv.full, nv.bar.height], [false, 64], 'the di window as it was: not full screen, its bar')
            // the same again: no second show on that screen
            await second(dataA, ['--show', '--screen', 'HDMI-A-1'])
            await S.sleep(800)
            assert.equal((await all(di.app)).length, 2, 'one show per screen')
            await stop(di)
            // 2. a show running first, then a plain start: a normal di window opens beside it
            const dataB = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'di-desktop-order-b-'))
            const sh = await S.launch(home, { DI_DESKTOP_TEST_SCREENS: screens }, ['--show', '--screen', 'Screen 2'], { scale: 1.25, proxyPort: port, dataDir: dataB })
            runs.push(sh)
            assert.ok(await S.waitFor(async () => (await views(sh.app)).full, 10000), 'the show is full screen')
            const showFirst = (await all(sh.app))[0]
            await second(dataB, [])
            assert.ok(await S.waitFor(async () => (await all(sh.app)).length === 2, 15000), 'a normal di window beside the show')
            const plainWin = (await all(sh.app)).find((w) => w.id !== showFirst.id)
            assert.ok(await S.waitFor(async () => { const v = await views(sh.app, plainWin.id); return v && v.bar.height === 64 }, 10000), 'the new window has its bar')
            const pv = await views(sh.app, plainWin.id)
            const still = await views(sh.app, showFirst.id)
            tt.diagnostic(`order 2: show ${JSON.stringify(still.bounds)} full ${still.full}; di window ${JSON.stringify(pv.bounds)} full ${pv.full} bar ${pv.bar.height}`)
            assert.deepEqual([pv.full, still.full, still.bar.height], [false, true, 2], 'a normal window; the show stays full screen, no bar')
            // the new window is not locked as a show: it opens a tab
            const pages = () => sh.app.evaluate(({ webContents }) => webContents.getAllWebContents().filter((c) => !c.getURL().startsWith('di-app:')).length)
            const pagesBefore = await pages()
            await key(sh.app, 'T', ['control'], { winId: plainWin.id })
            assert.ok(await S.waitFor(async () => (await pages()) === pagesBefore + 1), 'Ctrl+T opened a tab in the di window')
            await stop(sh)
            for (const d of [dataA, dataB]) fs.rmSync(d, { recursive: true, force: true })
        })

        await t.test('questions never on the show screen: camera, share and quit ask in the di window; with only a show open, a quit asks in its corner', async (tt) => {
            const screens = screenList([['DP-5', 0, 0, 1536, 864], ['HDMI-A-1', 1536, 0, 864, 1536]])
            const ids = (app) => app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().map((w) => w.id))
            const handOver = async (other) => {
                runs.push(other)
                assert.ok(await S.waitFor(() => other.proc.exitCode !== null || other.proc.signalCode !== null, 30000), 'the second start hands over and ends')
            }
            const dataQ = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'di-desktop-questions-'))
            const qlog = path.join(dataQ, 'questions.log')
            const env = { DI_DESKTOP_TEST_SCREENS: screens, DI_DESKTOP_QUESTION_LOG: qlog }
            const di = await S.launch(home, env, [], { scale: 1.25, proxyPort: port, dataDir: dataQ })
            runs.push(di)
            const [normalId] = await ids(di.app)
            await handOver(S.spawnApp(home, env, ['--show', '--screen', 'Screen 2'], { scale: 1.25, proxyPort: port, dataDir: dataQ }))
            assert.ok(await S.waitFor(async () => (await ids(di.app)).length === 2, 15000), 'a show window beside the di window')
            const showId = (await ids(di.app)).find((id) => id !== normalId)
            assert.ok(await S.waitFor(async () => { const v = await views(di.app, showId); return v && v.full && v.pageUrl.startsWith('http') }, 15000), 'the show is full screen')
            assert.ok(await S.waitFor(async () => (await inPage(di.app, 'document.readyState', false, showId)) === 'complete', 15000), 'its page is loaded')
            const CAM = "navigator.mediaDevices.getUserMedia({ video: true }).then((s) => { s.getTracks().forEach((x) => x.stop()); return 'stream' }, (e) => e.name)"
            const MIC = "navigator.mediaDevices.getUserMedia({ audio: true }).then((s) => { s.getTracks().forEach((x) => x.stop()); return 'stream' }, (e) => e.name)"
            const SHARE = "navigator.mediaDevices.getDisplayMedia({ video: true }).then((s) => { s.getTracks().forEach((x) => x.stop()); return 'stream' }, (e) => e.name)"
            const from = (id) => (id === showId ? `show:${showId}` : `normal:${normalId}`)
            // 1. a di window and a show window: questions only in the di window, for itself and the quit
            const got1 = [await inPage(di.app, CAM, true, normalId), await inPage(di.app, CAM, true, showId), await inPage(di.app, SHARE, true, showId)]
            await key(di.app, 'Q', ['control'], { winId: normalId })
            assert.ok(await S.waitFor(() => S.readLog(qlog).some((l) => l.startsWith('quit-')), 8000), 'Ctrl+Q in the di window asked')
            tt.diagnostic(`with a di window: ${JSON.stringify(got1)}; ${JSON.stringify(S.readLog(qlog))}`)
            // share: under the test display Chromium refuses getDisplayMedia before the app's handler (no line
            // is written, measured r5), so its routing is checked as "never on the show", not as a line
            const noShare = (lines) => lines.filter((l) => !l.startsWith('share '))
            // lead r6: the show page's camera is refused with no question, even with a di window open
            assert.deepEqual(noShare(S.readLog(qlog)), [`media from=${from(normalId)} on=normal:${normalId}`, `media from=${from(showId)} on=none`, `quit-show from=${from(showId)} on=normal:${normalId}`], 'the di window asks for itself; the show page is refused; the quit is asked on the di window')
            assert.ok(S.readLog(qlog).filter((l) => l.startsWith('share from=show') || l.startsWith('share from=unknown')).every((l) => l.endsWith(' on=none')), 'a share from the show (or an unknown window) is refused')
            assert.ok(!S.readLog(qlog).some((l) => / on=show:/.test(l)), 'nothing asked on the show')
            assert.ok(got1.every((r) => r !== 'stream'), 'answered no by the test double')
            assert.equal(di.proc.exitCode, null, 'kept open (answered keep)')
            // 2. the di window closes: only the show is left
            await di.app.evaluate(({ BaseWindow }, id) => BaseWindow.fromId(id).close(), normalId)
            assert.ok(await S.waitFor(async () => (await ids(di.app)).length === 1, 8000), 'only the show window')
            const n1 = S.readLog(qlog).length
            const got2 = [await inPage(di.app, MIC, true, showId), await inPage(di.app, SHARE, true, showId)]
            // the quit guard: a second try within 2 s would quit at once, so each try waits it out
            await S.sleep(2100)
            await key(di.app, 'Q', ['control'], { winId: showId })
            assert.ok(await S.waitFor(() => S.readLog(qlog).slice(n1).some((l) => l.startsWith('quit-')), 8000), 'the quit asked')
            tt.diagnostic(`only a show: ${JSON.stringify(got2)}; ${JSON.stringify(S.readLog(qlog).slice(n1))}`)
            assert.deepEqual(noShare(S.readLog(qlog).slice(n1)), [`media from=show:${showId} on=none`, `quit-show from=show:${showId} on=corner:${showId}`])
            assert.ok(!S.readLog(qlog).some((l) => / on=show:/.test(l)), 'nothing asked on the show')
            assert.ok(got2.every((r) => r !== 'stream'), 'refused: no question can be shown')
            const kept = fs.readdirSync(dataQ).map((d) => path.join(dataQ, d, 'media-permissions.json')).filter((f) => fs.existsSync(f)).map((f) => fs.readFileSync(f, 'utf8')).join('')
            assert.ok(!/microphone/.test(kept), `the refusal is not remembered: ${kept}`)
            // 3. the drawn corner question itself (no canned answer now)
            await di.app.evaluate(() => { delete process.env.DI_DESKTOP_CONFIRM_ANSWER })
            await S.setSize(di.app, 864, 1536)
            await S.sleep(2100)
            await key(di.app, 'Q', ['control'], { winId: showId })
            const bar = await S.waitFor(() => di.app.windows().find((p) => p.url() === TOOLBAR && !p.isClosed()))
            assert.ok(await S.waitFor(() => bar.isVisible('#ask')), 'the question is drawn in the show window')
            assert.equal((await bar.textContent('#askt')).trim(), 'End the show?')
            const box = await S.waitFor(async () => { const v = await views(di.app, showId); return v && v.bar.width === 300 && v.bar.x === 864 - 312 ? v : null })
            tt.diagnostic(`corner question box: ${JSON.stringify(box && box.bar)} in 864x1536`)
            assert.deepEqual([box.bar.width, box.bar.height, box.bar.x + box.bar.width, box.bar.y + box.bar.height, box.page.y, box.page.height], [300, 28, 852, 1524, 0, 1536], 'the hint\'s size and corner; the page does not move')
            await fit(bar, 'r5 show-question HDMI-A-1 864x1536@1.25', tt)
            assert.ok(await painted(bar, '#ask'), 'the question is painted')
            assert.equal(await bar.evaluate(() => document.activeElement && document.activeElement.id), 'askKeep', 'Keep has the keys')
            await S.writeShot(di.app, 'r5-show-question-HDMI-A-1-864x1536@1.25x.png', [864, 1536, 1.25], showId)
            await bar.click('#askKeep')
            assert.ok(await S.waitFor(async () => !(await bar.isVisible('#ask')) && (await views(di.app, showId)).bar.height === 2), 'Keep: the question goes, the edge is back')
            assert.equal(di.proc.exitCode, null, 'the show is still on')
            await S.sleep(2100)
            await key(di.app, 'Q', ['control'], { winId: showId })
            assert.ok(await S.waitFor(() => bar.isVisible('#ask')), 'asked again')
            await bar.click('#askEnd')
            assert.ok(await S.waitFor(() => di.proc.exitCode !== null || di.proc.signalCode !== null, 12000), 'End: di.iiii quits')
            // 4. --plain runs: a --show start says on stderr why it did not open
            const dataP = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'di-desktop-plain-show-'))
            const pl = await S.launch(home, {}, ['--plain'], { scale: 1.25, proxyPort: port, dataDir: dataP })
            runs.push(pl)
            await handOver(S.spawnApp(home, {}, ['--show'], { scale: 1.25, proxyPort: port, dataDir: dataP }))
            assert.ok(await S.waitFor(() => /a --show start was not opened: this di\.iiii runs with --plain/.test(pl.stderr.join('')), 10000), `said on stderr; it said: ${pl.stderr.join('').slice(-400)}`)
            tt.diagnostic(`--plain + --show: ${pl.stderr.join('').split('\n').find((l) => l.includes('--show start'))}`)
            assert.equal(await pl.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1, 'still the one plain window')
        })

        await t.test('r3 pictures: every picture is its own', { skip: !S.SHOTS }, () => {
            const crypto = require('node:crypto')
            const files = fs.readdirSync(S.SHOTS).filter((f) => (f.startsWith('r3-') || f.startsWith('r5-')) && f.endsWith('.png'))
            const sums = new Map()
            for (const f of files) {
                const md5 = crypto.createHash('md5').update(fs.readFileSync(path.join(S.SHOTS, f))).digest('hex')
                assert.equal(sums.has(md5), false, `${f} has the same bytes as ${sums.get(md5)}`)
                sums.set(md5, f)
            }
        })
    } finally {
        for (const run of runs) {
            if (run.app) await S.closeApp(run.app).catch(() => {})
            else if (run.proc.exitCode === null && run.proc.signalCode === null) run.proc.kill('SIGKILL')
            if (!run.tmp.includes('di-desktop-restore-')) fs.rmSync(run.tmp, { recursive: true, force: true })
        }
        await new Promise((r) => server.close(r))
    }
})
