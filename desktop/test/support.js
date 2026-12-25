'use strict'
// What the smoke tests share (smoke.check.js, modes-smoke.check.js): starting
// the real app under Playwright's _electron, the window picture at its device
// scale, the toolbar's fit check, keys as a person types them.

const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync, spawn } = require('node:child_process')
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

// The same start as launch(), as env and args (shared with spawnApp).
const startOf = (url, extraEnv, extraArgs, { scale = 0, proxyPort = 0, dataDir = '' }) => {
    const tmp = dataDir || withTmp()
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
    return { tmp, env, args }
}

// `dataDir`: a profile folder kept between two starts (the restore test).
const launch = async (url, extraEnv = {}, extraArgs = [], opts = {}) => {
    const { tmp, env, args } = startOf(url, extraEnv, extraArgs, opts)
    const app = await electron.launch({ args, env, timeout: 60000 })
    const stderr = []
    app.process().stderr.on('data', (chunk) => stderr.push(String(chunk)))
    const plain = extraArgs.includes('--plain') || env.DI_DESKTOP_PLAIN === '1'
    const page = plain ? await app.firstWindow() : await pageOf(app, (u) => u !== TOOLBAR)
    const bar = plain ? null : await pageOf(app, (u) => u === TOOLBAR)
    return { app, proc: app.process(), page, bar, tmp, stderr, externalLog: path.join(tmp, 'external.log'), confirmLog: path.join(tmp, 'confirm.log') }
}

// The same app started as a plain child process, no Playwright: stderr is read
// from its first byte (a line the app writes at start reaches the test). No
// page handles; stop it with proc.kill.
const spawnApp = (url, extraEnv = {}, extraArgs = [], opts = {}) => {
    const { tmp, env, args } = startOf(url, extraEnv, extraArgs, opts)
    const proc = spawn(require('electron'), args, { env, stdio: ['ignore', 'ignore', 'pipe'] })
    const stderr = []
    proc.stderr.on('data', (chunk) => stderr.push(String(chunk)))
    return { app: null, proc, tmp, stderr, externalLog: path.join(tmp, 'external.log'), confirmLog: path.join(tmp, 'confirm.log') }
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
// The toolbar's view is see-through outside its drawn bar (a bar revealed over
// the page, a drawn list), so each view is laid over the ones under it by its
// alpha, as the window's compositor does. `winId`: which window (default: the first).
const windowPicture = (app, winId = 0, quick = false) => app.evaluate(async ({ BaseWindow, nativeImage, screen }, [id, once]) => {
    const win = (id && BaseWindow.fromId(id)) || BaseWindow.getAllWindows()[0]
    const sf = screen.getPrimaryDisplay().scaleFactor
    const content = win.getContentBounds()
    const width = Math.round(content.width * sf)
    const height = Math.round(content.height * sf)
    const out = Buffer.alloc(width * height * 4)
    for (let i = 3; i < out.length; i += 4) out[i] = 255
    const views = win.contentView.children.filter((v) => v.getVisible())
    // A settled frame of each view: on a build box (software GL, 4 cores, 12 tabs)
    // the painted toolbar lagged its page by up to 1 s (measured: a capture at
    // +0 ms showed the state of the tab opened before, +1000 ms the right one).
    // So each view is captured until two captures 500 ms apart are the same.
    const settled = async (view) => {
        // a full repaint first: a view that just grew (the show hint band) may
        // still hold the frame of its smaller size
        view.webContents.invalidate()
        await new Promise((r) => setTimeout(r, 100))
        let img = await view.webContents.capturePage()
        // quick: one frame, for a state that lasts a few seconds (the show hint)
        if (once) return img
        for (let i = 0; i < 10; i++) {
            await new Promise((r) => setTimeout(r, 500))
            const next = await view.webContents.capturePage()
            if (next.toPNG().equals(img.toPNG())) return next
            img = next
        }
        return img
    }
    // the topmost first (the toolbar: its show hint lasts 3 s), laid bottom to top after
    const imgs = new Map()
    // each view where it was when it was captured (the show hint moves away when it ends)
    const placed = new Map()
    for (const view of [...views].reverse()) {
        placed.set(view, view.getBounds())
        imgs.set(view, await settled(view))
    }
    for (const view of views) {
        const d = placed.get(view)
        const b = { x: Math.round(d.x * sf), y: Math.round(d.y * sf), width: Math.round(d.width * sf), height: Math.round(d.height * sf) }
        const img = imgs.get(view)
        const size = img.getSize(sf)
        if (!size.width || !size.height || !b.width || !b.height) continue
        // the capture's own pixels at this scale; resized only when they are off by rounding
        let bmp = img.toBitmap({ scaleFactor: sf })
        if (size.width !== b.width || size.height !== b.height || bmp.length !== size.width * size.height * 4) {
            bmp = nativeImage.createFromBitmap(bmp.length === size.width * size.height * 4 ? bmp : img.resize({ width: size.width, height: size.height }).toBitmap(), { width: size.width, height: size.height }).resize({ width: b.width, height: b.height }).toBitmap()
        }
        for (let y = 0; y < b.height && b.y + y < height; y++) {
            const row = ((b.y + y) * width + b.x) * 4
            const src = y * b.width * 4
            const n = Math.min(b.width, width - b.x)
            for (let x = 0; x < n; x++) {
                const o = row + x * 4
                const i = src + x * 4
                const a = bmp[i + 3]
                if (a === 255) { out[o] = bmp[i]; out[o + 1] = bmp[i + 1]; out[o + 2] = bmp[i + 2] } else if (a > 0) {
                    // premultiplied, as Chromium's captures are
                    for (let c = 0; c < 3; c++) out[o + c] = Math.min(255, bmp[i + c] + Math.round(out[o + c] * (255 - a) / 255))
                }
            }
        }
    }
    return nativeImage.createFromBitmap(out, { width, height }).toPNG().toString('base64')
}, [winId, quick])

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
    // listCut: text cut with "..." inside a drawn list, menu, hint or question: there
    // every row is something a person reads or picks, so nothing is cut (review r4)
    const out = { past: [], clipped: [], elided: [], listCut: [], overlap: [], spill: [], checked: 0 }
    // the layout's true size: at a fractional scale (1.6667) the view is e.g.
    // 1536.57 CSS px wide while innerWidth says 1536 (measured), so not innerWidth
    const W = window.visualViewport ? visualViewport.width : innerWidth; const H = window.visualViewport ? visualViewport.height : innerHeight
    if (document.documentElement.scrollWidth > Math.ceil(W) || document.documentElement.scrollHeight > Math.ceil(H)) out.past.push('the page is wider or taller than the view')
    const roots = ['bar', 'fold', 'menu', 'sub', 'hint', 'ask'].map((id) => document.getElementById(id)).filter((e) => e && !e.hidden)
    const els = roots.flatMap((root) => [root, ...q('*', root)]).filter(shown)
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
            const inList = Boolean(e.closest('#menu, #sub, #hint, #ask'))
            ;(byRule ? (inList ? out.listCut : out.elided) : out.clipped).push(`${name(e)} (${e.clientWidth} of ${e.scrollWidth} px)`)
        }
    }
    // a list head (.mh, a tab title) wraps rather than being cut: more lines are allowed there
    // a drawn list beside its list must not lie on it
    const lists = ['menu', 'sub'].map((id) => document.getElementById(id)).filter((e) => e && shown(e))
    if (lists.length === 2) {
        const a = lists[0].getBoundingClientRect(); const b = lists[1].getBoundingClientRect()
        if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) out.overlap.push('#menu x #sub')
    }
    for (const box of roots.flatMap((root) => q('.tabs, .tools, .tab, .ad, .more, .lockb, .tag, .menu, .mi', root)).concat(roots.filter((r) => r.classList.contains('menu'))).filter(shown)) {
        const k = [...box.children].filter(shown)
        for (let i = 0; i < k.length; i++) for (let j = i + 1; j < k.length; j++) {
            const a = k[i].getBoundingClientRect(); const b = k[j].getBoundingClientRect()
            if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) out.overlap.push(`${name(k[i])} x ${name(k[j])}`)
        }
    }
    for (const e of roots.flatMap((root) => q('.t, .u, .cp, .n, .tag, .lockb, .zm, .k, .q, .ab', root)).concat(roots.filter((r) => r.id === 'hint' || r.id === 'ask')).filter(shown)) if (linesOf(e) > 1) out.spill.push(`${name(e)} ${linesOf(e)} lines`)
    const tabs = q('#bar .tab').filter(shown)
    out.tabsShown = tabs.length
    out.more = shown(document.getElementById('more')) ? document.getElementById('more').textContent.trim() : ''
    out.lists = roots.filter((r) => ['menu', 'sub', 'hint', 'ask'].includes(r.id)).map((r) => r.id)
    out.problems = out.past.length + out.clipped.length + out.listCut.length + out.overlap.length + out.spill.length
    return out
}

