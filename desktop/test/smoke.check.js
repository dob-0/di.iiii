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
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const crypto = require('node:crypto')
const { _electron: electron } = require('playwright-core')

const appDir = path.join(__dirname, '..')
const SHOTS = process.env.DI_DESKTOP_SHOTS || ''
const SIZES = [[1536, 864], [864, 1536]]

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)))

const withTmp = () => fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'di-desktop-test-'))

const TOOLBAR = 'di-app://chrome/toolbar.html'
// The design's five sizes and the device scale of each (final-shot.mjs, hyprctl
// monitors 2026-11-29: eDP-1 1.6667, DP-3 1.25, HDMI-A-1 turned 1.25).
const DESIGN_SIZES = [['laptop', 1536, 832, 1.6667], ['dp3', 1536, 832, 1.25], ['half', 768, 832, 1.6667], ['minimum', 480, 360, 1.6667], ['turned', 864, 1504, 1.25]]
const SCALES = [1.6667, 1.25]
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const launch = async (url, extraEnv = {}, extraArgs = [], { scale = 0, proxyPort = 0 } = {}) => {
    const tmp = withTmp()
    const env = {
        ...process.env,
        DI_DESKTOP_URL: url,
        DI_DESKTOP_DATA_DIR: tmp,
        DI_DESKTOP_EXTERNAL_LOG: path.join(tmp, 'external.log'),
        // the question at a locked desk, answered without a dialog
        DI_DESKTOP_CONFIRM_ANSWER: 'keep',
        DI_DESKTOP_CONFIRM_LOG: path.join(tmp, 'confirm.log'),
        ...extraEnv
    }
    delete env.WAYLAND_DISPLAY
    env.XDG_SESSION_TYPE = 'x11'
    assert.ok(env.DISPLAY, 'no DISPLAY: run under xvfb-run or di-agent-screen exec')
    // A fake camera and microphone exist on every machine, so a refusal can only
    // come from the app's policy, never from "no device" (NOT the fake-UI switch:
    // that would answer the permission question itself).
    const args = [appDir, '--ozone-platform=x11', '--use-fake-device-for-media-stream']
    if (process.env.DI_TEST_NO_SANDBOX) args.push('--no-sandbox')
    if (scale) args.push(`--force-device-scale-factor=${scale}`)
    // <-loopback> drops Chromium's own "localhost goes direct", so diiii.localhost
    // and its copies reach the fixture through the proxy, with no port.
    if (proxyPort) args.push(`--proxy-server=http://127.0.0.1:${proxyPort}`, '--proxy-bypass-list=<-loopback>')
    args.push(...extraArgs)
    const app = await electron.launch({ args, env, timeout: 60000 })
    const plain = extraArgs.includes('--plain') || env.DI_DESKTOP_PLAIN === '1'
    const page = plain ? await app.firstWindow() : await pageOf(app, (u) => u !== TOOLBAR)
    const bar = plain ? null : await pageOf(app, (u) => u === TOOLBAR)
    return { app, proc: app.process(), page, bar, tmp, externalLog: path.join(tmp, 'external.log'), confirmLog: path.join(tmp, 'confirm.log') }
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
// At the display's device scale: a 1536x832 window at 1.6667 is 2560x1387 pixels.
const windowPicture = (app) => app.evaluate(async ({ BaseWindow, nativeImage, screen }) => {
    const win = BaseWindow.getAllWindows()[0]
    const sf = screen.getPrimaryDisplay().scaleFactor
    const content = win.getContentBounds()
    const width = Math.round(content.width * sf)
    const height = Math.round(content.height * sf)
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
        const d = view.getBounds()
        const b = { x: Math.round(d.x * sf), y: Math.round(d.y * sf), width: Math.round(d.width * sf), height: Math.round(d.height * sf) }
        const img = await settled(view)
        const size = img.getSize(sf)
        if (!size.width || !size.height || !b.width || !b.height) continue
        // the capture's own pixels at this scale; resized only when they are off by rounding
        let bmp = img.toBitmap({ scaleFactor: sf })
        if (size.width !== b.width || size.height !== b.height || bmp.length !== size.width * size.height * 4) {
            bmp = nativeImage.createFromBitmap(bmp.length === size.width * size.height * 4 ? bmp : img.resize({ width: size.width, height: size.height }).toBitmap(), { width: size.width, height: size.height }).resize({ width: b.width, height: b.height }).toBitmap()
        }
        for (let y = 0; y < b.height && b.y + y < height; y++) {
            bmp.copy(out, ((b.y + y) * width + b.x) * 4, y * b.width * 4, y * b.width * 4 + Math.min(b.width, width - b.x) * 4)
        }
    }
    return nativeImage.createFromBitmap(out, { width, height }).toPNG().toString('base64')
})

