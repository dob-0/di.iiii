// Editions: a digital file sold in numbered copies, paid at MoonPay
// Commerce (editions/editionService.js). Two halves, registered apart:
//
//   registerEditionRoutes       the buyer's side. No account, so it sits before
//                               the /api auth gates; the claim secret is the key.
//   registerEditionAdminRoutes  what is for sale, and the orders a person must
//                               end. After the gates, admin only.
//
// The claim travels in a header or a form body, never in an address: addresses
// end up in logs, in browser history that syncs, and in Referer.

const path = require('node:path')
const fsp = require('node:fs/promises')
const { pipeline } = require('node:stream/promises')
const express = require('express')
const { isValidAssetId } = require('../assetHash')
const { getSpaceBlobPaths } = require('../blobStore')
const { httpError } = require('../editions/editionService')
const { RECEIPT_CSP, RECEIPT_HTML } = require('../editions/receiptPage')
const store = require('../editions/editionStore')

const CLAIM_HEADER = 'x-edition-claim'
const NOT_FOUND = { error: 'There is no such order, or this is not its key.', code: 'order_not_found' }

const claimOf = (req) => {
  const value = req.get(CLAIM_HEADER) || req.body?.claim
  return typeof value === 'string' && value.length <= 200 ? value : ''
}

// A refusal this file made on purpose answers with its code; anything else goes
// to the server's own error handler.
const answerError = (res, next, error) => {
  if (error?.status && error?.code) return res.status(error.status).json({ error: error.message, code: error.code })
  return next(error)
}

