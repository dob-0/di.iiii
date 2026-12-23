// Editions — a digital file sold in a fixed number of numbered copies.
//
// Two tables (db.js): edition_items, what is for sale; edition_orders, one per
// buyer. No account: a buyer holds a claim secret, shown once, of which only the
// sha256 is kept (the pattern of inviteStore.js).
//
// Order states:
//   open    made, nothing known to be paid
//   paid    paid and numbered: copy_number is this buyer's for good
//   refund  paid after the last copy went: no number, a person gives the money back
//   review  money moved but not what the order asked for: a person looks
//
// The number is given in finishOrder and nowhere else, inside one BEGIN IMMEDIATE
// transaction, so two requests — or two processes — cannot both read "2 sold" and
// both hand out number 3. UNIQUE(item_id, copy_number) is the second lock on it.

const crypto = require('node:crypto')
const { getDb } = require('../db')

const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest('hex')

const sameHash = (a, b) => {
  const bufA = Buffer.from(String(a), 'hex')
  const bufB = Buffer.from(String(b), 'hex')
  return bufA.length === 32 && bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB)
}

const toItem = (row) => row && ({
  id: row.id,
  title: row.title,
  priceUsdc: row.price_usdc,
  editionSize: row.edition_size,
  paylinkId: row.paylink_id,
  fileSha256: row.file_sha256,
  active: !!row.active,
  createdAt: row.created_at,
  updatedAt: row.updated_at
})

const toOrder = (row) => row && ({
  id: row.id,
  itemId: row.item_id,
  claimHash: row.claim_hash,
  chargeToken: row.charge_token,
  payUrl: row.pay_url,
  paylinkId: row.paylink_id,
  priceUsdc: row.price_usdc,
  status: row.status,
  copyNumber: row.copy_number,
  txSignature: row.tx_signature,
  createdAt: row.created_at,
  expiresAt: row.expires_at,
  nextCheckAt: row.next_check_at,
  paidAt: row.paid_at
})

const getItem = (id) => toItem(getDb().prepare('SELECT * FROM edition_items WHERE id = ?').get(String(id))) || null
const listItems = () => getDb().prepare('SELECT * FROM edition_items ORDER BY created_at, id').all().map(toItem)
const countSold = (itemId) => getDb().prepare('SELECT COUNT(copy_number) AS n FROM edition_orders WHERE item_id = ?').get(itemId).n

// Creates or changes an item. Once a copy is out, its file and the edition size
// are what the buyers were promised, so they no longer change.
const saveItem = (item, now = Date.now()) => getDb().transaction(() => {
  const before = getItem(item.id)
  if (before && countSold(item.id) > 0 && (before.fileSha256 !== item.fileSha256 || before.editionSize !== item.editionSize)) {
    throw Object.assign(new Error('Copies are already sold: the file and the edition size stay as they are.'), { status: 409, code: 'already_sold' })
  }
  getDb().prepare(
    `INSERT INTO edition_items (id, title, price_usdc, edition_size, paylink_id, file_sha256, active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET title = excluded.title, price_usdc = excluded.price_usdc, edition_size = excluded.edition_size,
       paylink_id = excluded.paylink_id, file_sha256 = excluded.file_sha256, active = excluded.active, updated_at = excluded.updated_at`
  ).run(item.id, item.title, item.priceUsdc, item.editionSize, item.paylinkId, item.fileSha256, item.active ? 1 : 0, now, now)
  return getItem(item.id)
}, { immediate: true })()

const newOrderKeys = () => ({
  orderId: crypto.randomBytes(12).toString('hex'),
  claim: crypto.randomBytes(32).toString('base64url')
})

// The price and pay link are copied from the item: a later change of the item
// must not turn a right payment into a wrong one.
const createOrder = ({ orderId, claim, item, chargeToken, payUrl, expiresAt, nextCheckAt = null, now = Date.now() }) => {
  getDb().prepare(
    `INSERT INTO edition_orders (id, item_id, claim_hash, charge_token, pay_url, paylink_id, price_usdc, status, created_at, expires_at, next_check_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?)`
  ).run(orderId, item.id, sha256(claim), chargeToken, payUrl, item.paylinkId, item.priceUsdc, now, expiresAt, nextCheckAt)
}

const getOrder = (id) => toOrder(getDb().prepare('SELECT * FROM edition_orders WHERE id = ?').get(String(id))) || null

// The order, only for who holds its claim. Unknown order and wrong claim are the
// same null, so an answer never says which one it was.
const openOrder = (orderId, claim) => {
  if (!orderId || !claim) return null
  const order = getOrder(orderId)
  return order && sameHash(sha256(claim), order.claimHash) ? order : null
}

// The one place a number is given. Idempotent: an order already paid or marked
// for refund comes back as it is. → { order, changed }
const finishOrder = ({ orderId, txSignature, now = Date.now() }) => getDb().transaction(() => {
  const order = getOrder(orderId)
  if (!order) throw new Error('Edition order not found.')
  if (order.status === 'paid' || order.status === 'refund') return { order, changed: false }
  const item = getItem(order.itemId)
  const next = (getDb().prepare('SELECT MAX(copy_number) AS n FROM edition_orders WHERE item_id = ?').get(order.itemId).n || 0) + 1
  const full = next > item.editionSize
  getDb().prepare('UPDATE edition_orders SET status = ?, copy_number = ?, tx_signature = ?, paid_at = ? WHERE id = ?')
    .run(full ? 'refund' : 'paid', full ? null : next, txSignature, now, orderId)
  return { order: getOrder(orderId), changed: true }
}, { immediate: true })()

const markForReview = ({ orderId, txSignature }) => {
  const done = getDb().prepare("UPDATE edition_orders SET status = 'review', tx_signature = ? WHERE id = ? AND status = 'open'").run(txSignature || null, orderId)
  return { order: getOrder(orderId), changed: Number(done.changes) > 0 }
}

// The open orders whose next check by the server itself is due, longest due first.
const listDueOrders = (now, limit) => getDb().prepare("SELECT * FROM edition_orders WHERE status = 'open' AND next_check_at <= ? ORDER BY next_check_at LIMIT ?").all(now, limit).map(toOrder)
const setNextCheck = (orderId, at) => { getDb().prepare('UPDATE edition_orders SET next_check_at = ? WHERE id = ?').run(at, orderId) }

// What a person still has to deal with.
const listOrdersToHandle = () => getDb().prepare("SELECT * FROM edition_orders WHERE status IN ('refund', 'review') ORDER BY created_at").all().map(toOrder)

module.exports = { countSold, createOrder, finishOrder, getItem, getOrder, listDueOrders, listItems, listOrdersToHandle, markForReview, newOrderKeys, openOrder, saveItem, setNextCheck }
