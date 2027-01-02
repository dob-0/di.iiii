// @vitest-environment node
//
// Orders of a space, end to end: a real serverXR with auth on. A visitor can
// send one and always hears a clear yes or no; only people who can edit THAT
// space now read or change them; and what was sent is in no other answer and
// not in the log.

import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { gunzipSync } from 'node:zlib'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { spawnServerUntilReady } from './testSupport/spawnServer.mjs'

const { createAuthSessionValue } = createRequire(import.meta.url)('./authSession.js')

vi.setConfig({ testTimeout: 25_000, hookTimeout: 40_000 })

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SERVER_ENTRY = path.join(HERE, 'index.js')
const BUNDLE_TOOL = path.resolve(HERE, '../../scripts/space-bundle.mjs')
const run = promisify(execFile)
const ADMIN = 'order-admin-token'
const EDITOR = 'order-editor-token' // an editor token for every space made here
const SESSION_SECRET = 'order-session-secret'
const BOT_SECRET = 'order-bot-secret'
const PIC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVQImWM4Y2wMAAMBATOR31alAAAAAElFTkSuQmCC'
const HUGE_PIC = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvP9/PBwfQmTJ3pv+BiOh/AAA=' // 8000 x 8000

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const boot = async (env = {}) => {
    const cwd = await mkdtemp(path.join(os.tmpdir(), 'dii-orders-cwd-'))
    const dataRoot = await mkdtemp(path.join(os.tmpdir(), 'dii-orders-data-'))
    const childEnv = {
        ...process.env,
        NODE_ENV: 'production',
        APP_BASE_PATH: '/serverXR',
        DATA_ROOT: dataRoot,
        API_TOKEN: ADMIN,
        EDITOR_API_TOKEN: EDITOR,
        REQUIRE_AUTH: 'true',
        CORS_ORIGINS: 'https://own.example',
        AUTH_SESSION_SECRET: SESSION_SECRET,
        AUTH_SESSION_COOKIE_SECURE: 'false',
        AUTH_HUB_URL: 'off',
        TELEGRAM_LOGIN_SECRET: BOT_SECRET,
        OAUTH_CALLBACK_BASE_URL: 'https://own.example',
        DI_ACCESS_LOG: '1',
        DI_LOCAL: '',
        ...env
    }
    delete childEnv.SPACES_DIR
    delete childEnv.UPLOADS_DIR
    const { child, port, logs } = await spawnServerUntilReady({ entry: SERVER_ENTRY, cwd, env: childEnv })
    return {
        url: `http://127.0.0.1:${port}/serverXR`,
        dataRoot,
        logs,
        stop: async () => {
            if (child.exitCode === null) {
                child.kill('SIGTERM')
                await Promise.race([new Promise((r) => child.once('exit', r)), wait(3000)])
                if (child.exitCode === null) child.kill('SIGKILL')
            }
            await rm(cwd, { recursive: true, force: true })
            await rm(dataRoot, { recursive: true, force: true })
        }
    }
}

let server
let caller = ''
let count = 0
beforeAll(async () => {
    server = await boot()
    addPerson('ann', { spaces: ['shop'] })
    addPerson('ben', { spaces: ['other'] })
    addPerson('olga')
    addPerson('boss', { role: 'admin' })
    await makeSpace('shop', { owner: 'olga' })
    await makeSpace('other')
})
afterAll(async () => { await server?.stop() })
// One caller address per test, so the send limit does not add up across them.
beforeEach(() => { count += 1; caller = `10.0.0.${count}` })

const sqlIn = (dataRoot, statement, ...params) => {
    const db = new DatabaseSync(path.join(dataRoot, 'di.db'))
    try { return db.prepare(statement).run(...params) } finally { db.close() }
}
const sql = (statement, ...params) => sqlIn(server.dataRoot, statement, ...params)

const call = async (method, pathname, { as = {}, body, headers = {}, base = server.url } = {}) => {
    const response = await fetch(`${base}${pathname}`, {
        method,
        headers: { 'X-Forwarded-For': caller, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...as, ...headers },
        body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
    })
    const text = await response.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* a file or a page */ }
    return { status: response.status, headers: response.headers, text, json }
}

