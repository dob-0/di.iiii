'use strict'
// Smoke test, the real app: every line of a right click on a page (N11789).
// A real right click, the drawn list, a click on the line, and what came of it:
// the clipboard, the file, the tab, the field, the editor that took the drop.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const S = require('./support')

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==', 'base64')
const WEBP = Buffer.from('UklGRhwAAABXRUJQVlA4TA8AAAAvA8AAAAcQ/Y/+ByKi/wEA', 'base64')
const PAGE = `<!doctype html><title>Page</title><style>body{margin:0;font:20px sans-serif}div,p{position:absolute;margin:0}</style>
<div style="left:20px;top:20px"><img id="pic" src="/cat.png" width="80" height="60"></div>
<div style="left:140px;top:20px"><img id="made" width="80" height="60"></div>
<div style="left:20px;top:110px"><a id="link" href="/next">a link to next</a></div>
<div style="left:20px;top:150px"><a id="mail" href="mailto:hello@example.test">mail</a></div>
<p id="words" style="left:20px;top:190px">Lighthouse words here</p>
<div style="left:20px;top:240px"><input id="field" value="field text" style="font:20px sans-serif;width:200px"></div>
<div id="own" style="left:300px;top:20px;width:80px;height:60px;background:#ccc" oncontextmenu="event.preventDefault();window.ownMenu=1"></div>
<div id="rename" style="left:20px;top:300px"><input id="name" value="old" style="font:20px sans-serif" onblur="window.committed=this.value;this.disabled=true"></div>
<script>fetch('/cat.png').then(r=>r.blob()).then(b=>{document.getElementById('made').src=URL.createObjectURL(b)})</script>`
// An editor's place, as the canvas has it: it notes the drop a person's hand would make.
const EDITOR = (cls) => `<!doctype html><title>${cls === 'map-desk' ? 'Stage map' : 'Hall'}</title><style>body{margin:0}section{height:100vh}</style><section class="${cls}"></section><script>
window.took=[];const s=document.querySelector('section');s.addEventListener('dragover',e=>e.preventDefault());
s.addEventListener('drop',async e=>{e.preventDefault();const d=e.dataTransfer;const f=d.files[0];window.took.push({file:f?{name:f.name,type:f.type,size:f.size}:null,url:d.getData('text/uri-list'),words:d.getData('text/plain')})})</script>`

