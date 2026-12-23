// @vitest-environment node
//
// Editions, end to end: a real serverXR with auth on, a pretend MoonPay on
// loopback. Nobody gets a number or a file without the right payment, nobody
// gets two, and the MoonPay keys never leave the server.

import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { startPretendMoonpay } from './testSupport/pretendMoonpay.mjs'
import { spawnServerUntilReady } from './testSupport/spawnServer.mjs'

vi.setConfig({ testTimeout: 25_000, hookTimeout: 40_000 })

const SERVER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SERVER_ENTRY = path.join(SERVER_ROOT, 'src/index.js')
const ADMIN = 'edition-admin-token'
const EDITOR = 'edition-editor-token'
const PUBLIC_KEY = 'pk-pretend-1111'
const SECRET_KEY = 'sk-pretend-2222'
const PAYLINK = 'paylink0000000000000001'

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const makeGlb = (gltf, bin = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8])) => {
    const text = JSON.stringify(gltf)
    const json = Buffer.from(text.padEnd(text.length + ((4 - (Buffer.byteLength(text) % 4)) % 4), ' '))
    const head = Buffer.alloc(20)
    head.write('glTF', 0)
    head.writeUInt32LE(2, 4)
    head.writeUInt32LE(20 + json.length + 8 + bin.length, 8)
    head.writeUInt32LE(json.length, 12)
    head.write('JSON', 16)
    const binHead = Buffer.alloc(8)
    binHead.writeUInt32LE(bin.length, 0)
    binHead.write('BIN\0', 4)
    return Buffer.concat([head, json, binHead, bin])
}
const GLB = makeGlb({ asset: { version: '2.0', extras: { license: 'CC-BY' } }, buffers: [{ byteLength: 8 }] })
const jsonOf = (glb) => JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8'))

let moonpay
let server
let logs = ''
const roots = []

const boot = async ({ dataRoot, env = {}, port = null } = {}) => {
    const cwd = await mkdtemp(path.join(os.tmpdir(), 'dii-editions-cwd-'))
    const data = dataRoot || await mkdtemp(path.join(os.tmpdir(), 'dii-editions-data-'))
    roots.push(cwd, data)
    const started = await spawnServerUntilReady({ entry: SERVER_ENTRY, cwd, port, env: {
        ...process.env,
        NODE_ENV: 'production',
        APP_BASE_PATH: '/serverXR',
        DATA_ROOT: data,
        API_TOKEN: ADMIN,
        EDITOR_API_TOKEN: EDITOR,
        REQUIRE_AUTH: 'true',
        CORS_ORIGINS: 'https://shop.example',
        AUTH_SESSION_SECRET: 'edition-session-secret',
        AUTH_HUB_URL: 'off',
        DI_ACCESS_LOG: '1',
        MOONPAY_COMMERCE_API_URL: moonpay.base,
        MOONPAY_COMMERCE_PUBLIC_KEY: PUBLIC_KEY,
        MOONPAY_COMMERCE_SECRET_KEY: SECRET_KEY,
        MOONPAY_COMMERCE_KEYS_FILE: '',
        // The server's own checks stay out of the tests that are not about them.
        EDITIONS_CHECK_MS: '3600000',
        ...env
    } })
    return {
        url: `http://127.0.0.1:${started.port}/serverXR`,
        dataRoot: data,
        logs: started.logs,
        stop: async () => {
            logs += started.logs()
            if (started.child.exitCode !== null) return started.child.exitCode
            started.child.kill('SIGTERM')
            await Promise.race([new Promise((r) => started.child.once('exit', r)), wait(4000)])
            if (started.child.exitCode === null) started.child.kill('SIGKILL')
            return started.child.exitCode
        }
    }
}

// Every answer read here is kept, so the last test can look for the keys in all of them.
const answers = []
const call = async (method, pathname, { token, claim, body, headers = {}, base = server.url } = {}) => {
    const response = await fetch(`${base}${pathname}`, {
        method,
        headers: {
            // One caller address per test, so the per-client limits do not add up across them.
            'X-Forwarded-For': caller,
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...(claim ? { 'X-Edition-Claim': claim } : {}),
            ...(body ? { 'Content-Type': 'application/json' } : {}),
            ...headers
        },
        body: body ? JSON.stringify(body) : undefined
    })
    const bytes = Buffer.from(await response.arrayBuffer())
    answers.push(JSON.stringify([...response.headers]) + bytes.toString('latin1'))
    let json = null
    try { json = JSON.parse(bytes.toString('utf8')) } catch { /* a file or a page */ }
    return { status: response.status, headers: response.headers, bytes, json }
}

