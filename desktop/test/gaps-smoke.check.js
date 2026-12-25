'use strict'
// Smoke test, the real app: what an outside browser does and the di app did
// not (N11699, N11717; each measured broken on 2026-12-25):
//   1. a di page keeps the screen awake and reads the list of screens
//   2. text that is not saved is never lost without a question: closing the
//      tab, reload, a link, closing the window, Ctrl+Q; Stay keeps, Leave goes
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const S = require('./support')

const HTML = '<!doctype html><title>di</title><button id="b" style="width:160px;height:60px">go</button><a id="l" href="/next">next</a><textarea id="t"></textarea>'
const start = async (t) => {
    const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(HTML) })
    const origin = `http://127.0.0.1:${await S.listen(server)}`
    t.after(() => server.close())
    return origin
}
const until = async (ask, ms = 8000) => {
    const end = Date.now() + ms
    for (;;) {
        const got = await Promise.resolve().then(ask).catch(() => false)
        if (got || Date.now() > end) return got
        await S.sleep(100)
    }
}
const key = (run, url, keyCode, modifiers) => run.app.evaluate(({ webContents }, [u, k, m]) => {
    const contents = webContents.getAllWebContents().find((c) => c.getURL() === u)
    for (const type of ['keyDown', 'keyUp']) contents.sendInputEvent({ type, keyCode: k, modifiers: m })
}, [url, keyCode, modifiers])
const asked = (run) => { try { return fs.readFileSync(run.confirmLog, 'utf8').split('\n').filter((l) => l.startsWith('unsaved')) } catch { return [] } }
const typeUnsaved = async (page) => {
    page.setDefaultTimeout(8000)
    await page.evaluate(() => window.addEventListener('beforeunload', (event) => { if (document.getElementById('t').value) event.preventDefault() }))
    await page.evaluate(() => { window.typedHere = true })
    await page.click('#t')
    await page.keyboard.type('unsaved')
}
// a person's click on the link (page.click waits for a navigation that is held back)
const follow = async (page) => {
    const box = await page.locator('#l').boundingBox()
    await page.mouse.move(box.x + 4, box.y + 4)
    await S.sleep(200)
    await page.mouse.click(box.x + 4, box.y + 4)
}
const tabCount = (run) => run.bar.evaluate(() => document.querySelectorAll('.tab').length)

test('a di page keeps the screen awake and gets the list of screens', async (t) => {
    const A = await start(t)
    const run = await S.launch(`${A}/home`)
    try {
        await run.page.evaluate(() => {
            document.getElementById('b').onclick = async () => {
                const lock = await navigator.wakeLock.request('screen').then((l) => (l.released ? 'released' : 'awake'), String)
                const screens = await window.getScreenDetails().then((d) => d.screens.length, String)
                window.got = { lock, screens }
            }
        })
        await run.page.click('#b')
        await until(() => run.page.evaluate(() => Boolean(window.got)))
        const got = await run.page.evaluate(() => window.got)
        assert.equal(got.lock, 'awake')
        assert.ok(got.screens >= 1, `the list of screens: ${got.screens}`)
    } finally {
        await S.closeApp(run.app)
    }
})

test('Stay: a closed tab, a reload, a link, a closed window and Ctrl+Q all keep the text that is not saved', async (t) => {
    const A = await start(t)
    const run = await S.launch(`${A}/home`)
    try {
        await typeUnsaved(run.page)
        const kept = async (n, what) => {
            assert.ok(await until(() => asked(run).length === n), `${what}: one question (${asked(run).length} of ${n})`)
            await S.sleep(300)
            assert.equal(await run.page.evaluate(() => document.getElementById('t').value), 'unsaved', `${what}: the text stays`)
            assert.equal(run.page.url(), `${A}/home`, `${what}: the page stays`)
        }
        await key(run, `${A}/home`, 'R', ['control'])
        await kept(1, 'reload')
        await follow(run.page)
        await kept(2, 'a link')
        await run.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].close())
        await kept(3, 'closing the window')
        await key(run, `${A}/home`, 'Q', ['control'])
        await kept(4, 'Ctrl+Q')
        await key(run, `${A}/home`, 'T', ['control'])
        assert.ok(await until(async () => await tabCount(run) === 2))
        // the tab with the text is behind: its × asks too, and brings it to the front
        await run.bar.click('.tab:first-of-type .x')
        await kept(5, 'closing the tab')
        assert.equal(await tabCount(run), 2)
        // a tab with nothing unsaved closes at once, no question
        await run.bar.click('.tab:last-of-type .x')
        assert.ok(await until(async () => await tabCount(run) === 1))
        assert.equal(asked(run).length, 5)
    } finally {
        await S.closeApp(run.app)
    }
})

test('Leave: the reload, the link, the tab and the window go on', async (t) => {
    const A = await start(t)
    const run = await S.launch(`${A}/home`, { DI_DESKTOP_CONFIRM_ANSWER: 'quit' })
    try {
        await typeUnsaved(run.page)
        await key(run, `${A}/home`, 'R', ['control'])
        assert.ok(await until(() => run.page.evaluate(() => !window.typedHere)), 'reloaded')
        assert.equal(asked(run).length, 1)
        await typeUnsaved(run.page)
        await follow(run.page)
        assert.ok(await until(() => run.page.url() === `${A}/next`), `the link was followed: ${run.page.url()}`)
        assert.equal(asked(run).length, 2)
        await key(run, `${A}/next`, 'T', ['control'])
        assert.ok(await until(async () => await tabCount(run) === 2))
        await run.bar.click('.tab:first-of-type')
        await typeUnsaved(run.page)
        await run.bar.click('.tab:first-of-type .x')
        assert.ok(await until(async () => await tabCount(run) === 1), 'the tab closed')
        assert.equal(asked(run).length, 3)
        const last = S.tabPages(run.app)[0]
        await typeUnsaved(last)
        const gone = new Promise((resolve) => run.proc.once('exit', () => resolve(true)))
        await run.app.evaluate(({ BaseWindow }) => { setTimeout(() => BaseWindow.getAllWindows()[0].close(), 50) })
        assert.ok(await Promise.race([gone, S.sleep(10000).then(() => false)]), 'the window closed and the app ended')
        assert.equal(asked(run).length, 4)
    } finally {
        if (run.proc.exitCode === null) await S.closeApp(run.app)
    }
})