const start = async (t) => {
    const server = http.createServer((req, res) => {
        const at = req.url.split('?')[0]
        if (at === '/cat.png') { res.writeHead(200, { 'content-type': 'image/png' }); return res.end(PNG) }
        if (at === '/cat.webp') { res.writeHead(200, { 'content-type': 'image/webp' }); return res.end(WEBP) }
        if (at === '/cat.svg') { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30" fill="red"/></svg>') }
        if (at === '/framed') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<!doctype html><style>*{margin:0}img{width:300px;height:200px}</style><img src="/cat.' + (req.url.includes('webp') ? 'webp' : req.url.includes('svg') ? 'svg' : 'png') + '">' + (req.url.includes('made') ? '<script>fetch("/cat.png").then(r=>r.blob()).then(b=>{document.querySelector("img").src=URL.createObjectURL(b)})</script>' : '')) }
        res.writeHead(200, { 'content-type': 'text/html' })
        res.end(at === '/hall' ? EDITOR('raw-surface-shell') : at === '/map' ? EDITOR('map-desk') : at === '/page' ? PAGE : `<!doctype html><title>${at}</title>${at}`)
    })
    const origin = `http://127.0.0.1:${await S.listen(server)}`
    t.after(() => server.close())
    return origin
}
const SCREENS = JSON.stringify([
    { id: 1, label: 'left', bounds: { x: 0, y: 0, width: 1536, height: 864 }, scaleFactor: 1 },
    { id: 2, label: 'right', bounds: { x: 1536, y: 0, width: 1280, height: 720 }, scaleFactor: 1 }
])
// a key as the system sends it (Playwright's own keys go past the app's key handler)
const press = (run, keyCode) => run.app.evaluate(({ webContents }, [u, k]) => {
    const contents = webContents.getAllWebContents().find((c) => c.getURL() === u)
    for (const type of ['keyDown', 'keyUp']) contents.sendInputEvent({ type, keyCode: k })
}, [run.page.url(), keyCode])
const until = (fn, ms) => S.waitFor(() => Promise.resolve().then(fn).catch(() => null), ms)
const clip = (run) => run.app.evaluate(({ clipboard }) => clipboard.readText())
const setClip = (run, words) => run.app.evaluate(({ clipboard }, w) => clipboard.writeText(w), words)
const rows = (run) => run.bar.evaluate(() => [...document.querySelectorAll('#menu .mi')].map((n) => n.textContent.trim()))
const isOpen = (run) => run.bar.evaluate(() => !document.getElementById('menu').hidden && document.querySelectorAll('#menu .mi').length > 0)
const rightClick = async (run, selector) => {
    const box = await run.page.locator(selector).boundingBox()
    const at = [box.x + Math.min(30, box.width / 2), box.y + box.height / 2]
    await run.page.mouse.click(at[0], at[1], { button: 'right' })
    assert.ok(await until(() => isOpen(run)), `a list opens on ${selector}`)
    return at
}
const pickLine = async (run, label, list = '#menu') => {
    await run.bar.locator(`${list} .mi`, { hasText: label }).first().click()
}
const tabs = (run) => run.bar.evaluate(() => [...document.querySelectorAll('.tab')].map((n) => ({ on: n.classList.contains('on') || n.getAttribute('aria-selected') === 'true', text: n.textContent.trim() })))
const choose = (run, selector) => run.page.evaluate((s) => { const r = document.createRange(); r.selectNodeContents(document.querySelector(s)); const g = getSelection(); g.removeAllRanges(); g.addRange(r) }, selector)
const addTab = async (run, url) => {
    const before = S.tabPages(run.app).length
    await run.page.evaluate((u) => { window.open(u, '_blank') }, url)
    assert.ok(await until(() => S.tabPages(run.app).length > before), `${url} opens in a tab`)
}
const back = async (run) => { await run.bar.locator('.tab', { hasText: 'Page' }).first().click(); await S.sleep(150) }

test('a picture: copy, save, open, its address; one made in the page saves too', async (t) => {
    const A = await start(t)
    const save = S.withTmp()
    const run = await S.launch(`${A}/page`, { DI_DESKTOP_SAVE_DIR: save, DI_DESKTOP_TEST_SCREENS: SCREENS })
    try {
        await run.page.waitForFunction(() => document.getElementById('made').naturalWidth === 2 && document.getElementById('pic').naturalWidth === 2)
        await rightClick(run, '#pic')
        assert.deepEqual((await rows(run)).slice(0, 4), ['Copy picture', 'Save picture…', 'Open it on its own', 'Copy its address'])
        await pickLine(run, 'Copy picture')
        assert.ok(await until(() => run.app.evaluate(({ clipboard }) => clipboard.has('image/png'))), 'a picture on the clipboard')
        await rightClick(run, '#pic')
        await pickLine(run, 'Save picture')
        assert.ok(await until(() => fs.existsSync(path.join(save, 'cat.png')) && fs.readFileSync(path.join(save, 'cat.png')).equals(PNG)), 'the same bytes')
        await rightClick(run, '#made')
        await pickLine(run, 'Save picture')
        assert.ok(await until(() => fs.existsSync(path.join(save, 'picture.png')) && fs.readFileSync(path.join(save, 'picture.png')).equals(PNG)), 'the page\'s own picture, the same bytes')
        await rightClick(run, '#pic')
        await pickLine(run, 'Copy its address')
        assert.equal(await until(async () => (await clip(run)) || null), `${A}/cat.png`)
        await rightClick(run, '#pic')
        await pickLine(run, 'Open it on its own')
        assert.ok(await until(() => S.tabPages(run.app).some((p) => p.url() === `${A}/cat.png`)))
    } finally { await S.closeApp(run.app) }
})

test('a link: a new tab in front, another screen, its address, the other browser', async (t) => {
    const A = await start(t)
    const run = await S.launch(`${A}/page`, { DI_DESKTOP_TEST_SCREENS: SCREENS })
    try {
        await rightClick(run, '#link')
        await pickLine(run, 'Copy link')
        assert.equal(await until(async () => (await clip(run)) || null), `${A}/next`)
        await rightClick(run, '#mail')
        await pickLine(run, 'Copy link')
        assert.ok(await until(async () => (await clip(run)) === 'hello@example.test'), 'a mail link copies the address')
        await rightClick(run, '#link')
        await pickLine(run, 'Open in my other browser')
        assert.ok(await until(() => S.readLog(run.externalLog).some((l) => l.includes(`${A}/next`))), 'handed to the other browser')
        await rightClick(run, '#link')
        await pickLine(run, 'Open on another screen')
        assert.ok(await until(() => run.bar.evaluate(() => !document.getElementById('sub').hidden)))
        await pickLine(run, 'right', '#sub')
        assert.ok(await until(() => run.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().some((w) => w.getBounds().x >= 1000))), 'a window on the other screen')
        assert.ok(await until(() => S.tabPages(run.app).filter((p) => p.url() === `${A}/next`).length === 1))
        await rightClick(run, '#link')
        await pickLine(run, 'Open in a new tab')
        assert.ok(await until(async () => (await tabs(run)).length === 2))
    } finally { await S.closeApp(run.app) }
})