const bearer = (token) => ({ Authorization: `Bearer ${token}` })
// The cookie the server's own signer makes for a person who signed in, with
// what it said about them at that moment.
const cookie = (subject, { role = 'editor', spaces = [] } = {}) => {
    const { value } = createAuthSessionValue({ secret: SESSION_SECRET, session: { subject, label: subject, role, spaces, tokenVersion: 0 } })
    return { Cookie: `dii_serverxr_session=${value}` }
}
const admin = bearer(ADMIN)
const ann = cookie('ann', { spaces: ['shop'] }) // can edit shop
const ben = cookie('ben', { spaces: ['other'] }) // can edit another space
const olga = cookie('olga') // owns shop
const guest = cookie('guest:1', { spaces: ['open', 'sandbox-guest1', 'shop'] })

const addPerson = (id, { role = 'editor', spaces = [] } = {}) => sql(`
    INSERT INTO users (id, provider, provider_id, email, display_name, role, spaces, created_at, updated_at)
    VALUES (?, 'telegram', ?, ?, ?, ?, ?, 1, 1)`, id, `9${id.length}${id.charCodeAt(0)}${id.charCodeAt(1)}`, `${id}@example.com`, id, role, JSON.stringify(spaces))

const must = async (promise, status = 200) => {
    const answer = await promise
    if (answer.status !== status) throw new Error(`expected ${status}, got ${answer.status}: ${answer.text}`)
    return answer
}
const makeSpace = async (id, { owner = null, open = true, isPublic = true } = {}) => {
    await must(call('POST', '/api/spaces', { as: admin, body: { slug: id, label: id } }), 201)
    await must(call('PATCH', `/api/spaces/${id}`, { as: admin, body: { isPublic, ...(owner ? { ownerUserId: owner } : {}) } }))
    if (open) await must(call('PUT', `/api/spaces/${id}/orders/switch`, { as: admin, body: { open: true } }))
    return id
}
const newSpace = (options) => makeSpace(`space-${count}`, options)
const fox = { name: 'Fox', count: 2, price: 3000, colors: ['#cc3333'], pictures: [PIC] }
let codes = 0
// An order as a page sends it, each with a code of its own.
const anOrder = (change = {}) => ({ code: `FOX-${codes += 1}`, items: [fox], total: 6000, currency: 'AMD', ...change })
const send = (space, change = {}, options = {}) => call('POST', `/api/spaces/${space}/orders`, { body: anOrder(change), ...options })
const list = (space, as = admin, query = '') => call('GET', `/api/spaces/${space}/orders${query}`, { as })
const firstId = async (space) => (await must(list(space))).json.orders[0].id
// Everything there is to do with orders once they are there.
const everyWay = (space, id) => [
    ['GET', `/api/spaces/${space}/orders`],
    ['GET', `/api/spaces/${space}/orders/${id}`],
    ['PATCH', `/api/spaces/${space}/orders/${id}`, { status: 'done' }],
    ['PUT', `/api/spaces/${space}/orders/switch`, { open: false }],
    ['DELETE', `/api/spaces/${space}/orders/${id}`]
]
const statusOfEveryWay = async (space, id, as) => {
    const statuses = []
    for (const [method, pathname, body] of everyWay(space, id)) statuses.push((await call(method, pathname, { as, body })).status)
    return [...new Set(statuses)]
}

