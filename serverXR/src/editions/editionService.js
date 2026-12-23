// Editions, the rules between the shop, MoonPay and the file.
//
// There is no webhook: this server asks MoonPay about an order when somebody
// opens that order's receipt page. A payment is therefore never lost by a missed
// call — it is found the next time the buyer opens their address, even days later.

const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const fsp = require('node:fs/promises')
const { hashFileSha256 } = require('../assetHash')
const { readGlbHead, stampGlbHead } = require('./glbStamp')
const { readCharge } = require('./moonpayClient')
const store = require('./editionStore')

const ORDER_TTL_MS = 30 * 60_000
// How often one order may make this server ask MoonPay, however many pages poll it.
const ASK_GAP_MS = 4_000
const ASK_GAP_SLOW_MS = 30_000 // past its time, waiting for a person, or MoonPay just failed

const httpError = (status, message, code) => Object.assign(new Error(message), { status, code })

const createEditionService = ({ dataDir, client = null, logger, askGapMs = ASK_GAP_MS, orderTtlMs = ORDER_TTL_MS }) => {
  const filesDir = path.join(dataDir, 'editions')
  const filePathOf = (item) => path.join(filesDir, `${item.fileSha256}.glb`)

  // Takes the server's own copy of a GLB: whatever happens to the project it came
  // from, buyers can still fetch theirs. Nothing serves this folder by address.
  const keepPrivateCopy = async (sourcePath) => {
    await fsp.mkdir(filesDir, { recursive: true, mode: 0o700 })
    const temp = path.join(filesDir, `.${crypto.randomBytes(8).toString('hex')}.part`)
    try {
      await fsp.copyFile(sourcePath, temp)
      await fsp.chmod(temp, 0o600)
      try { await readGlbHead(temp) } catch (error) {
        throw error.code === 'BAD_GLB' ? httpError(400, error.message, 'bad_glb') : error
      }
      const sha = await hashFileSha256(temp)
      await fsp.rename(temp, path.join(filesDir, `${sha}.glb`))
      return sha
    } finally {
      await fsp.rm(temp, { force: true })
    }
  }

  const startOrder = async ({ itemId, receiptUrlOf }) => {
    if (!client) throw httpError(503, 'Editions are off on this server: it has no MoonPay keys.', 'editions_off')
    const item = store.getItem(itemId)
    if (!item || !item.active) throw httpError(404, 'This edition is not for sale.', 'not_for_sale')
    if (store.countSold(item.id) >= item.editionSize) throw httpError(409, 'This edition is sold out.', 'sold_out')
    const { orderId, claim } = store.newOrderKeys()
    // The fragment never reaches a server, so the claim is in nobody's request log.
    const receiptUrl = `${receiptUrlOf(orderId)}#${claim}`
    const expiresAt = Date.now() + orderTtlMs
    let charge
    try {
      charge = await client.createCharge({ paylinkId: item.paylinkId, orderId, successRedirectUrl: receiptUrl, expiresAt })
    } catch (error) {
      logger.warn(`[editions] no payment page for ${item.id}: ${error.code === 'MOONPAY' ? error.message : 'unexpected failure'}`)
      throw httpError(502, 'The payment page cannot be opened right now. Nothing was paid. Try again in a minute.', 'payment_unavailable')
    }
    store.createOrder({ orderId, claim, item, chargeToken: charge.token, payUrl: charge.pageUrl, expiresAt })
    return { orderId, payUrl: charge.pageUrl, receiptUrl, expiresAt }
  }

  const nextAsk = new Map() // order id -> not before this time
  const asking = new Map() // order id -> the question already on its way

  const askMoonpay = async (order) => {
    let gap = askGapMs
    try {
      const charge = await client.getCharge(order.chargeToken)
      const answer = readCharge(charge, { token: order.chargeToken, paylinkId: order.paylinkId, priceUsdc: order.priceUsdc })
      if (answer.result === 'paid') {
        const done = store.finishOrder({ orderId: order.id, txSignature: answer.signature })
        if (done.changed && done.order.status === 'refund') {
          logger.error(`[editions] REFUND NEEDED: order ${order.id} paid for "${order.itemId}" after the last copy was taken. Transaction ${answer.signature}`)
        } else if (done.changed) {
          logger.info(`[editions] order ${order.id}: "${order.itemId}" copy ${done.order.copyNumber}`)
        }
        return done.order
      }
      if (answer.result === 'mismatch') {
        gap = ASK_GAP_SLOW_MS
        const marked = store.markForReview({ orderId: order.id, txSignature: answer.signature })
        if (marked.changed) logger.error(`[editions] PAYMENT TO CHECK: order ${order.id} for "${order.itemId}" does not match (${answer.wrong.join(', ')}). Transaction ${answer.signature || 'unknown'}`)
        return marked.order
      }
      if (Date.now() > order.expiresAt) gap = ASK_GAP_SLOW_MS
      return order
    } catch (error) {
      gap = Math.max(gap, ASK_GAP_SLOW_MS / 2)
      if (error.code !== 'MOONPAY') throw error
      logger.warn(`[editions] order ${order.id} not checked: ${error.message}`)
      return order
    } finally {
      const now = Date.now()
      if (nextAsk.size > 2000) for (const [id, at] of nextAsk) if (at < now) nextAsk.delete(id)
      nextAsk.set(order.id, now + gap)
    }
  }

  // The order as it stands, asking MoonPay first when that is due.
  const refresh = async (order) => {
    if (!client || order.status === 'paid' || order.status === 'refund') return order
    if (asking.has(order.id)) return asking.get(order.id)
    if (Date.now() < (nextAsk.get(order.id) || 0)) return order
    const question = askMoonpay(order).finally(() => asking.delete(order.id))
    asking.set(order.id, question)
    return question
  }

  const describe = (order) => {
    const item = store.getItem(order.itemId)
    const state = order.status === 'open' ? (Date.now() > order.expiresAt ? 'expired' : 'waiting') : order.status
    return {
      orderId: order.id,
      state,
      title: item.title,
      editionSize: item.editionSize,
      copyNumber: order.copyNumber,
      expiresAt: order.expiresAt,
      ...(state === 'waiting' ? { payUrl: order.payUrl } : {})
    }
  }

  const prepareFile = async (order) => {
    const item = store.getItem(order.itemId)
    const filePath = filePathOf(item)
    const glb = await readGlbHead(filePath)
    // Under one key, so a title, author or licence the file already carries stays.
    const { head, totalLength } = stampGlbHead(glb, { edition: { title: item.title, copy: order.copyNumber, of: item.editionSize } })
    const slug = item.title.normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || item.id
    return {
      head,
      totalLength,
      fileName: `${slug}-${order.copyNumber}-of-${item.editionSize}.glb`,
      openRest: () => fs.createReadStream(filePath, { start: glb.restStart })
    }
  }

  return { on: !!client, describe, keepPrivateCopy, prepareFile, refresh, startOrder }
}

module.exports = { createEditionService, httpError }
