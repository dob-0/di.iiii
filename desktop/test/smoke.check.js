'use strict'
// Smoke test: starts the real app (Electron under Playwright's _electron)
// against a fixture page on 127.0.0.1. Needs a display: run under xvfb-run or
// di-agent-screen exec, never on a person's own screen.
//   DI_TEST_NO_SANDBOX=1   add --no-sandbox (CI runners without user namespaces)
//   DI_DESKTOP_SHOTS=<dir> also write pictures: the plain window at 1536x864 and
//                          864x1536; the di window (toolbar) at the design's five
//                          sizes, with 4 tabs, 12 tabs, the locked desk and folded
// The di window's toolbar is fit-checked at every size: 0 elements past the
// edge, clipped, overlapping or broken into two lines (fitToolbar below).

const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { _electron: electron } = require('playwright-core')

const appDir = path.join(__dirname, '..')
const SHOTS = process.env.DI_DESKTOP_SHOTS || ''
const SIZES = [[1536, 864], [864, 1536]]

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)))

const withTmp = () => fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'di-desktop-test-'))

const TOOLBAR = 'di-app://chrome/toolbar.html'
// The design's five sizes (agent-reports-2026-11-29/di-window/fable/final-fit.json).
const DESIGN_SIZES = [['laptop', 1536, 832], ['dp3', 1536, 832], ['half', 768, 832], ['minimum', 480, 360], ['turned', 864, 1504]]

const launch = async (url, extraEnv = {}, extraArgs = []) => {
    const tmp = withTmp()
    const env = { ...process.env, DI_DESKTOP_URL: url, DI_DESKTOP_DATA_DIR: tmp, DI_DESKTOP_EXTERNAL_LOG: path.join(tmp, 'external.log'), ...extraEnv }
    delete env.WAYLAND_DISPLAY
    env.XDG_SESSION_TYPE = 'x11'
    assert.ok(env.DISPLAY, 'no DISPLAY: run under xvfb-run or di-agent-screen exec')
    // A fake camera and microphone exist on every machine, so a refusal can only
    // come from the app's policy, never from "no device" (NOT the fake-UI switch:
    // that would answer the permission question itself).
    const args = [appDir, '--ozone-platform=x11', '--use-fake-device-for-media-stream']
    if (process.env.DI_TEST_NO_SANDBOX) args.push('--no-sandbox')
    args.push(...extraArgs)
    const app = await electron.launch({ args, env, timeout: 60000 })
    const plain = extraArgs.includes('--plain') || env.DI_DESKTOP_PLAIN === '1'
    const page = plain ? await app.firstWindow() : await pageOf(app, (u) => u !== TOOLBAR)
    const bar = plain ? null : await pageOf(app, (u) => u === TOOLBAR)
    return { app, page, bar, tmp, externalLog: path.join(tmp, 'external.log') }
}

// The page (a tab, or the toolbar) whose address matches.
const pageOf = async (app, match, ms = 20000) => {
    const end = Date.now() + ms
    while (Date.now() < end) {
        const found = app.windows().find((w) => { try { return match(w.url()) } catch { return false } })
        if (found) return found
        await new Promise((r) => setTimeout(r, 100))
    }
    throw new Error('no such page')
}
const tabPages = (app) => app.windows().filter((w) => w.url() !== TOOLBAR)

// A locked live desk refuses quit, so a run ends with a kill when close hangs.
const closeApp = async (app) => {
    const closed = app.close().then(() => true, () => true)
    const done = await Promise.race([closed, new Promise((r) => setTimeout(() => r(false), 8000))])
    if (!done) app.process().kill('SIGKILL')
}

