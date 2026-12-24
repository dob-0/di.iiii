'use strict'
// Smoke test, the real app: the question about text that is not saved next to
// a locked live desk, with two windows, with a small window a page opened, and
// with a page that leaves by itself (review of 2026-12-25, every case seen
// wrong in the real app before its fix). Also: a show window keeps the screen on.
/* global state, bar */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const S = require('./support')

const HTML = '<!doctype html><title>di</title><button id="b" onclick="location.href=\'/next\'" style="width:160px;height:60px">go</button><textarea id="t"></textarea>'
const SCREENS = JSON.stringify([{ id: 1, label: 'A', bounds: { x: 0, y: 0, width: 800, height: 900 } }, { id: 2, label: 'B', bounds: { x: 800, y: 0, width: 800, height: 900 } }])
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
const quitKey = (run, url) => run.app.evaluate(({ webContents }, u) => {
    const contents = webContents.getAllWebContents().find((c) => c.getURL() === u)
    for (const type of ['keyDown', 'keyUp']) contents.sendInputEvent({ type, keyCode: 'Q', modifiers: ['control'] })
}, url).catch(() => {})
const log = (run) => { try { return fs.readFileSync(run.confirmLog, 'utf8').trim().split('\n').filter(Boolean) } catch { return [] } }
const answer = (run, values) => run.app.evaluate((electron, v) => { Object.assign(process.env, v) }, values)
// the window opened first (getAllWindows gives no order to rely on)
const closeWindow = (run) => run.app.evaluate(({ BaseWindow }) => { const first = BaseWindow.getAllWindows().sort((a, b) => a.id - b.id)[0]; setTimeout(() => first.close(), 20) })
const typeUnsaved = async (page) => {
    page.setDefaultTimeout(8000)
    await page.evaluate(() => window.addEventListener('beforeunload', (event) => { if (document.getElementById('t').value) event.preventDefault() }))
    await page.click('#t')
    await page.keyboard.type('unsaved')
}
const text = (page) => page.evaluate(() => document.getElementById('t').value)
const exited = (run, ms = 10000) => until(() => run.proc.exitCode !== null || run.proc.signalCode !== null, ms)
const openPage = async (run, from, url) => {
    await from.evaluate((u) => { window.open(u) }, url)
    const page = await until(() => S.tabPages(run.app).find((p) => p.url() === url))
    assert.ok(page, `opened ${url}`)
    await page.waitForLoadState()
    return page
}

test('beside a locked desk: a page that leaves by itself asks nothing; a closed window asks about the desk and then the text', async (t) => {
    const A = await start(t)
    const run = await S.launch(`${A}/light`)
    try {
        const page = await openPage(run, run.page, `${A}/work`)
        await typeUnsaved(page)
        await run.bar.click('.tab:first-of-type')
        await page.evaluate(() => { window.tries = 0; window.loop = setInterval(() => { window.tries += 1; location.reload() }, 200) })
        await S.sleep(2500)
        assert.ok(await page.evaluate(() => { clearInterval(window.loop); return window.tries }) > 3, 'the page tried to leave')
        assert.deepEqual(log(run), [], 'no question over the desk')
        assert.equal(await text(page), 'unsaved')

        await answer(run, { DI_DESKTOP_CONFIRM_ANSWER: 'quit', DI_DESKTOP_UNSAVED_ANSWER: 'keep' })
        await closeWindow(run)
        assert.ok(await until(() => log(run).length === 2))
        await S.sleep(300)
        assert.deepEqual(log(run), ['quit-locked quit', 'unsaved 1 keep'])
        assert.equal(await text(page), 'unsaved', 'Stay: the window and its text are there')

        // a quit the desk refused forgets the yes about the text
        await answer(run, { DI_DESKTOP_CONFIRM_ANSWER: 'keep', DI_DESKTOP_UNSAVED_ANSWER: 'quit' })
        await S.sleep(2200)
        await quitKey(run, `${A}/work`)
        assert.ok(await until(() => log(run).length === 4))
        assert.deepEqual(log(run).slice(2), ['unsaved 1 quit', 'quit-locked keep'])
        await S.sleep(2200)
        await answer(run, { DI_DESKTOP_CONFIRM_ANSWER: 'quit', DI_DESKTOP_UNSAVED_ANSWER: 'quit' })
        await closeWindow(run)
        assert.ok(await exited(run), 'Leave: the window closed and the app ended')
        assert.deepEqual(log(run).slice(4), ['quit-locked quit', 'unsaved 1 quit'])
    } finally {
        if (run.proc.exitCode === null) await S.closeApp(run.app)
    }
})

