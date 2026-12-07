'use strict'
// Smoke test: the page always fills the di window, whatever changes its size
// from OUTSIDE the app (a window manager resizing it, a maximized window given
// another size, another scale). Seen on the owner's screen 2026-12-06
// (Hyprland, a 683x830 window): the bottom 106 px were a band of no page.
// The window is resized by the X server itself (XResizeWindow through libX11,
// the way a window manager does it), never by the app's own setSize. Needs a
// display: run under xvfb-run or a private Xvnc, never on a person's screen.

const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const fs = require('node:fs')
const { execFileSync } = require('node:child_process')
const { listen, sleep, launch, closeApp, waitFor } = require('./support')

// Resizes an X window from outside the app and reads its real size back.
const X_RESIZE = `
import ctypes, sys
x = ctypes.cdll.LoadLibrary('libX11.so.6')
x.XOpenDisplay.restype = ctypes.c_void_p
d = ctypes.c_void_p(x.XOpenDisplay(None))
if not d.value: sys.exit('no display')
wid = ctypes.c_ulong(int(sys.argv[1]))
if len(sys.argv) > 3:
    x.XResizeWindow(d, wid, ctypes.c_uint(int(sys.argv[2])), ctypes.c_uint(int(sys.argv[3])))
x.XSync(d, 0)
root = ctypes.c_ulong(); px = ctypes.c_int(); py = ctypes.c_int()
w = ctypes.c_uint(); h = ctypes.c_uint(); bw = ctypes.c_uint(); dep = ctypes.c_uint()
x.XGetGeometry(d, wid, ctypes.byref(root), ctypes.byref(px), ctypes.byref(py), ctypes.byref(w), ctypes.byref(h), ctypes.byref(bw), ctypes.byref(dep))
print(w.value, h.value)
x.XCloseDisplay(d)
`
const xWindow = (xid, size = []) => {
    const out = execFileSync('python3', ['-c', X_RESIZE, String(xid), ...size.map(String)], { encoding: 'utf8' })
    const [width, height] = out.trim().split(' ').map(Number)
    return { width, height }
}

// The window's content size, its X id, and where the open tab's view is.
const state = (app) => app.evaluate(({ BaseWindow }) => {
    const win = BaseWindow.getAllWindows()[0]
    const handle = win.getNativeWindowHandle()
    const tab = win.contentView.children.find((v) => v.getVisible() && !v.webContents.getURL().startsWith('di-app:'))
    return {
        xid: handle.length >= 8 ? Number(handle.readBigUInt64LE(0)) : handle.readUInt32LE(0),
        content: win.getContentBounds(),
        maximized: win.isMaximized(),
        tab: tab ? tab.getBounds() : null
    }
})

// The tab's view reaches the content's right and bottom edge, and the app's
// content size is the real X window's size at this scale (within one logical
// px's rounding: 1037 px at 1.6667 is 622.2, kept as 623 by Chromium, measured).
const fills = (s, real, scale) => s.tab && s.tab.x + s.tab.width === s.content.width && s.tab.y + s.tab.height === s.content.height &&
    Math.abs(s.content.width * scale - real.width) <= Math.ceil(scale) && Math.abs(s.content.height * scale - real.height) <= Math.ceil(scale)

test('the page fills the window after every outside resize, maximized or not, at both scales', async (t) => {
    const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<!doctype html><title>fixture page</title><body style="background:#123">fixture</body>') })
    const port = await listen(server)
    const runs = []
    try {
        for (const scale of [1.6667, 1.25]) {
            await t.test(`at ${scale}`, async () => {
                const run = await launch(`http://127.0.0.1:${port}/`, {}, [`--force-device-scale-factor=${scale}`])
                runs.push(run)
                const { app } = run
                await run.page.waitForLoadState('load')
                await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].setMinimumSize(200, 200))
                let s = await state(app)
                assert.ok(fills(s, xWindow(s.xid), scale), `at start: ${JSON.stringify(s)}`)
                // the owner's 683x830 (DP-5 at 1.25: 853x1037 px), then smaller and wider ones
                const sizes = [[853, 1037], [600, 400], [1400, 700], [Math.round(683 * scale), Math.round(830 * scale)]]
                for (const [w, h] of sizes) {
                    xWindow(s.xid, [w, h])
                    const ok = await waitFor(async () => { s = await state(app); return fills(s, xWindow(s.xid), scale) }, 5000)
                    assert.ok(ok, `${w}x${h} px from outside: ${JSON.stringify(s)} real ${JSON.stringify(xWindow(s.xid))}`)
                    t.diagnostic(`${scale} ${w}x${h} px: content ${s.content.width}x${s.content.height}, tab bottom ${s.tab.y + s.tab.height}`)
                }
                // maximized, then given another size from outside while it says maximized
                await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].maximize())
                await sleep(500)
                s = await state(app)
                assert.ok(await waitFor(async () => { s = await state(app); return fills(s, xWindow(s.xid), scale) }, 5000), `maximized: ${JSON.stringify(s)}`)
                const wasMax = s.maximized
                xWindow(s.xid, [Math.round(683 * scale), Math.round(830 * scale)])
                const ok = await waitFor(async () => { s = await state(app); return fills(s, xWindow(s.xid), scale) }, 5000)
                assert.ok(ok, `maximized, then 683x830 from outside: ${JSON.stringify(s)} real ${JSON.stringify(xWindow(s.xid))}`)
                t.diagnostic(`${scale} maximized=${wasMax} then outside 683x830: content ${s.content.width}x${s.content.height}, tab bottom ${s.tab.y + s.tab.height}`)
                // the window's own colour and its content view's: the design's black
                const colours = await app.evaluate(({ BaseWindow }) => { const w = BaseWindow.getAllWindows()[0]; return [w.getBackgroundColor(), w.contentView.getBackgroundColor ? w.contentView.getBackgroundColor() : ''] })
                t.diagnostic(`background ${JSON.stringify(colours)}`)
                assert.match(colours[0], /^#(FF)?000000$/i)
            })
        }
    } finally {
        for (const run of runs) {
            await closeApp(run.app)
            fs.rmSync(run.tmp, { recursive: true, force: true })
        }
        await new Promise((r) => server.close(r))
    }
})