// The whole window as the person sees it: every visible view captured and laid
// on one picture at its own place (the toolbar on top, the open tab under it).
const windowPicture = (app) => app.evaluate(async ({ BaseWindow, nativeImage }) => {
    const win = BaseWindow.getAllWindows()[0]
    const { width, height } = win.getContentBounds()
    const out = Buffer.alloc(width * height * 4)
    for (let i = 3; i < out.length; i += 4) out[i] = 255
    const views = win.contentView.children.filter((v) => v.getVisible())
    // A settled frame of each view: on di-work (software GL, 4 cores, 12 tabs)
    // the painted toolbar lagged its page by up to 1 s (measured: a capture at
    // +0 ms showed the state of the tab opened before, +1000 ms the right one).
    // So each view is captured until two captures 500 ms apart are the same.
    const settled = async (view) => {
        let img = await view.webContents.capturePage()
        for (let i = 0; i < 10; i++) {
            await new Promise((r) => setTimeout(r, 500))
            const next = await view.webContents.capturePage()
            if (next.toPNG().equals(img.toPNG())) return next
            img = next
        }
        return img
    }
    for (const view of views) {
        const b = view.getBounds()
        const img = await settled(view)
        const size = img.getSize()
        if (!size.width || !size.height) continue
        const bmp = img.resize({ width: b.width, height: b.height }).toBitmap()
        for (let y = 0; y < b.height && b.y + y < height; y++) {
            bmp.copy(out, ((b.y + y) * width + b.x) * 4, y * b.width * 4, y * b.width * 4 + Math.min(b.width, width - b.x) * 4)
        }
    }
    return nativeImage.createFromBitmap(out, { width, height }).toPNG().toString('base64')
})

const setSize = async (app, w, h) => {
    await app.evaluate(({ BaseWindow }, [cw, ch]) => BaseWindow.getAllWindows()[0].setContentSize(cw, ch), [w, h])
    await new Promise((r) => setTimeout(r, 500))
}

// The fit check of the design (final-shot.mjs, same folder as the drawing), run
// in the toolbar page: every shown element of the bar inside the window, no
// text cut except a title or address ending in "…" with its whole text on
// hover, no siblings on each other, no text on two lines.
const fitToolbar = () => {
    const q = (sel, root = document) => [...root.querySelectorAll(sel)]
    const shown = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'
    const name = (e) => `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ''}${typeof e.className === 'string' && e.className ? `.${e.className.split(' ').join('.')}` : ''}${e.textContent && e.textContent.trim() ? ` "${e.textContent.trim().slice(0, 24)}"` : ''}`
    const painted = (e) => {
        const r = e.getBoundingClientRect(); const v = { left: r.left, right: r.right, top: r.top, bottom: r.bottom }
        for (let n = e.parentElement; n; n = n.parentElement) {
            if (getComputedStyle(n).overflowX !== 'hidden') continue
            const p = n.getBoundingClientRect(); v.left = Math.max(v.left, p.left); v.right = Math.min(v.right, p.right); v.top = Math.max(v.top, p.top); v.bottom = Math.min(v.bottom, p.bottom)
        }
        return v
    }
    const linesOf = (e) => { const g = document.createRange(); g.selectNodeContents(e); let n = 0; let last = -1e9; for (const t of [...g.getClientRects()].filter((r) => r.width > 0).map((r) => r.top).sort((a, b) => a - b)) { if (t - last > 6) n += 1; last = t } return n }
    const out = { past: [], clipped: [], elided: [], overlap: [], spill: [], checked: 0 }
    const W = innerWidth; const H = innerHeight
    if (document.documentElement.scrollWidth > W || document.documentElement.scrollHeight > H) out.past.push('the page is wider or taller than the view')
    const root = document.getElementById('bar').hidden ? document.getElementById('fold') : document.getElementById('bar')
    const els = [root, ...q('*', root)].filter(shown)
    out.checked = els.length
    for (const e of els) {
        const v = painted(e)
        if (v.left < -0.5 || v.right > W + 0.5 || v.top < -0.5 || v.bottom > H + 0.5) out.past.push(name(e))
        if (e instanceof SVGElement) continue
        const cs = getComputedStyle(e)
        const cutX = e.scrollWidth > e.clientWidth + 1; const cutY = e.scrollHeight > e.clientHeight + 1
        if (cutX || cutY) {
            const hover = (e.closest('[title]') && e.closest('[title]').title) || ''
            const byRule = cutX && !cutY && cs.textOverflow === 'ellipsis' && cs.overflowX === 'hidden' && cs.whiteSpace === 'nowrap' && hover.includes(e.textContent.trim())
            ;(byRule ? out.elided : out.clipped).push(`${name(e)} (${e.clientWidth} of ${e.scrollWidth} px)`)
        }
    }
    for (const box of q('.tabs, .tools, .tab, .ad, .more, .lockb, .tag', root).filter(shown)) {
        const k = [...box.children].filter(shown)
        for (let i = 0; i < k.length; i++) for (let j = i + 1; j < k.length; j++) {
            const a = k[i].getBoundingClientRect(); const b = k[j].getBoundingClientRect()
            if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) out.overlap.push(`${name(k[i])} x ${name(k[j])}`)
        }
    }
    for (const e of q('.t, .u, .cp, .n, .tag, .lockb', root).filter(shown)) if (linesOf(e) > 1) out.spill.push(`${name(e)} ${linesOf(e)} lines`)
    const tabs = q('.tab', root).filter(shown)
    out.tabsShown = tabs.length
    out.more = shown(document.getElementById('more')) ? document.getElementById('more').textContent.trim() : ''
    out.problems = out.past.length + out.clipped.length + out.overlap.length + out.spill.length
    return out
}

