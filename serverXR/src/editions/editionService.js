// Editions, the rules between the shop, MoonPay and the file.
//
// There is no webhook: this server asks MoonPay about an order, when its receipt
// page is open and by itself on a timer (checkOpenOrders), so a paid copy gets its
// number also when the buyer never comes back. When the next check is due is in the
// database, so a restart picks the open orders up again. Both ways go through
// refresh() and store.finishOrder: one place gives numbers.

const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const fsp = require('node:fs/promises')
const { hashFileSha256 } = require('../assetHash')
const { readGlbHead, stampGlbHead } = require('./glbStamp')
const { readCharge, readPaylink } = require('./moonpayClient')
const store = require('./editionStore')

const ORDER_TTL_MS = 30 * 60_000
// How often one order may make this server ask MoonPay, however many pages poll it.
const ASK_GAP_MS = 15_000
const ASK_GAP_SLOW_MS = 60_000 // waiting for longer than SLOW_AFTER_MS, or for a person
const SLOW_AFTER_MS = 10 * 60_000
// How long a receipt view waits for a question on its way before it answers with what is stored.
const VIEW_WAIT_MS = 3_000

// The checks nobody asked for. They end with one last look after the payment page
// closed: LAST_CHECK_MS later, so a payment made in its last second has landed.
const SECOND = 1000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
const FIRST_CHECK_MS = 30 * SECOND
const LAST_CHECK_MS = 2 * MINUTE
const CHECKS_PER_RUN = 5
const PENDING_LIMIT_MS = 24 * HOUR // a payment that began and never ended
const SILENCE_LIMIT_MS = 7 * 24 * HOUR // MoonPay never answered