const fitLines = []
const checkFit = async (run, label, tt) => {
    const m = await run.bar.evaluate(fitToolbar)
    const line = `FIT ${label}: past ${m.past.length}, clipped ${m.clipped.length}, cut in a list ${m.listCut.length}${m.lists.length ? ` [${m.lists.join(' ')}]` : ''}, overlap ${m.overlap.length}, two lines ${m.spill.length} (${m.checked} elements; cut with "…" by rule ${m.elided.length}; tabs shown ${m.tabsShown}${m.more ? ` + "${m.more}"` : ''})`
    fitLines.push(line)
    tt.diagnostic(line)
    assert.equal(m.problems, 0, `${line}\n${JSON.stringify({ past: m.past, clipped: m.clipped, listCut: m.listCut, overlap: m.overlap, spill: m.spill })}`)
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
const writeShot = async (app, file, expect = null, winId = 0, quick = false) => {
    if (!SHOTS) return
    fs.mkdirSync(SHOTS, { recursive: true })
    const buf = Buffer.from(await windowPicture(app, winId, quick), 'base64')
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


module.exports = { appDir, SHOTS, SIZES, listen, withTmp, TOOLBAR, DESIGN_SIZES, SCALES, sleep, launch, spawnApp, pageOf, tabPages, closeApp, windowPicture, setSize, fitToolbar, fitLines, checkFit, atSizes, pngSize, writeShot, hasImport, screenGrab, menuRow, keyTo, shoot, readLog, waitFor }
