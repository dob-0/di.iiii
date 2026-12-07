#!/usr/bin/env node
// The installation on the canvas, in a real browser, against a SCRATCH stack
// (di-dev up <tree> --api scratch). Made-up machines only.
//
// What it proves, in order (exit 1 at the first that fails):
//   1. "Every machine in this space" puts every machine linked into the space
//      on the canvas as a node with its things grouped by kind;
//   2. a wire drawn from an out port to an in port that fits is stored in the
//      project: it survives a reload;
//   3. a machine that joins mid-test appears, marked "joined …", its things "new";
//   4. a made-up kind registered by an add-on ("+ a new kind") appears on a
//      machine and wires: its "How to find it" rule ("usb 1209:*") is checked
//      against what the machine lists (a plain USB device, as any machine
//      lists it), so the thing turns into the add-on only once the rule is there;
//      its row names the kind, and renaming the Kind keeps the thing's port and
//      its wire (the port is the thing, not the kind it is drawn as);
//   5. a kind the panel has never seen is drawn under "Other" (never dropped);
//   6. a long card folds ("N more") and opens on a click;
//   7. a machine's camera is wired into a di visual node (a Level operator);
//   8. a wire is cut, and stays cut after a reload.
// The page's own machine is shown with MADE-UP demo things (the answer to its
// hello is rewritten in the test browser), so no real hardware reaches a picture.
// With SHOTS=<dir> it also takes a picture per size and measures that nothing
// is cut or past the edge.
//
//   BASE=http://127.0.0.1:5317 API=http://127.0.0.1:4316 node scripts/check-installation-panel.mjs
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const BASE = process.env.BASE || 'http://127.0.0.1:5317'
const API = process.env.API || 'http://127.0.0.1:4316'
// A fresh space per run: machines from an earlier run would stay in the space
// as "not answering" and its light would cover the canvas.
const RUN = Date.now().toString(36)
const SPACE = process.env.SPACE || `install-check-${RUN}`
const SHOTS = process.env.SHOTS || ''
const EXEC = process.env.CHROMIUM || '/usr/bin/chromium'
const SIZES = [
    { name: 'main-desk', width: 1536, height: 864, scale: 1.25 },
    { name: 'studio-laptop', width: 1280, height: 800, scale: 2 },
    { name: 'phone', width: 390, height: 844, scale: 3 }
]