test('chosen words: copy (list and Ctrl+C), search in a tab', async (t) => {
    const A = await start(t)
    const run = await S.launch(`${A}/page`)
    try {
        await choose(run, '#words')
        await run.page.keyboard.press('Control+c')
        assert.ok(await until(async () => (await clip(run)) === 'Lighthouse words here'), 'Ctrl+C')
        await setClip(run, '')
        await rightClick(run, '#words')
        await pickLine(run, 'Copy')
        assert.ok(await until(async () => (await clip(run)) === 'Lighthouse words here'), 'the line')
        await rightClick(run, '#words')
        await pickLine(run, 'Search the web')
        const asked = await until(() => run.app.evaluate(({ webContents }) => webContents.getAllWebContents().map((c) => c.getURL() || c.navigationHistory.getEntryAtIndex(0)?.url || '').find((u) => /Lighthouse/.test(decodeURIComponent(u)))))
        const count = await until(async () => (await tabs(run)).length === 2)
        assert.ok(asked || count, 'a tab with the search')
    } finally { await S.closeApp(run.app) }
})

test('where you type: cut, copy, paste, words only, all; a name being changed is still being changed', async (t) => {
    const A = await start(t)
    const run = await S.launch(`${A}/page`)
    const value = () => run.page.evaluate(() => document.getElementById('field').value)
    try {
        await run.page.click('#field')
        await rightClick(run, '#field')
        assert.deepEqual((await rows(run)).slice(-5), ['CutCtrl+X', 'CopyCtrl+C', 'PasteCtrl+V', 'Paste words onlyCtrl+Shift+V', 'Choose allCtrl+A'])
        await pickLine(run, 'Choose all')
        assert.ok(await until(() => run.page.evaluate(() => { const f = document.getElementById('field'); return f.selectionEnd - f.selectionStart === 10 })))
        await rightClick(run, '#field')
        await pickLine(run, 'Cut')
        assert.ok(await until(async () => (await value()) === ''))
        assert.equal(await clip(run), 'field text')
        await rightClick(run, '#field')
        await pickLine(run, 'Paste')
        assert.ok(await until(async () => (await value()) === 'field text'))
        await rightClick(run, '#field')
        await pickLine(run, 'Paste words only')
        assert.ok(await until(async () => (await value()).length === 20), 'the words are in twice')
        // the keys go to the list, not to the field
        await run.page.click('#name')
        await setClip(run, 'new ')
        await rightClick(run, '#name')
        assert.equal(await run.page.evaluate(() => window.committed), undefined, 'the edit goes on under the list')
        await press(run, 'Escape')
        assert.ok(await until(async () => !(await isOpen(run))), 'Esc closes the list')
        assert.equal(await run.page.evaluate(() => document.getElementById('name').disabled), false)
    } finally { await S.closeApp(run.app) }
})

