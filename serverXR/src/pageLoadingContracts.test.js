// @vitest-environment node
// A page's own loading picture through the real server: only what a visitor may
// open may show its picture. The words in it are the author's, so a private,
// draft or deleted project's picture in the shell would be a leak.
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { spawnServerUntilReady } from './testSupport/spawnServer.mjs'

vi.setConfig({ testTimeout: 25_000, hookTimeout: 40_000 })

const SERVER_ENTRY = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), 'src/index.js')
const ADMIN = 'loading-admin-token'
const dirs = []
const temp = async (name) => { const d = await mkdtemp(path.join(os.tmpdir(), `dii-loading-${name}-`)); dirs.push(d); return d }
let child, origin

const send = async (method, pathname, body) => {
    const response = await fetch(`${origin}/serverXR/api${pathname}`, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ADMIN}` },
        body: body && JSON.stringify(body)
    })
    if (!response.ok) throw new Error(`${method} ${pathname}: ${response.status} ${await response.text()}`)
    return response.json().catch(() => ({}))
}
const pictureOn = async (pathname) => (await (await fetch(`${origin}${pathname}`)).text()).match(/picture-of-[a-z]+/)?.[0] || null

beforeAll(async () => {
    const clientDir = await temp('client')
    await writeFile(path.join(clientDir, 'index.html'), '<!doctype html><html><head><meta charset="UTF-8"></head><body><div id="root"></div></body></html>')
    const started = await spawnServerUntilReady({ entry: SERVER_ENTRY, cwd: await temp('cwd'), env: {
        ...process.env, NODE_ENV: 'production', APP_BASE_PATH: '/serverXR', DATA_ROOT: await temp('data'), CLIENT_DIR: clientDir,
        API_TOKEN: ADMIN, REQUIRE_AUTH: 'true', CORS_ORIGINS: '*', AUTH_SESSION_SECRET: 'loading-session-secret',
        AUTH_SESSION_COOKIE_SECURE: 'false', AUTH_HUB_URL: 'off'
    } })
    child = started.child
    origin = `http://127.0.0.1:${started.port}`
    await send('POST', '/spaces', { label: 'Shop', slug: 'shop' })
    await send('PATCH', '/spaces/shop', { isPublic: true })
    for (const slug of ['open', 'secret', 'draft', 'gone', 'plain']) {
        await send('POST', '/spaces/shop/projects', { title: slug, slug })
        await send('PUT', `/projects/${slug}/document`, {
            projectMeta: { id: slug, spaceId: 'shop', title: slug },
            entities: [],
            // no entryView: what the Files window leaves
            presentationState: { codeFiles: [
                { name: 'index.html', content: '<h1>page</h1>' },
                ...(slug === 'plain' ? [] : [{ name: 'loading.html', content: `<p>picture-of-${slug}</p>` }])
            ] }
        })
    }
})

afterAll(async () => {
    if (child && child.exitCode === null) {
        child.kill('SIGTERM')
        await Promise.race([new Promise((r) => child.once('exit', r)), new Promise((r) => setTimeout(r, 3000))])
        if (child.exitCode === null) child.kill('SIGKILL')
    }
    await Promise.all(dirs.map((d) => rm(d, { recursive: true, force: true })))
})

describe('loading.html through the real server', () => {
    it('comes with a public page, made in the Files window or not, and only where there is one', async () => {
        expect(await pictureOn('/shop/p/open')).toBe('picture-of-open')
        expect(await pictureOn('/shop/open')).toBe('picture-of-open')
        expect(await pictureOn('/shop/p/open?embed=1')).toBe('picture-of-open')
        expect(await pictureOn('/shop/p/open?preview=1')).toBe(null)
        expect(await pictureOn('/shop/p/plain')).toBe(null)
    })

    it('stops the moment a project is private, a draft or deleted', async () => {
        for (const slug of ['secret', 'draft', 'gone']) expect(await pictureOn(`/shop/p/${slug}`)).toBe(`picture-of-${slug}`)
        await send('PATCH', '/projects/secret', { visibility: 'private' })
        await send('PATCH', '/projects/draft/shelf', { state: 'draft' })
        await send('DELETE', '/projects/gone')
        for (const slug of ['secret', 'draft', 'gone']) expect(await pictureOn(`/shop/p/${slug}`), slug).toBe(null)
    })

    it('comes on the front door, and not when that project is a draft or the space is closed', async () => {
        await send('PATCH', '/spaces/shop', { publishedProjectId: 'open' })
        expect(await pictureOn('/shop')).toBe('picture-of-open')
        // A private front door cannot be made: the server refuses it.
        await expect(send('PATCH', '/projects/open', { visibility: 'private' })).rejects.toThrow('published_project_private')
        await send('PATCH', '/projects/open/shelf', { state: 'draft' })
        expect(await pictureOn('/shop')).toBe(null)
        await send('PATCH', '/projects/open/shelf', { state: 'live' })
        expect(await pictureOn('/shop')).toBe('picture-of-open')
        await send('PATCH', '/spaces/shop', { isPublic: false })
        expect(await pictureOn('/shop')).toBe(null)
        expect(await pictureOn('/shop/p/open')).toBe(null)
    })
})