let project
let asset
let count = 0
let caller = '10.0.0.0'

const upload = async (bytes, name = 'figure.glb') => {
    const form = new FormData()
    form.append('asset', new Blob([bytes], { type: 'model/gltf-binary' }), name)
    const response = await fetch(`${server.url}/api/projects/${project}/assets`, { method: 'POST', headers: { Authorization: `Bearer ${ADMIN}` }, body: form })
    const json = await response.json()
    if (!response.ok) throw new Error(JSON.stringify(json))
    return json
}
const putItem = (id, change = {}, token = ADMIN) => call('PUT', `/api/admin/editions/${id}`, { token, body: change })
const newItem = async (change = {}) => {
    const id = `figure-${count += 1}`
    const made = await putItem(id, { title: 'Test Cube', priceUsdc: 5000000, editionSize: 50, paylinkId: PAYLINK, projectId: project, assetId: asset, active: true, ...change })
    expect(made.status).toBe(201)
    return id
}
const buy = async (itemId) => {
    const made = await call('POST', `/api/editions/${itemId}/orders`)
    expect(made.status).toBe(201)
    const url = new URL(made.json.receiptUrl)
    return { answer: made.json, receiptUrl: url.href, claim: url.hash.slice(1), orderId: url.pathname.split('/').at(-2), token: moonpay.state.created.at(-1).token }
}
const status = (order, options = {}) => call('GET', `/api/editions/orders/${order.orderId}`, { claim: order.claim, ...options })
const download = (order, options = {}) => call('POST', `/api/editions/orders/${order.orderId}/file`, { claim: order.claim, ...options })

beforeAll(async () => {
    moonpay = await startPretendMoonpay({ publicKey: PUBLIC_KEY, secretKey: SECRET_KEY })
    server = await boot()
    expect((await call('POST', '/api/spaces', { token: ADMIN, body: { label: 'Shop', slug: 'shop' } })).status).toBe(201)
    const made = await call('POST', '/api/spaces/shop/projects', { token: ADMIN, body: { title: 'Models' } })
    project = made.json?.project?.id || made.json?.id
    const uploaded = await upload(GLB)
    asset = uploaded.id || uploaded.asset?.id || uploaded.assetId
})

beforeEach(() => {
    caller = `10.0.0.${(Number(caller.split('.').pop()) + 1)}`
    moonpay.state.down = false
    moonpay.state.holdMs = 0
})

afterAll(async () => {
    await server?.stop()
    await moonpay?.stop()
    await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })))
})

