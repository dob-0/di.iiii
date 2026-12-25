'use strict'
// Smoke test: starts the real app (Electron under Playwright's _electron)
// against a fixture page on 127.0.0.1. Needs a display: run under xvfb-run or
// di-agent-screen exec, never on a person's own screen.
//   DI_TEST_NO_SANDBOX=1   add --no-sandbox (CI runners without user namespaces)
//   DI_DESKTOP_SHOTS=<dir> also write pictures: the plain window at 1536x864 and
//                          864x1536; the di window (toolbar) at the design's five
//                          sizes AT THEIR REAL DEVICE SCALE (laptop 1.6667, dp3 1.25,
//                          --force-device-scale-factor), with 4 tabs, 12 tabs, the
//                          locked desk and folded; a grab of the real X window
//                          (menu row or not) when ImageMagick's `import` is there.
// The di window runs behind a test proxy (--proxy-server) so its addresses are
// the real ones, diiii.localhost/... with no port, as in the design's cases.
// The di window's toolbar is fit-checked at every size: 0 elements past the
// edge, clipped, overlapping or broken into two lines (fitToolbar below).

const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { SHOTS, listen, TOOLBAR, SCALES, sleep, launch, pageOf, tabPages, closeApp, setSize, fitToolbar, fitLines, checkFit, atSizes, pngSize, writeShot, screenGrab, menuRow, keyTo, shoot, readLog, waitFor } = require('./support')

const midi = () => (async () => {
    try {
        const access = await navigator.requestMIDIAccess({ sysex: true })
        return { ok: true, sysex: access.sysexEnabled }
    } catch (error) {
        return { ok: false, name: error.name }
    }
})()

