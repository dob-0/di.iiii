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

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite')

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
        EDITIONS_MOONPAY_PER_MINUTE: '100000',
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

// Read and changed beside the server, so that no receipt route is asked.
const inDb = (run) => {
    const db = new DatabaseSync(path.join(server.dataRoot, 'di.db'))
    try { db.exec('PRAGMA busy_timeout = 5000'); return run(db) } finally { db.close() }
}
const rowOf = (order) => inDb((db) => db.prepare('SELECT * FROM edition_orders WHERE id = ?').get(order.orderId))
const accept = (order, token = ADMIN) => call('POST', `/api/admin/editions/orders/${order.orderId}/accept`, { token })
const refunded = (order, note = 'sent back, tx 123', token = ADMIN) => call('POST', `/api/admin/editions/orders/${order.orderId}/refunded`, { token, body: { note } })
const toHandle = async () => (await call('GET', '/api/admin/editions', { token: ADMIN })).json.toHandle.map((order) => order.id)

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
    moonpay.state.paylink = {}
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
        const { json } = await call('GET', '/api/admin/editions', { token: ADMIN })
        expect(json.toHandle).toContainEqual(expect.objectContaining({ id: loser.orderId, status: 'refund', txSignature: `sig-${loser.token}` }))
        expect((await call('POST', `/api/editions/${item}/orders`)).json.code).toBe('sold_out')
    })

    it.each([
        ['half the price', { amount: '2500000' }],
        ['one unit under 95 %', { amount: '4749999' }],
        ['an amount that is not a whole number', { amount: '5000000.5' }],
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

    it.each([
        ['less 2 % fee, the standard', {}, '4900000', '100000'],
        ['less 1 %, as in a sample of theirs', { paid: 5000000, amount: '4950000' }, '4950000', '100000'],
        ['the exact price', { amount: '5000000' }, '5000000', '100000'],
        ['one unit over', { amount: '5000001' }, '5000001', '100000'],
        ['95 % to the unit', { amount: '4750000' }, '4750000', '100000']
    ])('%s is paid, and what arrived is kept with the order', async (_name, change, received, fee) => {
        const order = await buy(await newItem())
        moonpay.pay(order.token, change)
        expect((await status(order)).json).toMatchObject({ state: 'paid', copyNumber: 1 })
        expect(rowOf(order)).toMatchObject({ received_amount: received, reported_fee: fee })
    })

    it('counts in whole units, also for the smallest and the largest price', () => {
        const { readCharge } = createRequire(import.meta.url)('./editions/moonpayClient.js')
        const read = (priceUsdc, amount) => readCharge({ token: 't', paylink: { id: 'p' }, paylinkTx: { fee: 'x', meta: {
            amount, transactionStatus: 'SUCCESS', transactionSignature: 's', currency: { symbol: 'USDC', decimals: 6 }
        } } }, { token: 't', paylinkId: 'p', priceUsdc }).result
        expect([read(1, '1'), read(1, '0'), read(20000, 19800), read(20000, '19000'), read(20000, '18999')]).toEqual(['paid', 'mismatch', 'paid', 'paid', 'mismatch'])
        expect([read(1e12, '950000000000'), read(1e12, '949999999999'), read(20000, undefined), read(20000, '-5')]).toEqual(['paid', 'mismatch', 'mismatch', 'mismatch'])
    })

    it.each(['INITIATED', 'PENDING', 'FAILED', 'CANCELED'])('a %s payment is still waiting', async (state) => {
        const order = await buy(await newItem())
        moonpay.pay(order.token, { status: state })
        expect((await status(order)).json).toMatchObject({ state: 'waiting', copyNumber: null })
    })

    it('a price change after the order was made does not spoil the payment', async () => {
        const item = await newItem()
        const order = await buy(item)
        moonpay.state.paylink = { price: '9000000' }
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
        // Nobody knows whether it is paid, so it does not say "not paid".
        const file = await download(order)
        expect([file.status, file.json.code]).toEqual([503, 'payment_unknown'])
    })

    it('however often it is polled, one order asks MoonPay once per gap', async () => {
        const order = await buy(await newItem())
        const before = moonpay.state.asked
        for (let i = 0; i < 8; i += 1) await status(order)
        expect(moonpay.state.asked - before).toBe(1)
    })
})

