'use strict'
// Smoke test, the real app: find on this page, and a tab's own list (N11789).
const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const S = require('./support')

const start = async (t) => {
    const server = http.createServer((req, res) => {
        res.writeHead(200, { 'content-type': 'text/html' })
        const name = req.url.slice(1)
        res.end(`<!doctype html><title>${name}</title><p>apple one</p><p>apple two</p><p>apple three</p><a id="l" href="/${name}-next">next</a><textarea id="t"></textarea>
<script>if(location.pathname==='/keeps')addEventListener('keydown',e=>{if(e.ctrlKey&&e.key==='f'){e.preventDefault();window.kept=1}})</script>`)
    })
    const origin = `http://127.0.0.1:${await S.listen(server)}`
    t.after(() => server.close())
    return origin
}
const SCREENS = JSON.stringify([
    { id: 1, label: 'left', bounds: { x: 0, y: 0, width: 1536, height: 864 }, scaleFactor: 1 },
    { id: 2, label: 'right', bounds: { x: 1536, y: 0, width: 1280, height: 720 }, scaleFactor: 1 }
])
const until = (fn, ms) => S.waitFor(() => Promise.resolve().then(fn).catch(() => null), ms)
const key = (run, url, keyCode, modifiers) => run.app.evaluate(({ webContents }, [u, k, m]) => {
    const contents = webContents.getAllWebContents().find((c) => c.getURL() === u)
    for (const type of ['keyDown', 'keyUp']) contents.sendInputEvent({ type, keyCode: k, modifiers: m })
}, [url, keyCode, modifiers])
const names = (run) => run.bar.evaluate(() => [...document.querySelectorAll('.tab')].map((n) => n.textContent.trim()))
const open = async (run, url) => {
    const before = (await names(run)).length
    await S.tabPages(run.app)[0].evaluate((u) => { window.open(u, '_blank') }, url)
    assert.ok(await until(async () => (await names(run)).length > before))
    return S.pageOf(run.app, (u) => u === url)
}
const tabList = async (run, name) => {
    await run.bar.locator('.tab', { hasText: name }).first().click({ button: 'right' })
    assert.ok(await until(() => run.bar.evaluate(() => !document.getElementById('menu').hidden)))
}
const pickLine = (run, label, list = '#menu') => run.bar.locator(`${list} .mi`, { hasText: label }).first().click()
const count = (run) => run.bar.evaluate(() => (document.getElementById('find').hidden ? null : document.getElementById('findN').textContent))

test('find: Ctrl+F, "1 of 3", next, back, Esc; a page that uses Ctrl+F keeps it', async (t) => {
    const A = await start(t)
    const run = await S.launch(`${A}/a`)
    try {
        await run.page.click('#t')
        await run.page.keyboard.press('Control+f')
        if (!await until(async () => (await count(run)) !== null, 2500)) await key(run, `${A}/a`, 'F', ['control'])
        assert.ok(await until(async () => (await count(run)) !== null), 'the field opens in the bar')
        await run.bar.fill('#findIn', 'apple')
        assert.ok(await until(async () => (await count(run)) === '1 of 3'), `first: ${await count(run)}`)
        await run.bar.press('#findIn', 'Enter')
        assert.ok(await until(async () => (await count(run)) === '2 of 3'), `next: ${await count(run)}`)
        await run.bar.press('#findIn', 'Shift+Enter')
        assert.ok(await until(async () => (await count(run)) === '1 of 3'), await count(run))
        await S.checkFit(run, 'find', t)
        await S.writeShot(run.app, 'find.png')
        await run.bar.fill('#findIn', 'zebra')
        assert.ok(await until(async () => (await count(run)) === 'not on this page'))
        await run.bar.press('#findIn', 'Escape')
        assert.ok(await until(async () => (await count(run)) === null), 'Esc closes it')
        const keeps = await open(run, `${A}/keeps`)
        await keeps.click('p')
        await keeps.keyboard.press('Control+f')
        assert.ok(await until(() => keeps.evaluate(() => window.kept)))
        await S.sleep(400)
        assert.equal(await count(run), null, 'the page kept its key')
    } finally { await S.closeApp(run.app) }
})