describe('buying a copy', () => {
    it('waits, then numbers the copy, then hands over the file with its number written in', async () => {
        const order = await buy(await newItem())
        expect(order.receiptUrl).toMatch(new RegExp(`/serverXR/api/editions/orders/${order.orderId}/receipt#[\\w-]{43}$`))
        const sent = moonpay.state.created.at(-1).body
        expect(sent.paymentRequestId).toBe(PAYLINK)
        expect(sent.successRedirectUrl).toBe(order.receiptUrl.split('#')[0])
        expect(JSON.parse(sent.prepareRequestBody.customerDetails.additionalJSON)).toEqual({ orderId: order.orderId })

        moonpay.pay(order.token)
        const paid = (await status(order)).json
        expect(paid).toMatchObject({ state: 'paid', title: 'Test Cube', copyNumber: 1, editionSize: 50 })
        expect(new Date(sent.expiresAt).getTime()).toBe(paid.expiresAt)

        const file = await download(order)
        expect(file.status).toBe(200)
        expect(file.headers.get('content-disposition')).toBe('attachment; filename="Test-Cube-1-of-50.glb"')
        expect(file.bytes.readUInt32LE(8)).toBe(file.bytes.length)
        expect(jsonOf(file.bytes).asset.extras).toEqual({ license: 'CC-BY', edition: { title: 'Test Cube', copy: 1, of: 50 } })
        // Everything after the JSON chunk is the original, byte for byte.
        expect(file.bytes.subarray(20 + file.bytes.readUInt32LE(12))).toEqual(GLB.subarray(20 + GLB.readUInt32LE(12)))
        // And again, later: the same copy.
        expect((await download(order)).bytes).toEqual(file.bytes)
    })

    it('the shop gets the receipt address and nothing else, and no secret goes to MoonPay', async () => {
        const item = await newItem()
        const before = moonpay.state.requests.length
        const order = await buy(item)
        expect(order.answer).toEqual({ receiptUrl: order.receiptUrl })
        moonpay.pay(order.token)
        expect((await status(order)).json.state).toBe('paid')
        expect((await download(order)).status).toBe(200)
        // All it was sent for this order: addresses, headers and bodies.
        const sent = moonpay.state.requests.slice(before)
        expect(sent).toHaveLength(2)
        expect(sent.join('\n')).toContain(`/orders/${order.orderId}/receipt"`)
        expect(sent.join('\n')).not.toContain(order.claim)
        expect(sent.join('\n')).not.toContain(createHash('sha256').update(order.claim).digest('hex'))
    })

    it('an unpaid order says waiting and gives no file', async () => {
        const order = await buy(await newItem())
        expect((await status(order)).json).toMatchObject({ state: 'waiting', copyNumber: null, priceUsdc: 5000000, payUrl: `${moonpay.base}/charge/${order.token}` })
        expect((await download(order)).status).toBe(402)
    })

    it('takes the claim from a form field too, which is how the page asks', async () => {
        const order = await buy(await newItem())
        moonpay.pay(order.token)
        const response = await fetch(`${server.url}/api/editions/orders/${order.orderId}/file`, { method: 'POST', body: new URLSearchParams({ claim: order.claim }) })
        expect(response.status).toBe(200)
        expect(response.headers.get('content-type')).toContain('model/gltf-binary')
    })

    it('a wrong claim, no claim and no such order are the same refusal, paid or not', async () => {
        const order = await buy(await newItem())
        const other = await buy(await newItem())
        moonpay.pay(order.token)
        await status(order)
        for (const ask of [status, download]) {
            const wrong = await ask({ ...order, claim: other.claim })
            const none = await ask({ ...order, claim: '' })
            const unknown = await ask({ ...order, orderId: 'ffffffffffffffffffffffff' })
            expect([wrong.status, none.status, unknown.status]).toEqual([404, 404, 404])
            expect(wrong.json).toEqual(none.json)
            expect(wrong.json).toEqual(unknown.json)
        }
    })

    it('two requests that finish one order at the same moment give one number and ask MoonPay once', async () => {
        const item = await newItem()
        const order = await buy(item)
        moonpay.pay(order.token)
        moonpay.state.holdMs = 150
        const before = moonpay.state.asked
        const seen = await Promise.all([status(order), status(order), status(order), download(order)])
        expect(seen.slice(0, 3).map((answer) => answer.json.copyNumber)).toEqual([1, 1, 1])
        expect(seen[3].status).toBe(200)
        expect(moonpay.state.asked - before).toBe(1)
        const next = await buy(item)
        moonpay.pay(next.token)
        expect((await status(next)).json.copyNumber).toBe(2)
    })

    it('two buyers at the last copy: one gets the number, the other is marked for a refund, loudly', async () => {
        const item = await newItem({ editionSize: 1 })
        const [a, b] = [await buy(item), await buy(item)]
        moonpay.pay(a.token)
        moonpay.pay(b.token)
        const states = (await Promise.all([status(a), status(b)])).map((answer) => answer.json)
        expect(states.map((s) => s.state).sort()).toEqual(['paid', 'refund'])
        const [winner, loser] = states[0].state === 'paid' ? [a, b] : [b, a]
        expect((await download(winner)).status).toBe(200)
        expect((await download(loser)).status).toBe(402)
        expect(server.logs()).toContain(`REFUND NEEDED: order ${loser.orderId}`)
        const { toHandle } = (await call('GET', '/api/admin/editions', { token: ADMIN })).json
        expect(toHandle).toContainEqual(expect.objectContaining({ id: loser.orderId, status: 'refund', txSignature: `sig-${loser.token}` }))
        expect((await call('POST', `/api/editions/${item}/orders`)).json.code).toBe('sold_out')
    })

    it.each([
        ['a wrong amount', { amount: '1' }],
        ['a wrong currency', { symbol: 'BONK' }],
        ['a wrong currency size', { decimals: 18 }],
        ['a wrong pay link', { paylinkId: 'paylink9999999999999999' }],
        ['a wrong quantity', { quantity: 2 }],
        ['a refund transaction', { transactionType: 'REFUND' }],
        ['a settled but not successful state', { status: 'SETTLED' }]
    ])('%s is not paid: no number, no file, a person looks', async (_name, change) => {
        const order = await buy(await newItem())
        moonpay.pay(order.token, change)
        expect((await status(order)).json).toMatchObject({ state: 'review', copyNumber: null })
        expect((await download(order)).status).toBe(402)
        expect(server.logs()).toContain(`PAYMENT TO CHECK: order ${order.orderId}`)
    })

    it.each(['INITIATED', 'PENDING', 'FAILED', 'CANCELED'])('a %s payment is still waiting', async (state) => {
        const order = await buy(await newItem())
        moonpay.pay(order.token, { status: state })
        expect((await status(order)).json).toMatchObject({ state: 'waiting', copyNumber: null })
    })

    it('a price change after the order was made does not spoil the payment', async () => {
        const item = await newItem()
        const order = await buy(item)
        expect((await putItem(item, { priceUsdc: 9000000 })).status).toBe(200)
        moonpay.pay(order.token)
        expect((await status(order)).json.state).toBe('paid')
    })

    it('MoonPay down: no order is made, and an open order keeps waiting', async () => {
        const item = await newItem()
        const order = await buy(item)
        moonpay.state.down = true
        const refused = await call('POST', `/api/editions/${item}/orders`)
        expect([refused.status, refused.json.code]).toEqual([502, 'payment_unavailable'])
        expect((await status(order)).json.state).toBe('waiting')
    })

    it('however often it is polled, one order asks MoonPay once per gap', async () => {
        const order = await buy(await newItem())
        const before = moonpay.state.asked
        for (let i = 0; i < 8; i += 1) await status(order)
        expect(moonpay.state.asked - before).toBe(1)
    })
})