test('Put it in my work: picture, link and words arrive as a drop; the editor comes forward', async (t) => {
    const A = await start(t)
    const run = await S.launch(`${A}/page`)
    try {
        await rightClick(run, '#link')
        assert.ok((await rows(run)).some((r) => /open your work first/.test(r)), 'said when no project is open')
        await press(run, 'Escape')
        await addTab(run, `${A}/hall`)
        const hall = await S.pageOf(run.app, (u) => u === `${A}/hall`)
        const took = (n) => until(async () => { const all = await hall.evaluate(() => window.took); return all.length >= n ? all : null })
        await back(run)
        await rightClick(run, '#pic')
        await pickLine(run, 'Put it in my work')
        assert.deepEqual((await took(1))[0].file, { name: 'cat.png', type: 'image/png', size: PNG.length })
        assert.ok(await until(async () => (await tabs(run)).find((x) => x.on && /Hall/.test(x.text))), 'the editor is in front')
        await back(run)
        await rightClick(run, '#link')
        await pickLine(run, 'Put it in my work')
        assert.equal((await took(2))[1].url, `${A}/next`)
        await back(run)
        await choose(run, '#words')
        await rightClick(run, '#words')
        await pickLine(run, 'Put them in my work')
        assert.equal((await took(3))[2].words, 'Lighthouse words here')
        // two editors: a list with their names
        await back(run)
        await addTab(run, `${A}/map`)
        await back(run)
        await rightClick(run, '#made')
        await pickLine(run, 'Put it in my work')
        assert.deepEqual(await until(async () => { const r = await run.bar.evaluate(() => [...document.querySelectorAll('#sub .mi')].map((n) => n.textContent.trim())); return r.length ? r : null }), ['Hall', 'Stage map'])
        await pickLine(run, 'Stage map', '#sub')
        const map = await S.pageOf(run.app, (u) => u === `${A}/map`)
        assert.ok(await until(async () => (await map.evaluate(() => window.took[0]?.file?.type)) === 'image/png'))
    } finally { await S.closeApp(run.app) }
})

test('a page with a right click of its own keeps it; an empty place: address, PDF, keys of the list', async (t) => {
    const A = await start(t)
    const save = S.withTmp()
    const run = await S.launch(`${A}/page`, { DI_DESKTOP_SAVE_DIR: save })
    try {
        const own = await run.page.locator('#own').boundingBox()
        await run.page.mouse.click(own.x + 20, own.y + 20, { button: 'right' })
        await S.sleep(500)
        assert.equal(await run.page.evaluate(() => window.ownMenu), 1)
        assert.equal(await isOpen(run), false)
        const empty = async () => { await run.page.mouse.click(700, 400, { button: 'right' }); assert.ok(await until(() => isOpen(run))) }
        await empty()
        assert.deepEqual(await rows(run), ['BackAlt+Left', 'ReloadCtrl+R', 'Find on this page…Ctrl+F', 'Print or save as PDF…Ctrl+P', 'Copy this address', 'Open in my other browser'])
        // arrows from the page: Back is off, so the fourth down is Copy this address
        for (const key of ['Down', 'Down', 'Down', 'Down', 'Return']) { await press(run, key); await S.sleep(60) }
        assert.ok(await until(async () => (await clip(run)) === `${A}/page`), 'the arrows and Enter pick Copy this address')
        await empty()
        await pickLine(run, 'Print or save as PDF')
        assert.ok(await until(async () => (await rows(run)).some((r) => /Save as PDF/.test(r))))
        await pickLine(run, 'Save as PDF')
        assert.ok(await until(() => fs.existsSync(path.join(save, 'Page.pdf')) && fs.readFileSync(path.join(save, 'Page.pdf')).subarray(0, 5).toString() === '%PDF-'))
        await empty()
        await run.page.evaluate(() => { window.before = 1 })
        await pickLine(run, 'Reload')
        assert.ok(await until(() => run.page.evaluate(() => window.before === undefined)))
    } finally { await S.closeApp(run.app) }
})