test('app on a fixture page and on an unreachable address', async (t) => {
    let port
    // loads per path (the crash test counts the desk's)
    const hits = new Map()
    const server = http.createServer((request, res) => {
        // through the test proxy the request line is the whole address
        const u = new URL(request.url, `http://${request.headers.host}`)
        const req = { url: `${u.pathname}${u.search}`, headers: { host: u.host } }
        hits.set(u.pathname, (hits.get(u.pathname) || 0) + 1)
        res.setHeader('content-type', 'text/html')
        if (req.url.startsWith('/redir')) { res.statusCode = 302; res.setHeader('location', `http://localhost:${port}/landed`); return res.end() }
        if (req.url.startsWith('/landed')) return res.end('<!doctype html><title>landed</title><p>frame after a redirect')
        if (req.url.startsWith('/frame')) return res.end('<!doctype html><title>frame</title><p>foreign frame')
        // pages of the di window test: a title per page, a dark page like di's
        // a copy started in scratch mode carries the page tag of src/components/TreeChip.jsx
        const chip = req.headers.host.startsWith('space-test.') ? '<div class="tree-chip" data-mode="scratch" role="status">dev copy · space-test · SCRATCH data, thrown away</div>' : ''
        const titled = (title) => res.end(`<!doctype html><meta charset="utf-8"><title>${title}</title><style>body{background:#000;color:#c9ccd2;font:16px system-ui;padding:32px}</style><h1>${title}</h1><p>${req.headers.host}${req.url}</p>${chip}`)
        if (req.url.startsWith('/light')) return titled('Light')
        if (req.url.startsWith('/spaces')) return titled('Spaces — di.iiii')
        if (req.url.startsWith('/t/')) return titled(decodeURIComponent(req.url.slice(3)).replace(/[<>&]/g, ''))
        // a file as a di page serves it (the assets API: plain text), and a page that opens files each way
        if (req.url.startsWith('/serverXR/api/spaces/')) { res.setHeader('content-type', 'text/plain'); return res.end(`# a note\n\n${req.url}\n`) }
        if (req.url.startsWith('/research/p/all-files')) {
            const asset = (n) => `/serverXR/api/spaces/s1/assets/${n}`
            return res.end(`<!doctype html><meta charset="utf-8"><title>Every file — Research — di.iiii</title><style>body{background:#000;color:#c9ccd2;font:16px system-ui;padding:32px}</style>
<h1>Every file</h1>
<button id="noopener" onclick="window.open('${asset('a1')}', '_blank', 'noopener,noreferrer')">open (noopener)</button>
<button id="blank" onclick="window.open('${asset('a2')}', '_blank')">open (_blank)</button>
<a id="link" target="_blank" rel="noopener noreferrer" href="${asset('a3')}">open (link)</a>
<button id="sized" onclick="window.open('${asset('a4')}', '_blank', 'noopener,width=480,height=360')">pop out (sized)</button>`)
        }
        if (req.headers.host && req.headers.host.includes('diiii.localhost')) return titled('di.iiii — public spaces on the open web')
        res.end(`<!doctype html><meta charset="utf-8"><title>fixture page</title>
<style>body{background:#000;color:#fff;font:18px system-ui;padding:32px}a{color:#4df9ff}iframe{width:60%;height:120px;border:1px solid #4df9ff}</style>
<h1>fixture page</h1><p>An allowed address. Links to other addresses leave the window.</p>
<p><a id="ext" target="_blank" href="http://localhost:${port}/ext">a link that opens a new window</a></p>
<iframe id="code" sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" srcdoc="<a id=in target=_blank rel=noopener href='http://localhost:${port}/inside'>a link inside a code page</a>"></iframe>
<iframe id="f" src="http://localhost:${port}/frame" allow="midi; camera"></iframe>
<p><button id="popup" onclick="window.open('http://localhost:${port}/popup')">window.open on click</button>
<button id="go" onclick="location.href='http://localhost:${port}/nav'">navigate on click</button></p>
<iframe id="g" src="${`http://127.0.0.1:${port}/redir`}"></iframe>`)
    })
    port = await listen(server)
    const allowedUrl = `http://127.0.0.1:${port}/`
    let main
    let offline
    let plainRun
    const runs = []
    try {
        await t.test('window, title, sandbox, permissions, gpu, external links', async (tt) => {
            main = await launch(allowedUrl)
            const { app, page, externalLog } = main
            await page.waitForLoadState('load')
            assert.equal(await page.title(), 'fixture page')
            assert.equal(await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].getTitle()), 'di.iiii')
            assert.equal(await page.evaluate(() => typeof require), 'undefined', 'node must not reach the page')
            assert.equal(await page.evaluate(() => typeof process), 'undefined')

            const allowed = await page.evaluate(midi)
            tt.diagnostic(`midi on the allowed origin: ${JSON.stringify(allowed)}`)
            // A runner with no sound-card MIDI backend answers InvalidStateError: the
            // permission was granted, there is just nothing to open. A refusal by the
            // app's policy is NotAllowedError (or SecurityError).
            assert.ok(allowed.ok || allowed.name === 'InvalidStateError', `allowed origin must not be refused: ${JSON.stringify(allowed)}`)
            if (allowed.ok) assert.equal(allowed.sysex, true)

            const frame = await waitFor(() => page.frames().find((f) => f.url().startsWith(`http://localhost:${port}/frame`)))
            assert.ok(frame, 'foreign frame loaded')
            const refused = await frame.evaluate(midi)
            tt.diagnostic(`midi on a disallowed origin: ${JSON.stringify(refused)}`)
            assert.equal(refused.ok, false)
            assert.ok(['NotAllowedError', 'SecurityError'].includes(refused.name), `refused by policy, got ${refused.name}`)

            // A foreign frame never gets a camera stream. The app starts with a fake
            // camera, so the only refusal possible is the policy's: NotAllowedError.
            // A NotFoundError (no device) would mean the policy was never asked, and
            // fails here. The dialog on a di address is unit-tested.
            const cam = await frame.evaluate(async () => {
                try { await navigator.mediaDevices.getUserMedia({ video: true }); return 'stream' } catch (error) { return error.name }
            })
            tt.diagnostic(`camera in a foreign frame: ${cam}`)
            assert.equal(cam, 'NotAllowedError', `the policy must refuse the foreign frame, got ${cam}`)

            const gpu = await page.evaluate(async () => {
                if (!('gpu' in navigator)) return { present: false }
                const adapter = await navigator.gpu.requestAdapter().catch((e) => `error: ${e.name}`)
                return { present: true, adapter: adapter === null ? null : typeof adapter === 'string' ? adapter : 'adapter' }
            })
            tt.diagnostic(`navigator.gpu: ${JSON.stringify(gpu)} (adapter null is expected on a software display)`)
            assert.equal(gpu.present, true)

            // A subframe that is redirected to another address loads as in a browser
            // tab: it is not cancelled and does not reach the system browser.
            const landed = await waitFor(() => page.frames().find((f) => f.url() === `http://localhost:${port}/landed`))
            assert.ok(landed, 'the redirected subframe loaded its target')
            assert.deepEqual(readLog(externalLog), [], 'a subframe redirect sent nothing to the system browser')

            // A full browser (owner 2026-12-21, N11015): another site opens inside,
            // for a person, not for a script (a popup blocker). The old rule, to
            // the system browser, is checked in the --plain window below.
            const tabsBefore = tabPages(app).length
            await page.evaluate((p) => { for (let i = 0; i < 3; i++) window.open(`http://localhost:${p}/script${i}`) }, port)
            await page.waitForTimeout(1500)
            assert.equal(tabPages(app).length, tabsBefore, 'three scripted window.open calls with no input opened 0')
            await page.click('#ext')
            assert.ok(await waitFor(() => tabPages(app).some((w) => w.url() === `http://localhost:${port}/ext`)), 'a new-window link to another site opened inside, as a tab')
            assert.deepEqual(readLog(externalLog), [], 'nothing went to the system browser')
            assert.equal(page.url(), allowedUrl, 'the first tab stayed on its address')
            assert.equal(tabPages(app).length, tabsBefore + 1, 'one tab more, no other window or tab')
            assert.equal(await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().length), 1, 'one window')
            // the toolbar page has no Node either, and only these four functions
            assert.equal(await main.bar.evaluate(() => typeof require), 'undefined')
            assert.deepEqual(await main.bar.evaluate(() => Object.keys(window.diBar).sort()), ['onMenuKey', 'onPageMenu', 'onState', 'send'])
        })

        await t.test('an unreachable address shows the offline page with a retry link', async () => {
            const dead = http.createServer()
            const deadPort = await listen(dead)
            await new Promise((r) => dead.close(r))
            const deadUrl = `http://127.0.0.1:${deadPort}/`
            offline = await launch(deadUrl)
            const { page } = offline
            await waitFor(() => page.url().startsWith('di-offline:'), 15000)
            assert.match(page.url(), /offline\.html/)
            assert.equal(await page.textContent('h1'), 'di.iiii cannot be reached')
            assert.equal(await page.textContent('#address'), deadUrl)
            assert.equal(await page.getAttribute('#retry', 'href'), deadUrl)
            // the picture is named by the window's real content size
            const c = await offline.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].getContentBounds())
            await writeShot(offline.app, `window-offline-${c.width}x${c.height}.png`, [c.width, c.height, 1])
        })
        await t.test('--plain gives the plain window of before: one BrowserWindow, no toolbar, its menu row', async (tt) => {
            plainRun = await launch(allowedUrl, {}, ['--plain'])
            const { app, page, externalLog } = plainRun
            await page.waitForLoadState('load')
            assert.equal(await page.title(), 'fixture page')
            // --plain keeps the di-only rule: another site goes to the system browser.
            // The system browser opens for a person, not for a script.
            await page.click('#ext')
            assert.ok(await waitFor(() => readLog(externalLog).includes(`http://localhost:${port}/ext`)), 'new-window link reached the system browser stub')
            await page.evaluate((p) => { for (let i = 0; i < 3; i++) window.open(`http://localhost:${p}/script${i}`) }, port)
            await page.waitForTimeout(1500)
            assert.deepEqual(readLog(externalLog), [`http://localhost:${port}/ext`], 'three scripted window.open calls with no input opened 0')
            await page.click('#popup')
            assert.ok(await waitFor(() => readLog(externalLog).includes(`http://localhost:${port}/popup`)), 'a click then one window.open opened 1')
            // A code page is a sandboxed iframe in its own process: a click on its link counts; a script's window.open does not, not even after a made-up press.
            const code = await waitFor(() => page.frames().find((f) => f.url() === 'about:srcdoc'))
            assert.ok(code, 'the code page loaded')
            await page.waitForTimeout(2500)
            await code.evaluate((p) => { document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); return new Promise((done) => setTimeout(() => { window.open(`http://localhost:${p}/inside-script`); done() }, 300)) }, port)
            await page.waitForTimeout(500)
            assert.equal(readLog(externalLog).some((u) => u.endsWith('/inside-script')), false, 'a made-up press inside a code page opened 0')
            await code.click('#in')
            assert.ok(await waitFor(() => readLog(externalLog).includes(`http://localhost:${port}/inside`)), 'a link clicked inside a code page reached the stub')
            await page.waitForTimeout(1200)
            await page.click('#go', { noWaitAfter: true })
            assert.ok(await waitFor(() => readLog(externalLog).includes(`http://localhost:${port}/nav`)), 'navigation away after a click reached the stub')
            assert.equal(readLog(externalLog).length, 4, 'exactly the four opens a person made')
            assert.equal(page.url(), allowedUrl, 'the plain window stayed on the allowed address')
            assert.equal(tabPages(app).length, 1, 'no extra window opened')
            assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1)
            assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle()), 'di.iiii')
            assert.equal(app.windows().some((w) => w.url() === TOOLBAR), false, 'no toolbar page')
            assert.equal(await page.evaluate(() => typeof require), 'undefined')
            const row = await plainRun.app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; return { visible: w.isMenuBarVisible(), window: w.getBounds().height, content: w.getContentBounds().height } })
            tt.diagnostic(`plain menu row: ${JSON.stringify(row)}`)
            assert.equal(row.visible, true, '--plain keeps today\'s menu row')
            await shoot(plainRun, 'plain')
            await screenGrab(plainRun.app, 'screen-plain-864x1536@1x.png', tt)
        })

        for (const scale of SCALES) await t.test(`di window at device scale ${scale}: tabs, copies, the locked live desk, fold, 12 tabs; fit and pictures`, async (tt) => {
            const home = 'http://diiii.localhost/'
            const copy = 'http://landing-signature.diiii.localhost'
            const di = await launch(home, {}, [], { scale, proxyPort: port })
            runs.push(di)
            const { app, bar } = di
            const tabCount = () => bar.locator('.tab').count()
            await waitFor(async () => (await tabCount()) === 1 && (await bar.textContent('#u')).includes('diiii.localhost'))
            assert.equal(await bar.textContent('#u'), 'diiii.localhost/')
            // Headless as drawn: no menu row over the toolbar, not even with Alt (modes-smoke.check.js presses it).
            const row = await menuRow(app)
            tt.diagnostic(`menu row: ${JSON.stringify(row)}`)
            assert.deepEqual([row.visible, row.autoHide, row.content], [false, false, row.window], 'no menu row: the content is the whole window')
            const go = async (address) => {
                await bar.click('#ad')
                await bar.fill('#in', address)
                await bar.press('#in', 'Enter')
            }
            const openTab = async (address, title) => {
                const before = await tabCount()
                await bar.click('#new')
                await waitFor(async () => (await tabCount()) === before + 1)
                await go(address)
                assert.ok(await waitFor(async () => (await bar.locator('.tab.on .t').textContent()) === title), `tab "${title}" at ${address}`)
            }
            const activate = async (title) => {
                await bar.locator('.tab', { has: bar.locator('.t', { hasText: new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) }).first().dispatchEvent('mousedown')
                assert.ok(await waitFor(async () => (await bar.locator('.tab.on .t').textContent()) === title), `open "${title}"`)
            }
            const activePage = async () => {
                const url = await app.evaluate(({ BaseWindow }) => {
                    const v = BaseWindow.getAllWindows()[0].contentView.children.filter((c) => c.getVisible() && c.webContents.getURL() !== 'di-app://chrome/toolbar.html')
                    return v.length ? v[0].webContents.getURL() : ''
                })
                return pageOf(app, (u) => u === url)
            }

            // The drawn scene: the live desk, a copy (open), the copy's desk, Spaces.
            await go('/light/')
            assert.ok(await waitFor(async () => (await bar.locator('.tab.on .t').textContent()) === 'Light'))
            await openTab(`${copy}/`, 'di.iiii — public spaces on the open web')
            await openTab(`${copy}/light/`, 'Light')
            await openTab('/spaces', 'Spaces')
            await activate('di.iiii — public spaces on the open web')
            const tabs = await bar.locator('.tab').evaluateAll((nodes) => nodes.map((n) => [n.querySelector('.t').textContent, Boolean(n.querySelector('.cp')), Boolean(n.querySelector('.lk')), Boolean(n.querySelector('.x'))]))
            tt.diagnostic(`tabs [title, copy, padlock, close]: ${JSON.stringify(tabs)}`)
            assert.deepEqual(tabs, [['Light', false, true, false], ['di.iiii — public spaces on the open web', true, false, true], ['Light', true, false, true], ['Spaces', false, false, true]])
            assert.equal(await bar.isVisible('#tag'), true)
            assert.equal((await bar.textContent('#tag')).trim(), "dev copy · your di's data")
            assert.equal(await bar.textContent('#u b'), 'landing-signature', 'the copy\'s name is the white part of the address')
            await atSizes(di, 'drawn', tt, { scale, whole: true })
            if (scale === 1.6667) { await setSize(app, 1536, 832); await screenGrab(app, 'screen-drawn-laptop-1536x832@1.6667x.png', tt) }

            // A di address opened as a new window becomes a tab, not a window.
            const opener = await activePage()
            await opener.evaluate((url) => window.open(url), `${copy}/t/Opened`)
            assert.ok(await waitFor(async () => (await tabCount()) === 5), 'window.open of a di address opened a tab')
            assert.equal(await app.evaluate(({ BaseWindow, BrowserWindow }) => BaseWindow.getAllWindows().length + BrowserWindow.getAllWindows().length), 1, 'still one window')
            await bar.locator('.tab.on .x').click()
            assert.ok(await waitFor(async () => (await tabCount()) === 4), 'close button closed the tab')

            // A person's click holds the button 100-200 ms. Pressing a tab opened it and
            // redrew the bar under the pointer, so the release met a new × and no click
            // came (N8716: "why still i can't close tabs"). Held clicks, as a hand does them,
            // at the laptop's width so every tab is in the row:
            await setSize(app, 1536, 832)
            await openTab('/spaces', 'Spaces')
            await bar.locator('.tab.on .x').click({ delay: 180 })
            assert.ok(await waitFor(async () => (await tabCount()) === 4), 'a held click on the open tab\'s × closed it')
            await openTab('/spaces', 'Spaces')
            await activate('di.iiii — public spaces on the open web')
            await bar.locator('.tab').last().locator('.x').click({ delay: 180 })
            assert.ok(await waitFor(async () => (await tabCount()) === 4), 'a held click on a tab behind closed it')
            assert.equal(await bar.locator('.tab.on .t').textContent(), 'di.iiii — public spaces on the open web', 'pressing × on a tab behind does not open it')
            // a new state (here: another tab opened) keeps the same tab node: the bar draws in place
            const kept = await bar.locator('.tab').nth(1).elementHandle()
            await activate('Spaces')
            assert.equal(await kept.evaluate((n) => n.isConnected), true, 'a redraw keeps the tab node')
            await kept.dispose()

            // An address that is not di opens in the open tab (a full browser, N11015), never in the system browser.
            await activate('Spaces')
            await go('http://elsewhere.example/t/Elsewhere')
            assert.ok(await waitFor(async () => (await bar.locator('.tab.on .t').textContent()) === 'Elsewhere'), 'the outside address loads in the open tab')
            assert.equal(readLog(di.externalLog).includes('http://elsewhere.example/t/Elsewhere'), false, 'not sent to the system browser')
            await go('/spaces')
            assert.ok(await waitFor(async () => (await bar.locator('.tab.on .t').textContent()) === 'Spaces'), 'back on Spaces')

            // The live desk: locked. Reload, back, close, quit and keys do nothing.
            await activate('Light')
            await setSize(app, 1536, 832)
            assert.equal(await bar.isVisible('#lockb'), true)
            assert.equal(await bar.isVisible('#tag'), false, 'your di carries no amber')
            for (const id of ['#back', '#fwd', '#reload']) assert.equal(await bar.isDisabled(id), true, `${id} dim`)
            assert.equal(await bar.locator('.tab.live .x').count(), 0, 'no close on the live tab')
            const desk = await activePage()
            await desk.evaluate(() => { window.__stay = 'kept' })
            for (const [key, mods] of [['R', ['control']], ['F5', []], ['W', ['control']], ['Left', ['alt']]]) await keyTo(app, desk.url(), key, mods)
            await bar.click('#reload', { force: true }).catch(() => {})
            // One stray Ctrl+Q, and 2.3 s later one stray close: each asks (answered
            // "keep" here) and does nothing. A second try within 2 s quits (own test).
            await keyTo(app, desk.url(), 'Q', ['control'])
            await sleep(2300)
            await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].close())
            await sleep(1200)
            assert.equal(await desk.evaluate(() => window.__stay), 'kept', 'no reload happened')
            assert.equal(await tabCount(), 4, 'no tab closed')
            assert.equal(await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().length), 1, 'one Ctrl+Q and one close did nothing')
            assert.deepEqual(readLog(di.confirmLog), ['quit-locked keep', 'quit-locked keep'], 'each stray try asked the question once')
            await sleep(1000)
            // The locked desk's address box takes no focus and does not edit.
            await bar.click('#ad')
            await sleep(300)
            assert.equal(await bar.isVisible('#in'), false, 'the address box did not open for editing')
            assert.equal(await bar.evaluate(() => document.activeElement && document.activeElement.id), '', 'nothing in the toolbar has focus')
            const deskFocus = await app.evaluate(({ BaseWindow }, u) => BaseWindow.getAllWindows()[0].contentView.children.find((c) => c.webContents.getURL() === u).webContents.isFocused(), desk.url())
            tt.diagnostic(`the desk has the keys after a click on its address: ${deskFocus}`)
            await atSizes(di, 'locked', tt, { scale, whole: true })

            // Folded: Ctrl+Shift+B from the page folds the toolbar to a 3 px line and back.
            const barHeight = () => app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].contentView.children.find((c) => c.webContents.getURL() === 'di-app://chrome/toolbar.html').getBounds().height)
            await setSize(app, 1536, 832)
            assert.equal(await barHeight(), 64)
            await activate('di.iiii — public spaces on the open web')
            const copyPage = await activePage()
            await keyTo(app, copyPage.url(), 'B', ['control', 'shift'])
            assert.ok(await waitFor(async () => (await barHeight()) === 3), 'folded to 3 px')
            assert.ok(await waitFor(() => bar.evaluate(() => document.getElementById('fold').className === 'fold copy')), 'amber line on a copy')
            await checkFit(di, `folded-copy-1536x832@${scale}`, tt)
            await writeShot(app, `window-folded-${scale === 1.6667 ? 'laptop' : 'dp3'}-1536x832@${scale}x.png`, [1536, 832, scale])
            await keyTo(app, copyPage.url(), 'B', ['control', 'shift'])
            assert.ok(await waitFor(async () => (await barHeight()) === 64), 'shown again')
            // the same key on an unlocked page does reload: the keys reach the window
            await copyPage.evaluate(() => { window.__mark = 1 })
            await keyTo(app, copyPage.url(), 'R', ['control'])
            assert.ok(await waitFor(async () => (await copyPage.evaluate(() => window.__mark).catch(() => 'gone')) !== 1), 'Ctrl+R reloads an unlocked tab')

            // Unlock: the "locked" button ends the lock; reload works again.
            await activate('Light')
            await bar.click('#lockb')
            assert.ok(await waitFor(async () => !(await bar.isDisabled('#reload'))), 'reload active after unlock')
            assert.equal(await bar.locator('.tab .lk').count(), 0)
            await bar.click('#reload')
            assert.ok(await waitFor(async () => (await desk.evaluate(() => window.__stay).catch(() => 'gone')) !== 'kept'), 'reload happened after unlock')

            // 12 tabs: the rest go into "N more"; the live tab and the open tab stay.
            await go('/spaces')
            assert.ok(await waitFor(async () => (await bar.locator('.tab.on .t').textContent()) === 'Spaces'))
            assert.equal(await bar.isVisible('#lockb'), false)
            await go('/light/')
            assert.ok(await waitFor(() => bar.isVisible('#lockb')), 'back on the desk: locked again')
            for (const [address, title] of [[`${copy}/t/Laser desk`, 'Laser desk'], ['/t/Show desk', 'Show desk'], [`${copy}/t/Wiki — di.iiii`, 'Wiki'], ['/t/Sign in — di.iiii', 'Sign in'],
                [`${copy}/t/Not found — di.iiii`, 'Not found'], ['/t/Connect your assistant — di.iiii', 'Connect your assistant'], [`${copy}/t/Open Space — di.iiii`, 'Open Space'], ['/t/Connect a machine — di.iiii', 'Connect a machine']]) {
                await openTab(address.replace(/\/t\/(.*)$/, (m, name) => `/t/${encodeURIComponent(name)}`), title)
            }
            assert.equal(await tabCount(), 12)
            await activate('di.iiii — public spaces on the open web')
            // The design's twelve case: the long test address of a scratch copy.
            await go('http://space-test.diiii.localhost/space/perform/night-2026-11-28?layout=touch&quality=high')
            assert.ok(await waitFor(async () => (await bar.textContent('#u b')) === 'space-test'), 'the long address')
            await setSize(app, 1536, 832)
            assert.ok(await waitFor(async () => (await bar.textContent('#tag')).trim() === 'dev copy · SCRATCH data, thrown away', 8000), 'the scratch copy\'s tag, read from its page tag')
            const twelve = await bar.locator('.tab').evaluateAll((nodes) => nodes.map((n) => `${n.classList.contains('on') ? '*' : ''}${n.querySelector('.cp') ? 'copy ' : ''}${n.querySelector('.t').textContent}`))
            tt.diagnostic(`12 tabs (* open): ${JSON.stringify(twelve)}`)
            assert.equal(twelve.filter((x) => x.startsWith('*')).length, 1)
            assert.equal(twelve.find((x) => x.startsWith('*')), '*copy di.iiii — public spaces on the open web')
            await atSizes(di, 'twelve', tt, { scale })
            await setSize(app, 480, 360)
            const small = await bar.evaluate(fitToolbar)
            assert.match(small.more, /^\d+ more$/, '"N more" at the smallest window')
            assert.equal(await bar.locator('.tab.live').isVisible(), true, 'the live tab stays')
            assert.equal(await bar.locator('.tab.on').isVisible(), true, 'the open tab stays')
            tt.diagnostic(`fit summary: ${fitLines.length} cases, ${fitLines.filter((l) => !/past 0, clipped 0, overlap 0, two lines 0/.test(l)).length} with problems`)
            // No trap: the menu's "Unlock the live desk" unlocks it (the app can then quit).
            await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.find((i) => i.label === 'View').submenu.items.find((i) => i.label === 'Unlock the live desk').click())
            assert.ok(await waitFor(async () => (await bar.locator('.tab .lk').count()) === 0), 'View > Unlock the live desk unlocked it')
            await activate('Light')
            assert.equal(await bar.isVisible('#lockb'), false)
        })

        await t.test('a --url window: a file opened from a page each way is a tab that closes by ×, Ctrl+W and middle click; a sized pop-out closes by Ctrl+W', async (tt) => {
            const files = 'http://diiii.localhost/research/p/all-files'
            const run = await launch(files, {}, ['--url', files], { proxyPort: port })
            runs.push(run)
            const { app, bar } = run
            const tabCount = () => bar.locator('.tab').count()
            const windows = () => app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().filter((w) => !w.isDestroyed()).length)
            assert.ok(await waitFor(async () => (await tabCount()) === 1 && (await bar.locator('.tab.on .t').textContent()) === 'Every file — Research'), 'the --url window opens on the files page')
            await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].setBounds({ x: 0, y: 0, width: 862, height: 750 }))
            const page = await pageOf(app, (u) => u === files)
            // every tab that is not the locked desk shows its close: drawn, inside the bar, not the colour of its tab
            const closes = () => bar.evaluate(() => {
                const strip = document.getElementById('tabs').getBoundingClientRect()
                return [...document.querySelectorAll('.tab')].filter((n) => !n.hidden).map((n) => {
                    const x = n.querySelector('.x')
                    if (!x) return { title: n.querySelector('.t').textContent, x: false, locked: Boolean(n.querySelector('.lk')) }
                    const r = x.getBoundingClientRect()
                    const ink = getComputedStyle(x).color
                    const ground = getComputedStyle(n).backgroundColor
                    return { title: n.querySelector('.t').textContent, x: r.width >= 12 && r.height >= 12 && r.left >= strip.left && r.right <= strip.right && ink !== ground && getComputedStyle(x).visibility === 'visible', on: n.classList.contains('on') }
                })
            })
            const opened = async (how, url) => {
                assert.ok(await waitFor(async () => (await tabCount()) === 2), `${how}: a second tab`)
                assert.ok(await waitFor(async () => (await bar.locator('.tab.on .t').textContent()) === 'diiii.localhost'), `${how}: the file's tab is open`)
                assert.equal(await windows(), 1, `${how}: still one window`)
                const drawn = await closes()
                tt.diagnostic(`${how}: tabs ${JSON.stringify(drawn)}`)
                assert.ok(drawn.every((d) => d.x || d.locked), `${how}: every tab that is not the locked desk shows its ×`)
                assert.ok(await waitFor(() => app.windows().some((w) => w.url().endsWith(url))), `${how}: the file loaded in the tab`)
            }
            const closedBack = async (how) => {
                assert.ok(await waitFor(async () => (await tabCount()) === 1), `${how} closed the file's tab`)
                assert.equal(await bar.locator('.tab.on .t').textContent(), 'Every file — Research', `${how}: back on the files page`)
            }
            // window.open(url, '_blank', 'noopener,noreferrer'), as di's own pages open a file: closed by ×
            await page.click('#noopener')
            await opened('noopener', '/assets/a1')
            await bar.locator('.tab.on .x').click()
            await closedBack('×')
            // the same, closed by Ctrl+W from the file's page
            await page.click('#noopener')
            await opened('noopener again', '/assets/a1')
            await keyTo(app, 'http://diiii.localhost/serverXR/api/spaces/s1/assets/a1', 'W', ['control'])
            await closedBack('Ctrl+W')
            // window.open(url, '_blank'): closed by a middle click on the tab
            await page.click('#blank')
            await opened('_blank', '/assets/a2')
            await bar.locator('.tab.on').click({ button: 'middle' })
            await closedBack('middle click')
            // a target=_blank rel=noopener link: closed by ×
            await page.click('#link')
            await opened('link', '/assets/a3')
            await bar.locator('.tab.on .x').click()
            await closedBack('× (link)')
            // a sized window.open stays a pop-out window; Ctrl+W there closes it and no di tab
            await page.click('#sized')
            assert.ok(await waitFor(async () => (await windows()) === 2), 'a sized open is its own window')
            assert.equal(await tabCount(), 1, 'and not a tab')
            assert.ok(await waitFor(() => app.windows().some((w) => w.url().endsWith('/assets/a4'))), 'the pop-out loaded')
            await app.evaluate(({ BrowserWindow }) => {
                const pop = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('/assets/a4'))
                pop.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'W', modifiers: ['control'] })
                pop.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'W', modifiers: ['control'] })
            })
            assert.ok(await waitFor(async () => (await windows()) === 1), 'Ctrl+W closed the pop-out')
            assert.equal(await tabCount(), 1, 'the files page tab is still there')
            assert.equal(await bar.locator('.tab.on .t').textContent(), 'Every file — Research')
            await closeApp(app)
        })

        // No trap on the locked desk: each way out, in a fresh app that opens on the desk.
        const exited = (run) => waitFor(() => run.proc.exitCode !== null || run.proc.signalCode !== null, 12000)
        const onDesk = async (env = {}) => {
            const run = await launch(`http://diiii.localhost:${port}/light/`, env)
            runs.push(run)
            assert.ok(await waitFor(() => run.bar.isVisible('#lockb'), 15000), 'opens locked')
            return run
        }
        await t.test('no trap: a second Ctrl+Q within 2 s quits the locked desk', async () => {
            const run = await onDesk()
            await keyTo(run.app, run.page.url(), 'Q', ['control'])
            await sleep(2300)
            assert.equal(run.proc.exitCode, null, 'one Ctrl+Q: still open')
            await keyTo(run.app, run.page.url(), 'Q', ['control'])
            await sleep(300)
            await keyTo(run.app, run.page.url(), 'Q', ['control']).catch(() => {})
            assert.ok(await exited(run), 'the second Ctrl+Q within 2 s quit')
        })
        await t.test('no trap: "Quit" in the question quits the locked desk (window close)', async () => {
            const run = await onDesk({ DI_DESKTOP_CONFIRM_ANSWER: 'quit' })
            await run.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].close()).catch(() => {})
            assert.ok(await exited(run), 'quit after the question')
            assert.deepEqual(readLog(run.confirmLog), ['quit-locked quit'])
        })
        await t.test('no trap: SIGTERM quits the locked desk', async () => {
            const run = await onDesk()
            run.proc.kill('SIGTERM')
            assert.ok(await exited(run), 'the first SIGTERM quit')
            assert.deepEqual(readLog(run.confirmLog), [], 'no question')
        })
        await t.test('no trap: the system shutting down (powerMonitor shutdown) quits the locked desk', async () => {
            const run = await onDesk()
            await run.app.evaluate(({ powerMonitor }) => { powerMonitor.emit('shutdown', { preventDefault () {} }) }).catch(() => {})
            assert.ok(await exited(run), 'shutdown quit')
        })

        await t.test('a crashed tab: loaded again 3 times with backoff, then the offline page; Try again loads it', async (tt) => {
            const run = await launch(`http://diiii.localhost:${port}/light/`, { DI_DESKTOP_CRASH_DELAYS_MS: '300,600,900' })
            runs.push(run)
            const desk = () => hits.get('/light/') || 0
            const tabUrl = () => run.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].contentView.children.find((c) => !c.webContents.getURL().startsWith('di-app:')).webContents.getURL())
            const settledDesk = () => waitFor(async () => (await tabUrl()).endsWith('/light/') && run.app.evaluate(({ BaseWindow }) => !BaseWindow.getAllWindows()[0].contentView.children.find((c) => !c.webContents.getURL().startsWith('di-app:')).webContents.isLoading()), 8000)
            const crash = () => run.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].contentView.children.find((c) => !c.webContents.getURL().startsWith('di-app:')).webContents.forcefullyCrashRenderer())
            assert.ok(await waitFor(() => desk() >= 1))
            await settledDesk()
            for (let i = 1; i <= 3; i++) {
                const before = desk()
                const at = Date.now()
                await crash()
                assert.ok(await waitFor(() => desk() === before + 1, 8000), `crash ${i}: loaded again`)
                tt.diagnostic(`crash ${i}: loaded again after ${Date.now() - at} ms (wait set to ${[300, 600, 900][i - 1]} ms)`)
                assert.ok(Date.now() - at >= [300, 600, 900][i - 1] - 50, 'not before its wait')
                await settledDesk()
                await sleep(300)
            }
            const before = desk()
            await crash()
            await sleep(2500)
            assert.equal(desk(), before, 'crash 4: not loaded again')
            assert.match(await tabUrl(), /^di-offline:.*code=crashed/)
            // Playwright keeps the crashed page marked dead, so the page is read through the app.
            const inTab = (code) => run.app.evaluate(({ BaseWindow }, c) => BaseWindow.getAllWindows()[0].contentView.children.find((v) => !v.webContents.getURL().startsWith('di-app:')).webContents.executeJavaScript(c), code)
            assert.equal(await inTab("document.querySelector('h1').textContent"), 'This page stopped')
            assert.equal(await inTab("document.getElementById('retry').textContent"), 'Try again')
            const c = await run.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].getContentBounds())
            await writeShot(run.app, `window-crashed-${c.width}x${c.height}@1x.png`, [c.width, c.height, 1])
            await inTab("document.getElementById('retry').click()")
            assert.ok(await waitFor(() => desk() === before + 1, 8000), 'Try again loaded the desk')
            await settledDesk()
            await sleep(300)
            await crash()
            assert.ok(await waitFor(() => desk() === before + 2, 8000), 'after Try again: a fresh count, loaded again')
            await run.app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.find((i) => i.label === 'View').submenu.items.find((i) => i.label === 'Unlock the live desk').click())
        })

        await t.test('pictures: every picture is its own (laptop and dp3 are not the same bytes)', { skip: !SHOTS }, () => {
            const files = fs.readdirSync(SHOTS).filter((f) => f.startsWith('window-') && f.endsWith('.png'))
            const sums = new Map()
            for (const f of files) {
                const md5 = crypto.createHash('md5').update(fs.readFileSync(path.join(SHOTS, f))).digest('hex')
                assert.equal(sums.has(md5), false, `${f} has the same bytes as ${sums.get(md5)}`)
                sums.set(md5, f)
            }
            for (const scene of ['drawn', 'locked', 'twelve']) {
                const a = fs.readFileSync(path.join(SHOTS, `window-${scene}-laptop-1536x832@1.6667x.png`))
                const b = fs.readFileSync(path.join(SHOTS, `window-${scene}-dp3-1536x832@1.25x.png`))
                assert.notDeepEqual(pngSize(a), pngSize(b), `${scene}: laptop and dp3 differ in pixels`)
            }
        })
    } finally {
        for (const run of [main, offline, plainRun, ...runs]) {
            if (run) await closeApp(run.app)
            if (run) fs.rmSync(run.tmp, { recursive: true, force: true })
        }
        await new Promise((r) => server.close(r))
    }
})