describe('across a restart, and with time gone by', () => {
    it('finds a payment made while the server was off, once, and lets go of an order nobody paid', async () => {
        const item = await newItem()
        const [paidLate, never, done] = [await buy(item), await buy(item), await buy(item)]
        moonpay.pay(done.token)
        expect((await status(done)).json.copyNumber).toBe(1)
        const { dataRoot } = server
        await server.stop()
        moonpay.pay(paidLate.token)
        const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite')
        const db = new DatabaseSync(path.join(dataRoot, 'di.db'))
        db.prepare('UPDATE edition_orders SET expires_at = ?').run(Date.now() - 1000)
        db.close()
        server = await boot({ dataRoot })
        expect((await status(done)).json.copyNumber).toBe(1)
        expect((await status(never)).json).toMatchObject({ state: 'expired', copyNumber: null })
        expect((await status(paidLate)).json).toMatchObject({ state: 'paid', copyNumber: 2 })
        expect((await status(paidLate)).json.copyNumber).toBe(2)
        expect((await download(never)).status).toBe(402)
    })

    it('two processes on one database never give a number twice', async () => {
        const root = await mkdtemp(path.join(os.tmpdir(), 'dii-editions-race-'))
        roots.push(root)
        const script = path.join(root, 'finish.cjs')
        const src = path.join(SERVER_ROOT, 'src')
        await writeFile(script, `
            const { initDb } = require(${JSON.stringify(path.join(src, 'db.js'))})
            const store = require(${JSON.stringify(path.join(src, 'editions/editionStore.js'))})
            initDb(${JSON.stringify(path.join(root, 'race.db'))})
            const [mode] = process.argv.slice(2)
            if (mode === 'make') {
                const item = store.saveItem({ id: 'cube', title: 'Cube', priceUsdc: 1, editionSize: 25, paylinkId: 'p', fileSha256: 'f', active: true })
                for (let i = 0; i < 40; i += 1) store.createOrder({ orderId: 'o' + i, claim: 'c', item, chargeToken: 't' + i, payUrl: 'u', expiresAt: 0 })
            } else {
                for (let i = 0; i < 40; i += 1) store.finishOrder({ orderId: 'o' + (mode === 'up' ? i : 39 - i), txSignature: 's' })
                console.log(JSON.stringify(Array.from({ length: 40 }, (_, i) => store.getOrder('o' + i))))
            }`)
        const run = (mode) => new Promise((resolve, reject) => {
            const child = spawn(process.execPath, [script, mode], { stdio: ['ignore', 'pipe', 'pipe'] })
            let out = ''
            let err = ''
            child.stdout.on('data', (chunk) => { out += chunk })
            child.stderr.on('data', (chunk) => { err += chunk })
            child.on('exit', (code) => (code ? reject(new Error(err)) : resolve(out)))
        })
        await run('make')
        await Promise.all([run('up'), run('down')])
        const orders = JSON.parse(await run('up'))
        const numbers = orders.filter((o) => o.status === 'paid').map((o) => o.copyNumber).sort((a, b) => a - b)
        expect(numbers).toEqual(Array.from({ length: 25 }, (_, i) => i + 1))
        expect(orders.filter((o) => o.status === 'refund')).toHaveLength(15)
    })
})

