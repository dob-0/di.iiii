// @vitest-environment node

import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { closeDb, getDb, initDb } = require('../db.js')
const openCalls = require('../openCallStore.js')
const { createSpaceStore } = require('../spaceStore.js')
const { readOrder } = require('./orderForm.js')
const store = require('./orderStore.js')

const PIC = 'data:image/webp;base64,UklGRg=='

const makeSpace = (id, change = {}) => {
  const row = { isPublic: 1, kind: 'normal', deletedAt: null, ...change }
  getDb().prepare(`INSERT INTO spaces (id, label, is_public, kind, deleted_at, created_at, updated_at, last_touched_at)
    VALUES (?, ?, ?, ?, ?, 1, 1, 1)`).run(id, id, row.isPublic, row.kind, row.deletedAt)
}
const openSpace = (id, change) => {
  makeSpace(id, change)
  store.setOrdersOpen(id, true)
}
let made = 0
const send = (spaceId, body = {}) => {
  made += 1
  return store.addOrder(spaceId, readOrder({ code: `CODE-${made}`, items: [{ name: 'Fox', count: 1 }], ...body }))
}
const refusalOf = (run) => {
  try { run() } catch (error) { return { status: error.status, code: error.code, message: error.message } }
  return null
}

beforeEach(() => { initDb(':memory:') })
afterEach(() => { closeDb() })

describe('keeping orders', () => {
  it('has no place for a person: these columns and no others', () => {
    const columns = getDb().prepare("SELECT name FROM pragma_table_info('space_orders')").all().map(({ name }) => name)
    expect(columns).toEqual(['id', 'space_id', 'number', 'code', 'payload', 'status', 'created_at', 'updated_at'])
  })

  it('takes them only for a public, normal space that is not in the trash, with orders switched on', () => {
    openSpace('shop')
    makeSpace('off')
    openSpace('private', { isPublic: 0 })
    openSpace('trashed', { deletedAt: 5 })
    openSpace('sandbox-x', { kind: 'sandbox' })
    openSpace('shared', { kind: 'global' })
    expect(send('shop')).toBe(1)
    const noes = ['off', 'private', 'trashed', 'sandbox-x', 'shared', 'nowhere'].map((id) => refusalOf(() => send(id)))
    expect(new Set(noes.map((no) => JSON.stringify(no)))).toEqual(new Set([JSON.stringify({
      status: 404, code: 'no_orders_here', message: 'Orders cannot be sent here.'
    })]))
    expect(getDb().prepare('SELECT COUNT(*) AS n FROM space_orders').get().n).toBe(1)
  })

  it('counts up per space and never gives the number of a deleted order again, its code yes', () => {
    openSpace('shop')
    openSpace('other')
    expect([send('shop'), send('shop', { code: 'FOX-1234' }), send('other')]).toEqual([1, 2, 1])
    const [newest] = store.listOrders('shop').orders
    expect(store.deleteOrder('other', newest.id)).toBe(false)
    expect(store.deleteOrder('shop', newest.id)).toBe(true)
    expect(store.deleteOrder('shop', newest.id)).toBe(false)
    expect(send('shop', { code: 'FOX-1234' })).toBe(3)
    store.setOrdersOpen('shop', false)
    store.setOrdersOpen('shop', true)
    expect(send('shop')).toBe(4)
  })

  it('keeps one order for one code, per space, and never writes over the first', () => {
    openSpace('shop')
    openSpace('other')
    const red = { code: 'FOX-1234', items: [{ name: 'Fox', count: 1, colors: ['#cc3333'], pictures: [PIC] }], total: 3000, currency: 'AMD' }
    expect([send('shop', red), send('shop', red), send('shop', { ...red, code: 'FOX-1235' })]).toEqual([1, 1, 2])
    // The same order with its fields in another order, and an empty one written out.
    expect(send('shop', { currency: 'AMD', total: 3000, items: [{ pictures: [PIC], price: null, colors: ['#cc3333'], count: 1, name: 'Fox' }], code: 'FOX-1234' })).toBe(1)
    expect(send('other', { code: 'FOX-1234', items: [{ name: 'Bear', count: 9 }] })).toBe(1)
    for (const change of [{ total: 1 }, { currency: 'EUR' }, { items: [{ ...red.items[0], count: 2 }] }, { items: [{ ...red.items[0], pictures: [] }] }]) {
      expect(refusalOf(() => send('shop', { ...red, ...change }))).toEqual({
        status: 409, code: 'code_used', message: 'The code FOX-1234 already belongs to another order. Please open the page again to get a new one.'
      })
    }
    const [, first] = store.listOrders('shop').orders
    expect(store.getOrder('shop', first.id)).toMatchObject({ ...red, items: [{ ...red.items[0], price: null }], number: 1, status: 'new' })
  })

  it('stops at 2000 orders in one space, but still knows an order it has', () => {
    openSpace('shop')
    send('shop', { code: 'FOX-1234' })
    const add = getDb().prepare("INSERT INTO space_orders (id, space_id, number, code, payload, created_at, updated_at) VALUES (?, 'shop', ?, ?, '{}', 1, 1)")
    getDb().transaction(() => { for (let n = 2; n <= store.MAX_ORDERS; n += 1) add.run(`o${n}`, n, `O-${n}`) })()
    expect(refusalOf(() => send('shop'))).toMatchObject({ status: 409, code: 'full' })
    expect(send('shop', { code: 'FOX-1234' })).toBe(1)
    expect(store.countOrders('shop')).toBe(2000)
  })
})