const fitLines = []
const checkFit = async (run, label, tt) => {
    const m = await run.bar.evaluate(fitToolbar)
    const line = `FIT ${label}: past ${m.past.length}, clipped ${m.clipped.length}, overlap ${m.overlap.length}, two lines ${m.spill.length} (${m.checked} elements; cut with "…" by rule ${m.elided.length}; tabs shown ${m.tabsShown}${m.more ? ` + "${m.more}"` : ''})`
    fitLines.push(line)
    tt.diagnostic(line)
    assert.equal(m.problems, 0, `${line}\n${JSON.stringify({ past: m.past, clipped: m.clipped, overlap: m.overlap, spill: m.spill })}`)
    return m
}

// Pictures and fit at the five sizes of the design.
const atSizes = async (run, scene, tt) => {
    for (const [label, w, h] of DESIGN_SIZES) {
        await setSize(run.app, w, h)
        await checkFit(run, `${scene}-${label}-${w}x${h}`, tt)
        await writeShot(run.app, `window-${scene}-${label}-${w}x${h}.png`)
    }
}

const writeShot = async (app, file) => {
    if (!SHOTS) return
    fs.mkdirSync(SHOTS, { recursive: true })
    fs.writeFileSync(path.join(SHOTS, file), Buffer.from(await windowPicture(app), 'base64'))
}

// A key as the person types it. Playwright's keyboard goes in through DevTools,
// which Electron's before-input-event does not see (measured: 0 events), so the
// key is sent with webContents.sendInputEvent, the path of a real key press.
const keyTo = (app, url, keyCode, modifiers = []) => app.evaluate(({ BaseWindow }, [u, k, m]) => {
    const view = BaseWindow.getAllWindows()[0].contentView.children.find((c) => c.webContents.getURL() === u)
    view.webContents.sendInputEvent({ type: 'keyDown', keyCode: k, modifiers: m })
    view.webContents.sendInputEvent({ type: 'keyUp', keyCode: k, modifiers: m })
}, [url, keyCode, modifiers])

const shoot = async ({ app, page }, name) => {
    if (!SHOTS) return
    fs.mkdirSync(SHOTS, { recursive: true })
    for (const [w, h] of SIZES) {
        await app.evaluate(({ BrowserWindow }, [cw, ch]) => BrowserWindow.getAllWindows()[0].setContentSize(cw, ch), [w, h])
        await page.waitForTimeout(400)
        await page.screenshot({ path: path.join(SHOTS, `${name}-${w}x${h}.png`) })
    }
}