describe('nobody comes back to the receipt', () => {
    const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite')
    // Read and changed beside the server, so that no receipt route is asked.
    const inDb = (run) => {
        const db = new DatabaseSync(path.join(server.dataRoot, 'di.db'))
        try { db.exec('PRAGMA busy_timeout = 5000'); return run(db) } finally { db.close() }
    }
    const rowOf = (order) => inDb((db) => db.prepare('SELECT * FROM edition_orders WHERE id = ?').get(order.orderId))
    const makeDue = (order, expiresAt = null) => inDb((db) => db.prepare('UPDATE edition_orders SET next_check_at = 1, expires_at = COALESCE(?, expires_at) WHERE id = ?').run(expiresAt, order.orderId))
    const askedAbout = (order) => moonpay.state.askedFor.filter((asked) => asked === order.token).length

    it('a paid copy is numbered by the server itself, also after a restart, and a stop in mid-question is clean', async () => {
        const item = await newItem()
        const [whileOn, whileOff, unpaid] = [await buy(item), await buy(item), await buy(item)]
        const { dataRoot } = server
        for (const order of [whileOn, whileOff, unpaid]) makeDue(order)
        await server.stop()
        moonpay.pay(whileOff.token)
        server = await boot({ dataRoot, env: { EDITIONS_CHECK_MS: '100' } })
        await vi.waitFor(() => expect(rowOf(whileOff)).toMatchObject({ status: 'paid', copy_number: 1 }), { timeout: 8000 })
        // Unpaid: looked at once, and due again later.
        await vi.waitFor(() => expect(rowOf(unpaid).next_check_at).toBeGreaterThan(Date.now()), { timeout: 8000 })
        expect(askedAbout(unpaid)).toBe(1)

        moonpay.pay(whileOn.token)
        await wait(4100) // past the gap between two questions about one order
        makeDue(whileOn)
        await vi.waitFor(() => expect(rowOf(whileOn)).toMatchObject({ status: 'paid', copy_number: 2 }), { timeout: 8000 })
        // The buyer comes back after all: the same number.
        expect((await status(whileOn)).json).toMatchObject({ state: 'paid', copyNumber: 2 })

        moonpay.state.holdMs = 6000
        makeDue(unpaid)
        await wait(800) // the question is on its way, and MoonPay is slow
        expect(await server.stop()).toBe(0)
        // Nothing half-written: it is still due, for the next start.
        expect(rowOf(unpaid)).toMatchObject({ status: 'open', next_check_at: 1 })
        moonpay.state.holdMs = 0
        server = await boot({ dataRoot })
    }, 60_000)

    it('an expired order is looked at one last time: paid in its last second is numbered, unpaid is let go', async () => {
        const item = await newItem()
        const [lastSecond, never] = [await buy(item), await buy(item)]
        const { dataRoot } = server
        await server.stop()
        moonpay.pay(lastSecond.token)
        for (const order of [lastSecond, never]) makeDue(order, Date.now() - 3 * 60_000)
        server = await boot({ dataRoot, env: { EDITIONS_CHECK_MS: '100' } })
        await vi.waitFor(() => expect(rowOf(lastSecond)).toMatchObject({ status: 'paid', copy_number: 1 }), { timeout: 8000 })
        await vi.waitFor(() => expect(rowOf(never)).toMatchObject({ status: 'open', next_check_at: null }), { timeout: 8000 })
        await wait(1000)
        expect(askedAbout(never)).toBe(1)
        await server.stop()
        server = await boot({ dataRoot })
    }, 60_000)

    it('one run asks about five orders at most, one after the other, and never while another run is going', async () => {
        const root = await mkdtemp(path.join(os.tmpdir(), 'dii-editions-run-'))
        roots.push(root)
        const load = createRequire(import.meta.url)
        const db = load('./db.js')
        const store = load('./editions/editionStore.js')
        const { createEditionService } = load('./editions/editionService.js')
        db.initDb(path.join(root, 'run.db'))
        try {
            const item = store.saveItem({ id: 'cube', title: 'Cube', priceUsdc: 1, editionSize: 25, paylinkId: 'p', fileSha256: 'f', active: true })
            const now = Date.now()
            for (let i = 0; i < 12; i += 1) store.createOrder({ orderId: `o${i}`, claim: 'c', item, chargeToken: `t${i}`, payUrl: 'u', expiresAt: now + 60_000, nextCheckAt: now - 100 + i })
            const asked = []
            let [open, most] = [0, 0]
            const getCharge = async (charge) => {
                asked.push(charge)
                most = Math.max(most, open += 1)
                await wait(5)
                open -= 1
                return {}
            }
            const logger = { info() {}, warn() {}, error() {} }
            const service = createEditionService({ dataDir: root, client: { getCharge }, logger, askGapMs: 0 })
            await Promise.all([service.checkOpenOrders(), service.checkOpenOrders()])
            expect(asked).toEqual(['t0', 't1', 't2', 't3', 't4'])
            for (let i = 0; i < 3; i += 1) await service.checkOpenOrders()
            expect(asked).toHaveLength(12)
            expect(most).toBe(1)
            store.setNextCheck('o0', 1)
            // No keys, or stopping: no questions.
            await createEditionService({ dataDir: root, logger }).checkOpenOrders()
            service.stop()
            await service.checkOpenOrders()
            expect(asked).toHaveLength(12)
        } finally {
            db.closeDb()
        }
    })

    it('asks less often as an order gets older, and stops', () => {
        const { nextCheckAt } = createRequire(import.meta.url)('./editions/editionService.js')
        const minute = 60_000
        const after = (at, seen = { answered: true }) => {
            const next = nextCheckAt({ createdAt: 0, expiresAt: 30 * minute }, { now: at * minute, ...seen })
            return next === null ? null : next / minute - at
        }
        expect([after(1), after(15), after(31), after(32)]).toEqual([0.5, 2, 1, null])
        // MoonPay silent, or a payment still under way: the last look has not happened yet.
        const [silent, pending] = [{ answered: false }, { answered: true, pending: true }]
        expect([after(32, silent), after(32, pending), after(200, silent), after(26 * 60, silent)]).toEqual([10, 10, 60, 60])
        expect([after(26 * 60, pending), after(8 * 24 * 60, silent)]).toEqual([null, null])
    })
})

