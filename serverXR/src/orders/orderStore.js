// The orders of a space, row by row. What one may hold: orderForm.js. Who may
// send, read or change one: orderRights.js and routes/orderRoutes.js. The tables:
// db.js, space_orders and space_order_settings.
const crypto = require('node:crypto')
const { getDb } = require('../db')
const { notTaking, refusal } = require('./orderForm')

const ORDER_STATUSES = Object.freeze(['new', 'working', 'done', 'cancelled'])
const MAX_ORDERS = 2000 // kept per space
const PAGE_SIZE = 200

const takesOrders = (spaceId) => Boolean(getDb().prepare(`
  SELECT 1 FROM spaces s JOIN space_order_settings o ON o.space_id = s.id
  WHERE s.id = ? AND s.deleted_at IS NULL AND s.is_public = 1 AND s.kind = 'normal' AND o.open = 1
`).get(String(spaceId)))

const countOrders = (spaceId) =>
  getDb().prepare('SELECT COUNT(*) AS n FROM space_orders WHERE space_id = ?').get(String(spaceId)).n

/**
 * Keeps an order and answers its number. The same order sent again with its code:
 * the same number, kept once. Another order under that code is refused: a yes
 * would let the visitor believe that it is here.
 */
const addOrder = (spaceId, { code, payload }, now = Date.now()) => {
  const db = getDb()
  return db.transaction(() => {
    if (!takesOrders(spaceId)) throw notTaking()
    const sent = db.prepare('SELECT number, payload FROM space_orders WHERE space_id = ? AND code = ?').get(spaceId, code)
    if (sent?.payload === payload) return sent.number
    if (sent) throw refusal(409, 'code_used', `The code ${code} already belongs to another order. Please open the page again to get a new one.`)
    if (countOrders(spaceId) >= MAX_ORDERS) throw refusal(409, 'full', 'No more orders can be taken here at the moment.')
    const { last_number: last } = db.prepare('SELECT last_number FROM space_order_settings WHERE space_id = ?').get(spaceId)
    const number = last + 1
    db.prepare('UPDATE space_order_settings SET last_number = ? WHERE space_id = ?').run(number, spaceId)
    db.prepare(`INSERT INTO space_orders (id, space_id, number, code, payload, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).run(crypto.randomUUID(), spaceId, number, code, payload, now, now)
    return number
  }, { immediate: true })()
}

const toOrder = (row) => ({
  id: row.id,
  number: row.number,
  code: row.code,
  ...JSON.parse(row.payload),
  status: row.status,
  createdAt: row.created_at,
  updatedAt: row.updated_at
})

// 200 orders with their pictures could be 12 MB. The list only says how many
// pictures an item has; getOrder has them.
const toListed = (row) => {
  const order = toOrder(row)
  return { ...order, items: order.items.map(({ pictures, ...item }) => ({ ...item, pictureCount: pictures.length })) }
}

const getOrder = (spaceId, orderId) => {
  const row = getDb().prepare('SELECT * FROM space_orders WHERE space_id = ? AND id = ?').get(String(spaceId), String(orderId))
  return row ? toOrder(row) : null
}

/** Newest first, 200 at a time; `before` is the number the next, older page starts under. */
const listOrders = (spaceId, { status = '', before = null } = {}) => {
  const rows = getDb().prepare(`
    SELECT * FROM space_orders WHERE space_id = ? AND (? = '' OR status = ?) AND number < ? ORDER BY number DESC LIMIT ?
  `).all(String(spaceId), status, status, before ?? Number.MAX_SAFE_INTEGER, PAGE_SIZE + 1)
  const page = rows.slice(0, PAGE_SIZE)
  return { orders: page.map(toListed), before: rows.length > PAGE_SIZE ? page.at(-1).number : null }
}

const countByStatus = (spaceId) => {
  const counts = Object.fromEntries(ORDER_STATUSES.map((status) => [status, 0]))
  const rows = getDb().prepare('SELECT status, COUNT(*) AS n FROM space_orders WHERE space_id = ? GROUP BY status').all(String(spaceId))
  for (const row of rows) counts[row.status] = row.n
  return counts
}

/** False when this space has no such order. */
const setStatus = (spaceId, orderId, status) => {
  if (!ORDER_STATUSES.includes(status)) throw refusal(400, 'bad_status', `The status must be one of: ${ORDER_STATUSES.join(', ')}.`)
  return getDb().prepare('UPDATE space_orders SET status = ?, updated_at = ? WHERE space_id = ? AND id = ?')
    .run(status, Date.now(), String(spaceId), String(orderId)).changes > 0
}

/** For good: orders have no trash. False when this space has no such order. */
const deleteOrder = (spaceId, orderId) =>
  getDb().prepare('DELETE FROM space_orders WHERE space_id = ? AND id = ?').run(String(spaceId), String(orderId)).changes > 0

const ordersOpen = (spaceId) =>
  Boolean(getDb().prepare('SELECT open FROM space_order_settings WHERE space_id = ?').get(String(spaceId))?.open)

const setOrdersOpen = (spaceId, open) => {
  getDb().prepare(`INSERT INTO space_order_settings (space_id, open) VALUES (?, ?)
    ON CONFLICT(space_id) DO UPDATE SET open = excluded.open`).run(String(spaceId), open ? 1 : 0)
}

// A space that gets a new id takes its orders along (spaceStore.moveSpace, inside its transaction).
const moveOrders = (fromId, toId) => {
  getDb().prepare('UPDATE space_orders SET space_id = ? WHERE space_id = ?').run(toId, fromId)
  getDb().prepare('UPDATE space_order_settings SET space_id = ? WHERE space_id = ?').run(toId, fromId)
}

module.exports = {
  MAX_ORDERS,
  ORDER_STATUSES,
  PAGE_SIZE,
  addOrder,
  countByStatus,
  countOrders,
  deleteOrder,
  getOrder,
  listOrders,
  moveOrders,
  ordersOpen,
  setOrdersOpen,
  setStatus,
  takesOrders
}