// At a fractional scale the X window lands a pixel or two off the asked size
// (measured at 1.6667: asked 1536x832, got 1538x834); one more step corrects it.
const setSize = async (app, w, h) => {
    const got = await app.evaluate(async ({ BaseWindow }, [cw, ch]) => {
        const win = BaseWindow.getAllWindows()[0]
        let ask = [cw, ch]
        // the design's 480x360 is the app's minimum, which at 1.6667 lands at
        // 482x362 (measured): the test lowers the minimum to draw the exact case
        win.setMinimumSize(Math.min(480, cw - 8), Math.min(360, ch - 8))
        for (let i = 0; i < 4; i++) {
            win.setContentSize(ask[0], ask[1])
            await new Promise((r) => setTimeout(r, 400))
            const c = win.getContentBounds()
            if (c.width === cw && c.height === ch) break
            ask = [ask[0] + cw - c.width, ask[1] + ch - c.height]
        }
        const c = win.getContentBounds()
        return [c.width, c.height]
    }, [w, h])
    assert.deepEqual(got, [w, h], `window content ${got.join('x')}, asked ${w}x${h}`)
    await new Promise((r) => setTimeout(r, 300))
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
    // the layout's true size: at a fractional scale (1.6667) the view is e.g.
    // 1536.57 CSS px wide while innerWidth says 1536 (measured), so not innerWidth
    const W = window.visualViewport ? visualViewport.width : innerWidth; const H = window.visualViewport ? visualViewport.height : innerHeight
    if (document.documentElement.scrollWidth > Math.ceil(W) || document.documentElement.scrollHeight > Math.ceil(H)) out.past.push('the page is wider or taller than the view')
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

// Pictures and fit at the sizes of the design that have this device scale.
// `whole`: the design's case shows the address whole at every size (drawn,
// live), so an address cut with "…" is a problem there, not "cut by rule".
const atSizes = async (run, scene, tt, { scale, whole = false }) => {
    for (const [label, w, h] of DESIGN_SIZES.filter((size) => size[3] === scale)) {
        await setSize(run.app, w, h)
        const m = await checkFit(run, `${scene}-${label}-${w}x${h}@${scale}`, tt)
        if (whole) assert.deepEqual(m.elided.filter((x) => x.includes('#u')), [], `${scene}-${label}: the design shows the address whole`)
        // drawn-minimum-480x360 in the design: the tag has gone, the address is whole
        if (scene === 'drawn' && label === 'minimum') assert.equal(await run.bar.isVisible('#tag'), false, 'at 480 px the tag gives way to the address')
        await writeShot(run.app, `window-${scene}-${label}-${w}x${h}@${scale}x.png`, [w, h, scale])
    }
}

// PNG width and height from its header.
const pngSize = (buf) => [buf.readUInt32BE(16), buf.readUInt32BE(20)]
const writeShot = async (app, file, expect = null) => {
    if (!SHOTS) return
    fs.mkdirSync(SHOTS, { recursive: true })
    const buf = Buffer.from(await windowPicture(app), 'base64')
    if (expect) {
        const [w, h, scale] = expect
        const [pw, ph] = pngSize(buf)
        assert.ok(Math.abs(pw - w * scale) <= 1 && Math.abs(ph - h * scale) <= 1, `${file}: ${pw}x${ph} px is ${w}x${h} at ${scale}`)
    }
    fs.writeFileSync(path.join(SHOTS, file), buf)
}

// The real X window as the screen shows it, menu row and all (ImageMagick's
// import, on the test's own display). Skipped, and said, where it is missing.
const hasImport = (() => { try { execFileSync('import', ['-version'], { stdio: 'ignore' }); return true } catch { return false } })()
const screenGrab = async (app, file, tt) => {
    if (!SHOTS) return
    if (!hasImport) { tt.diagnostic(`no ImageMagick import: ${file} not taken`); return }
    // to the screen's corner, so the whole window is on the display (2600x1920)
    const b = await app.evaluate(async ({ BaseWindow, screen }) => {
        const win = BaseWindow.getAllWindows()[0]
        win.setPosition(0, 0)
        await new Promise((r) => setTimeout(r, 800))
        return { ...win.getBounds(), sf: screen.getPrimaryDisplay().scaleFactor }
    })
    const geom = `${Math.round(b.width * b.sf)}x${Math.round(b.height * b.sf)}+${Math.round(b.x * b.sf)}+${Math.round(b.y * b.sf)}`
    execFileSync('import', ['-window', 'root', '-crop', geom, '+repage', path.join(SHOTS, file)])
    tt.diagnostic(`screen grab ${file}: ${geom}`)
}
const menuRow = (app) => app.evaluate(({ BaseWindow }) => {
    const win = BaseWindow.getAllWindows()[0]
    return { visible: win.isMenuBarVisible(), autoHide: win.isMenuBarAutoHide(), window: win.getBounds().height, content: win.getContentBounds().height }
})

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
        const chip = req.headers.host.startsWith('moxir-test.') ? '<div class="tree-chip" data-mode="scratch" role="status">dev copy · moxir-test · SCRATCH data, thrown away</div>' : ''
        const titled = (title) => res.end(`<!doctype html><meta charset="utf-8"><title>${title}</title><style>body{background:#000;color:#c9ccd2;font:16px system-ui;padding:32px}</style><h1>${title}</h1><p>${req.headers.host}${req.url}</p>${chip}`)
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
            // the picture is named by the window's real content size
            const c = await offline.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].getContentBounds())
            await writeShot(offline.app, `window-offline-${c.width}x${c.height}.png`, [c.width, c.height, 1])
        })
        await t.test('--plain gives the plain window of before: one BrowserWindow, no toolbar, its menu row', async (tt) => {
            plainRun = await launch(allowedUrl, {}, ['--plain'])
            const { app, page } = plainRun
            await page.waitForLoadState('load')
            assert.equal(await page.title(), 'fixture page')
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
            // Headless as drawn: no menu row over the toolbar; the menu shows with Alt.
            const row = await menuRow(app)
            tt.diagnostic(`menu row: ${JSON.stringify(row)}`)
            assert.deepEqual([row.visible, row.autoHide, row.content], [false, true, row.window], 'no menu row: the content is the whole window')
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
            await go('http://moxir-test.diiii.localhost/moxir/perform/reika-2026-11-28?layout=touch&quality=high')
            assert.ok(await waitFor(async () => (await bar.textContent('#u b')) === 'moxir-test'), 'the long address')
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