describe('what is for sale', () => {
    it('only an admin sees or changes it', async () => {
        const item = await newItem()
        for (const [token, expected] of [[null, 401], [EDITOR, 403]]) {
            expect((await putItem(item, { active: false }, token)).status).toBe(expected)
            expect((await call('GET', '/api/admin/editions', { token })).status).toBe(expected)
        }
    })

    it('an inactive or unknown edition is not sold', async () => {
        const item = await newItem({ active: false })
        expect((await call('POST', `/api/editions/${item}/orders`)).json.code).toBe('not_for_sale')
        expect((await call('POST', '/api/editions/nothing-here/orders')).json.code).toBe('not_for_sale')
    })

    it('once a copy is sold, the file and the edition size stay', async () => {
        const item = await newItem()
        const order = await buy(item)
        moonpay.pay(order.token)
        await status(order)
        expect((await putItem(item, { editionSize: 500 })).status).toBe(409)
        const other = await upload(makeGlb({ asset: { version: '2.0' }, scenes: [] }), 'other.glb')
        expect((await putItem(item, { projectId: project, assetId: other.id || other.asset?.id || other.assetId })).status).toBe(409)
        expect((await putItem(item, { active: false })).status).toBe(200)
    })

    it('refuses what is not a whole GLB, and leaves nothing behind', async () => {
        const folder = path.join(server.dataRoot, 'editions')
        const before = await readdir(folder)
        const broken = await upload(Buffer.concat([GLB, Buffer.from('tail')]), 'broken.glb')
        const refused = await putItem('broken-one', { title: 'x', priceUsdc: 1, editionSize: 1, paylinkId: PAYLINK, projectId: project, assetId: broken.id || broken.asset?.id || broken.assetId })
        expect([refused.status, refused.json.code]).toEqual([400, 'bad_glb'])
        expect(await readdir(folder)).toEqual(before)
    })

    it('the private copy has no address, and outlives the original asset', async () => {
        const mine = await upload(makeGlb({ asset: { version: '2.0' }, nodes: [{ name: 'only here' }] }), 'mine.glb')
        const assetId = mine.id || mine.asset?.id || mine.assetId
        const item = await newItem({ assetId })
        const { items } = (await call('GET', '/api/admin/editions', { token: ADMIN })).json
        const name = `${items.find((i) => i.id === item).fileSha256}.glb`
        expect(await readdir(path.join(server.dataRoot, 'editions'))).toContain(name)
        const root = server.url.replace(/\/serverXR$/, '')
        for (const address of [`${server.url}/editions/${name}`, `${root}/editions/${name}`, `${server.url}/data/editions/${name}`, `${server.url}/api/editions/${name}`, `${server.url}/api/editions/${item}`, `${server.url}/api/editions/orders/..%2F..%2F${name}`]) {
            const response = await fetch(address)
            expect(response.status, address).toBeGreaterThanOrEqual(400)
        }
        expect((await call('DELETE', `/api/projects/${project}/assets/${assetId}`, { token: ADMIN })).status).toBeLessThan(300)
        const order = await buy(item)
        moonpay.pay(order.token)
        expect((await download(order)).status).toBe(200)
    })
})