test('find fits at the smallest size, and shows over a folded bar', async (t) => {
    const A = await start(t)
    const run = await S.launch(`${A}/a`, {}, [], { scale: 1.6667 })
    try {
        const openFind = () => run.app.evaluate(({ Menu }) => { const find = (items) => { for (const i of items) { if (/^Find on this page/.test(i.label)) return i; const sub = i.submenu && find(i.submenu.items); if (sub) return sub } return null }; find(Menu.getApplicationMenu().items).click() })
        for (const [label, w, h] of S.DESIGN_SIZES.filter((s) => s[3] === 1.6667)) {
            await S.setSize(run.app, w, h)
            await openFind()
            assert.ok(await until(async () => (await count(run)) !== null))
            await run.bar.fill('#findIn', 'apple')
            // it goes on from the words chosen last, as every browser
            assert.ok(await until(async () => /^[123] of 3$/.test(await count(run))))
            await S.checkFit(run, `find-${label}`, t)
            await S.writeShot(run.app, `find-${label}-${w}x${h}.png`, [w, h, 1.6667])
            await run.bar.press('#findIn', 'Escape')
            assert.ok(await until(async () => (await count(run)) === null))
        }
    } finally { await S.closeApp(run.app) }
})

test('a tab: reload, twice, close the others, open the closed one again with its way back', async (t) => {
    const A = await start(t)
    const run = await S.launch(`${A}/a`, { DI_DESKTOP_TEST_SCREENS: SCREENS })
    try {
        await tabList(run, 'a')
        const list = await run.bar.evaluate(() => [...document.querySelectorAll('#menu .mi')].map((n) => n.textContent.trim()))
        for (const line of ['Reload', 'Open it twice', 'Move to screen', 'Show it full on a screen', 'Reopen closed tab', 'Close the others']) assert.ok(list.some((x) => x.startsWith(line)), `${line} in ${list}`)
        await S.checkFit(run, 'tab-list', t)
        await S.writeShot(run.app, 'tab-list.png')
        await run.page.evaluate(() => { window.before = 1 })
        await pickLine(run, 'Reload')
        assert.ok(await until(() => run.page.evaluate(() => window.before === undefined)))
        await tabList(run, 'a')
        await pickLine(run, 'Open it twice')
        assert.ok(await until(async () => (await names(run)).length === 2))
        const b = await open(run, `${A}/b`)
        await b.click('#l')
        assert.ok(await until(async () => (await names(run)).some((n) => n.includes('b-next'))))
        await tabList(run, 'a')
        await pickLine(run, 'Close the others')
        assert.ok(await until(async () => (await names(run)).length === 1), (await names(run)).join())
        await run.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].focus())
        await key(run, `${A}/a`, 'T', ['control', 'shift'])
        assert.ok(await until(async () => (await names(run)).some((n) => n.includes('b-next'))), 'the last closed is back')
        const again = await S.pageOf(run.app, (u) => u === `${A}/b-next`)
        await again.evaluate(() => { setTimeout(() => history.back(), 0) })
        assert.ok(await until(() => S.tabPages(run.app).some((p) => p.url() === `${A}/b`)), 'with its way back')
    } finally { await S.closeApp(run.app) }
})

test('close the others stops at a page that is not saved, when the answer is Stay', async (t) => {
    const A = await start(t)
    const run = await S.launch(`${A}/a`, { DI_DESKTOP_UNSAVED_ANSWER: 'keep' })
    try {
        const b = await open(run, `${A}/b`)
        await b.evaluate(() => addEventListener('beforeunload', (e) => e.preventDefault()))
        await b.click('#t')
        await b.keyboard.type('x')
        await open(run, `${A}/c`)
        await tabList(run, 'a')
        await pickLine(run, 'Close the others')
        await S.sleep(1500)
        assert.deepEqual((await names(run)).length, 3, 'nothing is lost')
    } finally { await S.closeApp(run.app) }
})

test('show it full on a screen: the page alone there; that screen is taken until it ends', async (t) => {
    const A = await start(t)
    const run = await S.launch(`${A}/a`, { DI_DESKTOP_TEST_SCREENS: SCREENS })
    try {
        await tabList(run, 'a')
        await pickLine(run, 'Show it full')
        await pickLine(run, 'right', '#sub')
        assert.ok(await until(() => run.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().length === 2)))
        assert.ok(await until(() => S.tabPages(run.app).filter((p) => p.url() === `${A}/a`).length === 2))
        await tabList(run, 'a')
        await pickLine(run, 'Show it full')
        assert.ok(await until(() => run.bar.evaluate(() => [...document.querySelectorAll('#sub .mi')].some((n) => /shows a page now/.test(n.textContent) && n.getAttribute('aria-disabled') === 'true'))))
        await S.checkFit(run, 'show-full-list', t)
    } finally { await S.closeApp(run.app) }
})