const fail = (message) => { console.error(`FAIL ${message}`); process.exitCode = 1; throw new Error(message) }
const ok = (message) => console.log(`ok   ${message}`)
const post = async (url, body) => {
    const res = await fetch(`${API}/serverXR${url}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    if (!res.ok) fail(`${url} answered ${res.status}`)
    return res.json()
}

// The other machines speak for themselves over the follower sync, as a second
// di.iiii would; a peer not heard from for 30 s is forgotten, so they keep talking.
const others = new Map()
const sayIn = (space, list) => Promise.all(list.map((m) => post(`/api/spaces/${space}/machines/sync`, {
    machine: { id: m.id, name: m.name },
    peers: [{ peerId: `${m.id}-tab`, role: 'runner', devices: m.devices }]
})))
// The spaces this run made: deleted at its end, through the stack's own API
// (review #3 of #1430: install-check-* spaces were left behind).
const made = []
const removeSpace = async (space) => {
    const gone = await fetch(`${API}/serverXR/api/spaces/${space}`, { method: 'DELETE' })
    const purged = gone.ok ? await fetch(`${API}/serverXR/api/spaces/${space}/purge`, { method: 'DELETE' }) : null
    console.log(`${gone.ok && purged?.ok ? 'ok  ' : 'FAIL'} space ${space} deleted (DELETE ${gone.status}, purge ${purged?.status ?? '-'})`)
    if (!(gone.ok && purged?.ok)) process.exitCode = 1
}
const say = () => Promise.all([...others.values()].map((m) => post(`/api/spaces/${SPACE}/machines/sync`, {
    machine: { id: m.id, name: m.name },
    peers: [{ peerId: `${m.id}-tab`, role: 'runner', devices: m.devices }]
})))
const machineB = { id: `test-machine-b-${RUN}`, name: 'Machine B', devices: [
    { kind: 'gpu', id: 'gpu0', label: 'GPU', detail: 'renders the visuals' },
    { kind: 'screen', id: 'out-1', label: 'TV', width: 1920, height: 1080 },
    { kind: 'screen', id: 'out-2', label: 'Projector' },
    { kind: 'midi-in', id: 'desk-1', label: 'Light desk' },
    { kind: 'ndi', id: 'other-app', label: 'Video from another app' },
    // A kind no panel code knows: it must still be drawn (under "Other").
    { kind: 'dmx-dongle', id: 'dmx-1', label: 'Demo DMX dongle' }
] }
const machineC = { id: `test-machine-c-${RUN}`, name: 'Machine C', devices: [
    { kind: 'camera', id: 'webcam-1', label: 'Webcam' },
    { kind: 'screen', id: 'out-1', label: 'Screen' },
    { kind: 'speaker', id: 'phones', label: 'Headphones' },
    // A USB board, listed as every machine lists USB (vendor:product). 1209 is
    // the open pid.codes vendor id: a demo id, no real product.
    { kind: 'usb', id: '1209:0001', label: 'Demo LED board' }
] }
// A machine that joins while no screen looks, for the reopen at a kept view
// (review #5 of #1430, S2): made-up things only.
const machineD = { id: `test-machine-d-${RUN}`, name: 'Machine D', devices: [
    { kind: 'camera', id: 'cam-d', label: 'Door camera' },
    { kind: 'speaker', id: 'spk-d', label: 'Hall speaker' }
] }
// The page's own machine, as the pictures show it: made-up things only.
const DEMO_SELF = [
    { kind: 'camera', id: 'demo-cam', label: 'Demo camera' },
    { kind: 'mic', id: 'demo-mic', label: 'Demo mic' },
    { kind: 'speaker', id: 'demo-speakers', label: 'Demo speakers' },
    { kind: 'screen', id: 'demo-screen', label: 'Built-in screen', width: 1920, height: 1200 },
    { kind: 'gpu', id: 'demo-gpu', label: 'Demo graphics' },
    { kind: 'midi-in', id: 'demo-pads', label: 'Demo pads' },
    { kind: 'keyboard', id: 'demo-keys', label: 'Demo keys' },
    { kind: 'mouse', id: 'demo-pointer', label: 'Demo pointer' },
    { kind: 'usb', id: '1234:5678', label: 'Demo USB key' },
    { kind: 'clipboard', id: 'clipboard', label: 'Clipboard' }
]
const demoSelf = async (context) => context.route(/\/serverXR\/api\/spaces\/[^/]+\/machines(\/hello)?(\?.*)?$/, async (route) => {
    // A request still in flight when its picture context closes is dropped, not
    // an uncaught error (round 7a run 1 crashed on "Request context disposed").
    const response = await route.fetch().catch(() => null)
    if (!response) return
    let body = await response.json().catch(() => null)
    const self = body?.machine?.id
    if (self) {
        body = { ...body, machine: { ...body.machine, name: 'Machine A' }, peers: (body.peers || []).map((peer) => (peer.machineId === self ? { ...peer, machineName: 'Machine A', devices: DEMO_SELF } : peer)) }
    }
    await route.fulfill({ response, json: body }).catch(() => {})
})

const get = async (url) => {
    const res = await fetch(`${API}/serverXR${url}`)
    if (!res.ok) fail(`${url} answered ${res.status}`)
    return res.json()
}
const card = (page, machineId) => page.locator(`[data-card-id="machine-${machineId}"]`)
// Where each card is DRAWN, in graph units (its style left, top, width,
// height). The cards di placed flow per screen, away from their stored places
// (round 7b of #1430), so a fixture card is set by what the page draws: the
// stored places put the visuals across the flow (run3 of round 7b part 1).
const drawnCards = (page) => page.locator('.raw-graph-node-card[data-card-id]').evaluateAll((els) => els.map((el) => ({
    id: el.getAttribute('data-card-id'), x: parseFloat(el.style.left), y: parseFloat(el.style.top), w: parseFloat(el.style.width), h: parseFloat(el.style.height)
})))
// Wires with a status, counted by their lines: wires side by side share one
// label (round 6 of #1430), so labels are not wires.
const wireCount = (page) => page.locator('path[data-wire-state]').count()
const until = async (what, fn, ms = 15000) => {
    const end = Date.now() + ms
    while (Date.now() < end) {
        if (await fn()) return
        await new Promise((r) => setTimeout(r, 200))
    }
    fail(what)
}
const dragWire = async (page, from, to) => {
    const a = await from.boundingBox()
    const b = await to.boundingBox()
    if (!a || !b) fail('a port to wire is not on screen')
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
    await page.mouse.down()
    await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 6 })
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 6 })
    await page.mouse.up()
}
const emptySpot = async (page) => {
    const box = await page.locator('.raw-graph-surface, section[class*="raw-graph"]').first().boundingBox()
    return { x: box.x + box.width - 40, y: box.y + box.height - 60 }
}
// A spot of bare canvas: not on a card, a wire label, the settings sheet or
// any bar. On a phone the sheet covers the lower half, so the corner is no good.
const bareSpot = (page) => page.evaluate(() => {
    const surface = document.querySelector('.raw-graph-surface, section[class*="raw-graph"]')
    const r = surface.getBoundingClientRect()
    const sheet = document.querySelector('.raw-property-sheet')?.getBoundingClientRect()
    const bottom = Math.min(r.bottom, sheet?.height ? sheet.top : r.bottom, window.innerHeight) - 30
    for (let y = bottom; y > r.top + 30; y -= 20) {
        for (let x = r.right - 30; x > r.left + 30; x -= 20) {
            const el = document.elementFromPoint(x, y)
            if (!el || !surface.contains(el)) continue
            if (el.closest('.raw-graph-node-card, .raw-property-sheet, button, [role="menu"], .raw-installation-intro, text, [data-wire-id]')) continue
            return { x, y }
        }
    }
    return null
})
// A phone has no right button: a long press opens the same menu (the browser
// fires contextmenu for it), which this sends directly.
const rightClickCanvas = async (page) => {
    const spot = (await bareSpot(page)) || (await emptySpot(page))
    await page.mouse.click(spot.x, spot.y, { button: 'right' })
}
const fit = async (page) => {
    const button = page.getByRole('button', { name: 'Fit graph' })
    if (await button.count()) await button.first().click()
    await page.waitForTimeout(300)
}

// Nothing cut, elided or past its edge: every card, every thing's label, every
// top bar cell, measured in the page.
// The cards wholly off the screen (a pan away): measureFit skips them, so they
// are named here (review #5 of #1430, S1d).
// The port dots the last measureFit looked at (review #6 of #1430, S2f).
const dotsLine = async (page, name) => {
    const d = await page.evaluate(() => window.__portDots || { measured: 0, bad: 0 })
    console.log(`port dots ${name}: ${d.measured} measured, past or on an edge ${d.bad}`)
    return d
}
// The cards whole in view: below the floating bar, above the foot, inside the width.
const wholeCards = (page) => page.evaluate(() => {
    const bar = document.querySelector('.sbar--float')?.getBoundingClientRect()
    const strip = document.querySelector('.raw-graph-foot-strip')
    const foot = strip && getComputedStyle(strip).display !== 'none' ? strip.getBoundingClientRect().top : window.innerHeight
    return [...document.querySelectorAll('.raw-graph-node-card')].filter((el) => {
        const r = el.getBoundingClientRect()
        return r.width && r.top >= (bar?.bottom || 0) - 0.5 && r.left >= 0 && r.right <= window.innerWidth && r.bottom <= foot
    }).map((el) => (el.querySelector('.raw-graph-node-label')?.textContent || '').trim())
})
const offScreenCards = (page) => page.evaluate(() => {
    const strip = document.querySelector('.raw-graph-foot-strip')
    const foot = strip && getComputedStyle(strip).display !== 'none' ? strip.getBoundingClientRect().top : window.innerHeight
    return [...document.querySelectorAll('.raw-graph-node-card')].filter((el) => {
        const r = el.getBoundingClientRect()
        return r.width && (r.right < 0 || r.bottom < 0 || r.left > window.innerWidth || r.top > foot)
    }).map((el) => (el.querySelector('.raw-graph-node-label')?.textContent || '').trim())
})
// One frame right after the top bar grows (review #5 of #1430, S4), not only
// after waits: a ResizeObserver on the bar asks for the next animation frame
// and reads, there, every card the bar covers. The app's own observer re-fits
// in the frame the bar grows (flushSync + layout effect), so this frame is what
// was painted. Only frames after the canvas has opened count.
const watchBar = (context) => context.addInitScript(() => {
    window.__barFrames = []
    const start = () => {
        const bar = document.querySelector('.sbar--float')
        if (!bar) return false
        let last = 0
        new ResizeObserver(() => {
            const h = Math.round(bar.getBoundingClientRect().height)
            if (h === last) return
            const grew = last > 0 && h > last
            last = h
            requestAnimationFrame(() => {
                const b = bar.getBoundingClientRect()
                const opened = document.querySelector('.raw-graph-stage')?.getAttribute('data-open-view') || ''
                const under = [...document.querySelectorAll('.raw-graph-node-card')].filter((el) => {
                    const r = el.getBoundingClientRect()
                    return r.width && r.top < b.bottom && r.bottom > b.top && r.right > b.left && r.left < b.right
                }).map((el) => (el.querySelector('.raw-graph-node-label')?.textContent || '').trim())
                window.__barFrames.push({ h, grew, opened, under })
            })
        }).observe(bar)
        return true
    }
    const poll = () => { if (!start()) setTimeout(poll, 20) }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', poll)
    else poll()
})
const barFrameLine = async (page, name, failures) => {
    const frames = await page.evaluate(() => window.__barFrames || [])
    const grown = frames.filter((f) => f.grew)
    const bad = frames.filter((f) => f.opened && f.under.length)
    console.log(`bar ${name}: grew ${grown.length} time(s) (heights ${frames.map((f) => f.h).join(' → ') || 'none'}); the frame right after each change: cards under the bar ${bad.length ? bad.map((f) => `${f.h} px: ${f.under.join(', ')}`).join('; ') : 0}`)
    if (bad.length) failures.push(`${name}: a frame right after the bar changed had a card under it (${bad.map((f) => f.under.join(', ')).join('; ')})`)
}
// The wire status words held back (labelInView), named on every size. A hidden
// label passes when its wire's LINE, as drawn, says the state (round 7c of
// #1430, part 2): live solid, starting a moving dash, failed the alarm colour
// dashed, saved the quiet dash, gone grey. Read from the computed style of the
// line on screen, never from what the page says it meant.
const hiddenWireLabels = (page) => page.evaluate(() => {
    const canvas = document.querySelector('.raw-graph-surface')?.getBoundingClientRect()
    const strip = document.querySelector('.raw-graph-foot-strip')
    const foot = Math.min(strip && getComputedStyle(strip).display !== 'none' ? strip.getBoundingClientRect().top : window.innerHeight, canvas?.bottom ?? window.innerHeight)
    const top = Math.max(0, canvas?.top ?? 0)
    // The palette's alarm colour, resolved the way the browser resolves it.
    const probe = document.createElement('span')
    probe.style.color = 'var(--di-danger)'
    document.body.appendChild(probe)
    const alarm = getComputedStyle(probe).color
    // The notice tone a starting wire carries besides its moving dash (review #6 of #1430, S3).
    probe.style.color = 'var(--di-warning)'
    const notice = getComputedStyle(probe).color
    probe.remove()
    const lineSays = (line) => {
        const cs = getComputedStyle(line)
        const dash = cs.strokeDasharray && cs.strokeDasharray !== 'none' ? cs.strokeDasharray : ''
        const moving = cs.animationName && cs.animationName !== 'none' && cs.animationPlayState !== 'paused'
        if (cs.stroke === 'rgb(85, 85, 92)') return { look: 'gone', words: 'grey line' }
        if (!dash) return { look: 'live', words: 'solid line' }
        if (cs.stroke === notice) return { look: 'starting', words: moving ? 'notice-tone moving dash' : 'notice-tone dash (motion reduced)' }
        if (moving) return { look: 'starting', words: 'moving dash' }
        if (cs.stroke === alarm) return { look: 'failed', words: 'alarm-colour dash' }
        return { look: 'saved', words: 'quiet dash' }
    }
    return [...document.querySelectorAll('[data-wire-label-hidden="true"]')].map((line) => {
        const r = line.getBoundingClientRect()
        const onScreen = r.right > 0 && r.left < window.innerWidth && r.bottom > top && r.top < foot
        const state = line.getAttribute('data-wire-state') || ''
        const said = (line.getAttribute('data-wire-says') || '')
        const gone = /unplugged|no such thing|not linked/.test(said)
        const wanted = gone ? 'gone' : state
        const drawn = lineSays(line)
        const toldByLine = drawn.look === wanted
        const why = !onScreen ? 'its wire is off screen' : toldByLine ? `state shown by its line (${drawn.words})` : `its line is a ${drawn.words}, which says ${drawn.look}`
        return { says: said || state, only: onScreen && !toldByLine, why }
    })
})
const measureFit = (page) => page.evaluate(() => {
    const vw = window.innerWidth
    // A phone's settings sheet covers the lower part: the canvas ends where it starts.
    const sheet = document.querySelector('.raw-property-sheet')?.getBoundingClientRect()
    const strip = document.querySelector('.raw-graph-foot-strip')
    const stripRect = strip && getComputedStyle(strip).display !== 'none' ? strip.getBoundingClientRect() : null
    // A phone's installation: the canvas ends at its solid foot strip (round 7a of #1430, B2).
    const vh = Math.min(sheet?.height ? sheet.top : window.innerHeight, stripRect?.height ? stripRect.top : Infinity)
    const problems = []
    if (stripRect?.height) {
        const m = getComputedStyle(strip).backgroundColor.match(/rgba?\(([^)]+)\)/)
        const parts = m ? m[1].split(/[ ,/]+/).filter(Boolean) : []
        if (parts.length === 4 && Number(parts[3]) < 1) problems.push(`the foot strip is see-through (alpha ${parts[3]})`)
    }
    const look = (selector, what, { inside = true, foot = vh } = {}) => {
        for (const el of document.querySelectorAll(selector)) {
            const r = el.getBoundingClientRect()
            if (!r.width || !r.height) continue
            // Wholly off the screen is a canvas that pans, not something cut.
            if (r.right < 0 || r.bottom < 0 || r.left > vw || r.top > foot) continue
            if (!el.classList.contains('raw-graph-node-card') && el.scrollWidth > el.clientWidth + 1) problems.push(`${what} elided: ${el.textContent.trim().slice(0, 40)} (scrollWidth ${el.scrollWidth} / clientWidth ${el.clientWidth})`)
            if (inside && (r.left < -1 || r.top < -1 || r.right > vw + 1 || r.bottom > foot + 1)) {
                // Past the foot only = the rest of the canvas is a pan down away.
                const bottomOnly = r.bottom > foot + 1 && r.left >= -1 && r.top >= -1 && r.right <= vw + 1
                problems.push(`${what} past the ${bottomOnly ? 'bottom edge' : 'edge'}: ${el.textContent.trim().slice(0, 40)}`)
            }
        }
    }
    // A card's port dots sit over its edge on purpose: a card is measured
    // against the screen; its text for elision.
    // A phone frames ONE card (the one tapped): it is whole; a neighbour may
    // peek in at the edge by design (openingView.js), so only it is measured.
    // EVERY card on the canvas, not only the installation's (review #3 of
    // #1430, B1: a Level card's "Camera effects pictu…" passed).
    const phone = vw < 720 && document.querySelector('.raw-graph-node-card.is-selected, .raw-graph-node-card[aria-pressed="true"]')
    const framed = phone ? '.raw-graph-node-card:is(.is-selected, [aria-pressed="true"])' : '.raw-graph-node-card'
    look(framed, 'card')
    // Port dots (review #6 of #1430, B1 / S2f): a card's dots sit over its edge,
    // so a card whole on screen can still have dots past the screen's edge. Any
    // dot drawn past or ON an edge (within 1 px) fails; a dot wholly off screen
    // is a pan away. Counted for the log in window.__portDots.
    {
        let measured = 0
        let bad = 0
        for (const dot of document.querySelectorAll(`${framed} .raw-graph-port-dot`)) {
            const r = dot.getBoundingClientRect()
            if (!r.width || r.right < 0 || r.bottom < 0 || r.left > vw || r.top > vh) continue
            measured += 1
            const side = r.left < 1 ? 'left' : r.right > vw - 1 ? 'right' : r.top < 1 ? 'top' : r.bottom > vh - 1 ? 'bottom' : ''
            if (!side) continue
            bad += 1
            const owner = (dot.closest('.raw-graph-node-card')?.querySelector('.raw-graph-node-label')?.textContent || '').trim()
            const thing = (dot.closest('.raw-install-thing')?.querySelector('.raw-install-thing-label')?.textContent || dot.getAttribute('data-port-id') || '').trim()
            problems.push(`port dot past ${side === 'bottom' ? 'the bottom edge' : `or on the ${side} edge`}: ${owner} · ${thing} (dot ${Math.round(r.left)}-${Math.round(r.right)} x ${Math.round(r.top)}-${Math.round(r.bottom)}, screen ${vw}x${Math.round(vh)})`)
        }
        window.__portDots = { measured, bad }
    }
    // Elided anywhere on screen, framed or peeking.
    look('.raw-graph-node-card .raw-graph-node-label, .raw-graph-node-card .raw-graph-node-category', 'card head', { inside: false })
    // Cut: a card's text that runs past its own card.
    for (const cardEl of document.querySelectorAll('.raw-graph-node-card')) {
        const c = cardEl.getBoundingClientRect()
        if (!c.width || c.right < 0 || c.bottom < 0 || c.left > vw || c.top > vh) continue
        for (const el of cardEl.querySelectorAll('.raw-graph-node-label, .raw-graph-node-category, .raw-install-thing-label, .raw-install-thing-detail, .raw-install-heading')) {
            const r = el.getBoundingClientRect()
            if (r.width && (r.right > c.right + 1 || r.left < c.left - 1 || r.bottom > c.bottom + 1)) problems.push(`card text cut by its card: ${el.textContent.trim().slice(0, 30)}`)
        }
    }
    look('.raw-install-thing-detail', 'detail')
    look('.raw-install-thing-label', 'thing')
    look('.raw-install-heading', 'heading')
    look('.raw-arrangement, .raw-installation-count', 'top bar cell')
    // The bar's own words: the place names and the sync light, not elided.
    look('.sbar-where, .slight-text', 'top bar word')
    look('.raw-ctx-menu, [role="menu"]', 'menu', { foot: sheet?.height ? sheet.top : window.innerHeight })
    look('.raw-installation-intro', 'intro')
    // Wire labels: never across a wire (any wire), a card, the intro or another label.
    const shrink = (r) => ({ left: r.left + 1, top: r.top + 1, right: r.right - 1, bottom: r.bottom - 1 })
    const meet = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
    const onScreen = (r) => r.right > 0 && r.bottom > 0 && r.left < vw && r.top < vh
    const labels = [...document.querySelectorAll('[data-wire-label-for]')].map((el) => ({ el, r: shrink(el.getBoundingClientRect()) })).filter(({ r }) => onScreen(r))
    const wirePoints = [...document.querySelectorAll('[data-wire-line]')].map((path) => {
        const m = path.getScreenCTM()
        const total = path.getTotalLength()
        const points = []
        for (let at = 0; at <= total; at += 2) {
            const p = path.getPointAtLength(at)
            points.push({ x: p.x * m.a + p.y * m.c + m.e, y: p.x * m.b + p.y * m.d + m.f })
        }
        return points
    })
    const blocks = [...document.querySelectorAll('.raw-graph-node-card, .raw-installation-intro')].map((el) => el.getBoundingClientRect())
    // A wire label never drops words silently (review #3, S1), and it is never
    // shortened at all (review #4, S4: "saved …" with ~340 px free): it reads
    // whole, on one line or two (tspans).
    const shortened = []
    labels.forEach(({ el }) => {
        const full = (el.querySelector('title')?.textContent || '').trim()
        const shown = [...el.childNodes].filter((n) => n.nodeName !== 'title').map((n) => n.textContent.trim()).filter(Boolean).join(' ')
        if (!full || shown === full) return
        if (!shown.endsWith('…') || !full.startsWith(shown.slice(0, -1).trim())) problems.push(`wire label drops words silently: "${shown}" (whole: "${full}")`)
        else {
            shortened.push(`"${shown}" (tooltip: "${full}")`)
            problems.push(`wire label shortened: "${shown}" (whole: "${full}")`)
        }
    })
    labels.forEach(({ el, r }, i) => {
        const text = el.textContent.trim().slice(0, 40)
        if (r.left < -1 || r.right > vw + 1 || r.top < -1 || r.bottom > vh + 1) problems.push(`wire label past the edge: ${text}`)
        if (wirePoints.some((points) => points.some((p) => p.x > r.left && p.x < r.right && p.y > r.top && p.y < r.bottom))) problems.push(`wire label across a wire: ${text}`)
        if (blocks.some((b) => meet(r, b))) problems.push(`wire label on a card: ${text}`)
        if (labels.some((other, j) => j !== i && meet(r, other.r))) problems.push(`wire label on a label: ${text}`)
    })
    // A wire never runs under a card that is not one of its two ends, and no
    // two cards overlap (review of #1430, S5c: the old check tested labels only).
    const cards = [...document.querySelectorAll('.raw-graph-node-card')].map((el) => ({
        id: el.getAttribute('data-card-id') || el.closest('[data-card-id]')?.getAttribute('data-card-id') || el.querySelector('[data-card-id]')?.getAttribute('data-card-id') || '',
        r: el.getBoundingClientRect()
    })).filter(({ r }) => r.width && r.height && onScreen(r))
    let wiresUnder = 0
    document.querySelectorAll('[data-wire-line]').forEach((path, index) => {
        const ends = [path.getAttribute('data-wire-from'), path.getAttribute('data-wire-to')]
        for (const { id, r } of cards) {
            if (ends.includes(id)) continue
            const inner = { left: r.left + 3, top: r.top + 3, right: r.right - 3, bottom: r.bottom - 3 }
            if (wirePoints[index].some((p) => p.x > inner.left && p.x < inner.right && p.y > inner.top && p.y < inner.bottom)) {
                problems.push(`wire under a card: ${ends.join(' → ')} under ${id}`)
                wiresUnder += 1
            }
        }
    })
    cards.forEach((a, i) => cards.forEach((b, j) => { if (j > i && meet(shrink(a.r), shrink(b.r))) problems.push(`card on a card: ${a.id} / ${b.id}`) }))
    const intro = document.querySelector('.raw-installation-intro')?.getBoundingClientRect()
    if (intro && [...document.querySelectorAll('.raw-graph-node-card')].some((el) => meet(intro, el.getBoundingClientRect()))) problems.push('intro on a card')
    // The smallest text on the canvas, in CSS px as drawn (font size times the
    // canvas zoom): every card and every wire label (review of #1430, S3).
    let textPx = Infinity
    let textWhat = ''
    const seen = new Set()
    for (const root of document.querySelectorAll('.raw-graph-node-card, [data-wire-label-for]')) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const el = node.parentElement
            if (!el || seen.has(el) || !node.textContent.trim()) continue
            seen.add(el)
            const r = el.getBoundingClientRect()
            if (!r.width || !r.height || !onScreen(r)) continue
            const style = getComputedStyle(el)
            if (style.visibility === 'hidden' || Number(style.opacity) === 0) continue
            const size = parseFloat(style.fontSize)
            // The zoom read off the whole card: a short word's offsetWidth is rounded
            // to a whole px ("out" read 11.9 at a 12.09 px open, round 6 of #1430).
            const box = el.closest('.raw-graph-node-card') || el
            const scale = el instanceof SVGElement ? (el.getScreenCTM()?.a || 1) : (box.offsetWidth ? box.getBoundingClientRect().width / box.offsetWidth : 1)
            const px = Math.round(size * scale * 10) / 10
            if (px < textPx) { textPx = px; textWhat = node.textContent.trim().slice(0, 30) }
        }
    }
    // A card's name is never cut at its foot (round 3c of #1430: "Light wall"
    // read "Liaht wall"): its box holds its whole line.
    for (const el of document.querySelectorAll('.raw-graph-node-card .raw-graph-node-label')) {
        const r = el.getBoundingClientRect()
        if (r.width && onScreen(r) && el.scrollHeight > el.clientHeight + 1) problems.push(`name cut at its foot: ${el.textContent.trim().slice(0, 30)}`)
    }
    // On a phone the dev chip is a cell of the bar's first row: inside the
    // screen, over no other cell of the bar (round 5 of #1430).
    const barChip = document.querySelector('.tree-chip--bar')?.getBoundingClientRect()
    if (barChip?.width) {
        if (barChip.right > vw + 0.5 || barChip.left < -0.5) problems.push(`dev chip past the screen edge: ${Math.round(barChip.left)}-${Math.round(barChip.right)} of ${vw}`)
        for (const el of document.querySelectorAll('.sbar-home, .sbar-where, .sbar-link, .slight-text')) {
            const r = el.getBoundingClientRect()
            if (r.width && meet(shrink(barChip), r)) { problems.push(`dev chip on: ${el.textContent.trim().slice(0, 30)}`); break }
        }
    }
    // The dev copy's SCRATCH badge never covers content (review of #1430, N9).
    const badge = document.querySelector('.tree-chip:not(.tree-chip--inline)')?.getBoundingClientRect()
    if (badge?.width) {
        const content = document.querySelectorAll('.raw-graph-node-card, .raw-property-sheet input, .raw-property-sheet button, .raw-property-sheet label, .raw-property-sheet span, .raw-zoom-bar, [data-wire-label-for], .raw-cell, .sbar-where, .slight-text')
        for (const el of content) {
            const r = el.getBoundingClientRect()
            // A card wholly under the phone's sheet is hidden by the sheet, not the badge.
            if (el.classList.contains('raw-graph-node-card') && r.top >= vh) continue
            const b = shrink(badge)
            if (!r.width || !r.height || !meet(b, r)) continue
            // Covered: at the middle of the overlap, the first thing under the
            // badge is this content (not a bar painted over a card that peeks).
            const x = (Math.max(b.left, r.left) + Math.min(b.right, r.right)) / 2
            const y = (Math.max(b.top, r.top) + Math.min(b.bottom, r.bottom)) / 2
            const below = document.elementsFromPoint(x, y).find((hit) => !hit.closest('.tree-chip'))
            if (below && el.contains(below)) { problems.push(`SCRATCH badge on: ${String(el.textContent || el.className).trim().slice(0, 30)}`); break }
        }
    }
    // A top bar cell that is hidden is a fit problem too (S5b): the machine
    // count on any screen wider than a phone; the "+" says what it adds.
    if (vw >= 720) {
        const count = document.querySelector('[data-installation-count]')
        if (count && !count.getClientRects().length) problems.push('top bar cell hidden: the machine count')
    }
    // The chrome (review #3, B2): no card shows through or covers the top
    // bar (every row of it) or the zoom bar, no framed card sits under them,
    // and the zoom bar clears the mode chip (S2).
    const inCard = (x, y, owner) => {
        const top = document.elementFromPoint(x, y)
        return top && !owner.contains(top) ? top.closest('.raw-graph-node-card, [data-wire-id], [data-wire-label-for]') : null
    }
    const sample = (r, owner) => {
        for (const fx of [0.05, 0.25, 0.5, 0.75, 0.95]) {
            for (const fy of [0.2, 0.5, 0.8]) {
                const x = r.left + r.width * fx
                const y = r.top + r.height * fy
                if (x < 0 || y < 0 || x > vw || y > window.innerHeight) continue
                const hit = inCard(x, y, owner)
                if (hit) return hit
            }
        }
        return null
    }
    const cardName = (el) => (el.closest('[data-card-id]')?.getAttribute('data-card-id') || el.querySelector('[data-card-id]')?.getAttribute('data-card-id') || el.textContent || '').trim().slice(0, 30)
    const framedRects = [...document.querySelectorAll(framed)].map((el) => ({ el, r: el.getBoundingClientRect() })).filter(({ r }) => r.width && onScreen(r))
    const bar = document.querySelector('.sbar')
    const barRect = bar?.getBoundingClientRect()
    if (barRect?.height) {
        for (const row of bar.children) {
            const r = row.getBoundingClientRect()
            if (!r.width || !r.height) continue
            const rowName = String(row.className).split(' ')[0]
            if (r.bottom > barRect.bottom + 1) problems.push(`top bar row past the bar's ground: ${rowName} ends at ${Math.round(r.bottom)}, the bar at ${Math.round(barRect.bottom)}`)
            const hit = sample(r, bar)
            if (hit) problems.push(`a card shows through the top bar (${rowName}): ${cardName(hit)}`)
        }
        for (const { el, r } of framedRects) if (meet(shrink(r), barRect)) problems.push(`card under the top bar: ${cardName(el)} (card ${Math.round(r.left)},${Math.round(r.top)}-${Math.round(r.bottom)}, bar ${String(bar.className).split(' ').join('.')} ${Math.round(barRect.top)}-${Math.round(barRect.bottom)}, ${el.className.includes('is-selected') ? 'selected' : 'not selected'})`)
    }
    const zoomBar = document.querySelector('.raw-graph-zoom-controls')
    const zoomRect = zoomBar?.getBoundingClientRect()
    if (zoomRect?.width) {
        const hit = sample(zoomRect, zoomBar)
        if (hit) problems.push(`a card covers the zoom bar: ${cardName(hit)}`)
        // ANY card under the bar fails, solid bar or not (review #4 of #1430,
        // B2). A card's part below the canvas's foot strip is hidden by it, not
        // under the bar: it is measured as cut by the bottom edge instead.
        const alpha = (() => {
            const m = getComputedStyle(zoomBar).backgroundColor.match(/rgba?\(([^)]+)\)/)
            const parts = m ? m[1].split(/[ ,/]+/).filter(Boolean) : []
            return parts.length === 4 ? Number(parts[3]) : parts.length === 3 ? 1 : 0
        })()
        window.__zoomBarAlpha = alpha
        for (const { el, r } of framedRects) if (meet(shrink({ left: r.left, right: r.right, top: r.top, bottom: Math.min(r.bottom, vh) }), zoomRect)) problems.push(`card under the zoom bar: ${cardName(el)}`)
        const chip = document.querySelector('.mode-mark-chip')?.getBoundingClientRect()
        if (chip?.width && meet(chip, zoomRect)) problems.push('the mode chip covers the zoom bar')
    }
    // Phone: the dev copy's chip never covers the sheet's Delete; no card name is cut by the sheet.
    const sheetDelete = document.querySelector('.raw-column-delete')?.getBoundingClientRect()
    const modeChip = document.querySelector('.mode-mark-chip')?.getBoundingClientRect()
    if (sheetDelete?.width && modeChip?.width && meet(modeChip, sheetDelete)) problems.push('the mode chip covers the sheet\'s Delete')
    const sheetTop = document.querySelector('.raw-property-sheet')?.getBoundingClientRect()?.top
    if (sheetTop) {
        for (const name of document.querySelectorAll('.raw-graph-node-card .raw-graph-node-header')) {
            const r = name.getBoundingClientRect()
            if (r.height && r.top < sheetTop && r.bottom > sheetTop) {
                const cutName = (name.querySelector('.raw-graph-node-label')?.textContent || '').trim()
                window.__cutBySheet = [...(window.__cutBySheet || []), cutName]
                problems.push(`the card name "${cutName}" is cut by the sheet's top edge`)
            }
        }
    }
    // One count wording (review #3, N6): "3 machines", a noun at every width.
    const countCell = document.querySelector('[data-installation-count]')
    const countText = countCell?.getClientRects().length ? countCell.innerText.replace(/\s+/g, ' ').trim() : ''
    if (countText && !/^\d+ machines?( · \d+ things?)?$/.test(countText)) problems.push(`the machine count reads "${countText}", not "N machines"`)
    const add = document.querySelector('.raw-arrangement.is-add')
    const addText = (add?.innerText || '').replace(/\s+/g, ' ').trim()
    if (add && vw >= 1400 && addText !== '+ arrangement') problems.push(`"+" reads "${addText}", not "+ arrangement" (there is room at ${vw})`)
    if (add && !(add.getAttribute('title') || '').trim() && (add.innerText || '').trim() === '+') problems.push('"+" has no label or tooltip')
    // Wires side by side say their words once: no two labels with the same
    // words stacked over each other (round 6 of #1430).
    const sameWords = [...document.querySelectorAll('[data-wire-label-for]')].map((el) => ({ text: el.textContent.trim(), r: el.getBoundingClientRect() })).filter(({ r }) => r.width && onScreen(r))
    sameWords.forEach((a, i) => sameWords.forEach((b, j) => {
        if (j > i && a.text === b.text && Math.abs(a.r.top - b.r.top) < 3 * a.r.height && a.r.left < b.r.right && b.r.left < a.r.right) problems.push(`stacked wire labels: ${a.text.slice(0, 40)}`)
    }))
    window.__fitCounts = { shortened, countText, addText, textPx, textWhat, wiresUnder, cards: cards.length, labels: labels.length, wires: wirePoints.length, newMarks: document.querySelectorAll('.raw-install-thing.is-new').length, intro: Boolean(intro),
        // Every card's name, eyebrow and "new" count, sorted: two runs must print the same line (S6).
        cardLine: [...document.querySelectorAll('.raw-graph-node-card.is-installation, .raw-graph-node-card.is-visual')].map((el) => `${(el.querySelector('.raw-graph-node-label')?.textContent || '').trim()} [${(el.querySelector('.raw-graph-node-category')?.textContent || '').trim()}] new ${el.querySelectorAll('.raw-install-thing.is-new').length}${[...el.querySelectorAll('.raw-install-thing.is-new .raw-install-thing-label')].map((t) => ' ' + t.textContent.trim()).join(',')}`).sort().join(' | ') }
    return problems
})