describe('who may call from where', () => {
    const preflight = (pathname, method, headers = '') => fetch(`${server.url}${pathname}`, {
        method: 'OPTIONS', headers: { Origin: 'null', 'Access-Control-Request-Method': method, 'Access-Control-Request-Headers': headers }
    })

    it('a sandboxed shop page can start and follow an order, without credentials', async () => {
        const item = await newItem()
        const start = await preflight(`/api/editions/${item}/orders`, 'POST')
        expect(start.headers.get('access-control-allow-origin')).toBe('*')
        expect(start.headers.get('access-control-allow-credentials')).toBeNull()
        const order = await buy(item)
        const follow = await preflight(`/api/editions/orders/${order.orderId}`, 'GET', 'x-edition-claim')
        expect(follow.headers.get('access-control-allow-headers')).toContain('X-Edition-Claim')
        const seen = await status(order, { headers: { Origin: 'null' } })
        expect(seen.headers.get('access-control-allow-origin')).toBe('*')
        expect(seen.headers.get('access-control-allow-credentials')).toBeNull()
    })

    it('nothing else of it opens to other origins', async () => {
        const order = await buy(await newItem())
        for (const [pathname, method] of [[`/api/editions/orders/${order.orderId}/file`, 'POST'], [`/api/editions/orders/${order.orderId}/receipt`, 'GET'], ['/api/admin/editions', 'GET'], ['/api/admin/editions/figure-1', 'PUT']]) {
            expect((await preflight(pathname, method)).headers.get('access-control-allow-origin'), pathname).toBeNull()
        }
    })

    it('one address cannot start orders without end', async () => {
        const item = await newItem()
        const codes = []
        for (let i = 0; i < 21; i += 1) codes.push((await call('POST', `/api/editions/${item}/orders`)).status)
        expect(codes.filter((code) => code === 201)).toHaveLength(20)
        expect(codes.at(-1)).toBe(429)
    })

    it('the receipt page is the same for every order and lets only its own script run', async () => {
        const real = await call('GET', `/api/editions/orders/${(await buy(await newItem())).orderId}/receipt`)
        const unknown = await call('GET', '/api/editions/orders/nope/receipt')
        expect(real.bytes).toEqual(unknown.bytes)
        expect(real.headers.get('content-security-policy')).toMatch(/default-src 'none'; script-src 'sha256-[^' ]+';/)
        expect(real.headers.get('referrer-policy')).toBe('no-referrer')
    })
})