// When to look at an order again after a look at `now`; null = never by ourselves.
// `answered`: MoonPay gave an answer. `pending`: it says a payment is under way.
const nextCheckAt = ({ createdAt, expiresAt }, { now, answered, pending = false }) => {
  const lastAt = expiresAt + LAST_CHECK_MS
  if (now < lastAt) return Math.min(now + (now - createdAt < 10 * MINUTE ? FIRST_CHECK_MS : 2 * MINUTE), lastAt)
  if (answered && !pending) return null
  if (now > expiresAt + (answered ? PENDING_LIMIT_MS : SILENCE_LIMIT_MS)) return null
  return now + (now < lastAt + HOUR ? 10 * MINUTE : HOUR)
}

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

  // Before something goes on sale: can its pay link take this price? One question,
  // and no answer is a refusal, not a guess.
  const checkPaylink = async (item) => {
    if (!client) return
    let wrong
    try {
      wrong = readPaylink(await client.getPaylink(item.paylinkId), item)
    } catch (error) {
      if (error.code !== 'MOONPAY') throw error
      logger.warn(`[editions] pay link of ${item.id} not checked: ${error.message}`)
      if ([400, 404].includes(error.upstreamStatus)) throw httpError(400, 'MoonPay does not know this pay link. Nothing was saved.', 'bad_paylink')
      throw httpError(502, 'MoonPay did not answer, so the pay link could not be checked. Nothing was saved. Try again in a minute.', 'paylink_unchecked')
    }
    if (!wrong) throw httpError(502, 'MoonPay answered, but its answer does not show the price, the currency and the redirect of this pay link. Nothing was saved.', 'paylink_unchecked')
    if (wrong.length) throw httpError(400, `This pay link does not fit: ${wrong.join('; ')}. Nothing was saved. Put it right at MoonPay Commerce, or change the edition.`, 'bad_paylink')
  }

  const startOrder = async ({ itemId, receiptUrlOf }) => {
    if (!client) throw httpError(503, 'Editions are off on this server: it has no MoonPay keys.', 'editions_off')
    const item = store.getItem(itemId)
    if (!item || !item.active) throw httpError(404, 'This edition is not for sale.', 'not_for_sale')
    if (store.countSold(item.id) >= item.editionSize) throw httpError(409, 'This edition is sold out.', 'sold_out')
    const { orderId, claim } = store.newOrderKeys()
    const receiptUrl = receiptUrlOf(orderId)
    const now = Date.now()
    const expiresAt = now + orderTtlMs
    let charge
    try {
      // The address without the claim: MoonPay shows it to whoever has the charge.
      charge = await client.createCharge({ paylinkId: item.paylinkId, orderId, successRedirectUrl: receiptUrl, expiresAt })
    } catch (error) {
      logger.warn(`[editions] no payment page for ${item.id}: ${error.code === 'MOONPAY' ? error.message : 'unexpected failure'}`)
      throw httpError(502, 'The payment page cannot be opened right now. Nothing was paid. Try again in a minute.', 'payment_unavailable')
    }
    store.createOrder({ orderId, claim, item, chargeToken: charge.token, payUrl: charge.pageUrl, expiresAt, now, nextCheckAt: now + FIRST_CHECK_MS })
    // The fragment never reaches a server, so the claim is in nobody's request log.
    return { receiptUrl: `${receiptUrl}#${claim}` }
  }

  const nextAsk = new Map() // order id -> { at: not before this time, unsure: the last question got no answer }
  const asking = new Map() // order id -> the question already on its way

  // An order the server let go of stays let go: only its buyer makes it ask again.
  const planCheck = (order, seen) => {
    if (order.nextCheckAt === null) return
    const at = nextCheckAt(order, { now: Date.now(), ...seen })
    store.setNextCheck(order.id, at)
    if (at === null && (!seen.answered || seen.pending)) {
      logger.error(`[editions] ORDER TO CHECK: ${order.id} for "${order.itemId}" is no longer checked, and MoonPay never said how it ended`)
    }
  }

  let capSaidAt = 0
  const sayCap = (error) => {
    if (Date.now() - capSaidAt < MINUTE) return
    capSaidAt = Date.now()
    logger.warn(`[editions] ${error.message}. The open orders are checked later`)
  }

  const askMoonpay = async (order, urgent) => {
    let gap = Date.now() - order.createdAt > SLOW_AFTER_MS ? ASK_GAP_SLOW_MS : askGapMs
    let unsure = false
    try {
      const charge = await client.getCharge(order.chargeToken, { urgent })
      const answer = readCharge(charge, { token: order.chargeToken, paylinkId: order.paylinkId, priceUsdc: order.priceUsdc })
      const payment = { orderId: order.id, txSignature: answer.signature, received: answer.received, fee: answer.fee }
      if (answer.result === 'paid') {
        const done = store.finishOrder(payment)
        if (done.changed && done.order.status === 'refund') {
          logger.error(`[editions] REFUND NEEDED: order ${order.id} paid for "${order.itemId}" after the last copy was taken. Transaction ${answer.signature}`)
        } else if (done.changed) {
          logger.info(`[editions] order ${order.id}: "${order.itemId}" copy ${done.order.copyNumber}`)
        }
        return done.order
      }
      if (answer.result === 'mismatch') {
        gap = ASK_GAP_SLOW_MS
        const marked = store.markForReview(payment)
        if (marked.changed) logger.error(`[editions] PAYMENT TO CHECK: order ${order.id} for "${order.itemId}" does not match (${answer.wrong.join(', ')}). Transaction ${answer.signature || 'unknown'}`)
        return marked.order
      }
      planCheck(order, { answered: true, pending: answer.pending })
      return order
    } catch (error) {
      if (error.code !== 'MOONPAY') throw error
      unsure = true
      // Not asked at all: the order stays as due as it was, for the next view or the timer.
      if (error.overCap) { gap = 0; sayCap(error); return { ...order, unsure } }
      logger.warn(`[editions] order ${order.id} not checked: ${error.message}`)
      planCheck(order, { answered: false })
      return { ...order, unsure }
    } finally {
      const now = Date.now()
      if (nextAsk.size > 2000) for (const [id, next] of nextAsk) if (next.at < now) nextAsk.delete(id)
      nextAsk.set(order.id, { at: now + gap, unsure })
    }
  }

  // The order as it stands, asking MoonPay first when that is due. `unsure` on it:
  // MoonPay could not be asked, so "not paid" is not known either. `urgent`: not from
  // the share of the orders that wait (moonpayClient.js).
  const refresh = async (order, { urgent = false } = {}) => {
    if (!client || (order.status !== 'open' && order.status !== 'review')) return order
    if (asking.has(order.id)) return asking.get(order.id)
    const next = nextAsk.get(order.id)
    if (next && Date.now() < next.at) return next.unsure ? { ...order, unsure: true } : order
    const question = askMoonpay(order, urgent).finally(() => asking.delete(order.id))
    asking.set(order.id, question)
    return question
  }

  // What a receipt page is told: the stored order. A question that is due is asked on
  // the way, but a slow MoonPay does not hold the page up; its answer is stored when it
  // comes and the page's next poll has it.
  const view = async (order) => {
    let timer
    const question = refresh(order).catch((error) => {
      if (!stopped) logger.error(`[editions] order ${order.id} could not be saved (${error?.code || error?.name || 'unknown'}); it is tried again`)
    })
    await Promise.race([question, new Promise((resolve) => { timer = setTimeout(resolve, VIEW_WAIT_MS) })])
    clearTimeout(timer)
    return store.getOrder(order.id)
  }

  // The timer's turn: the few orders due longest, one after the other. A run that is
  // still going is not joined by a second one.
  let checking = false
  let stopped = false
  const checkOpenOrders = async () => {
    if (!client || checking || stopped) return
    checking = true
    try {
      for (const order of store.listDueOrders(Date.now(), CHECKS_PER_RUN)) {
        if (stopped) return
        try { await refresh(order) } catch (error) {
          if (!stopped) logger.error(`[editions] order ${order.id} could not be saved (${error?.code || error?.name || 'unknown'}); it is tried again`)
        }
      }
    } finally {
      checking = false
    }
  }
  // Shutdown: begin no further check. One on its way may be cut: its order is still due after the restart.
  const stop = () => { stopped = true }

  const describe = (order) => {
    const item = store.getItem(order.itemId)
    const state = order.status === 'open' ? (Date.now() > order.expiresAt ? 'expired' : 'waiting') : order.status
    return {
      orderId: order.id,
      state,
      title: item.title,
      editionSize: item.editionSize,
      copyNumber: order.copyNumber,
      priceUsdc: order.priceUsdc,
      expiresAt: order.expiresAt,
      ...(state === 'waiting' ? { payUrl: order.payUrl } : {}),
      ...(item.contact && state !== 'waiting' && state !== 'paid' ? { contact: item.contact } : {})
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

  return { on: !!client, checkOpenOrders, checkPaylink, describe, keepPrivateCopy, prepareFile, refresh, startOrder, stop, view }
}

module.exports = { createEditionService, httpError, nextCheckAt }
