'use strict'
// Smoke test of the full browser (owner 2026-12-21, N11015: "build the di app to
// full that we not have any limit on it"), in the real app. Two local servers
// are two origins: A stands for di (the window's own address), B for any other
// web site. Needs a display (xvfb-run in CI, di-agent-screen exec on a laptop).
//   1. a link in a normal tab to another site opens inside, in that tab
//   2. a sign-in popup on another site that redirects twice ends inside, at its
//      last hop (the black Gmail page was a stopped redirect, N10965)
//   3. a named di output (a projector, a perform screen) never leaves di
//   4. a locked live desk never leaves di by a link (rule A9)

const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const S = require('./support')

const page = (title, body = '') => `<!doctype html><title>${title}</title><body>${body}</body>`
const serve = (routes) => http.createServer((req, res) => {
    const path = req.url.split('?')[0]
    const route = routes[path] || routes['*']
    if (route && route.to) { res.writeHead(302, { location: route.to }); return res.end() }
    res.writeHead(200, { 'content-type': 'text/html' })
    res.end(route ? route.html : page('none'))
})

const urlOf = async (p, want, ms = 10000) => {
    const end = Date.now() + ms
    while (Date.now() < end) {
        if (want(p.url())) return p.url()
        await S.sleep(100)
    }
    return p.url()
}

test('full browser: other sites open inside; outputs and the locked desk stay on di', async (t) => {
    // B's redirects name B's own port, known only after it listens
    const routesB = { '*': { html: page('web') } }
    const b = serve(routesB)
    const B = `http://127.0.0.1:${await S.listen(b)}`
    routesB['/r1'] = { to: `${B}/r2` }
    routesB['/r2'] = { to: `${B}/done` }
    const a = serve({ '*': { html: page('di') } })
    const aPort = await S.listen(a)
    const A = `http://127.0.0.1:${aPort}`
    t.after(() => { a.close(); b.close() })

    await t.test('a link, a popup that redirects twice, a named output', async () => {
        const run = await S.launch(`${A}/home`)
        try {
            // 2. the popup first, while the tab is still on di
            const popupSeen = run.app.waitForEvent('window', { timeout: 15000 })
            // a person's click opens it (another site's popup needs a click or key)
            await run.page.evaluate((u) => { const k = document.createElement('button'); k.id = 'pop'; k.textContent = 'sign in'; k.onclick = () => window.open(u, '', 'width=420,height=360'); document.body.appendChild(k) }, `${B}/r1`)
            await run.page.click('#pop')
            const popup = await popupSeen
            assert.equal(await urlOf(popup, (u) => u === `${B}/done`), `${B}/done`, 'the popup followed both redirects inside the app')
            // 3. a named di output: a link to another site is stopped, the output stays
            // a NAMED sign-in popup (MSAL, Auth0 and Firebase name theirs) follows its redirects too
            await run.page.evaluate((u) => { const k = document.createElement('button'); k.id = 'popn'; k.textContent = 'sign in (named)'; k.onclick = () => window.open(u, 'auth0:authorize:popup', 'width=420,height=360'); document.body.appendChild(k) }, `${B}/r1?named`)
            const namedSeen = run.app.waitForEvent('window', { timeout: 15000 })
            await run.page.click('#popn')
            const named = await namedSeen
            assert.equal(await urlOf(named, (u) => u.startsWith(`${B}/done`)), `${B}/done`, 'the named popup followed both redirects inside the app')
            // a script with no click opens no popup of another site
            const before = run.app.windows().length
            await run.page.evaluate((u) => { window.open(u, '', 'width=420,height=360') }, `${B}/scripted`)
            await S.sleep(1500)
            assert.equal(run.app.windows().length, before, 'a scripted popup of another site with no click: not opened')
            const outSeen = run.app.waitForEvent('window', { timeout: 15000 })
            await run.page.evaluate((u) => { window.open(u, 'projector', 'width=420,height=360') }, `${A}/out`)
            const out = await outSeen
            await urlOf(out, (u) => u === `${A}/out`)
            await out.evaluate((u) => { location.href = u }, `${B}/away`).catch(() => {})
            await S.sleep(1500)
            assert.equal(out.url(), `${A}/out`, 'a named output stays on di')
            // 1. a link in the tab to another site opens inside
            await run.page.evaluate((u) => { const l = document.createElement('a'); l.href = u; l.id = 'go'; l.textContent = 'go'; document.body.appendChild(l) }, `${B}/page`)
            await run.page.click('#go')
            assert.equal(await urlOf(run.page, (u) => u === `${B}/page`), `${B}/page`, 'the tab is on the other site')
        } finally {
            await S.closeApp(run.app)
        }
    })

    await t.test('a locked live desk never leaves di by a link', async () => {
        const run = await S.launch(`${A}/light/`)
        try {
            await urlOf(run.page, (u) => u === `${A}/light/`)
            // the desk takes the pointer (a locked desk), so the link is followed from the page itself
            await run.page.evaluate((u) => { const l = document.createElement('a'); l.href = u; l.textContent = 'go'; document.body.appendChild(l); l.click() }, `${B}/away`)
            await S.sleep(1500)
            assert.equal(run.page.url(), `${A}/light/`, 'the desk stays')
            await run.page.evaluate((u) => { location.href = u }, `${B}/away2`).catch(() => {})
            await S.sleep(1500)
            assert.equal(run.page.url(), `${A}/light/`, 'and a script cannot take it away either')
        } finally {
            await S.closeApp(run.app)
        }
    })
})