function registerEditionRoutes(router, { service, siteOrigin = '', orderLimiter, statusLimiter, fileLimiter, logger }) {
  const originOf = (req) => siteOrigin.replace(/\/+$/, '') ||
    `${String(req.get('x-forwarded-proto') || req.protocol).split(',')[0].trim()}://${req.get('host')}`

  router.post('/api/editions/:itemId/orders', orderLimiter, async (req, res, next) => {
    try {
      const receiptUrlOf = (orderId) => `${originOf(req)}${req.baseUrl || ''}/api/editions/orders/${orderId}/receipt`
      res.status(201).json(await service.startOrder({ itemId: req.params.itemId, receiptUrlOf }))
    } catch (error) {
      answerError(res, next, error)
    }
  })

  router.get('/api/editions/orders/:orderId', statusLimiter, async (req, res, next) => {
    try {
      const order = store.openOrder(req.params.orderId, claimOf(req))
      if (!order) return res.status(404).json(NOT_FOUND)
      res.json(service.describe(await service.view(order)))
    } catch (error) {
      next(error)
    }
  })

  // The same page for every order, real or not: it learns what to show by asking
  // the route above with the claim from its own address or from that browser's storage.
  router.get('/api/editions/orders/:orderId/receipt', (_req, res) => {
    res.setHeader('Content-Security-Policy', RECEIPT_CSP)
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Robots-Tag', 'noindex')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.type('html').send(RECEIPT_HTML)
  })

  // A form post, so the browser saves the file itself: nothing is held in the
  // page's memory and the claim is not in the address.
  router.post('/api/editions/orders/:orderId/file', fileLimiter, express.urlencoded({ extended: false, limit: '2kb' }), async (req, res, next) => {
    try {
      const found = store.openOrder(req.params.orderId, claimOf(req))
      if (!found) return res.status(404).json(NOT_FOUND)
      const order = await service.refresh(found, { urgent: true })
      if (order.unsure) return res.status(503).json({ error: 'The payment cannot be checked right now. Try again in a minute.', code: 'payment_unknown' })
      if (order.status !== 'paid') return res.status(402).json({ error: 'This order is not paid.', code: 'not_paid' })
      const file = await service.prepareFile(order)
      res.setHeader('Content-Type', 'model/gltf-binary')
      res.setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`)
      res.setHeader('Content-Length', String(file.totalLength))
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.write(file.head)
      await pipeline(file.openRest(), res)
    } catch (error) {
      if (!res.headersSent) return next(error)
      // Half a file is on its way: cut it, so the browser reports a failed download.
      if (error?.code !== 'ERR_STREAM_PREMATURE_CLOSE') logger.warn(`[editions] a download broke off (${error?.code || 'unknown'})`)
      res.destroy()
    }
  })
}

const wholeNumber = (value, min, max) => {
  const number = typeof value === 'string' && /^\d{1,15}$/.test(value) ? Number(value) : value
  return Number.isSafeInteger(number) && number >= min && number <= max ? number : null
}

// An email or an https address, as the buyer's page will link to it; '' for none, null when it is neither.
const readContact = (value) => {
  const text = String(value ?? '').trim()
  if (!text) return ''
  if (text.length > 200) return null
  if (/^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(text)) return text
  try {
    const url = new URL(text)
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null
  } catch {
    return null
  }
}

// The new item from what was sent over what was there. Throws a 400 that names the field.
const readItem = (id, body, before) => {
  const pick = (name) => (body[name] === undefined ? before?.[name] : body[name])
  const refuse = (message) => { throw httpError(400, message, 'bad_item') }
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(id) || id === 'orders') refuse('The item id is lower-case letters, digits and dashes.')
  const title = String(pick('title') ?? '').trim()
  if (!title || title.length > 120) refuse('title: 1 to 120 characters.')
  const priceUsdc = wholeNumber(pick('priceUsdc'), 1, 1e12)
  if (priceUsdc === null) refuse('priceUsdc: a whole number of USDC base units (1000000 is 1 USDC).')
  const editionSize = wholeNumber(pick('editionSize'), 1, 100_000)
  if (editionSize === null) refuse('editionSize: a whole number from 1 to 100000.')
  const paylinkId = String(pick('paylinkId') ?? '').trim()
  if (!/^[A-Za-z0-9-]{8,80}$/.test(paylinkId)) refuse('paylinkId: the id of the pay link at MoonPay Commerce.')
  const active = pick('active') ?? false
  if (typeof active !== 'boolean') refuse('active: true or false.')
  const contact = readContact(pick('contact'))
  if (contact === null) refuse('contact: an email address or an https address, or empty for none.')
  return { id, title, priceUsdc, editionSize, paylinkId, active, contact }
}

function registerEditionAdminRoutes(router, { service, requireAdminAlways, resolveProjectContext, getProjectPaths, spacesDir, logger }) {
  // The bytes of a project asset, found the way the asset route finds them.
  const assetFile = async (projectId, assetId) => {
    const missing = httpError(404, 'There is no such asset in that project.', 'asset_not_found')
    const project = await resolveProjectContext(projectId)
    if (!project || !isValidAssetId(assetId)) throw missing
    const { assetsDir } = getProjectPaths(spacesDir, project.spaceId, project.projectId)
    const isFile = async (file) => (await fsp.lstat(file).catch(() => null))?.isFile() || false
    const local = path.join(assetsDir, assetId)
    if (await isFile(local)) return local
    const blob = getSpaceBlobPaths(spacesDir, project.spaceId).blobPath(assetId)
    if (await isFile(`${local}.json`) && await isFile(blob)) return blob
    throw missing
  }

  // Never the claim's hash or the payment page: an admin needs neither.
  const orderView = ({ id, itemId, status, copyNumber, priceUsdc, receivedAmount, reportedFee, txSignature, createdAt, handledAction, handledNote, handledAt }) =>
    ({ id, itemId, status, copyNumber, priceUsdc, receivedAmount, reportedFee, txSignature, createdAt, handledAction, handledNote, handledAt })
  const adminView = (item) => ({ ...item, sold: store.countSold(item.id) })

  router.get('/api/admin/editions', requireAdminAlways, (_req, res, next) => {
    try {
      res.json({
        on: service.on,
        items: store.listItems().map(adminView),
        toHandle: store.listOrdersToHandle().map(orderView)
      })
    } catch (error) {
      next(error)
    }
  })

  router.put('/api/admin/editions/:itemId', requireAdminAlways, async (req, res, next) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {}
      const before = store.getItem(req.params.itemId)
      const item = readItem(req.params.itemId, body, before)
      // Off sale it takes no money, and stopping a sale must work also while MoonPay is silent.
      if (item.active) await service.checkPaylink(item)
      let fileSha256 = before?.fileSha256
      if (body.projectId !== undefined || body.assetId !== undefined) {
        const { projectId, assetId } = body
        if (![projectId, assetId].every((id) => typeof id === 'string' && id)) {
          throw httpError(400, 'projectId and assetId: give both, or neither to keep the file.', 'bad_item')
        }
        fileSha256 = await service.keepPrivateCopy(await assetFile(projectId, assetId))
      }
      if (!fileSha256) throw httpError(400, 'projectId and assetId: the GLB to sell, already uploaded to a project.', 'bad_item')
      const saved = store.saveItem({ ...item, fileSha256 })
      res.status(before ? 200 : 201).json({
        on: service.on,
        item: adminView(saved),
        note: 'This is the server\'s own copy of the file. The original is still an asset of its project: delete it there, or whoever can open that project can take it without paying.'
      })
    } catch (error) {
      answerError(res, next, error)
    }
  })

  // The two ways out for an order that waits for a person (`toHandle` above).
  const endOrder = (end) => (req, res, next) => {
    try {
      const order = end(req.params.orderId, req.body)
      logger.info(`[editions] order ${order.id} ${order.handledAction} by an admin${order.copyNumber ? `: "${order.itemId}" copy ${order.copyNumber}` : ''}`)
      res.json({ order: orderView(order) })
    } catch (error) {
      answerError(res, next, error)
    }
  }

  router.post('/api/admin/editions/orders/:orderId/accept', requireAdminAlways, endOrder((orderId) => store.acceptOrder({ orderId })))

  router.post('/api/admin/editions/orders/:orderId/refunded', requireAdminAlways, endOrder((orderId, body) => {
    const note = typeof body?.note === 'string' ? body.note.trim() : ''
    if (!note || note.length > 300) throw httpError(400, 'note: 1 to 300 characters, for example the transaction that gave the money back.', 'bad_note')
    return store.closeAsRefunded({ orderId, note })
  }))
}

module.exports = { registerEditionAdminRoutes, registerEditionRoutes }