for (const scale of S.SCALES) {
    test(`every list fits at every size, at ${scale}`, async (t) => {
        const A = await start(t)
        const run = await S.launch(`${A}/page`, { DI_DESKTOP_TEST_SCREENS: SCREENS }, [], { scale })
        try {
            await addTab(run, `${A}/hall`)
            await back(run)
            for (const [label, w, h] of S.DESIGN_SIZES.filter((s) => s[3] === scale)) {
                await S.setSize(run.app, w, h)
                for (const [scene, selector] of [['picture', '#pic'], ['link', '#link'], ['words', '#words'], ['typing', '#field'], ['empty', null]]) {
                    if (scene === 'words') await choose(run, '#words')
                    if (scene === 'empty') await run.page.evaluate(() => getSelection().removeAllRanges())
                    if (scene === 'typing') await run.page.click('#field')
                    if (selector) await rightClick(run, selector)
                    else {
                        // the far corner: the list opens to the other side
                        const size = await run.page.evaluate(() => [innerWidth, innerHeight])
                        await run.page.mouse.click(size[0] - 6, size[1] - 6, { button: 'right' })
                        assert.ok(await until(() => isOpen(run)))
                    }
                    await S.checkFit(run, `right-click-${scene}-${label}@${scale}`, t)
                    await S.writeShot(run.app, `right-click-${scene}-${label}-${w}x${h}@${scale}x.png`, [w, h, scale])
                    await press(run, 'Escape')
                    assert.ok(await until(async () => !(await isOpen(run))))
                }
            }
        } finally { await S.closeApp(run.app) }
    })
}

test('a picture in a frame of its own process (a di code page, another site) is copied too', async (t) => {
    const A = await start(t)
    const B = A.replace('127.0.0.1', 'localhost')
    const save = S.withTmp()
    const run = await S.launch(`${A}/plain`, { DI_DESKTOP_SAVE_DIR: save })
    try {
        for (const [name, src, box] of [['sandboxed', `${A}/framed`, 'allow-scripts'], ['another site', `${B}/framed`, null], ['a webp picture', `${B}/framed?webp`, null], ['a drawing', `${B}/framed?svg`, null], ['made in the frame', `${B}/framed?made`, null]]) {
            await run.page.evaluate(([u, b]) => new Promise((done) => {
                document.body.innerHTML = '<iframe id="f" style="width:300px;height:200px;border:0"></iframe>'
                const f = document.getElementById('f')
                if (b) f.setAttribute('sandbox', b)
                f.onload = () => setTimeout(done, 300)
                f.src = u
            }), [src, box])
            await setClip(run, 'before')
            await rightClick(run, '#f')
            await pickLine(run, 'Copy picture')
            assert.ok(await until(() => run.app.evaluate(({ clipboard }) => clipboard.has('image/png'))), `${name}: a picture on the clipboard`)
            if (name !== 'made in the frame') continue
            await rightClick(run, '#f')
            await pickLine(run, 'Save picture')
            assert.ok(await until(() => fs.existsSync(path.join(save, 'picture.png'))), 'saved')
        }
    } finally { await S.closeApp(run.app) }
})

test('a page that goes full screen while its list is open has its keys', async (t) => {
    const A = await start(t)
    const run = await S.launch(`${A}/page`)
    try {
        await run.page.evaluate(() => {
            window.got = 0
            addEventListener('keydown', () => { window.got++ })
            addEventListener('contextmenu', () => setTimeout(() => document.documentElement.requestFullscreen(), 700))
        })
        await rightClick(run, '#words')
        assert.ok(await until(() => run.page.evaluate(() => Boolean(document.fullscreenElement))), 'the page is full')
        assert.ok(await until(async () => !(await isOpen(run))), 'the list is closed')
        await press(run, 'b')
        assert.ok(await until(() => run.page.evaluate(() => window.got > 0)), 'the key reached the page')
    } finally { await S.closeApp(run.app) }
})