const run = async () => {
    if (!process.env.SPACE) { await post('/api/spaces', { slug: SPACE, label: 'Check' }); made.push(SPACE) }
    const project = await post(`/api/spaces/${SPACE}/projects`, { title: 'Installation' })
    const projectId = project.project?.id || fail('no project made')
    const url = `${BASE}/${SPACE}/raw/projects/${projectId}`
    others.set(machineB.id, machineB)
    await say()
    const talk = setInterval(() => { say().catch(() => {}) }, 5000)
    const browser = await chromium.launch({ executablePath: EXEC, headless: true })
    try {
        const context = await browser.newContext({ viewport: { width: 1536, height: 864 }, deviceScaleFactor: 1.25 })
        await demoSelf(context)
        const page = await context.newPage()
        page.on('pageerror', (error) => console.log(`page error: ${String(error.message).slice(0, 300)}`))
        page.on('console', (message) => { if (message.type() === 'error') console.log(`console error: ${message.text().slice(0, 300)}`) })
        await page.goto(url, { waitUntil: 'domcontentloaded' })
        await page.waitForSelector('.raw-zoom-fit', { timeout: 30000 })

        // 1. Every machine in this space.
        await rightClickCanvas(page)
        await page.getByRole('menuitem', { name: /Every machine in this space/ }).click()
        await until('Machine B never appeared as a node', async () => (await card(page, machineB.id).count()) === 1)
        const self = page.locator('.raw-graph-node-card.is-machine-node').filter({ hasNot: page.locator(`[data-card-id="machine-${machineB.id}"]`) })
        await until('this machine never appeared as a node', async () => (await page.locator('.raw-graph-node-card.is-machine-node').count()) >= 2)
        await until('Machine B lists its unknown kind', async () => (await card(page, machineB.id).locator('.raw-install-heading').count()) === 4)
        const headings = await card(page, machineB.id).locator('.raw-install-heading').allTextContents()
        if (headings.join(',') !== 'Shows,Makes,Controls,Other') fail(`Machine B groups were ${headings.join(',')}`)
        const unknown = card(page, machineB.id).locator('.raw-install-thing[data-thing-kind="dmx-dongle"]')
        if ((await unknown.count()) !== 1 || (await unknown.locator('.raw-graph-port-dot--out').count()) !== 1) fail('a kind the panel never saw was not drawn with its port')
        ok(`a kind the panel never saw ("dmx-dongle") is drawn under Other: "${(await unknown.locator('.raw-install-thing-label').textContent()).trim()}" with an out port`)
        await until('Found on the network never appeared', async () => (await page.locator('[data-card-id="network-found"]').count()) === 1)
        ok(`every machine is a node (${await page.locator('.raw-graph-node-card.is-machine-node').count()} machines), things grouped: ${headings.join(' · ')}; network node there`)
        await fit(page)

        // 2. A wire, stored: survives a reload.
        const selfCard = self.first()
        const camera = selfCard.locator('.raw-install-thing[data-thing-kind="camera"] .raw-graph-port-dot--out').first()
        const tv = card(page, machineB.id).locator('.raw-install-thing[data-thing-kind="screen"] .raw-graph-port-dot--in').first()
        await dragWire(page, camera, tv)
        await until('the wire was not drawn', async () => (await wireCount(page)) === 1)
        const state = await page.locator('[data-wire-status] title').first().textContent()
        ok(`wire drawn camera → TV, its status says "${state}"`)
        await page.waitForTimeout(1500)
        await page.reload({ waitUntil: 'domcontentloaded' })
        await page.waitForSelector('.raw-zoom-fit', { timeout: 30000 })
        await until('the wire did not survive a reload (not stored in the space)', async () => (await wireCount(page)) === 1)
        ok('the wire survived a reload')

        // 3. Machine C joins mid-test. The pictures below are taken by a person
        // who last looked before it joined, so its things are "new" there too.
        const lookedBeforeJoin = Date.now()
        others.set(machineC.id, machineC)
        await say()
        // 20 s: the page before the reload stays listed up to 30 s, but only
        // live pages are elected (PEER_LIVE_MS, isInstallationWriter).
        await until('Machine C never joined', async () => (await card(page, machineC.id).count()) === 1, 20000)
        const eyebrow = await card(page, machineC.id).locator('.raw-graph-node-category').textContent()
        if (!/joined/.test(eyebrow)) fail(`Machine C says "${eyebrow}", not joined`)
        const fresh = await card(page, machineC.id).locator('.raw-install-thing.is-new').count()
        if (fresh !== machineC.devices.length) fail(`Machine C has ${fresh} new things, not ${machineC.devices.length}`)
        ok(`Machine C joined: "${eyebrow.trim()}", ${fresh} things marked new`)

        // 4. A made-up kind, by an add-on: "+ a new kind" → a Kind node, filled in,
        // put where a person would: under the machine that just joined (not
        // under Machine A, whose fold opens downward in step 6).
        const joinedBox = await card(page, machineC.id).boundingBox()
        await page.mouse.click(joinedBox.x + 20, joinedBox.y + joinedBox.height + 50, { button: 'right' })
        await page.getByRole('menuitem', { name: /\+ a new kind/ }).click()
        await until('no Kind node was added', async () => (await page.locator('.raw-graph-node-card').filter({ hasText: 'New kind' }).count()) === 1)
        const field = (label) => page.locator('label.raw-property-field').filter({ has: page.locator('span', { hasText: new RegExp(`^${label}$`) }) }).locator('input').first()
        await field('Name').fill('Glow wall')
        await field('Group').fill('shows')
        await field('Side').fill('in')
        await field('Fits').fill('picture')
        // No rule yet: Machine C's board is what Machine C lists it as, a USB device.
        await field('How to find it').fill('')
        const board = card(page, machineC.id).locator('.raw-install-thing[data-thing-id="usb:1209:0001"]')
        await until('Machine C\'s USB board is not drawn as a USB device before the rule', async () => (await board.count()) === 1, 20000)
        const glow = card(page, machineC.id).locator('.raw-install-thing[data-thing-kind="addon-glow-wall"]')
        if (await glow.count()) fail('the add-on matched a thing with no rule')
        // The rule, stored in the space with the Kind node: what Machine C lists is checked against it.
        await field('How to find it').fill('usb 1209:*')
        await until('the rule "usb 1209:*" did not turn Machine C\'s board into the made-up kind', async () => (await glow.count()) === 1, 20000)
        const found = (await page.locator('.raw-graph-node-card.is-machine-kind .raw-install-thing[data-thing-id="find"] .raw-install-thing-detail').textContent()).trim()
        if (!/1 found/.test(found)) fail(`the Kind card's rule row says "${found}"`)
        ok(`the add-on's rule is used: Machine C's "Demo LED board" (usb 1209:0001) is drawn as Glow wall; the Kind card says "${found}"`)
        const close = page.getByRole('button', { name: 'Close settings' })
        if (await close.count()) await close.first().click()
        await fit(page)
        await dragWire(page, camera, glow.locator('.raw-graph-port-dot--in'))
        await until('the made-up kind did not take a wire', async () => (await wireCount(page)) === 2)
        const kindCard = page.locator('.raw-graph-node-card.is-machine-kind')
        const kindTitle = (await kindCard.locator('.raw-graph-node-label').textContent()).trim()
        const kindRows = await kindCard.locator('.raw-install-thing-label').allTextContents()
        if (kindTitle !== 'Glow wall' || kindRows.join(',') !== 'Name,Group,Side,Fits,How to find it') fail(`the Kind card reads "${kindTitle}" / ${kindRows.join(',')}`)
        ok(`a made-up kind ("Glow wall", registered by a Kind node titled "${kindTitle}", rows ${kindRows.join(' · ')}) appeared on Machine C and took a wire`)

        // 4b. The wire is on the THING, not on the kind it is drawn as (X1 of the
        // second review of #1430): its row names the kind, and renaming the Kind
        // keeps the board's port id and its wire.
        const boardDetail = (await glow.locator('.raw-install-thing-detail').textContent()).trim()
        if (boardDetail !== 'Glow wall') fail(`the matched row's detail says "${boardDetail}", not "Glow wall"`)
        const boardLabel = await glow.locator('.raw-install-thing-label').evaluate((el) => el.firstChild?.textContent?.trim() || '')
        ok(`the matched row reads "${boardLabel} · ${boardDetail}"`)
        await kindCard.locator('.raw-graph-node-label').click()
        if (!(await field('Name').count())) await kindCard.locator('.raw-graph-node-label').dblclick()
        await until('the Kind\'s settings did not open', async () => (await field('Name').count()) > 0)
        await field('Name').fill('Light wall')
        // The Kind's settings may open as its own page ("← Back"): back to the
        // canvas, which draws only the cards in view, then fit.
        const back = page.getByRole('button', { name: /Back/ })
        if (await back.count()) await back.first().click()
        if (await close.count()) await close.first().click()
        await fit(page)
        const renamed = card(page, machineC.id).locator('.raw-install-thing[data-thing-id="usb:1209:0001"][data-thing-kind="addon-light-wall"]')
        await until('renaming the Kind did not redraw the board as "Light wall"', async () => (await renamed.count()) === 1, 20000)
        await page.waitForTimeout(1500)
        const afterRename = await get(`/api/projects/${projectId}/document`)
        const edgesNow = afterRename.document?.edges || afterRename.snapshot?.edges || afterRename.edges || []
        const onBoard = edgesNow.filter((edge) => edge.toNodeId === `machine-${machineC.id}` && edge.toPort === 'usb:1209:0001')
        if (onBoard.length !== 1) fail(`after the rename ${onBoard.length} stored wires end on the board (usb:1209:0001), not 1`)
        const titles = await page.locator('path[data-wire-state]').evaluateAll((paths) => paths.map((p) => p.getAttribute('data-wire-says')))
        if ((await wireCount(page)) !== 2 || titles.some((t) => /no such thing|unplugged/.test(t))) fail(`after the rename the wires say: ${titles.join(' | ')}`)
        ok(`Kind renamed "Glow wall" → "Light wall": the board keeps port usb:1209:0001, its stored wire is still there (${await wireCount(page)} wires, none "no such thing")`)

        // 6. A long card folds: Machine A (10 demo things) shows its wired ones and "N more".
        const foldRow = selfCard.locator('[data-fold-row]')
        if (!(await foldRow.count())) fail('Machine A\'s long list did not fold')
        const foldText = (await foldRow.textContent()).trim()
        const foldedRows = await selfCard.locator('.raw-install-thing').count()
        // A card stacked 60 under the folded Machine A: opening the fold pushes it
        // down (drawn only), folding again puts it back (round 3c of #1430).
        const before = await get(`/api/projects/${projectId}/document`)
        const nodesBefore = before.document?.nodes || before.snapshot?.nodes || before.nodes || []
        const idA = await selfCard.getAttribute('data-card-id')
        const nodeA = nodesBefore.find((node) => node.id === idA) || fail('Machine A is not in the stored project')
        const boxA = await selfCard.boundingBox()
        const zoomA = boxA.width / (nodeA.values?.cardSize?.w || 300)
        const drawnA = (await drawnCards(page)).find((drawn) => drawn.id === idA) || fail('Machine A is not drawn')
        await post(`/api/projects/${projectId}/ops`, { baseVersion: Number(before.version ?? 0), ops: [{ type: 'createNode', payload: { node: { id: 'fold-check', typeId: 'top.level', label: 'Fold check', graphX: drawnA.x, graphY: Math.round(drawnA.y + drawnA.h + 60), values: {} } } }] })
        const under = page.locator('[data-card-id="fold-check"]')
        await until('the card under Machine A never appeared', async () => (await under.count()) === 1, 20000)
        const underTop = (await under.boundingBox()).y
        await foldRow.click()
        await until('"N more" did not open the card', async () => (await selfCard.locator('.raw-install-thing').count()) > foldedRows)
        const openRows = await selfCard.locator('.raw-install-thing').count()
        const openA = await selfCard.boundingBox()
        const pushed = await under.boundingBox()
        if (pushed.y < openA.y + openA.height) fail(`the open fold covers the card under it (card top ${Math.round(pushed.y)} < fold bottom ${Math.round(openA.y + openA.height)})`)
        await selfCard.locator('[data-fold-row]').click()
        await until('"show fewer" did not fold the card', async () => (await selfCard.locator('.raw-install-thing').count()) === foldedRows)
        await until('the card under Machine A did not go back', async () => Math.abs((await under.boundingBox()).y - underTop) < 1)
        ok(`Machine A folds: ${foldedRows} rows with "${foldText}", ${openRows} open, folded again; the card under it moved ${Math.round(pushed.y - underTop)} px down while open (fold bottom ${Math.round(openA.y + openA.height)}, card top ${Math.round(pushed.y)}) and back`)
        const afterFold = await get(`/api/projects/${projectId}/document`)
        await post(`/api/projects/${projectId}/ops`, { baseVersion: Number(afterFold.version ?? 0), ops: [{ type: 'deleteNode', payload: { nodeId: 'fold-check' } }] })
        await until('the card under Machine A was not taken away', async () => (await under.count()) === 0, 20000)

        // 7. A machine's camera into a di visual node: a Level operator ("Camera effects"),
        // set in the column under Machine B (its geometry from the stored project).
        const stored = await get(`/api/projects/${projectId}/document`)
        // Each new card goes under the lowest card of its own column AS DRAWN on
        // this screen (round 7b of #1430: di's cards flow per screen, so the
        // stored places are not where the machines stand). The visual goes left
        // of the Kind card under Machine C, its picture under Machine B.
        const drawnNow = await drawnCards(page)
        const nodeB = drawnNow.find((drawn) => drawn.id === `machine-${machineB.id}`) || fail('Machine B is not drawn')
        const nodeC = drawnNow.find((drawn) => drawn.id === `machine-${machineC.id}`) || nodeB
        const bottomOf = (column) => Math.max(...drawnNow.filter((drawn) => drawn.x < column.x + column.w && drawn.x + drawn.w > column.x).map((drawn) => drawn.y + drawn.h))
        const version = Number(stored.version ?? 0)
        const kindId = await page.locator('.raw-graph-node-card.is-machine-kind').first().getAttribute('data-card-id')
        const kindUnderC = drawnNow.find((drawn) => drawn.id === kindId && Math.abs(drawn.x - nodeC.x) < 300)
        // The visual as the approved sketch draws it (S4 of #1430): eyebrow "visual", ports
        // "picture in", "reacts to sound", "out", and a live picture. A machine's camera has
        // no runner yet, so the moving picture here is di's own Clouds generator ("Demo
        // picture") wired into "picture in"; Machine A's mic goes into "reacts to sound".
        await post(`/api/projects/${projectId}/ops`, { baseVersion: version, ops: [
            // Left of the Kind card a person put under Machine C (round 6 of #1430: the
            // machines keep the places they were drawn at, so C's column holds it).
            { type: 'createNode', payload: { node: { id: 'demo-effects', typeId: 'top.level', label: 'Camera effects', graphX: kindUnderC ? Math.min(nodeC.x, kindUnderC.x - 260) : nodeC.x, graphY: Math.round(bottomOf(nodeC) + 60), values: {} } } },
            // Left of the visual, under Machine B (a second picture card under the visual
            // pulled the fit to 81 % / 74 % and the text under 12 px, round 4b).
            { type: 'createNode', payload: { node: { id: 'demo-picture', typeId: 'top.noise', label: 'Demo picture', graphX: nodeB.x, graphY: Math.round(bottomOf(nodeB) + 82), values: {} } } }
        ] })
        const effects = page.locator('[data-card-id="demo-effects"]')
        await until('the di visual node never appeared', async () => (await effects.count()) === 1, 20000)
        await fit(page)
        const effectsIn = effects.locator('.raw-graph-port-dot--in[data-port-id="a"]')
        const effectsSound = effects.locator('.raw-graph-port-dot--in[data-port-id="sound"]')
        if (!(await effectsSound.count())) fail('the visual has no "reacts to sound" port')
        const mic = selfCard.locator('.raw-install-thing[data-thing-kind="mic"] .raw-graph-port-dot--out').first()
        await dragWire(page, mic, effectsSound)
        await until('the machine\'s mic did not wire into the visual\'s "reacts to sound"', async () => (await wireCount(page)) === 3)
        // Where both ports stand before the drag, named in the log (round 7b of
        // #1430, part 2: run3 failed this wire once, with no picture of why).
        const pictureOut = page.locator('[data-card-id="demo-picture"] .raw-graph-port-dot--out').first()
        const at = async (el) => JSON.stringify(await el.boundingBox().then((b) => b && [b.x, b.y, b.width, b.height].map(Math.round)))
        console.log(`wire demo picture → "picture in": out at ${await at(pictureOut)}, in at ${await at(effectsIn)}; drawn ${JSON.stringify((await drawnCards(page)).map((c) => [c.id.slice(0, 14), c.x, c.y, c.w, c.h]))}`)
        if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, 'before-picture-wire.png') }) }
        await dragWire(page, pictureOut, effectsIn)
        // When the wire is dropped: the picture's time to light is measured from here.
        const wiredAt = Date.now()
        await until('the demo picture did not wire into the visual\'s "picture in"', async () => {
            const doc = await get(`/api/projects/${projectId}/document`)
            return (doc.document?.edges || doc.snapshot?.edges || doc.edges || []).filter((edge) => edge.toNodeId === 'demo-effects').length === 2
        })
        const visualEyebrow = (await effects.locator('.raw-graph-node-category').textContent() || '').trim()
        const visualPortsSeen = (await effects.locator('.raw-graph-port-label').allTextContents()).map((text) => text.trim())
        const frame = () => effects.locator('canvas.raw-top-picture').evaluate((canvas) => {
            const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
            let lit = 0; let sum = 0
            for (let i = 0; i < data.length; i += 4) { const v = data[i] + data[i + 1] + data[i + 2]; sum += v; if (v > 48) lit += 1 }
            return { lit: lit / (data.length / 4), sum }
        })
        // How long the visual's picture stays black after the wire (review #6 of
        // #1430, S1): read every 100 ms, up to 10 s.
        let litMs = -1
        while (Date.now() - wiredAt < 10000) {
            if ((await frame()).lit > 0.05) { litMs = Date.now() - wiredAt; break }
            await page.waitForTimeout(100)
        }
        console.log(`picture wire: lit after ${litMs < 0 ? 'more than 10000 ms (never)' : `${litMs} ms`}`)
        await page.waitForTimeout(1500)
        const one = await frame()
        await page.waitForTimeout(1000)
        const two = await frame()
        // Pictured AFTER the lit read, so the picture shows what the log says (S1).
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'after-picture-wire.png') })
        const visualLine = `eyebrow "${visualEyebrow}", ports ${visualPortsSeen.join(' · ')}, picture ${Math.round(one.lit * 100)} % lit, ${one.sum === two.sum ? 'still' : 'moving'}`
        console.log(`visual: ${visualLine}`)
        // "reacts to sound" is stored, not run: the port says so (never a control that silently does nothing).
        const soundState = ((await effects.locator('.raw-graph-port-row--in:has([data-port-id="sound"]) [data-port-state]').allTextContents())[0] || '').trim()
        console.log(`visual sound port state: "${soundState}"`)
        // As the sketch: eyebrow ABOVE the name, green ports, no port word cut.
        const look = await effects.evaluate((el) => {
            const eyebrow = el.querySelector('.raw-graph-node-category')?.getBoundingClientRect()
            const name = el.querySelector('.raw-graph-node-label')?.getBoundingClientRect()
            const dots = [...el.querySelectorAll('.raw-graph-port-dot')].map((dot) => getComputedStyle(dot).backgroundColor)
            const cut = [...el.querySelectorAll('.raw-graph-port-label')].filter((label) => label.scrollWidth > label.clientWidth + 1).map((label) => label.textContent.trim())
            // A port's state word ("not yet") stays inside the card (round 4c: it ran past the edge).
            const right = el.getBoundingClientRect().right
            for (const state of el.querySelectorAll('.raw-graph-port-state')) if (state.getBoundingClientRect().right > right - 1) cut.push(`${state.textContent.trim()} (past the card's edge)`)
            return { above: Boolean(eyebrow && name && eyebrow.bottom <= name.top + 1), dots: [...new Set(dots)], cut }
        })
        console.log(`visual look: eyebrow ${look.above ? 'above' : 'NOT above'} the name, dots ${look.dots.join(' | ')}, cut port words ${look.cut.length} (${look.cut.join(', ')})`)
        if (!look.above) fail('the visual\'s eyebrow is not above its name')
        if (look.dots.some((c) => c !== 'rgb(80, 250, 123)')) fail(`the visual's ports are not the live green (${look.dots.join(', ')})`)
        // The "not yet" fix pictured close up (round 5 of #1430, owed from 4c).
        if (SHOTS) await effects.screenshot({ path: path.join(SHOTS, 'visual-not-yet.png') })
        if (look.cut.length) fail(`the visual's port words are cut: ${look.cut.join(', ')}`)
        if (soundState !== 'not yet') fail(`the visual's "reacts to sound" does not say it is not running (reads "${soundState}")`)
        if (visualEyebrow !== 'visual') fail(`the visual's eyebrow reads "${visualEyebrow}", not "visual"`)
        for (const word of ['picture in', 'reacts to sound', 'out']) if (!visualPortsSeen.includes(word)) fail(`the visual has no "${word}" port (it has ${visualPortsSeen.join(' · ')})`)
        if (!(one.lit > 0.05) || one.sum === two.sum) fail(`the visual's picture is a blank or still box (${visualLine})`)
        ok(`a di visual node as the sketch: ${visualLine}; Machine A's mic into "reacts to sound"`)

        // Pictures, before the cut (two wires to see), with the menu open.
        if (SHOTS) {
            fs.mkdirSync(SHOTS, { recursive: true })
            const shotFailures = []
            const storedNow = await get(`/api/projects/${projectId}/document`)
            const nodeC = (storedNow.document?.nodes || storedNow.snapshot?.nodes || storedNow.nodes || []).find((node) => node.id === `machine-${machineC.id}`)
            const joinedAt = Number(nodeC?.values?.joinedAt) || fail('Machine C has no joined time')
            // Each picture is read at one fixed clock, a minute after Machine C joined.
            const shotClock = joinedAt + 60000
            if (Date.now() < shotClock) await new Promise((r) => setTimeout(r, shotClock - Date.now()))
            for (const size of SIZES) {
                const shotContext = await browser.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: size.scale })
                await demoSelf(shotContext)
                await watchBar(shotContext)
                await shotContext.addInitScript(([key, at]) => { try { window.localStorage.setItem(key, String(at)) } catch { /* none */ } }, [`di.installation.looked.${projectId}`, lookedBeforeJoin])
                await shotContext.clock.setFixedTime(new Date(shotClock))
                const shot = await shotContext.newPage()
                await shot.goto(url, { waitUntil: 'domcontentloaded' })
                await shot.waitForSelector('.raw-zoom-fit', { timeout: 30000 })
                // The mode chip shows 4 s on every load (ModeMark.jsx); the steps below
                // take longer, so it is held up for the picture and the measure (S2).
                await shot.addStyleTag({ content: '.mode-mark[data-collapsed="true"] .mode-mark-chip { opacity: 1 !important; }' })
                await until(`${size.name}: wires missing`, async () => (await wireCount(shot)) === 3)
                // The fonts in first: a top bar word measured in the fallback font read
                // as elided in 5 earlier runs (round 7b of #1430, part 2, run2).
                await shot.evaluate(() => document.fonts.ready.then(() => true))
                // Every size is pictured as it OPENS, a phone too (review #4 of
                // #1430, S2): no Fit pressed, nothing tapped.
                await shot.waitForTimeout(800)
                const openZoom = await shot.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.raw-graph-stage')).getPropertyValue('--raw-zoom')))
                // Nothing is allowed at the open: any cut (any edge), cover, card
                // under a bar or elision fails (review #4 of #1430, B1 and S3).
                // A phone's one column goes on below its foot strip: there, and only
                // there, a card cut by the BOTTOM edge is let through, and named.
                const all = await measureFit(shot)
                const bottomOk = (problem) => size.width < 720 && /^(card|thing|heading|detail|port dot) past the bottom edge: /.test(problem)
                const problems = all.filter((problem) => !bottomOk(problem))
                const bottomCut = all.filter(bottomOk)
                const openCards = await shot.evaluate(() => [...document.querySelectorAll('.raw-graph-node-card')].filter((el) => {
                    const r = el.getBoundingClientRect()
                    const strip = document.querySelector('.raw-graph-foot-strip')
                    const foot = strip && getComputedStyle(strip).display !== 'none' ? strip.getBoundingClientRect().top : window.innerHeight
                    return r.width && r.top >= 0 && r.left >= 0 && r.right <= window.innerWidth && r.bottom <= foot
                }).map((el) => (el.querySelector('.raw-graph-node-label')?.textContent || '').trim()))
                const layoutFit = await shot.evaluate(() => document.querySelector('[data-layout-fit]')?.getAttribute('data-layout-fit') || 'unknown')
                // The machine that joined most recently (marked "joined … ago") is whole in
                // view at the open on every size, a phone too (review #5 of #1430, S3).
                const joinedNames = await shot.evaluate(() => [...document.querySelectorAll('.raw-graph-node-card')]
                    .filter((el) => /joined/.test(el.querySelector('.raw-graph-node-category')?.textContent || ''))
                    .map((el) => (el.querySelector('.raw-graph-node-label')?.textContent || '').trim()))
                const offAtOpen = await offScreenCards(shot)
                const file = path.join(SHOTS, `${size.name}.png`)
                await shot.screenshot({ path: file })
                const counts = await shot.evaluate(() => window.__fitCounts)
                console.log(`shot ${size.name} ${size.width}x${size.height}@${size.scale}: cut, overlapping or past the edge: ${problems.length}${problems.length ? ` — ${problems.join('; ')}` : ''} (measured: smallest text ${counts.textPx} px "${counts.textWhat}", count "${counts.countText}", add "${counts.addText}", ${counts.shortened.length} shortened wire labels${counts.shortened.length ? ` ${counts.shortened.join(', ')}` : ''}, ${counts.cards} cards, ${counts.wiresUnder} wires under a card, ${counts.labels} wire labels vs ${counts.wires} wires, ${counts.newMarks} "new" marks, intro ${counts.intro ? 'shown' : 'hidden'})`)
                await dotsLine(shot, `open ${size.name}`)
                console.log(`open ${size.name}: zoom ${Math.round(openZoom * 100)} %; whole in view: ${openCards.length} (${openCards.join(', ')}); cut by any edge: ${problems.filter((p) => / past the /.test(p)).length}; cut by the BOTTOM edge (phone only, a pan down away): ${bottomCut.length}${bottomCut.length ? ` — ${bottomCut.join('; ')}` : ''}; person-placed cards drawn ${layoutFit}; wholly off screen at open: ${offAtOpen.length}${offAtOpen.length ? ` (${offAtOpen.join(', ')}: a pan away)` : ''}`)
                // Read from the page it pictures, never another (review #5 of #1430, B2): a
                // person's card drawn away from its stored place fails, on any size.
                if (layoutFit !== 'as placed') shotFailures.push(`${size.name}: person-placed cards drawn ${layoutFit}`)
                const joinedWhole = joinedNames.filter((name) => openCards.includes(name))
                console.log(`joined ${size.name}: ${joinedNames.length ? `${joinedNames.join(', ')} ${joinedWhole.length === joinedNames.length ? 'whole in view at the open, below the top bars' : 'NOT whole in view at the open'}` : 'no machine marked joined'}${offAtOpen.length ? `; a pan away: ${offAtOpen.join(', ')}` : ''}`)
                if (!joinedNames.length) shotFailures.push(`${size.name}: no machine marked "joined" at the open`)
                else if (!joinedWhole.length) shotFailures.push(`${size.name}: the machine that joined (${joinedNames.join(', ')}) is not whole in view at the open`)
                const hidden = await hiddenWireLabels(shot)
                console.log(`labels ${size.name}: ${hidden.length} wire labels hidden${hidden.length ? `: ${hidden.map((h) => `${h.says}, ${h.only ? `ONLY sign of its state: ${h.why}` : h.why}`).join('; ')}` : ''}`)
                for (const h of hidden.filter((item) => item.only)) shotFailures.push(`${size.name}: wire status "${h.says}" hidden and the wire on screen says it no other way`)
                console.log(`cards ${size.name}: ${counts.cardLine}`)
                await barFrameLine(shot, size.name, shotFailures)
                if (problems.length) shotFailures.push(`${size.name}: ${problems.length} fit problems`)
                // Under 12 px only for the first open's frame-all on a desk or laptop (round 7b
                // of #1430, part 3, N8642): every card whole; after it the screen keeps its own view.
                const openedFrom = await shot.evaluate(() => document.querySelector('.raw-graph-stage')?.getAttribute('data-open-view') || '')
                // ...and only down to 9 px (review #5 of #1430, S1c): under it the frame holds
                // the cards it can and names the rest a pan away. The px said on every size.
                const framePanAway = await shot.evaluate(() => document.querySelector('.raw-graph-stage')?.getAttribute('data-open-pan-away') || '')
                console.log(`text ${size.name}: smallest ${counts.textPx} px at zoom ${Math.round(openZoom * 100)} % (floor 12 px; frame-all floor 9 px)${framePanAway ? `; frame-all framed what fits at 9 px, a pan away: ${framePanAway}` : ''}`)
                if (openedFrom === 'frame-all' && !(counts.textPx >= 9)) shotFailures.push(`${size.name}: frame-all text ${counts.textPx} px < 9 px floor`)
                if (!(counts.textPx >= 12) && openedFrom === 'frame-all' && size.width >= 720 && counts.textPx >= 9) console.log(`open ${size.name}: smallest text ${counts.textPx} px under the 12 px floor at zoom ${Math.round(openZoom * 100)} %: allowed only for this first open's frame-all, floor 9 px`)
                else if (!(counts.textPx >= 12)) shotFailures.push(`${size.name}: smallest text ${counts.textPx} px < 12 ("${counts.textWhat}")`)
                console.log(`open ${size.name}: opened from ${openedFrom || 'unknown'}`)
                await rightClickCanvas(shot)
                await shot.waitForTimeout(300)
                if (!(await shot.locator('[role="menu"]').count())) fail(`${size.name}: the right-click menu did not open`)
                const notes = await shot.locator('[role="menu"] .raw-ctx-note').allTextContents()
                const menuProblems = (await measureFit(shot)).filter((problem) => !bottomOk(problem))
                console.log(`menu ${size.name}: ${notes.length} hints (${notes.slice(0, 3).join(' | ')} …)`)
                await shot.screenshot({ path: path.join(SHOTS, `${size.name}-menu.png`) })
                if (menuProblems.length) shotFailures.push(`${size.name}-menu: ${menuProblems.length} fit problems`)
                console.log(`shot ${size.name}-menu: cut, overlapping or past the edge: ${menuProblems.length}${menuProblems.length ? ` — ${menuProblems.join('; ')}` : ''}`)
                if (size.width < 720) {
                    // And a tap: the joined machine's sheet (its ports and wires) in the
                    // lower half, the canvas above framing that machine (kept from round 6).
                    await shot.keyboard.press('Escape')
                    await shot.waitForTimeout(200)
                    await fit(shot)
                    // A phone frames one machine (the one that joined) rather than all
                    // of them at a size nobody can read.
                    // A tap on a machine opens its sheet (its ports and wires) in the
                    // lower half; the canvas above frames that machine.
                    await shot.locator(`[data-card-id="machine-${machineC.id}"] .raw-graph-node-header`).first().dispatchEvent('click')
                    await shot.waitForSelector('.raw-property-sheet', { timeout: 5000 })
                    await shot.waitForTimeout(400)
                    // The canvas takes the key (the tap left focus on the card header).
                    await shot.locator('.raw-graph-surface, section[class*="raw-graph"]').first().focus()
                    await shot.keyboard.press('f')
                    await shot.waitForTimeout(600)
                    const tapProblems = await measureFit(shot)
                    await shot.screenshot({ path: path.join(SHOTS, `${size.name}-machine.png`) })
                    const tapCounts = await shot.evaluate(() => window.__fitCounts)
                    console.log(`shot ${size.name}-machine (tap Machine C, F): cut, overlapping or past the edge: ${tapProblems.length}${tapProblems.length ? ` — ${tapProblems.join('; ')}` : ''} (smallest text ${tapCounts.textPx} px)`)
                    console.log(`cut by the sheet ${size.name}: ${(await shot.evaluate(() => window.__cutBySheet || [])).length} (${(await shot.evaluate(() => [...new Set(window.__cutBySheet || [])])).join(', ')})`)
                    if (tapProblems.length) shotFailures.push(`${size.name}-machine: ${tapProblems.length} fit problems`)
                    if (!(tapCounts.textPx >= 12)) shotFailures.push(`${size.name}-machine: smallest text ${tapCounts.textPx} px < 12`)
                }
                await shotContext.close()
            }
            if (shotFailures.length) fail(`pictures: ${shotFailures.join('; ')}`)
            ok('pictures: nothing cut or covered, smallest text at least 12 px on each')
        }

        // 5. Cut the first wire; it stays cut after a reload.
        await page.reload({ waitUntil: 'domcontentloaded' })
        await page.waitForSelector('.raw-zoom-fit', { timeout: 30000 })
        await until('three wires expected before the cut', async () => (await wireCount(page)) === 3)
        await fit(page)
        // A point on a wire that no card covers.
        const mid = await page.evaluate(() => {
            for (const el of document.querySelectorAll('[data-wire-line]')) {
            const wireId = el.getAttribute('data-wire-line')
            const m = el.getScreenCTM()
            for (const t of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.15, 0.85]) {
                const p = el.getPointAtLength(el.getTotalLength() * t)
                const x = p.x * m.a + p.y * m.c + m.e
                const y = p.x * m.b + p.y * m.d + m.f
                if (document.elementFromPoint(x, y)?.getAttribute?.('data-wire-id') === wireId) return { x, y }
            }
            }
            return null
        })
        if (!mid) fail('no part of the wire is free to click')
        await page.mouse.click(mid.x, mid.y, { button: 'right' })
        await page.getByRole('menuitem', { name: /Remove wire/ }).click()
        await until('the wire was not cut', async () => (await wireCount(page)) === 2)
        await page.waitForTimeout(1500)
        await page.reload({ waitUntil: 'domcontentloaded' })
        await page.waitForSelector('.raw-zoom-fit', { timeout: 30000 })
        await until('the cut wire came back after a reload', async () => (await wireCount(page)) === 2)
        ok('a wire was cut and stayed cut after a reload')

        // 6. A reopen at this screen's kept view (review #5 of #1430, S2; N8642 "desk
        // is desk look is look"): open, zoom a step and pan as a person does, close;
        // Machine D joins while nobody looks; reopen. The view comes back as kept,
        // nudged only as needed: no card cut by any edge or under a bar (a phone's
        // bottom edge too), Machine D whole in view, the zoom within 5 % of the kept
        // one unless the canvas says the nudge changed it. Pictured: reopen-<size>.
        if (SHOTS) {
            const reopenFailures = []
            const keptOnes = []
            // Every size, the laptop too (review #6 of #1430, S2e).
            for (const size of SIZES) {
                const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: size.scale })
                await demoSelf(ctx)
                await watchBar(ctx)
                const first = await ctx.newPage()
                await first.goto(url, { waitUntil: 'domcontentloaded' })
                await first.waitForSelector('.raw-zoom-fit', { timeout: 30000 })
                await until(`${size.name}: wires missing before the kept view`, async () => (await wireCount(first)) === 2)
                await first.evaluate(() => document.fonts.ready.then(() => true))
                await first.waitForTimeout(800)
                await first.getByRole('button', { name: 'Zoom in' }).first().click()
                const spot = await bareSpot(first)
                await first.mouse.move(spot?.x ?? size.width / 2, spot?.y ?? size.height / 2)
                await first.mouse.wheel(Math.round(size.width * 0.23), Math.round(size.height * 0.17))
                await first.waitForTimeout(800)
                // The view is kept 250 ms after it last moved; a phone's bar grows
                // late and moves it again (run2 of round 7d read it too early). Read
                // until it is there, up to 5 s, and say when.
                const keptFrom = Date.now()
                let kept = null
                while (!kept && Date.now() - keptFrom < 5000) {
                    kept = await first.evaluate(() => {
                        const key = Object.keys(localStorage).find((k) => k.startsWith('dii.raw.view.'))
                        return key ? JSON.parse(localStorage.getItem(key)) : null
                    })
                    if (!kept) await first.waitForTimeout(100)
                }
                console.log(`kept ${size.name}: read ${Date.now() - keptFrom} ms after the 800 ms wait`)
                const cutAtClose = await measureFit(first)
                const keptText = (await first.evaluate(() => window.__fitCounts))?.textPx
                // What the person was looking at (review #7 of #1430, S2): compared with the reopen.
                const wholeAtKept = await wholeCards(first)
                console.log(`whole kept ${size.name}: ${wholeAtKept.length} (${wholeAtKept.join(', ')}); smallest text ${keptText} px`)
                console.log(`kept ${size.name}: zoom ${kept ? Math.round(kept.zoom * 100) : '-'} %, pan ${kept ? `${kept.panX},${kept.panY}` : '-'}; at the close ${cutAtClose.length} fit problems${cutAtClose.length ? ` (${cutAtClose.slice(0, 3).join('; ')})` : ''}`)
                if (!kept) reopenFailures.push(`${size.name}: no view kept after a zoom and a pan`)
                await first.close()
                keptOnes.push({ size, ctx, kept, keptText, wholeAtKept, cutAtCloseText: cutAtClose.join(' | ') })
            }
            others.set(machineD.id, machineD)
            await say()
            for (const { size, ctx, kept, keptText, wholeAtKept, cutAtCloseText } of keptOnes) {
                const again = await ctx.newPage()
                await again.goto(url, { waitUntil: 'domcontentloaded' })
                await again.waitForSelector('.raw-zoom-fit', { timeout: 30000 })
                await until(`${size.name}: Machine D never showed at the reopen`, async () => (await card(again, machineD.id).count()) === 1, 20000)
                await until(`${size.name}: wires missing at the reopen`, async () => (await wireCount(again)) === 2)
                await again.evaluate(() => document.fonts.ready.then(() => true))
                await again.waitForTimeout(1200)
                const zoomNow = await again.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.raw-graph-stage')).getPropertyValue('--raw-zoom')))
                const opened = await again.evaluate(() => document.querySelector('.raw-graph-stage')?.getAttribute('data-open-view') || '')
                const nudge = await again.evaluate(() => document.querySelector('.raw-graph-stage')?.getAttribute('data-open-nudge') || '')
                const problems = await measureFit(again)
                const whole = await wholeCards(again)
                const reText = (await again.evaluate(() => window.__fitCounts))?.textPx
                const away = await offScreenCards(again)
                await again.screenshot({ path: path.join(SHOTS, `reopen-${size.name}.png`) })
                const drift = kept ? Math.abs(zoomNow - kept.zoom) / kept.zoom : 1
                console.log(`reopen ${size.name}: opened from ${opened || 'unknown'}; zoom ${Math.round(zoomNow * 100)} % (kept ${kept ? Math.round(kept.zoom * 100) : '-'} %, ${(drift * 100).toFixed(1)} % apart); nudge: ${nudge || 'none'}; cut, covered or past any edge: ${problems.length}${problems.length ? ` — ${problems.join('; ')}` : ''}; whole in view: ${whole.length} (${whole.join(', ')}); a pan away: ${away.length ? away.join(', ') : 0}`)
                const reopenDots = await dotsLine(again, `reopen ${size.name}`)
                if (!reopenDots.measured) reopenFailures.push(`${size.name}: no port dot measured at the reopen`)
                await barFrameLine(again, `reopen-${size.name}`, reopenFailures)
                if (opened !== 'kept view') reopenFailures.push(`${size.name}: reopened from "${opened}", not the kept view`)
                // A card the person left cut at the kept view may stay so, only when the
                // nudge names it ("left as kept") and it was cut at the close (round 7e).
                const leftAsKept = (/left as kept: ([^;]*?) \(no pan/.exec(nudge)?.[1] || '').split(/, (?=[^,]*\()/).map((part) => part.replace(/ \([^)]*\)$/, '').trim()).filter(Boolean)
                // Cut at the close, or whole at the close and whole now (the canvas keeps a foot band the eye does not see as an edge).
                const leftOk = leftAsKept.filter((name) => cutAtCloseText.includes(name) || (wholeAtKept.includes(name) && whole.includes(name)))
                if (leftOk.length < leftAsKept.length) reopenFailures.push(`${size.name}: "left as kept" names a card not cut at the close: ${leftAsKept.filter((n) => !leftOk.includes(n)).join(', ')}`)
                // Measured again without those cards (hidden after the picture): the rest must be 0.
                let rest = problems
                if (leftOk.length) {
                    await again.evaluate((names) => { for (const el of document.querySelectorAll('.raw-graph-node-card')) if (names.includes((el.querySelector('.raw-graph-node-label')?.textContent || '').trim())) el.style.display = 'none' }, leftOk)
                    rest = await measureFit(again)
                    console.log(`left as kept ${size.name}: ${leftOk.join(', ')} (cut at the close, or whole then and now); fit problems without them ${rest.length}${rest.length ? ` — ${rest.join('; ')}` : ''}`)
                }
                if (rest.length) reopenFailures.push(`${size.name}: ${rest.length} cut at the reopen`)
                // Text at the reopen (review #7 of #1430, B1): the nudge never takes it
                // under 12 px, or under the kept view's own if the person was lower.
                const textFloor = Math.min(12, Number(keptText) || 12)
                console.log(`text reopen ${size.name}: smallest ${reText} px at zoom ${Math.round(zoomNow * 100)} % (kept ${kept ? Math.round(kept.zoom * 100) : '-'} % at ${keptText} px; floor ${textFloor} px)`)
                if (!(reText >= textFloor - 0.05)) reopenFailures.push(`${size.name}: smallest text ${reText} px at the reopen < ${textFloor} px`)
                // A card whole at the kept view is whole after the reopen (review #7, S2).
                const lost = wholeAtKept.filter((name) => !whole.includes(name))
                console.log(`whole reopen ${size.name}: at the kept view ${wholeAtKept.length}, after the reopen ${whole.length}; lost ${lost.length}${lost.length ? ` — ${lost.join(', ')}` : ''}`)
                if (lost.length) reopenFailures.push(`${size.name}: whole at the kept view, not after the reopen: ${lost.join(', ')}`)
                // Machine D, joined since: whole in view, or (when it cannot come in above
                // the floor) a pan away with its "joined" mark and named by the nudge.
                const dMarked = await again.evaluate((id) => Boolean(document.querySelector(`.raw-graph-node-card.is-joined[data-card-id="machine-${id}"]`)), machineD.id)
                const dNamed = /a pan away: [^;]*Machine D/.test(nudge)
                console.log(`joined reopen ${size.name}: Machine D ${whole.includes('Machine D') ? 'whole in view' : away.includes('Machine D') ? 'a pan away' : 'cut'}; joined mark ${dMarked ? 'on' : 'missing'}; named by the nudge ${dNamed ? 'yes' : 'no'}`)
                if (!whole.includes('Machine D') && !(away.includes('Machine D') && dMarked && dNamed)) reopenFailures.push(`${size.name}: Machine D, joined since the view was kept, is neither whole in view nor a named, marked pan away`)
                if (drift > 0.05 && !/zoom /.test(nudge)) reopenFailures.push(`${size.name}: zoom ${(drift * 100).toFixed(1)} % from the kept one with no nudge said`)
                await ctx.close()
            }
            others.delete(machineD.id)
            if (reopenFailures.length) fail(`reopen: ${reopenFailures.join('; ')}`)
            ok('reopen at the kept view: nothing cut, text at least 12 px (or the kept view\'s), nothing whole at the kept view lost, the machine that joined since in view or a named pan away')
        }

        // 7. A wire "starting", pictured (review #7 of #1430, S3): a machine reports
        // one of its wires as starting (values.wires[edgeId], as a runner does); the
        // line must carry the notice tone, with its moving dash, and keep the tone
        // with motion reduced (the phone here). Pictured: starting-wire-<size>.
        if (SHOTS) {
            const startFailures = []
            const docNow = await get(`/api/projects/${projectId}/document`)
            const edgesNow = docNow.document?.edges || docNow.snapshot?.edges || docNow.edges || []
            const edge = edgesNow.find((e) => String(e.fromNodeId).startsWith('machine-') && String(e.toNodeId).startsWith('machine-'))
                || edgesNow.find((e) => String(e.fromNodeId).startsWith('machine-') || String(e.toNodeId).startsWith('machine-'))
            if (!edge) fail('starting: no wire on a machine to report as starting')
            const reporter = String(edge.fromNodeId).startsWith('machine-') ? edge.fromNodeId : edge.toNodeId
            const report = async (wires) => {
                const at = await get(`/api/projects/${projectId}/document`)
                await post(`/api/projects/${projectId}/ops`, { baseVersion: Number(at.version ?? 0), ops: [{ type: 'updateNode', payload: { nodeId: reporter, patch: { values: { wires } } } }] })
            }
            await report({ [edge.id]: { state: 'starting', reason: 'demo: the far half is starting' } })
            for (const size of SIZES.filter((s) => s.name !== 'studio-laptop')) {
                const reduced = size.name === 'phone'
                const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: size.scale, reducedMotion: reduced ? 'reduce' : 'no-preference' })
                await demoSelf(ctx)
                const pg = await ctx.newPage()
                await pg.goto(url, { waitUntil: 'domcontentloaded' })
                await pg.waitForSelector('.raw-zoom-fit', { timeout: 30000 })
                await until(`${size.name}: the wire never showed as starting`, async () => (await pg.locator(`[data-wire-state="starting"]`).count()) > 0, 20000)
                await pg.evaluate(() => document.fonts.ready.then(() => true))
                await pg.waitForTimeout(1200)
                const line = await pg.evaluate(() => {
                    const probe = document.createElement('span')
                    probe.style.color = 'var(--di-warning)'
                    document.body.appendChild(probe)
                    const notice = getComputedStyle(probe).color
                    probe.remove()
                    const el = [...document.querySelectorAll('[data-wire-state="starting"]')].find((n) => n.tagName.toLowerCase() === 'path' || n.tagName.toLowerCase() === 'line') || document.querySelector('[data-wire-state="starting"]')
                    const cs = getComputedStyle(el)
                    const r = el.getBoundingClientRect()
                    // The words as drawn: the <title> tooltip child is not read (it doubled the words in round 7e).
                    const label = [...document.querySelectorAll('[data-wire-label-for]')].map((n) => [...n.childNodes].filter((c) => c.nodeName !== 'title').map((c) => c.textContent.trim()).filter(Boolean).join(' ')).find((t) => /starting/i.test(t)) || ''
                    return { notice, stroke: cs.stroke, dash: cs.strokeDasharray, anim: cs.animationName, play: cs.animationPlayState,
                        onScreen: r.right > 0 && r.left < window.innerWidth && r.bottom > 0 && r.top < window.innerHeight, rect: [r.left, r.top, r.width, r.height].map(Math.round), label }
                })
                const moving = line.anim && line.anim !== 'none' && line.play !== 'paused'
                await pg.screenshot({ path: path.join(SHOTS, `starting-wire-${size.name}.png`) })
                // A phone's one column goes on below its foot strip: as at the open
                // and the six (review #4 of #1430, S3), only there a card cut by the
                // BOTTOM edge is a pan down away, let through and named; any other
                // problem fails (round 7f: the starting step lacked this rule).
                const fitAll = await measureFit(pg)
                const panDown = (problem) => size.width < 720 && /^(card|thing|heading|detail|port dot) past the bottom edge: /.test(problem)
                const fitNow = fitAll.filter((problem) => !panDown(problem))
                const fitDown = fitAll.filter(panDown)
                if (fitDown.length) console.log(`starting ${size.name}: cut by the BOTTOM edge (phone only, a pan down away): ${fitDown.length} — ${fitDown.join('; ')}`)
                console.log(`starting ${size.name}${reduced ? ' (motion reduced)' : ''}: wire ${edge.id} line stroke ${line.stroke} vs notice ${line.notice}, dash ${line.dash || 'none'}, ${moving ? 'moving' : 'still'}; on screen ${line.onScreen ? 'yes' : 'no'} at ${line.rect.join(',')}; words "${line.label || '(held back)'}"; fit problems ${fitNow.length}`)
                if (line.stroke !== line.notice) startFailures.push(`${size.name}: a starting wire is not in the notice tone (${line.stroke})`)
                if (!line.dash || line.dash === 'none') startFailures.push(`${size.name}: a starting wire is not dashed`)
                if (reduced && moving) startFailures.push(`${size.name}: the starting dash moves with motion reduced`)
                if (!reduced && !moving) startFailures.push(`${size.name}: the starting dash does not move`)
                if (!line.onScreen) startFailures.push(`${size.name}: the starting wire is not on screen in its picture`)
                fitNow.forEach((problem) => console.log(`  fit problem, starting ${size.name}: ${problem}`))
                if (fitNow.length) startFailures.push(`${size.name}: ${fitNow.length} fit problems with a starting wire`)
                await ctx.close()
            }
            await report({})
            if (startFailures.length) fail(`starting: ${startFailures.join('; ')}`)
            ok('a starting wire: notice tone, a moving dash on the desk, still with motion reduced on the phone, pictured')
        }

        // 8b. The bar while a machine is not answering (round 7g of #1430). Machine D
        // stopped talking on purpose after the reopen (others.delete above): no
        // more syncs from it, so past FOLLOWER_STALE_MS the light reads "MACHINE D
        // NOT ANSWERING · N S", the state that cut the place names in 7b2, 7f run3,
        // run5 and run6. Held, then measured ONCE per size (no re-read that could
        // hide a real elision): every place name and the light whole, the light's
        // title keeping the full words. Pictured: bar-not-answering-<size>.
        {
            const barFailures = []
            await until('Machine D never read as not answering on the server', async () => {
                const st = await get(`/api/spaces/${SPACE}/sync`)
                const d = (st.followers || []).find((one) => one.machineId === machineD.id)
                return d && Date.now() - d.seenAt > 21000
            }, 40000)
            for (const size of SIZES) {
                const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: size.scale })
                await demoSelf(ctx)
                const pg = await ctx.newPage()
                await pg.goto(url, { waitUntil: 'domcontentloaded' })
                await pg.waitForSelector('.raw-zoom-fit', { timeout: 30000 })
                await until(`${size.name}: the light never said not answering`, async () => (await pg.locator('.slight[data-sync-state="silent"]').count()) === 1, 30000)
                await pg.evaluate(() => document.fonts.ready.then(() => true))
                await pg.waitForTimeout(800)
                // Light, card and count read in ONE evaluate: the same moment (round 7h, S1).
                const bar = await pg.evaluate((dId) => {
                    const chip = document.querySelector('.slight')
                    const eyebrowOf = (el) => (el.querySelector('.raw-graph-node-category')?.textContent || '').trim()
                    const machineCards = [...document.querySelectorAll('.raw-graph-node-card[data-card-id]')].map(eyebrowOf).filter((e) => /^machine\b/.test(e))
                    const agree = {
                        card: eyebrowOf(document.querySelector(`[data-card-id="machine-${dId}"]`) || document.createElement('i')),
                        count: (document.querySelector('.raw-installation-count')?.textContent || '').trim(),
                        quietCards: machineCards.filter((e) => /not answering/.test(e)).length,
                        linkedCards: machineCards.filter((e) => !/not answering|not linked now/.test(e)).length
                    }
                    const words = [...document.querySelectorAll('.sbar-home, .sbar-where, .slight-text')].filter((el) => el.getBoundingClientRect().width > 0)
                        .map((el) => ({ text: el.textContent.trim(), sw: el.scrollWidth, cw: el.clientWidth, light: el.classList.contains('slight-text') }))
                    return { words, agree, title: chip?.getAttribute('title') || '', compact: Boolean(chip?.classList.contains('slight--compact')), mark: Boolean(chip?.classList.contains('slight--mark')), barW: Math.round(document.querySelector('.sbar')?.getBoundingClientRect().width || 0) }
                }, machineD.id)
                {
                    const { card: dCard, count, quietCards, linkedCards } = bar.agree
                    const lightQuiet = /^1 MACHINE|^MACHINE D NOT ANSWERING/.test(bar.title) ? 1 : Number((bar.title.match(/^(\d+) MACHINES NOT ANSWERING/) || [])[1] || 0)
                    console.log(`agree ${size.name}: light "${bar.title}", card "${dCard}", count "${count}" (machine cards: ${linkedCards} answering, ${quietCards} not answering)`)
                    if (!/not answering/.test(dCard)) barFailures.push(`${size.name}: the light says "${bar.title}" but Machine D's card says "${dCard}"`)
                    if (!count.startsWith(`${linkedCards} machine${linkedCards === 1 ? '' : 's'}`)) barFailures.push(`${size.name}: the count says "${count}" but ${linkedCards} machine cards answer`)
                    if (lightQuiet !== quietCards) barFailures.push(`${size.name}: the light counts ${lightQuiet} not answering, the cards ${quietCards}`)
                }
                await pg.screenshot({ path: path.join(SHOTS || '.', `bar-not-answering-${size.name}.png`) })
                const cut = bar.words.filter((w) => w.sw > w.cw + 1)
                const shown = bar.words.filter((w) => w.light).map((w) => w.text).join(' ')
                const places = bar.words.filter((w) => !w.light).map((w) => w.text).join(' · ')
                console.log(`bar not answering ${size.name}: bar ${bar.barW} px; light "${shown}"${bar.mark ? ' (mark only)' : bar.compact ? ' (short form)' : ' (full words)'}, title "${bar.title}"; places "${places}"; elided ${cut.length}`)
                cut.forEach((w) => console.log(`  elided, bar not answering ${size.name}: "${w.text}" scrollWidth ${w.sw} / clientWidth ${w.cw}`))
                if (bar.mark && size.width >= 1280) barFailures.push(`${size.name}: the light dropped to its lamp alone on a ${bar.barW} px bar`)
                if (cut.length) barFailures.push(`${size.name}: ${cut.length} bar words elided (${cut.map((w) => w.text).join(', ')})`)
                if ((!bar.mark && !/NOT ANSWERING/.test(shown)) || !/^MACHINE D NOT ANSWERING · /.test(bar.title)) barFailures.push(`${size.name}: the light says "${shown}", title "${bar.title}"`)
                await ctx.close()
            }
            if (barFailures.length) fail(`bar not answering: ${barFailures.join('; ')}`)
            ok('the bar while a machine is not answering: place names and light whole on every size, the full words in the light\'s title')
        }

        // 9. Six machines open readable (review #3 of #1430, S3): the opening
        // view of an installation never goes under the zoom where its body text
        // is 12 CSS px; what does not fit is panned or scrolled to.
        const SIX = `${SPACE}-six`
        await post('/api/spaces', { slug: SIX, label: 'Check six' })
        made.push(SIX)
        const sixProject = await post(`/api/spaces/${SIX}/projects`, { title: 'Six machines' })
        const sixUrl = `${BASE}/${SIX}/raw/projects/${sixProject.project?.id || fail('no six-machine project made')}`
        const five = [1, 2, 3, 4, 5].map((n) => ({ id: `test-six-${n}-${RUN}`, name: `Machine ${n + 1}`, devices: machineB.devices.slice(0, 4).concat(machineC.devices.slice(0, 2)) }))
        await sayIn(SIX, five)
        const sixTalk = setInterval(() => { sayIn(SIX, five).catch(() => {}) }, 5000)
        try {
            const sixFailures = []
            for (const size of SIZES) {
                const sixContext = await browser.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: size.scale })
                await demoSelf(sixContext)
                const six = await sixContext.newPage()
                await six.goto(sixUrl, { waitUntil: 'domcontentloaded' })
                await six.waitForSelector('.raw-zoom-fit', { timeout: 30000 })
                if (size === SIZES[0]) {
                    await rightClickCanvas(six)
                    await six.getByRole('menuitem', { name: /Every machine in this space/ }).click()
                    await until('six machines never stood on the canvas', async () => (await six.locator('.raw-graph-node-card.is-machine-node').count()) === 6, 20000)
                    await six.waitForTimeout(1500)
                    // The opening view: a reload, no Fit pressed.
                    await six.reload({ waitUntil: 'domcontentloaded' })
                    await six.waitForSelector('.raw-zoom-fit', { timeout: 30000 })
                }
                await until(`${size.name}: six machines not on the canvas`, async () => (await six.locator('.raw-graph-node-card.is-machine-node').count()) >= 1, 20000)
                await six.waitForTimeout(1200)
                const sixAll = await measureFit(six)
                // Only on this open a card cut by the canvas edge is allowed: the
                // rest of the six is a pan away. Anything else (overlap, cover,
                // see-through bar, badge) fails the run (round 5 of #1430).
                // Only a phone's six may end with a card cut by the BOTTOM edge (the
                // strip's top): the column goes on a pan down away. Any other edge,
                // any size wider than a phone: fails (review #4 of #1430, S3).
                const edgeCut = /^(card|thing|heading|detail|port dot) past the bottom edge: /
                const bottomOk = (problem) => size.width < 700 && edgeCut.test(problem)
                const sixProblems = sixAll.filter((problem) => !bottomOk(problem))
                const sixEdge = sixAll.filter(bottomOk)
                const zoomAlpha = await six.evaluate(() => window.__zoomBarAlpha)
                const sixOrder = await six.evaluate(() => [...document.querySelectorAll('.raw-graph-node-card.is-machine-node')].map((el) => {
                    const r = el.getBoundingClientRect()
                    return { name: el.querySelector('.raw-graph-node-label')?.textContent.trim(), joined: /joined/.test(el.querySelector('.raw-graph-node-category')?.textContent || ''), x: Math.round(r.left), y: Math.round(r.top), right: Math.round(r.right) }
                }))
                const sixCounts = await six.evaluate(() => window.__fitCounts)
                const zoomText = await six.evaluate(() => {
                    const stage = document.querySelector('.raw-graph-stage')
                    const z = parseFloat(getComputedStyle(stage).getPropertyValue('--raw-zoom'))
                    return Number.isFinite(z) ? `${Math.round(z * 100)} %` : '?'
                })
                if (SHOTS) await six.screenshot({ path: path.join(SHOTS, `six-machines-${size.name}.png`) })
                // Reading order, no hole: the cards sorted by row then column
                // are Machine A, 2 … 6; a phone is one column; a wider screen's
                // last column ends within 80 px of its right edge (no empty band).
                const rows = [...sixOrder].sort((a, b) => a.y - b.y || a.x - b.x)
                const named = rows.map((card) => card.name).join(', ')
                const wantNames = ['Machine A', 'Machine 2', 'Machine 3', 'Machine 4', 'Machine 5', 'Machine 6']
                // A phone puts the machine that joined most recently first (S3, round 7c of
                // #1430, part 2); the rest keep reading order.
                const lead = size.width < 700 && rows[0]?.joined ? rows[0].name : null
                const wantOrder = (lead ? [lead, ...wantNames.filter((name) => name !== lead)] : wantNames).join(', ')
                if (named !== wantOrder) sixFailures.push(`${size.name}: reading order ${named}`)
                const lefts = new Set(sixOrder.map((card) => card.x))
                const rightEnd = Math.max(...sixOrder.map((card) => card.right))
                if (size.width < 700 && lefts.size !== 1) sixFailures.push(`${size.name}: not one column (${lefts.size} lefts)`)
                if (size.width >= 700 && size.width - rightEnd > 80) sixFailures.push(`${size.name}: empty band of ${size.width - rightEnd} px on the right`)
                const bandText = size.width >= 700 ? `last column ends ${size.width - rightEnd} px from the right edge` : `one column at x ${[...lefts].join('/')}`
                console.log(`six ${size.name} ${size.width}x${size.height}: opens at ${zoomText}, smallest text ${sixCounts.textPx} px ("${sixCounts.textWhat}"), ${sixCounts.cards} cards in view, order ${named}; ${bandText}; zoom bar alpha ${zoomAlpha}; fit problems ${sixProblems.length}${sixProblems.length ? ` — ${sixProblems.join('; ')}` : ''}; cut by the BOTTOM edge (a phone only, the rest a pan down away): ${sixEdge.length}${sixEdge.length ? ` — ${sixEdge.join('; ')}` : ''}`)
                if (!(sixCounts.textPx >= 12)) sixFailures.push(`${size.name}: ${sixCounts.textPx} px at ${zoomText}`)
                if (sixProblems.length) sixFailures.push(`${size.name}: ${sixProblems.length} fit problems`)
                await sixContext.close()
            }
            if (sixFailures.length) fail(`six machines: ${sixFailures.join('; ')}`)
            ok('six machines open in reading order, filling the width (one column on a phone), every text at least 12 px, nothing covered or under a bar; only a phone column may end cut by the BOTTOM edge')
        } finally {
            clearInterval(sixTalk)
        }
        console.log('PASS installation panel')
    } finally {
        clearInterval(talk)
        await browser.close()
        for (const space of made) await removeSpace(space).catch((error) => { console.log(`FAIL space ${space} not deleted: ${error.message}`); process.exitCode = 1 })
    }
}

run().catch((error) => {
    if (!process.exitCode) {
        console.error(`FAIL ${error.message}`)
        process.exitCode = 1
    }
})