describe('an order that waits for a person', () => {
    const inReview = async (item) => {
        const order = await buy(item)
        moonpay.pay(order.token, { amount: '2500000' })
        expect((await status(order)).json.state).toBe('review')
        return order
    }

    it('accepted: the next number, the file, off the list, written down with its time, once', async () => {
        const item = await newItem()
        const first = await buy(item)
        moonpay.pay(first.token)
        await status(first)
        const order = await inReview(item)
        expect(await toHandle()).toContain(order.orderId)
        const done = await accept(order)
        expect(done.status).toBe(200)
        expect(done.json.order).toMatchObject({ status: 'paid', copyNumber: 2, handledAction: 'accepted', receivedAmount: '2500000' })
        expect(Math.abs(done.json.order.handledAt - Date.now())).toBeLessThan(10_000)
        expect(done.bytes.toString()).not.toMatch(/claim|chargeToken|payUrl/i)
        expect((await status(order)).json).toMatchObject({ state: 'paid', copyNumber: 2 })
        expect((await download(order)).status).toBe(200)
        expect(await toHandle()).not.toContain(order.orderId)
        const again = [await accept(order), await refunded(order)]
        expect(again.map((answer) => [answer.status, answer.json.code])).toEqual([[409, 'not_waiting'], [409, 'not_waiting']])
        expect(rowOf(order)).toMatchObject({ status: 'paid', copy_number: 2, handled_action: 'accepted', handled_note: null })
    })

    it('two accepts at the same moment give one number', async () => {
        const order = await inReview(await newItem())
        const codes = (await Promise.all([accept(order), accept(order), refunded(order)])).map((answer) => answer.status).sort()
        expect(codes).toEqual([200, 409, 409])
    })

    it('sold out stays sold out: accept is refused, close as refunded works, for both states', async () => {
        const item = await newItem({ editionSize: 1 })
        const review = await inReview(item)
        const [winner, late] = [await buy(item), await buy(item)]
        for (const order of [winner, late]) { moonpay.pay(order.token); await status(order) }
        for (const order of [review, late]) {
            const refused = await accept(order)
            expect([refused.status, refused.json.code]).toEqual([409, 'sold_out'])
            expect(await toHandle()).toContain(order.orderId)
            expect(rowOf(order).handled_at).toBeNull()
            expect((await refunded(order, ' ')).json.code).toBe('bad_note')
            expect((await refunded(order, 'x'.repeat(301))).json.code).toBe('bad_note')
            const closed = await refunded(order)
            expect(closed.json.order).toMatchObject({ status: 'refunded', copyNumber: null, handledAction: 'refunded', handledNote: 'sent back, tx 123', handledAt: expect.any(Number) })
            expect((await status(order)).json).toMatchObject({ state: 'refunded', copyNumber: null })
            expect((await status(order)).bytes.toString()).not.toContain('tx 123')
            expect((await download(order)).status).toBe(402)
            expect(await toHandle()).not.toContain(order.orderId)
            expect((await refunded(order)).json.code).toBe('not_waiting')
            expect((await accept(order)).json.code).toBe('not_waiting')
        }
    })

    it('closed while a question about it is on its way: it stays closed', async () => {
        const order = await inReview(await newItem())
        // The payment reads as right by now, and the answer is slow.
        moonpay.pay(order.token)
        inDb((db) => db.prepare("UPDATE edition_orders SET status = 'open' WHERE id = ?").run(order.orderId))
        const { dataRoot } = server
        await server.stop()
        server = await boot({ dataRoot })
        moonpay.state.holdMs = 1500
        const asking = status(order)
        await wait(500)
        inDb((db) => db.prepare("UPDATE edition_orders SET status = 'review' WHERE id = ?").run(order.orderId))
        expect((await refunded(order)).status).toBe(200)
        expect((await asking).json).toMatchObject({ state: 'refunded', copyNumber: null })
        const before = moonpay.state.asked
        expect((await status(order)).json.state).toBe('refunded')
        expect(moonpay.state.asked).toBe(before)
    })

    it('an open, a paid and an unknown order are refused, and only an admin may', async () => {
        const item = await newItem()
        const [open, paid] = [await buy(item), await buy(item)]
        moonpay.pay(paid.token)
        await status(paid)
        for (const order of [open, paid]) expect([(await accept(order)).json.code, (await refunded(order)).json.code]).toEqual(['not_waiting', 'not_waiting'])
        expect((await accept({ orderId: 'ffffffffffffffffffffffff' })).status).toBe(404)
        const order = await inReview(item)
        for (const [token, expected] of [[null, 401], [EDITOR, 403]]) {
            expect((await accept(order, token)).status).toBe(expected)
            expect((await refunded(order, 'x', token)).status).toBe(expected)
        }
        expect(rowOf(order).status).toBe('review')
    })

    it('the contact is told only where something went wrong', async () => {
        const item = await newItem({ contact: 'shop@example.com' })
        const [waiting, review] = [await buy(item), await inReview(item)]
        expect((await status(waiting)).json.contact).toBeUndefined()
        expect((await status(review)).json.contact).toBe('shop@example.com')
        await refunded(review)
        expect((await status(review)).json.contact).toBe('shop@example.com')
        inDb((db) => db.prepare('UPDATE edition_orders SET expires_at = 1 WHERE id = ?').run(waiting.orderId))
        expect((await status(waiting)).json).toMatchObject({ state: 'expired', contact: 'shop@example.com' })
    })
})