test('find ends when a tab from another window comes in; then it finds in that tab', async (t) => {
    const A = await start(t)
    const run = await S.launch(`${A}/a`, { DI_DESKTOP_TEST_SCREENS: SCREENS })
    try {
        await open(run, `${A}/b`)
        await tabList(run, 'b')
        await pickLine(run, 'Move to screen')
        await pickLine(run, 'right', '#sub')
        const bars = () => run.app.windows().filter((p) => p.url() === run.bar.url())
        assert.ok(await until(() => bars().length === 2))
        const run2 = { ...run, bar: bars().find((p) => p !== run.bar) }
        assert.ok(await until(async () => (await names(run2)).length === 1))
        await run.bar.evaluate(() => window.diBar.send('find'))
        assert.ok(await until(async () => (await count(run)) !== null))
        await run.bar.fill('#findIn', 'apple')
        assert.ok(await until(async () => /of 3$/.test(await count(run))))
        await tabList(run2, 'b')
        await pickLine(run2, 'Move to screen')
        await pickLine(run2, 'left', '#sub')
        assert.ok(await until(async () => (await names(run)).length === 2))
        assert.equal(await count(run), null, 'the field of the tab before is gone')
        await run.bar.evaluate(() => window.diBar.send('find'))
        assert.ok(await until(async () => (await count(run)) !== null))
        await run.bar.fill('#findIn', 'next')
        assert.ok(await until(async () => (await count(run)) === '1 of 1'), await count(run))
    } finally { await S.closeApp(run.app) }
})

test('right click in the address and in the find words: cut, copy, paste, choose all', async (t) => {
    const A = await start(t)
    const run = await S.launch(`${A}/a`)
    const clip = () => run.app.evaluate(({ clipboard }) => clipboard.readText())
    const listOpen = () => run.bar.evaluate(() => !document.getElementById('menu').hidden)
    try {
        await run.bar.locator('#ad').click({ button: 'right' })
        assert.ok(await until(listOpen), 'a list on the address')
        assert.deepEqual(await run.bar.locator('#menu .mi .t').allTextContents(), ['Cut', 'Copy', 'Paste', 'Choose all'])
        await S.checkFit(run, 'address-list', t)
        await S.writeShot(run.app, 'address-list.png')
        await open(run, `${A}/b`)
        assert.ok(await until(async () => !(await listOpen()) && !(await run.bar.isVisible('#in'))), 'another tab came forward: the list and the edit end')
        await run.bar.locator('.tab', { hasText: 'a' }).first().click()
        await run.bar.locator('#ad').click({ button: 'right' })
        assert.ok(await until(listOpen))
        await pickLine(run, 'Choose all')
        await run.bar.locator('#in').click({ button: 'right' })
        await run.bar.evaluate(() => document.getElementById('in').select())
        await run.bar.keyboard.press('Escape')
        assert.ok(await until(async () => !(await listOpen())))
        assert.equal(await run.bar.isVisible('#in'), true, 'the edit goes on after Esc closed the list')
        await run.bar.evaluate(() => document.getElementById('in').select())
        await run.bar.evaluate(() => { const r = document.getElementById('in').getBoundingClientRect(); document.getElementById('in').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 5 })) })
        assert.ok(await until(listOpen))
        await pickLine(run, 'Copy')
        assert.ok(await until(async () => (await clip()) === `${A}/a`), await clip())
        await run.app.evaluate(({ clipboard }, w) => clipboard.writeText(w), `${A}/pasted`)
        await run.bar.evaluate(() => { const r = document.getElementById('in').getBoundingClientRect(); document.getElementById('in').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 5 })) })
        assert.ok(await until(listOpen))
        await pickLine(run, 'Paste')
        assert.ok(await until(() => run.bar.evaluate((w) => document.getElementById('in').value === w, `${A}/pasted`)), 'pasted over the chosen address')
        await run.bar.press('#in', 'Enter')
        assert.ok(await until(() => S.tabPages(run.app).some((p) => p.url() === `${A}/pasted`)), 'and it goes there')
    } finally { await S.closeApp(run.app) }
})