describe('sending an order', () => {
    it('answers yes and the number: once per code, never over another one, and each space has its own', async () => {
        const space = await newSpace()
        const other = await makeSpace(`other-${count}`)
        const first = anOrder({ code: 'FOX-1234' })
        expect(await send(space, first)).toMatchObject({ status: 201, json: { ok: true, number: 1 } })
        expect((await send(space, first)).json).toEqual({ ok: true, number: 1 })
        const changed = await send(space, { ...first, total: 1 })
        expect([changed.status, changed.json]).toEqual([409, { ok: false, code: 'code_used', error: 'The code FOX-1234 already belongs to another order. Please open the page again to get a new one.' }])
        expect((await send(space)).json).toEqual({ ok: true, number: 2 })
        expect((await send(other, { ...first, total: 1 })).json).toEqual({ ok: true, number: 1 })
        // The list says how many pictures there are; one order has them.
        const { orders } = (await must(list(space))).json
        expect(orders.map((order) => order.number)).toEqual([2, 1])
        const { pictures, ...withoutPictures } = fox
        expect(orders[1]).toEqual({
            ...first, id: expect.any(String), number: 1, status: 'new', createdAt: expect.any(Number), updatedAt: expect.any(Number),
            items: [{ ...withoutPictures, pictureCount: 1 }]
        })
        expect((await must(call('GET', `/api/spaces/${space}/orders/${orders[1].id}`, { as: admin }))).json.order).toEqual({ ...orders[1], items: [{ ...withoutPictures, pictures }] })
        expect((await must(list(other))).json.orders).toMatchObject([{ code: 'FOX-1234', total: 1 }])
    })

    const item = (change) => ({ items: [{ name: 'Fox', count: 1, ...change }] })
    it.each([
        ['a name', { name: 'Ani Example' }, 400, 'unknown_field', '"name"'],
        ['an email address', { email: 'ani@example.com' }, 400, 'unknown_field', '"email"'],
        ['an empty phone number', { phone: '' }, 400, 'unknown_field', '"phone"'],
        ['a Telegram name', { telegram: '@ani_example' }, 400, 'unknown_field', '"telegram"'],
        ['a note', { note: 'Please ring twice' }, 400, 'unknown_field', '"note"'],
        ['another field in an item', item({ label: 'Ani Example' }), 400, 'unknown_field', '"label"'],
        ['no code', { code: undefined }, 400, 'bad_code', 'code'],
        ['a code in small letters', { code: 'fox-1234' }, 400, 'bad_code', 'code'],
        ['no items', { items: [] }, 400, 'bad_items', 'items'],
        ['a count that is no number', item({ count: '1' }), 400, 'bad_items', 'count'],
        ['a colour that is an address', item({ colors: ['url(//evil.example)'] }), 400, 'bad_items', 'colors'],
        ['a picture from another site', item({ pictures: ['https://evil.example/x.png'] }), 400, 'bad_items', 'pictures'],
        ['a total that is text', { total: '6000' }, 400, 'bad_total', 'total'],
        ['a currency that is a sign', { currency: '֏' }, 400, 'bad_currency', 'currency'],
        ['a picture that is none', item({ pictures: ['data:image/png;base64,PHN2Zz4='] }), 400, 'bad_picture', 'pictures'],
        ['a picture that opens into 256 MB', item({ pictures: [HUGE_PIC] }), 413, 'too_large', 'pictures'],
        ['more than 60000 characters', item({ pictures: [`${PIC}${'A'.repeat(60000)}`] }), 413, 'too_large', 'large'],
        ['a body too big to read', item({ pictures: [`${PIC}${'A'.repeat(2_000_000)}`] }), 413, 'too_large', 'large']
    ])('answers a clear no for %s, and keeps nothing', async (_what, change, status, code, word) => {
        const space = await newSpace()
        const no = await send(space, change)
        expect([no.status, no.json]).toEqual([status, { ok: false, code, error: expect.stringContaining(word) }])
        expect((await must(list(space))).json.orders).toEqual([])
    })

    it('takes 120 from one address, and says no to the next in the same shape', async () => {
        const space = await newSpace()
        for (let n = 1; n <= 120; n += 1) expect((await send(space)).json).toEqual({ ok: true, number: n })
        const no = await send(space)
        expect(no.status).toBe(429)
        expect(no.headers.get('retry-after')).toMatch(/^\d+$/)
        expect(no.json).toEqual({ ok: false, code: 'too_many', error: 'Too many orders from here. Please try again in some minutes.' })
        // Every try counts, not only the ones that were kept, and the limit is one for all spaces.
        expect((await send('no-such-space')).status).toBe(429)
        expect((await send(space, {}, { headers: { 'X-Forwarded-For': '10.9.9.9' } })).status).toBe(201)
        expect((await must(list(space))).json.counts.new).toBe(121)
    })

    it('says no when 2000 orders are there; the list gives 200 at a time', async () => {
        const space = await newSpace()
        sql(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 2000)
            INSERT INTO space_orders (id, space_id, number, code, payload, created_at, updated_at)
            SELECT ? || i, ?, i, 'OLD-' || i, '{"items":[],"total":null,"currency":""}', 1, 1 FROM n`, space, space)
        const no = await send(space)
        expect([no.status, no.json]).toEqual([409, { ok: false, code: 'full', error: 'No more orders can be taken here at the moment.' }])
        const newest = (await must(list(space))).json
        expect([newest.counts.new, newest.orders.length, newest.orders[0].number, newest.before]).toEqual([2000, 200, 2000, 1801])
        const older = (await must(list(space, admin, '?before=201'))).json
        expect([older.orders.length, older.orders[0].number, older.before]).toEqual([200, 200, null])
        const done = (await must(list(space, admin, '?status=done'))).json
        expect([done.orders, done.counts.new]).toEqual([[], 2000])
    })

    it('one and the same no for every space that takes none', async () => {
        const off = await newSpace({ open: false })
        const hidden = await makeSpace(`hidden-${count}`)
        await must(call('PATCH', `/api/spaces/${hidden}`, { as: admin, body: { isPublic: false } }))
        const trashed = await makeSpace(`trashed-${count}`)
        await must(call('DELETE', `/api/spaces/${trashed}`, { as: admin }))
        const sandbox = await makeSpace(`box-${count}`)
        sql("UPDATE spaces SET kind = 'sandbox' WHERE id = ?", sandbox)
        // The shared open space, also if somebody had managed to switch it on.
        sql("INSERT INTO space_order_settings (space_id, open) VALUES ('open', 1)")
        sql("UPDATE spaces SET kind = 'normal' WHERE id = 'open'")
        const answers = []
        for (const space of ['no-such-space', off, hidden, trashed, sandbox, 'open', 'NOT%20A%20SPACE', '..%2Fno-space', '%00']) {
            answers.push(await send(space), await send(space, { code: '', note: 'x'.repeat(61000) }), await send(space, { items: [{ ...fox, pictures: [HUGE_PIC] }] }))
        }
        expect(answers[0].status).toBe(404)
        expect(answers[0].json).toEqual({ ok: false, code: 'no_orders_here', error: 'Orders cannot be sent here.' })
        // Status, text and every header, except the clock.
        const all = (no) => [no.status, no.text, ...[...no.headers].filter(([name]) => name !== 'date')].join('\n')
        expect([...new Set(answers.map(all))]).toEqual([all(answers[0])])
    })

    it('a page in its sandbox may send and hear the answer, without credentials, and may do nothing else', async () => {
        const space = await newSpace()
        const preflight = (pathname, method) => call('OPTIONS', pathname, { headers: { Origin: 'null', 'Access-Control-Request-Method': method, 'Access-Control-Request-Headers': 'content-type' } })
        const asked = await preflight(`/api/spaces/${space}/orders`, 'POST')
        expect(asked.status).toBe(204)
        expect(asked.headers.get('access-control-allow-methods')).toBe('POST, OPTIONS')
        expect(asked.headers.get('access-control-allow-headers')).toMatch(/content-type/i)
        const [yes, no] = [await send(space, {}, { headers: { Origin: 'null' } }), await send(space, { code: '' }, { headers: { Origin: 'null' } })]
        expect([yes.status, no.status]).toEqual([201, 400])
        for (const answer of [asked, yes, no]) {
            expect(answer.headers.get('access-control-allow-origin')).toBe('*')
            expect(answer.headers.get('access-control-allow-credentials')).toBeNull()
        }
        const id = await firstId(space)
        for (const [pathname, method] of [[`orders/${id}`, 'GET'], [`orders/${id}`, 'PATCH'], [`orders/${id}`, 'DELETE'], ['orders/switch', 'PUT']]) {
            const refused = await preflight(`/api/spaces/${space}/${pathname}`, method)
            expect(refused.headers.get('access-control-allow-origin'), pathname).toBeNull()
        }
        const read = await call('GET', `/api/spaces/${space}/orders`, { as: admin, headers: { Origin: 'null' } })
        expect(read.headers.get('access-control-allow-origin')).toBeNull()
    })

    it('never writes what was sent to the log, also when the body is broken or refused', async () => {
        const space = await newSpace()
        const secret = 'MADE-UP-IN-THE-LOG'
        const broken = await send(space, {}, { body: `{"code":"${secret}","name":"${secret}",}` })
        expect(broken.status).toBe(400)
        expect(broken.json).toEqual({ ok: false, code: 'bad_request', error: 'The order could not be read. Send it as JSON.' })
        const wrongType = await send(space, {}, { body: `name=${secret}`, headers: { 'Content-Type': 'text/plain' } })
        expect(wrongType.json).toMatchObject({ ok: false, code: 'bad_request' })
        expect((await send(space, { name: secret })).status).toBe(400)
        expect((await send(space, { code: secret, items: [{ name: secret, count: 1 }] })).status).toBe(201)
        await wait(200)
        expect(server.logs()).toContain(`/api/spaces/${space}/orders`)
        expect(server.logs()).not.toContain(secret)
    })
})

describe('who may read and change orders', () => {
    const refused = async (space, id, as, statuses) => {
        for (const [method, pathname, body] of everyWay(space, id)) {
            const no = await call(method, pathname, { as, body })
            expect(statuses, `${method} ${pathname}: ${no.status}`).toContain(no.status)
            expect(no.text).not.toContain('FOX-')
        }
        const seen = (await must(list(space))).json
        expect(seen.open).toBe(true)
        expect(seen.orders[0]).toMatchObject({ id, status: 'new' })
    }
    const syncKey = async (space, as = admin) => bearer((await must(call('POST', `/api/spaces/${space}/sync-keys`, { as, body: { label: 'test' } }), 201)).json.token)
    const actToken = async (telegramId) => bearer((await must(call('POST', '/api/auth/telegram/act-token', { body: { telegramId }, headers: { 'x-telegram-login-secret': BOT_SECRET } }), 201)).json.token)
    // `di login`: the terminal asks, the person says yes in the browser.
    const terminal = async (person) => {
        const started = (await must(call('POST', '/api/auth/device/start', { body: { label: 'a terminal' } }), 201)).json
        await must(call('POST', '/api/auth/device/decision', { as: person, body: { userCode: started.userCode, approve: true } }))
        return bearer((await must(call('POST', '/api/auth/device/token', { body: { deviceCode: started.deviceCode } }))).json.token)
    }

    it('nobody who is not signed in, also in a public space', async () => {
        await send('shop')
        await refused('shop', await firstId('shop'), {}, [401])
    })

    it('no guest, no signed-in stranger, no editor of another space, no editor token, no sync key and not di.bo', async () => {
        await send('shop')
        const id = await firstId('shop')
        await refused('shop', id, guest, [403])
        await refused('shop', id, cookie('nobody-knows'), [401, 403])
        await refused('shop', id, ben, [403])
        // A cookie that says more than the account's row does.
        await refused('shop', id, cookie('ben', { spaces: ['shop'] }), [403])
        await refused('shop', id, bearer(EDITOR), [403])
        await refused('shop', id, await syncKey('shop'), [403])
        sql("UPDATE users SET provider_id = '100000001' WHERE id = 'ann'")
        await refused('shop', id, await actToken('100000001'), [403])
    })

    it('an editor of the space reads and sets the status, and no more', async () => {
        const space = await newSpace()
        addPerson('eva', { spaces: [space] })
        const eva = cookie('eva', { spaces: [space] })
        const sent = anOrder()
        await send(space, sent)
        const seen = await must(list(space, eva))
        expect(seen.json).toMatchObject({ open: true, canManage: false, counts: { new: 1, working: 0, done: 0, cancelled: 0 }, before: null })
        expect(seen.headers.get('cache-control')).toBe('no-store')
        const { id } = seen.json.orders[0]
        const read = async () => (await must(call('GET', `/api/spaces/${space}/orders/${id}`, { as: eva }))).json.order
        const change = (body) => call('PATCH', `/api/spaces/${space}/orders/${id}`, { as: eva, body })
        // Only the status is taken from a change; there is no way to add a word to an order.
        expect((await must(change({ status: 'working', code: 'OTHER-1', items: [], total: 1, notes: 'called', name: 'Ani Example' }))).json).toEqual({ ok: true })
        const changed = await read()
        expect(changed).toEqual({ ...sent, id, number: 1, status: 'working', createdAt: seen.json.orders[0].createdAt, updatedAt: expect.any(Number) })
        for (const body of [{ status: 'accepted' }, { status: '' }, { status: ['done'] }, {}]) expect((await change(body)).json.code).toBe('bad_status')
        for (const no of [
            await call('PUT', `/api/spaces/${space}/orders/switch`, { as: eva, body: { open: false } }),
            await call('DELETE', `/api/spaces/${space}/orders/${id}`, { as: eva })
        ]) expect([no.status, no.json.error]).toEqual([403, expect.stringContaining('Only the owner of this space or an admin can')])
        expect(await read()).toEqual(changed)
        expect((await must(list(space, eva))).json.open).toBe(true)
        // Removed from the space: out at once, though the cookie still names it.
        sql("UPDATE users SET spaces = '[]' WHERE id = 'eva'")
        expect(await statusOfEveryWay(space, id, eva)).toEqual([403])
    })

    it('the owner, or an admin, switches it on and off and deletes an order for good', async () => {
        const space = await newSpace({ owner: 'olga' })
        addPerson('eda', { spaces: [space] })
        const boss = cookie('boss', { role: 'admin' })
        const eda = cookie('eda', { spaces: [space] })
        await send(space)
        const kept = await firstId(space)
        await must(call('PUT', `/api/spaces/${space}/orders/switch`, { as: olga, body: { open: false } }))
        expect((await send(space)).status).toBe(404)
        // Off: the orders already there stay readable, for the editors too.
        for (const as of [olga, boss, eda]) expect((await must(list(space, as))).json).toMatchObject({ open: false, canManage: as !== eda, orders: [{ id: kept }] })
        expect((await must(call('PUT', `/api/spaces/${space}/orders/switch`, { as: olga, body: { open: true } }))).json).toEqual({ open: true })
        for (const body of [{}, { open: 'yes' }, { open: null }]) expect((await call('PUT', `/api/spaces/${space}/orders/switch`, { as: olga, body })).status).toBe(400)
        for (const as of [olga, boss, admin]) {
            await must(send(space), 201)
            const id = await firstId(space)
            const remove = () => call('DELETE', `/api/spaces/${space}/orders/${id}`, { as })
            expect((await must(remove())).json).toEqual({ ok: true })
            expect((await call('GET', `/api/spaces/${space}/orders/${id}`, { as })).status).toBe(404)
            expect((await remove()).status).toBe(404)
        }
        expect((await must(list(space))).json.orders.map((order) => order.id)).toEqual([kept])
        // Owning one space gives nothing in another.
        await send('other')
        expect(await statusOfEveryWay('other', await firstId('other'), olga)).toEqual([403])
    })

    it('an order is reached only through its own space', async () => {
        const space = await newSpace()
        await send(space)
        const id = await firstId(space)
        for (const [method, pathname, body] of everyWay('other', id)) {
            if (pathname.endsWith('/orders') || pathname.endsWith('/switch')) continue
            expect((await call(method, pathname, { as: method === 'DELETE' ? admin : ben, body })).status, method).toBe(404)
        }
        expect((await must(list(space))).json.orders[0]).toMatchObject({ id, status: 'new' })
    })

    it("a person's own terminal reads and changes like the person, and does not switch or delete", async () => {
        await send('shop')
        const id = await firstId('shop')
        const annsTerminal = await terminal(ann)
        expect((await must(list('shop', annsTerminal))).json.orders[0].id).toBe(id)
        await must(call('PATCH', `/api/spaces/shop/orders/${id}`, { as: annsTerminal, body: { status: 'done' } }))
        const bossTerminal = await terminal(cookie('boss', { role: 'admin' }))
        for (const as of [annsTerminal, await terminal(olga), bossTerminal]) {
            expect((await call('PUT', '/api/spaces/shop/orders/switch', { as, body: { open: false } })).status).toBe(403)
            expect((await call('DELETE', `/api/spaces/shop/orders/${id}`, { as })).status).toBe(403)
        }
        expect(await statusOfEveryWay('shop', id, await terminal(ben))).toEqual([403])
        expect((await must(list('shop'))).json).toMatchObject({ open: true })
        expect((await must(call('GET', `/api/spaces/shop/orders/${id}`, { as: ann }))).json.order.status).toBe('done')
    })

    it('a sandbox and the shared open space cannot be switched on', async () => {
        const space = await newSpace({ open: false })
        sql("UPDATE spaces SET kind = 'sandbox' WHERE id = ?", space)
        for (const id of [space, 'open']) {
            const no = await call('PUT', `/api/spaces/${id}/orders/switch`, { as: admin, body: { open: true } })
            expect(no.status, id).toBe(409)
            expect(no.json.code).toBe('wrong_space')
        }
    })

    it('a guest may edit the shared open space and still not read orders there', async () => {
        expect((await list('open', guest)).status).toBe(403)
        expect((await list('open', ann)).status).toBe(403)
    })
})

describe('orders and what happens to their space', () => {
    it('made private: no visitor sends one, the editors still read', async () => {
        const space = await newSpace({ owner: 'olga' })
        await send(space)
        await must(call('PATCH', `/api/spaces/${space}`, { as: olga, body: { isPublic: false } }))
        expect((await send(space)).status).toBe(404)
        expect((await send(space, {}, { as: olga })).status).toBe(404)
        expect((await list(space, {})).status).toBe(401)
        expect((await must(list(space, olga))).json).toMatchObject({ open: true, space: { isPublic: false }, orders: [{ number: 1 }] })
    })

    it('given a new address: the same orders under both, and a page can send to both', async () => {
        const space = await newSpace({ owner: 'olga' })
        await send(space)
        await must(call('PATCH', `/api/spaces/${space}`, { as: olga, body: { slug: `renamed-${count}` } }))
        expect((await send(`renamed-${count}`)).json).toEqual({ ok: true, number: 2 })
        expect((await send(space)).json).toEqual({ ok: true, number: 3 })
        for (const address of [space, `renamed-${count}`]) {
            expect((await must(list(address, olga))).json.orders.map((order) => order.number)).toEqual([3, 2, 1])
            expect((await list(address, ben)).status).toBe(403)
        }
    })

    it('in the trash: the owner reads before how many go along, then closed for everybody, and back with it', async () => {
        const space = await newSpace({ owner: 'olga' })
        await send(space)
        await send(space)
        const id = await firstId(space)
        expect((await must(call('GET', `/api/spaces/${space}/footprint`, { as: olga }))).json).toMatchObject({ projects: 0, orders: 2 })
        expect((await call('GET', `/api/spaces/${space}/footprint`, { as: ben })).status).toBe(403)
        await must(call('DELETE', `/api/spaces/${space}`, { as: olga }))
        const inTrash = async (as) => (await must(call('GET', '/api/trash/spaces', { as }))).json.spaces.find((entry) => entry.id === space)
        expect(await inTrash(olga)).toMatchObject({ projectCount: 0, orderCount: 2 })
        for (const as of [ben, {}]) expect(await inTrash(as)).toBeUndefined()
        expect((await send(space)).status).toBe(404)
        for (const as of [olga, admin]) expect(await statusOfEveryWay(space, id, as)).toEqual([404])
        expect(await statusOfEveryWay(space, id, {})).toEqual([404, 401])
        await must(call('POST', `/api/spaces/${space}/restore`, { as: olga, body: {} }))
        expect((await must(list(space, olga))).json).toMatchObject({ open: true, orders: [{ number: 2 }, { number: 1 }] })
        expect((await send(space)).json.number).toBe(3)
    })

    it('removed for good and made again by somebody else: no old orders, and switched off', async () => {
        const space = await newSpace({ owner: 'olga' })
        await send(space)
        await must(call('DELETE', `/api/spaces/${space}`, { as: admin }))
        await must(call('DELETE', `/api/spaces/${space}/purge`, { as: admin }))
        expect((await list(space)).status).toBe(404)
        await must(call('POST', '/api/spaces', { as: ben, body: { slug: space, label: 'new here' } }), 201)
        expect((await must(list(space, ben))).json).toMatchObject({ orders: [], open: false, counts: { new: 0 }, canManage: true })
        // Its old owner too: di leaves the id of a removed space in the accounts that could edit it.
        for (const as of [admin, olga]) expect((await must(list(space, as))).json.orders).toEqual([])
        expect((await send(space)).status).toBe(404)
        await must(call('PATCH', `/api/spaces/${space}`, { as: ben, body: { isPublic: true } }))
        await must(call('PUT', `/api/spaces/${space}/orders/switch`, { as: ben, body: { open: true } }))
        expect((await send(space)).json).toEqual({ ok: true, number: 1 })
    })

    it('an old open call with the name of a space stays an open call, for admins only', async () => {
        const space = await newSpace({ owner: 'olga' })
        const old = { name: 'Old Entry', email: 'old@example.com', city: 'Example town' }
        await must(call('POST', `/api/open-calls/${space}/applications`, { body: old }), 201)
        await must(call('POST', '/api/open-calls/beyond_form/applications', { body: old }), 201)
        expect((await must(list(space, olga))).json).toMatchObject({ orders: [], counts: { new: 0 } })
        await send(space)
        const calls = (await must(call('GET', '/api/open-calls', { as: admin }))).json.calls
        expect(calls.find((entry) => entry.callId === space).total).toBe(1)
        for (const callId of [space, 'beyond_form']) {
            const seen = await must(call('GET', `/api/open-calls/${callId}/applications`, { as: admin }))
            expect(seen.json.applications.map((entry) => entry.name)).toEqual(['Old Entry'])
            for (const as of [olga, ann, guest]) expect((await call('GET', `/api/open-calls/${callId}/applications`, { as })).status).toBe(403)
            expect((await call('GET', `/api/open-calls/${callId}/applications`)).status).toBe(401)
        }
    })
})

describe('orders come out nowhere else', () => {
    it('not in an answer about the space, its file, a sync, the live stream or a copy', async () => {
        const space = await newSpace({ owner: 'olga' })
        const secret = 'MADE-UP-STAYS'
        await must(call('POST', `/api/spaces/${space}/projects`, { as: admin, body: { title: 'Page', slug: `page-${count}` } }), 201)
        const project = `page-${count}`
        await must(call('PATCH', `/api/spaces/${space}`, { as: admin, body: { publishedProjectId: project } }))

        const heard = []
        const stop = new AbortController()
        const listen = async (pathname) => {
            const stream = await fetch(`${server.url}${pathname}`, { headers: { 'X-Forwarded-For': caller, ...admin }, signal: stop.signal })
            expect(stream.status).toBe(200)
            const read = async () => { for await (const chunk of stream.body) heard.push(new TextDecoder().decode(chunk)) }
            read().catch(() => { /* stopped below */ })
        }
        await listen(`/api/spaces/${space}/events`)
        await listen(`/api/projects/${project}/events`)

        await must(send(space, { code: secret, items: [{ ...fox, name: secret }] }), 201)
        await must(call('PATCH', `/api/spaces/${space}/orders/${await firstId(space)}`, { as: olga, body: { status: 'working' } }))

        const reads = [
            '/api/spaces', `/api/spaces/${space}`, `/api/spaces/${space}/scene`, `/api/spaces/${space}/ops?since=0`, `/api/spaces/${space}/settings`,
            `/api/spaces/${space}/assets`, `/api/spaces/${space}/projects`, `/api/spaces/${space}/changes`, `/api/spaces/${space}/footprint`,
            `/api/spaces/${space}/snapshots`, `/api/projects/${project}`, `/api/projects/${project}/document`, `/api/projects/${project}/ops?since=0`,
            `/api/resolve/${space}`, `/api/resolve/${space}/${project}`, `/api/sync/spaces/${space}/status`, '/api/open-calls', `/api/open-calls/${space}/applications`,
            '/api/events', '/api/health', '/api/config', '/api/context'
        ]
        let answered = 0
        for (const pathname of reads) {
            for (const as of [{}, ben, admin]) {
                const answer = await call('GET', pathname, { as })
                if (answer.status === 200) answered += 1
                expect(answer.text, `${pathname} ${answer.status}`).not.toContain(secret)
            }
        }
        expect(answered).toBeGreaterThan(30)

        const file = await fetch(`${server.url}/api/spaces/${space}/bundle`, { headers: { 'X-Forwarded-For': caller, ...admin } })
        expect(file.status).toBe(200)
        const packed = Buffer.from(await file.arrayBuffer())
        const unpacked = gunzipSync(packed)
        expect(unpacked.includes(space)).toBe(true)
        for (const part of [secret, 'space_orders']) expect(unpacked.includes(part), part).toBe(false)

        const saved = path.join(server.dataRoot, 'saved.diiii')
        await writeFile(saved, packed)
        const open = (dataRoot, ...how) => run(process.execPath, [BUNDLE_TOOL, 'import', saved, ...how], { env: { ...process.env, DATA_ROOT: dataRoot } })
        // A copy in another di has no orders and is switched off.
        const elsewhere = path.join(server.dataRoot, 'elsewhere')
        await open(elsewhere)
        const copy = new DatabaseSync(path.join(elsewhere, 'di.db'), { readOnly: true })
        const rows = (table) => copy.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n
        expect([rows('spaces'), rows('space_orders'), rows('space_order_settings')]).toEqual([1, 0, 0])
        copy.close()
        // The space's own content replaced from a file: its orders stay as they were.
        await open(server.dataRoot, '--force', '--force-stale', '--no-backup')
        expect((await must(list(space))).json).toMatchObject({ orders: [{ code: secret, status: 'working' }], open: true })

        await wait(300)
        stop.abort()
        expect(heard.join('')).toContain('event: ready')
        expect(heard.join('')).not.toContain(secret)
        expect(server.logs()).not.toContain(secret)
    })
})

describe('a di without sign-in', () => {
    it('takes no orders and shows none, and says why', async () => {
        const open = await boot({ REQUIRE_AUTH: 'false' })
        try {
            const at = { base: open.url }
            await must(call('POST', '/api/spaces', { ...at, body: { slug: 'shop', label: 'Shop' } }), 201)
            await must(call('PATCH', '/api/spaces/shop', { ...at, body: { isPublic: true } }))
            for (const [method, pathname, body] of [['GET', 'orders'], ['PUT', 'orders/switch', { open: true }], ['GET', 'orders/1'], ['PATCH', 'orders/1', { status: 'done' }], ['DELETE', 'orders/1']]) {
                const no = await call(method, `/api/spaces/shop/${pathname}`, { ...at, body })
                expect(no.status, method).toBe(403)
                expect(no.json).toEqual({ code: 'needs_sign_in', error: 'This di has no sign-in, so it cannot keep orders private. Orders are off here.' })
            }
            // Also when they were switched on before, while this di still had sign-in.
            sqlIn(open.dataRoot, "INSERT INTO space_order_settings (space_id, open) VALUES ('shop', 1)")
            const sent = await send('shop', {}, at)
            expect(sent.status).toBe(404)
            expect(sent.json).toMatchObject({ ok: false, code: 'no_orders_here' })
        } finally {
            await open.stop()
        }
    })
})