describe('at most so many calls to MoonPay a minute', () => {
    it('orders, receipts, the timer and an admin share one count; over it nothing is asked and nothing is lost', async () => {
        const item = await newItem()
        const { dataRoot } = server
        await server.stop()
        server = await boot({ dataRoot, env: { EDITIONS_MOONPAY_PER_MINUTE: '3', EDITIONS_CHECK_MS: '100' } })
        try {
            const order = await buy(item) // 1
            expect((await status(await buy(item))).json.state).toBe('waiting') // 2 and 3
            moonpay.pay(order.token)
            const before = moonpay.state.requests.length
            inDb((db) => db.prepare('UPDATE edition_orders SET next_check_at = 1 WHERE id = ?').run(order.orderId))
            await vi.waitFor(() => expect(server.logs()).toContain('not asked: 3 calls to MoonPay in this minute already'), { timeout: 5000 })
            expect((await status(order)).json.state).toBe('waiting')
            expect((await download(order)).json.code).toBe('payment_unknown')
            expect((await putItem(item)).json.code).toBe('paylink_unchecked')
            expect((await call('POST', `/api/editions/${item}/orders`)).json.code).toBe('payment_unavailable')
            expect(moonpay.state.requests).toHaveLength(before)
            // Still due, so the timer has it as soon as there is room.
            expect(rowOf(order)).toMatchObject({ status: 'open', next_check_at: 1 })
            await server.stop()
            server = await boot({ dataRoot, env: { EDITIONS_CHECK_MS: '100' } })
            await vi.waitFor(() => expect(rowOf(order)).toMatchObject({ status: 'paid', copy_number: 1 }), { timeout: 8000 })
        } finally {
            await server.stop()
            server = await boot({ dataRoot })
        }
    }, 60_000)

    // The real service, client and store on a clock the test moves: `second()` is one
    // second in which a quarter of the open pages poll, as a page does every 4 s.
    const onClock = async (run) => {
        const root = await mkdtemp(path.join(os.tmpdir(), 'dii-editions-clock-'))
        roots.push(root)
        const load = createRequire(import.meta.url)
        const db = load('./db.js')
        const store = load('./editions/editionStore.js')
        const { createMoonpayClient } = load('./editions/moonpayClient.js')
        const { createEditionService } = load('./editions/editionService.js')
        db.initDb(path.join(root, 'clock.db'))
        let now = Date.now()
        const clock = vi.spyOn(Date, 'now').mockImplementation(() => now)
        try {
            store.saveItem({ id: 'cube', title: 'Cube', priceUsdc: 5000000, editionSize: 500, paylinkId: PAYLINK, fileSha256: 'f', active: true })
            const client = createMoonpayClient({ keys: { publicKey: PUBLIC_KEY, secretKey: SECRET_KEY }, baseUrl: moonpay.base })
            const calls = []
            const counted = Object.fromEntries(Object.entries(client).map(([name, ask]) => [name, async (...args) => {
                const answer = await ask(...args).catch((error) => { if (!error.overCap) calls.push({ name, at: now, about: args[0] }); throw error })
                calls.push({ name, at: now, about: args[0] })
                return answer
            }]))
            const service = createEditionService({ dataDir: root, client: counted, logger: { info() {}, warn() {}, error() {} } })
            const pages = []
            const start = async () => {
                const { receiptUrl } = await service.startOrder({ itemId: 'cube', receiptUrlOf: (orderId) => `http://shop.example/${orderId}` })
                pages.push(receiptUrl.split('/').pop().split('#')[0])
                return pages.at(-1)
            }
            let ticks = 0
            const second = async () => {
                now += 1000
                ticks += 1
                await Promise.all(pages.filter((_, i) => (i + ticks) % 4 === 0).map((id) => service.view(store.getOrder(id))))
                if (ticks % 15 === 0) await service.checkOpenOrders()
            }
            await run({ service, store, calls, start, second, pass: (ms) => { now += ms }, time: () => now })
        } finally {
            clock.mockRestore()
            db.closeDb()
        }
    }

    it.each([8, 20, 60])('%i open receipt pages do not keep one of 12 new buyers out', (count) => onClock(async ({ calls, start, second, pass, time }) => {
        for (let i = 0; i < count; i += 1) { await start(); pass(2000) }
        for (let i = 0; i < 60; i += 1) await second()
        const from = time()
        for (let i = 0; i < 60; i += 1) {
            if (i % 5 === 0) await start() // throws when it is refused
            await second()
        }
        const lastMinute = calls.filter((one) => one.at > from - 1000 && one.at < from + 59_000)
        expect(lastMinute.filter((one) => one.name === 'createCharge')).toHaveLength(12)
        expect(lastMinute.filter((one) => one.name === 'getCharge').length).toBeLessThanOrEqual(35)
        expect(lastMinute.length).toBeLessThanOrEqual(60)
    }))

    it('ten tabs on one order are one question every 15 s, and one a minute after ten minutes', () => onClock(async ({ service, store, calls, start, pass }) => {
        const id = await start()
        const asked = () => calls.filter((one) => one.name === 'getCharge').length
        const tabs = async (seconds) => {
            const before = asked()
            for (let i = 0; i < seconds; i += 1) {
                await Promise.all(Array.from({ length: 10 }, () => service.view(store.getOrder(id))))
                pass(1000)
            }
            return asked() - before
        }
        expect(await tabs(15)).toBe(1)
        expect(await tabs(45)).toBe(3)
        pass(10 * 60_000)
        expect(await tabs(120)).toBe(2)
    }))

    it('with 8 pages waiting, a payment is seen within 30 s', () => onClock(async ({ store, start, second }) => {
        for (let i = 0; i < 8; i += 1) await start()
        for (let i = 0; i < 70; i += 1) await second()
        const id = await start()
        for (let i = 0; i < 5; i += 1) await second()
        moonpay.pay(store.getOrder(id).chargeToken)
        let seconds = 0
        while (store.getOrder(id).status !== 'paid' && seconds < 90) { await second(); seconds += 1 }
        expect(seconds).toBeLessThanOrEqual(30)
    }))

    it('a slow MoonPay does not hold the receipt page up, and its answer is kept', async () => {
        const order = await buy(await newItem())
        moonpay.pay(order.token)
        moonpay.state.holdMs = 5000
        const began = Date.now()
        expect((await status(order)).json.state).toBe('waiting')
        expect(Date.now() - began).toBeLessThan(4500)
        await vi.waitFor(() => expect(rowOf(order).status).toBe('paid'), { timeout: 8000 })
        expect((await status(order)).json).toMatchObject({ state: 'paid', copyNumber: 1 })
    })

    it('is 60 unless said otherwise, and there is room again a minute later', async () => {
        const { createMoonpayClient } = createRequire(import.meta.url)('./editions/moonpayClient.js')
        const client = createMoonpayClient({ keys: { publicKey: PUBLIC_KEY, secretKey: SECRET_KEY }, baseUrl: moonpay.base })
        const clock = vi.spyOn(Date, 'now')
        try {
            clock.mockReturnValue(1_000_000)
            for (let i = 0; i < 60; i += 1) await client.getPaylink(PAYLINK)
            await expect(client.getPaylink(PAYLINK)).rejects.toMatchObject({ overCap: true })
            clock.mockReturnValue(1_059_999)
            await expect(client.getCharge('any-charge')).rejects.toMatchObject({ overCap: true })
            clock.mockReturnValue(1_060_000)
            expect((await client.getPaylink(PAYLINK)).id).toBe(PAYLINK)
        } finally {
            clock.mockRestore()
        }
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

    it('a database made by the first build of this feature still opens, with its orders', async () => {
        const root = await mkdtemp(path.join(os.tmpdir(), 'dii-editions-old-'))
        roots.push(root)
        const file = path.join(root, 'old.db')
        const old = new DatabaseSync(file)
        old.exec(`CREATE TABLE edition_items (id TEXT PRIMARY KEY, title TEXT NOT NULL, price_usdc INTEGER NOT NULL, edition_size INTEGER NOT NULL,
                paylink_id TEXT NOT NULL, file_sha256 TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
            CREATE TABLE edition_orders (id TEXT PRIMARY KEY, item_id TEXT NOT NULL REFERENCES edition_items(id), claim_hash TEXT NOT NULL,
                charge_token TEXT NOT NULL UNIQUE, pay_url TEXT NOT NULL, paylink_id TEXT NOT NULL, price_usdc INTEGER NOT NULL,
                status TEXT NOT NULL DEFAULT 'open', copy_number INTEGER, tx_signature TEXT, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, paid_at INTEGER);
            INSERT INTO edition_items VALUES ('cube', 'Cube', 1, 25, 'p', 'f', 1, 1, 1);
            INSERT INTO edition_orders VALUES ('o1', 'cube', 'c', 't', 'u', 'p', 1, 'review', NULL, NULL, 1, 1, NULL);`)
        old.close()
        const load = createRequire(import.meta.url)
        const db = load('./db.js')
        const store = load('./editions/editionStore.js')
        db.initDb(file)
        try {
            expect(store.acceptOrder({ orderId: 'o1' })).toMatchObject({ status: 'paid', copyNumber: 1, handledAction: 'accepted', receivedAmount: null })
            expect(store.getItem('cube').contact).toBeNull()
        } finally {
            db.closeDb()
        }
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
        await wait(15_100) // past the gap between two questions about one order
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

    const usdc = { symbol: 'USDC', decimals: 6 }
    const features = { canChangePrice: false, shouldRedirectOnSuccess: true }
    it.each([
        ['another price', { price: '4000000' }, 400, 'it costs 4 USDC and this edition 5 USDC'],
        ['another currency', { pricingCurrency: { symbol: 'EUR', decimals: 2 } }, 400, 'priced in EUR'],
        ['another currency paid out', { recipients: [{ currency: usdc }, { currency: { symbol: 'SOL', decimals: 9 } }] }, 400, 'pays out in SOL'],
        ['a price the buyer may change', { features: { ...features, canChangePrice: true } }, 400, 'price is not fixed'],
        ['no redirect', { features: { ...features, shouldRedirectOnSuccess: false } }, 400, 'redirect after payment is switched off'],
        ['an unknown pay link', { status: 404 }, 400, 'does not know this pay link'],
        ['an answer without the features', { features: undefined }, 502, 'does not show'],
        ['no answer', { status: 500 }, 502, 'did not answer']
    ])('with keys, %s refuses the sale and saves nothing', async (_name, paylink, expected, words) => {
        const item = await newItem({ active: false })
        const before = moonpay.state.requests.length
        moonpay.state.paylink = paylink
        const refused = await putItem(item, { active: true, title: 'Changed' })
        expect(refused.status).toBe(expected)
        expect(refused.json.error).toContain(words)
        expect(refused.json.error).toContain('Nothing was saved')
        const asked = moonpay.state.requests.slice(before)
        expect(asked).toHaveLength(1)
        for (const key of [PUBLIC_KEY, SECRET_KEY]) expect(asked[0]).not.toContain(key)
        const { items } = (await call('GET', '/api/admin/editions', { token: ADMIN })).json
        expect(items.find((one) => one.id === item)).toMatchObject({ active: false, title: 'Test Cube' })
        // Off sale it takes no money: that can always be saved.
        expect((await putItem(item, { active: false })).status).toBe(200)
        expect(moonpay.state.requests).toHaveLength(before + 1)
    })

    it('the contact is an email or an https address, or none', async () => {
        const item = await newItem({ active: false })
        const contactOf = async (contact) => { const answer = await putItem(item, { contact }); return answer.status === 200 ? answer.json.item.contact : answer.json.code }
        expect(await contactOf('shop@example.com')).toBe('shop@example.com')
        expect((await putItem(item, { title: 'Other' })).json.item.contact).toBe('shop@example.com')
        expect(await contactOf('https://example.com/help')).toBe('https://example.com/help')
        for (const bad of ['http://example.com', 'javascript:alert(1)', 'https://a:b@example.com', 'shop@example', 'a@b.c?bcc=d@e.f', 'call me', `https://example.com/${'x'.repeat(200)}`]) expect(await contactOf(bad), bad).toBe('bad_item')
        expect(await contactOf('')).toBeNull()
    })

    it('refuses what is not a whole GLB, and leaves nothing behind', async () => {
        const folder = path.join(server.dataRoot, 'editions')
        const before = await readdir(folder)
        const broken = await upload(Buffer.concat([GLB, Buffer.from('tail')]), 'broken.glb')
        const refused = await putItem('broken-one', { title: 'x', priceUsdc: 5000000, editionSize: 1, paylinkId: PAYLINK, projectId: project, assetId: broken.id || broken.asset?.id || broken.assetId })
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

    it('half a file address is refused, and the edition keeps its file', async () => {
        const item = await newItem()
        for (const half of [{ projectId: project }, { assetId: asset }, { projectId: '', assetId: asset }, { projectId: project, assetId: 7 }]) {
            const refused = await putItem(item, half)
            expect([refused.status, refused.json.error], JSON.stringify(half)).toEqual([400, 'projectId and assetId: give both, or neither to keep the file.'])
        }
        expect((await putItem(item, { title: 'Same file' })).status).toBe(200)
    })

    it('one address starts thirty orders in ten minutes, and another address still gets through', async () => {
        const item = await newItem()
        for (let i = 0; i < 30; i += 1) await buy(item)
        const next = await call('POST', `/api/editions/${item}/orders`)
        expect([next.status, next.json.error]).toEqual([429, 'Too many orders from here, try again in some minutes.'])
        const elsewhere = await call('POST', `/api/editions/${item}/orders`, { headers: { 'X-Forwarded-For': '10.9.9.9' } })
        expect(elsewhere.status).toBe(201)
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
            // And an edition can be made ready there, with nobody to ask about its pay link.
            const space = await call('POST', '/api/spaces', { token: ADMIN, base: off.url, body: { label: 'Shop', slug: 'shop' } })
            expect(space.status).toBe(201)
            const made = await call('POST', '/api/spaces/shop/projects', { token: ADMIN, base: off.url, body: { title: 'Models' } })
            const form = new FormData()
            form.append('asset', new Blob([GLB]), 'figure.glb')
            const there = made.json?.project?.id || made.json?.id
            const put = await (await fetch(`${off.url}/api/projects/${there}/assets`, { method: 'POST', headers: { Authorization: `Bearer ${ADMIN}` }, body: form })).json()
            const before = moonpay.state.requests.length
            const saved = await call('PUT', '/api/admin/editions/ready', { token: ADMIN, base: off.url, body: { title: 'x', priceUsdc: 1, editionSize: 1, paylinkId: PAYLINK, projectId: there, assetId: put.id || put.asset?.id || put.assetId, active: true } })
            expect(saved.status).toBe(201)
            expect(moonpay.state.requests).toHaveLength(before)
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