describe('the keys', () => {
    it('a server without keys says the feature is off', async () => {
        const off = await boot({ env: { MOONPAY_COMMERCE_PUBLIC_KEY: '', MOONPAY_COMMERCE_SECRET_KEY: '' } })
        try {
            const refused = await call('POST', '/api/editions/anything/orders', { base: off.url })
            expect([refused.status, refused.json.code]).toEqual([503, 'editions_off'])
            expect(off.logs()).toContain('[editions] off: no MoonPay Commerce keys')
        } finally {
            await off.stop()
        }
    })

    it('reads them from a private file, and a broken file is named but never quoted', async () => {
        const dir = await mkdtemp(path.join(os.tmpdir(), 'dii-editions-keys-'))
        roots.push(dir)
        const { loadMoonpayKeys } = createRequire(import.meta.url)('./editions/moonpayClient')
        const said = []
        const logger = { warn: (line) => said.push(line) }
        const file = path.join(dir, 'keys.json')
        await writeFile(file, JSON.stringify({ public: 'a', secret: 'b' }))
        expect(loadMoonpayKeys({ MOONPAY_COMMERCE_KEYS_FILE: file }, logger)).toEqual({ publicKey: 'a', secretKey: 'b' })
        await writeFile(file, 'sk-pretend-2222 is not json')
        expect(loadMoonpayKeys({ MOONPAY_COMMERCE_KEYS_FILE: file }, logger)).toBeNull()
        expect(said).toHaveLength(1)
        expect(said[0]).not.toContain('sk-pretend')
    })

    it('are in no answer and no log line, also when MoonPay repeats them in an error', async () => {
        const order = await buy(await newItem())
        moonpay.state.down = true
        await status(order)
        await call('POST', `/api/editions/figure-1/orders`)
        await call('GET', '/api/events', { token: ADMIN })
        const wrongKeys = await boot({ env: { MOONPAY_COMMERCE_SECRET_KEY: 'sk-wrong-3333' }, dataRoot: undefined })
        await wrongKeys.stop()
        const everything = [logs, server.logs(), ...answers].join('\n')
        expect(everything).toContain('MoonPay answered 500')
        for (const key of [PUBLIC_KEY, SECRET_KEY, 'sk-wrong-3333', 'apiKey=']) expect(everything).not.toContain(key)
        // The buyer's secret is in no log either.
        for (const text of [logs, server.logs()]) expect(text).not.toContain(order.claim)
        // Only its hash is in the database.
        const raw = await readFile(path.join(server.dataRoot, 'di.db'))
        const wal = await readFile(path.join(server.dataRoot, 'di.db-wal')).catch(() => Buffer.alloc(0))
        expect(Buffer.concat([raw, wal]).includes(order.claim)).toBe(false)
    })
})

describe('MoonPay on the wire', () => {
    it('a redirect is not followed, and an answer cut off or never finished ends in an error', async () => {
        const { createMoonpayClient } = createRequire(import.meta.url)('./editions/moonpayClient.js')
        const asked = []
        const upstream = http.createServer((req, res) => {
            asked.push(req.url.split('?')[0])
            if (req.url.includes('/elsewhere-1')) { res.writeHead(302, { Location: '/caught' }); res.end(); return }
            res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': '100' })
            res.write('{"token":')
            if (req.url.includes('/cut-short')) setTimeout(() => res.destroy(), 30)
        })
        await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve))
        try {
            const client = createMoonpayClient({
                keys: { publicKey: PUBLIC_KEY, secretKey: SECRET_KEY },
                baseUrl: `http://127.0.0.1:${upstream.address().port}`,
                timeoutMs: 400
            })
            await expect(client.getCharge('elsewhere-1')).rejects.toThrow('MoonPay answered 302')
            expect(asked).toEqual(['/v1/charge/api-key/elsewhere-1'])
            await expect(client.getCharge('cut-short')).rejects.toThrow('MoonPay did not answer')
            await expect(client.getCharge('never-ends')).rejects.toThrow('MoonPay did not answer')
        } finally {
            upstream.closeAllConnections()
            await new Promise((resolve) => upstream.close(resolve))
        }
    })
})