test('two windows: a window gone under its question does not stop the next quit; text typed meanwhile is asked about', async (t) => {
    const A = await start(t)
    const two = async () => {
        const run = await S.launch(`${A}/one`, { DI_DESKTOP_TEST_SCREENS: SCREENS, DI_DESKTOP_UNSAVED_ANSWER: 'open' })
        const page = await openPage(run, run.page, `${A}/two`)
        const id = await run.bar.evaluate(() => state.tabs.find((tab) => tab.id === state.activeId || tab.active)?.id)
        await run.bar.evaluate((tab) => { bar.send('moveToScreen', { id: tab, screen: 2 }) }, id)
        assert.ok(await until(() => run.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().length === 2)), 'two windows')
        await typeUnsaved(run.page)
        return { run, page }
    }
    const first = await two()
    try {
        await quitKey(first.run, `${A}/two`)
        assert.ok(await until(() => log(first.run).length === 1))
        await closeWindow(first.run)
        await S.sleep(500)
        assert.equal(log(first.run).length, 1, 'one question at a time')
        assert.equal(await text(first.run.page), 'unsaved')
        await first.run.app.evaluate(({ BaseWindow }) => { BaseWindow.getAllWindows().sort((a, b) => a.id - b.id)[0].destroy() })
        await S.sleep(500)
        assert.equal(first.run.proc.exitCode, null, 'the other window stays')
        await quitKey(first.run, `${A}/two`)
        assert.ok(await exited(first.run), 'the next quit works')
    } finally {
        if (first.run.proc.exitCode === null) await S.closeApp(first.run.app)
    }
    const second = await two()
    try {
        await quitKey(second.run, `${A}/two`)
        assert.ok(await until(() => log(second.run).length === 1))
        await typeUnsaved(second.page)
        await answer(second.run, { DI_DESKTOP_UNSAVED_ANSWER: 'quit' })
        assert.ok(await exited(second.run))
        assert.equal(log(second.run).length, 2, 'the second window was asked about too')
    } finally {
        if (second.run.proc.exitCode === null) await S.closeApp(second.run.app)
    }
})

test('a button that leaves: after Leave the same press goes on; Ctrl+Q asks about a small window too', async (t) => {
    const A = await start(t)
    const run = await S.launch(`${A}/home`, { DI_DESKTOP_UNSAVED_ANSWER: 'quit' })
    try {
        await typeUnsaved(run.page)
        const box = await run.page.locator('#b').boundingBox()
        await run.page.mouse.click(box.x + 9, box.y + 9)
        assert.ok(await until(() => log(run).length === 1))
        await S.sleep(300)
        await run.page.mouse.click(box.x + 9, box.y + 9)
        assert.ok(await until(() => run.page.url() === `${A}/next`), 'the second press went on')
        assert.equal(log(run).length, 1)

        await answer(run, { DI_DESKTOP_UNSAVED_ANSWER: 'keep' })
        const opened = run.app.waitForEvent('window')
        await run.page.evaluate(() => { window.open('/small', '_blank', 'width=400,height=300') })
        const small = await opened
        await small.waitForLoadState()
        await typeUnsaved(small)
        await quitKey(run, `${A}/next`)
        assert.ok(await until(() => log(run).length === 2), 'asked')
        await S.sleep(300)
        assert.equal(await text(small), 'unsaved')
        await answer(run, { DI_DESKTOP_UNSAVED_ANSWER: 'quit' })
        await quitKey(run, `${A}/next`)
        assert.ok(await exited(run), 'Leave: the app ended')
    } finally {
        if (run.proc.exitCode === null) await S.closeApp(run.app)
    }
})

test('a show window keeps the screen on by itself; a normal window does not', async (t) => {
    const A = await start(t)
    const awake = (run) => run.app.evaluate(({ powerSaveBlocker }) => Array.from({ length: 20 }, (_, i) => i).filter((i) => powerSaveBlocker.isStarted(i)).length)
    const [show, normal] = await Promise.all([S.launch(`${A}/home`, {}, ['--show']), S.launch(`${A}/home`)])
    try {
        assert.equal(await awake(show), 1)
        assert.equal(await awake(normal), 0)
    } finally {
        await Promise.all([S.closeApp(show.app), S.closeApp(normal.app)])
    }
})