const readLog = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean) : [])
const waitFor = async (fn, ms = 8000) => {
    const end = Date.now() + ms
    while (Date.now() < end) {
        const value = await fn()
        if (value) return value
        await new Promise((r) => setTimeout(r, 100))
    }
    return null
}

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
    const server = http.createServer((req, res) => {
        res.setHeader('content-type', 'text/html')
        if (req.url.startsWith('/redir')) { res.statusCode = 302; res.setHeader('location', `http://localhost:${port}/landed`); return res.end() }
        if (req.url.startsWith('/landed')) return res.end('<!doctype html><title>landed</title><p>frame after a redirect')
        if (req.url.startsWith('/frame')) return res.end('<!doctype html><title>frame</title><p>foreign frame')
        // pages of the di window test: a title per page, a dark page like di's
        const titled = (title) => res.end(`<!doctype html><meta charset="utf-8"><title>${title}</title><style>body{background:#000;color:#c9ccd2;font:16px system-ui;padding:32px}</style><h1>${title}</h1><p>${req.headers.host}${req.url}</p>`)
        if (req.url.startsWith('/light')) return titled('Light')
        if (req.url.startsWith('/spaces')) return titled('Spaces — di.iiii')
        if (req.url.startsWith('/t/')) return titled(decodeURIComponent(req.url.slice(3)).replace(/[<>&]/g, ''))
        if (req.headers.host && req.headers.host.includes('diiii.localhost')) return titled('di.iiii — public spaces on the open web')
        res.end(`<!doctype html><meta charset="utf-8"><title>fixture page</title>
<style>body{background:#000;color:#fff;font:18px system-ui;padding:32px}a{color:#4df9ff}iframe{width:60%;height:120px;border:1px solid #4df9ff}</style>
<h1>fixture page</h1><p>An allowed address. Links to other addresses leave the window.</p>
<p><a id="ext" target="_blank" href="http://localhost:${port}/ext">a link that opens a new window</a></p>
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
    let di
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

            // The system browser opens for a person, not for a script.
            await page.click('#ext')
            assert.ok(await waitFor(() => readLog(externalLog).includes(`http://localhost:${port}/ext`)), 'new-window link reached the system browser stub')
            await page.evaluate((p) => { for (let i = 0; i < 3; i++) window.open(`http://localhost:${p}/script${i}`) }, port)
            await page.waitForTimeout(1500)
            assert.deepEqual(readLog(externalLog), [`http://localhost:${port}/ext`], 'three scripted window.open calls with no input opened 0')
            await page.click('#popup')
            assert.ok(await waitFor(() => readLog(externalLog).includes(`http://localhost:${port}/popup`)), 'a click then one window.open opened 1')
            await page.waitForTimeout(1200)
            await page.click('#go', { noWaitAfter: true })
            assert.ok(await waitFor(() => readLog(externalLog).includes(`http://localhost:${port}/nav`)), 'navigation away after a click reached the stub')
            assert.equal(readLog(externalLog).length, 3, 'exactly the three opens a person made')
            assert.equal(page.url(), allowedUrl, 'the window stayed on the allowed address')
            assert.equal(tabPages(app).length, 1, 'no extra window or tab opened')
            assert.equal(await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().length), 1, 'one window')
            // the toolbar page has no Node either, and only its two functions
            assert.equal(await main.bar.evaluate(() => typeof require), 'undefined')
            assert.deepEqual(await main.bar.evaluate(() => Object.keys(window.diBar).sort()), ['onState', 'send'])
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
            await writeShot(offline.app, 'window-offline-1440x900.png')
        })
        await t.test('--plain gives the plain window of before: one BrowserWindow, no toolbar', async () => {
            plainRun = await launch(allowedUrl, {}, ['--plain'])
            const { app, page } = plainRun
            await page.waitForLoadState('load')
            assert.equal(await page.title(), 'fixture page')
            assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1)
            assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle()), 'di.iiii')
            assert.equal(app.windows().some((w) => w.url() === TOOLBAR), false, 'no toolbar page')
            assert.equal(await page.evaluate(() => typeof require), 'undefined')
            await shoot(plainRun, 'plain')
        })

        await t.test('di window: tabs, copies, the locked live desk, fold, 12 tabs; fit and pictures at the five sizes', async (tt) => {
            const home = `http://diiii.localhost:${port}/`
            const copy = `http://landing-signature.diiii.localhost:${port}`
            di = await launch(home)
            const { app, bar } = di
            const tabCount = () => bar.locator('.tab').count()
            await waitFor(async () => (await tabCount()) === 1 && (await bar.textContent('#u')).includes('diiii.localhost'))
            assert.equal(await bar.textContent('#u'), `diiii.localhost:${port}/`)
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
            await atSizes(di, 'drawn', tt)

            // A di address opened as a new window becomes a tab, not a window.
            const opener = await activePage()
            await opener.evaluate((url) => window.open(url), `${copy}/t/Opened`)
            assert.ok(await waitFor(async () => (await tabCount()) === 5), 'window.open of a di address opened a tab')
            assert.equal(await app.evaluate(({ BaseWindow, BrowserWindow }) => BaseWindow.getAllWindows().length + BrowserWindow.getAllWindows().length), 1, 'still one window')
            await bar.locator('.tab.on .x').click()
            assert.ok(await waitFor(async () => (await tabCount()) === 4), 'close button closed the tab')

            // An address that is not di goes to the system browser (the stub), not into a tab.
            await activate('Spaces')
            await go('https://example.com/elsewhere')
            assert.ok(await waitFor(() => readLog(di.externalLog).includes('https://example.com/elsewhere')), 'outside address reached the system browser stub')
            assert.equal(await bar.locator('.tab.on .t').textContent(), 'Spaces')

            // The live desk: locked. Reload, back, close, quit and keys do nothing.
            await activate('Light')
            await setSize(app, 1536, 832)
            assert.equal(await bar.isVisible('#lockb'), true)
            assert.equal(await bar.isVisible('#tag'), false, 'your di carries no amber')
            for (const id of ['#back', '#fwd', '#reload']) assert.equal(await bar.isDisabled(id), true, `${id} dim`)
            assert.equal(await bar.locator('.tab.live .x').count(), 0, 'no close on the live tab')
            const desk = await activePage()
            await desk.evaluate(() => { window.__stay = 'kept' })
            for (const [key, mods] of [['R', ['control']], ['F5', []], ['W', ['control']], ['Left', ['alt']], ['Q', ['control']]]) await keyTo(app, desk.url(), key, mods)
            await bar.click('#reload', { force: true }).catch(() => {})
            await app.evaluate(({ app: a }) => a.quit())
            await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].close())
            await new Promise((r) => setTimeout(r, 1200))
            assert.equal(await desk.evaluate(() => window.__stay), 'kept', 'no reload happened')
            assert.equal(await tabCount(), 4, 'no tab closed')
            assert.equal(await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().length), 1, 'window close and quit did nothing')
            await atSizes(di, 'locked', tt)

            // Folded: Ctrl+Shift+B from the page folds the toolbar to a 3 px line and back.
            const barHeight = () => app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].contentView.children.find((c) => c.webContents.getURL() === 'di-app://chrome/toolbar.html').getBounds().height)
            await setSize(app, 1536, 832)
            assert.equal(await barHeight(), 64)
            await activate('di.iiii — public spaces on the open web')
            const copyPage = await activePage()
            await keyTo(app, copyPage.url(), 'B', ['control', 'shift'])
            assert.ok(await waitFor(async () => (await barHeight()) === 3), 'folded to 3 px')
            assert.ok(await waitFor(() => bar.evaluate(() => document.getElementById('fold').className === 'fold copy')), 'amber line on a copy')
            await checkFit(di, 'folded-copy-laptop-1536x832', tt)
            await writeShot(app, 'window-folded-laptop-1536x832.png')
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
            const twelve = await bar.locator('.tab').evaluateAll((nodes) => nodes.map((n) => `${n.classList.contains('on') ? '*' : ''}${n.querySelector('.cp') ? 'copy ' : ''}${n.querySelector('.t').textContent}`))
            tt.diagnostic(`12 tabs (* open): ${JSON.stringify(twelve)}`)
            assert.equal(twelve.filter((x) => x.startsWith('*')).length, 1)
            assert.equal(twelve.find((x) => x.startsWith('*')), '*copy di.iiii — public spaces on the open web')
            await atSizes(di, 'twelve', tt)
            await setSize(app, 480, 360)
            const small = await bar.evaluate(fitToolbar)
            assert.match(small.more, /^\d+ more$/, '"N more" at the smallest window')
            assert.equal(await bar.locator('.tab.live').isVisible(), true, 'the live tab stays')
            assert.equal(await bar.locator('.tab.on').isVisible(), true, 'the open tab stays')
            tt.diagnostic(`fit summary: ${fitLines.length} cases, ${fitLines.filter((l) => !/past 0, clipped 0, overlap 0, two lines 0/.test(l)).length} with problems`)
            // leave the desk unlocked so the app can quit
            await activate('Light')
            await bar.click('#lockb')
        })
    } finally {
        for (const run of [main, offline, plainRun, di]) {
            if (run) await closeApp(run.app)
            if (run) fs.rmSync(run.tmp, { recursive: true, force: true })
        }
        await new Promise((r) => server.close(r))
    }
})