describe('reading orders', () => {
  it('lists newest first, 200 at a time, and counts every status', () => {
    openSpace('shop')
    for (let n = 0; n < 205; n += 1) send('shop')
    const first = store.listOrders('shop')
    expect(first.orders).toHaveLength(store.PAGE_SIZE)
    expect(first.orders[0].number).toBe(205)
    const second = store.listOrders('shop', { before: first.before })
    expect(second.orders.map((order) => order.number)).toEqual([5, 4, 3, 2, 1])
    expect(second.before).toBeNull()
    expect(store.setStatus('shop', first.orders[0].id, 'done')).toBe(true)
    expect(store.countByStatus('shop')).toEqual({ new: 204, working: 0, done: 1, cancelled: 0 })
    expect(store.listOrders('shop', { status: 'done' }).orders.map((order) => order.number)).toEqual([205])
  })

  it('says in the list how many pictures an item has; one order has them', () => {
    openSpace('shop')
    send('shop', { items: [{ name: 'Fox', count: 1, pictures: [PIC, PIC] }, { name: 'Bear', count: 2 }] })
    const [listed] = store.listOrders('shop').orders
    expect(listed.items).toEqual([{ name: 'Fox', count: 1, price: null, colors: [], pictureCount: 2 }, { name: 'Bear', count: 2, price: null, colors: [], pictureCount: 0 }])
    expect(store.getOrder('shop', listed.id).items.map((item) => item.pictures)).toEqual([[PIC, PIC], []])
    expect(store.getOrder('other', listed.id)).toBeNull()
  })

  it('changes the status, to one of the four, only through the space of the order', () => {
    openSpace('shop')
    send('shop')
    const [{ id }] = store.listOrders('shop').orders
    expect(store.setStatus('shop', id, 'working')).toBe(true)
    for (const status of ['accepted', '', undefined, null, ['done']]) expect(refusalOf(() => store.setStatus('shop', id, status))).toMatchObject({ status: 400, code: 'bad_status' })
    expect(store.setStatus('other', id, 'done')).toBe(false)
    expect(store.getOrder('shop', id).status).toBe('working')
  })
})

describe('orders and the space they belong to', () => {
  it('goes with the row of the space: a new space under the same name starts with none', () => {
    openSpace('shop')
    send('shop')
    getDb().prepare("DELETE FROM spaces WHERE id = 'shop'").run()
    makeSpace('shop')
    expect(store.countOrders('shop')).toBe(0)
    expect(store.ordersOpen('shop')).toBe(false)
    store.setOrdersOpen('shop', true)
    expect(send('shop')).toBe(1)
  })

  describe('in the space store', () => {
    const DAY = 24 * 60 * 60 * 1000
    let spacesDir
    let spaces
    beforeEach(() => {
      spacesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'spaceorders-'))
      spaces = createSpaceStore({ spacesDir, blankScene: { objects: [] }, defaultTtlMs: 30 * DAY, log: { info: () => {} } })
    })
    afterEach(() => { fs.rmSync(spacesDir, { recursive: true, force: true }) })

    it('go along when the space gets a new id, with the switch and the count', async () => {
      openSpace('shop')
      send('shop')
      send('shop')
      await spaces.moveSpace('shop', 'new-shop')
      expect(store.listOrders('new-shop').orders.map((order) => order.number)).toEqual([2, 1])
      expect(store.countOrders('shop')).toBe(0)
      expect(send('new-shop')).toBe(3)
    })

    it('keep an idle space from being cleared away', async () => {
      openSpace('shop')
      send('shop')
      makeSpace('empty')
      getDb().prepare('UPDATE spaces SET is_public = 0, last_touched_at = ?').run(Date.now() - 40 * DAY)
      expect(await spaces.pruneSpaces()).toEqual(['empty'])
      expect(spaces.listSweepLog().find((entry) => entry.spaceId === 'shop')).toMatchObject({ action: 'skipped', reason: 'holds 1 order(s)' })
    })

    it('are counted before the space is deleted, stay in the trash with it and go when it goes for good', async () => {
      openSpace('shop')
      makeSpace('empty')
      send('shop')
      send('shop')
      expect(await spaces.spaceFootprint('shop')).toMatchObject({ orders: 2 })
      expect(await spaces.spaceFootprint('empty')).toMatchObject({ orders: 0 })
      await spaces.trashSpace('shop')
      await spaces.trashSpace('empty')
      const inTrash = (await spaces.listTrashedSpaces()).map((space) => [space.id, space.orderCount])
      expect(Object.fromEntries(inTrash)).toEqual({ shop: 2, empty: 0 })
      expect(store.countOrders('shop')).toBe(2)
      await spaces.purgeTrashedSpace('shop')
      expect(getDb().prepare('SELECT (SELECT COUNT(*) FROM space_orders) + (SELECT COUNT(*) FROM space_order_settings) AS n').get().n).toBe(0)
    })
  })

  it('keeps apart from open calls, also a call with the name of the space', () => {
    openSpace('shop')
    openCalls.createApplication({ callId: 'shop', name: 'Old Entry', email: 'old@example.com', payload: {} })
    expect(store.listOrders('shop').orders).toEqual([])
    send('shop')
    expect(openCalls.listApplications({ callId: 'shop' }).map((entry) => entry.name)).toEqual(['Old Entry'])
    expect(openCalls.listCalls().map((call) => call.callId)).toEqual(['shop'])
  })
})
