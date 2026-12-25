// The MoonPay Commerce calls an edition needs: make a charge, ask about it, and
// read the pay link once when an admin puts something on sale.
//   https://dev.commerce.moonpay.com/reference/charge/create.md
//   https://dev.commerce.moonpay.com/reference/charge/retrieve-by-api-key.md
//   GET /v1/paylink/{id}/public, in the x402 guide of the same documentation
//
// The keys: MoonPay takes the public key in the QUERY of its own address and the
// secret as a bearer. So nothing here ever puts an address, a response body or a
// caught error's own words into what it throws or logs — a failure is named by
// its kind and HTTP status only.

const fs = require('node:fs')
const { httpRequest } = require('../httpClient')

const DEFAULT_BASE_URL = 'https://api.hel.io'
const TIMEOUT_MS = 10_000
// All calls of this server together, whoever caused them. Asking about orders that
// wait may use only its share of them: the rest stays free for what a person is
// waiting on (`urgent`: a new order, the pay link check, a download), so that open
// receipt pages can never keep a new buyer out.
const CALLS_PER_MINUTE = 60
const WAITING_SHARE = 35 / 60
// MoonPay's fee is taken out of the amount it reports (2 % as standard, 0.25 % more
// for a swap), and its own samples do not agree on the fee fields. So no sum is made
// with them: what arrived has to be this much of the price.
const PAID_FROM_PERCENT = 95n
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]'])

const isSafeUrl = (url) => url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK.has(url.hostname))

// From the environment, or from a private JSON file {"public","secret"} whose
// path is in MOONPAY_COMMERCE_KEYS_FILE. Null when there are none.
const loadMoonpayKeys = (env, logger) => {
  const fromEnv = {
    publicKey: String(env.MOONPAY_COMMERCE_PUBLIC_KEY || '').trim(),
    secretKey: String(env.MOONPAY_COMMERCE_SECRET_KEY || '').trim()
  }
  if (fromEnv.publicKey && fromEnv.secretKey) return fromEnv
  const file = String(env.MOONPAY_COMMERCE_KEYS_FILE || '').trim()
  if (!file) return null
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
    const keys = { publicKey: String(parsed.public || '').trim(), secretKey: String(parsed.secret || '').trim() }
    if (keys.publicKey && keys.secretKey) return keys
    logger.warn('[editions] the MoonPay keys file has no "public" and "secret" — editions are off')
  } catch (error) {
    // Never error.message: JSON.parse quotes the text it choked on.
    logger.warn(`[editions] the MoonPay keys file cannot be read (${error?.code || 'not JSON'}) — editions are off`)
  }
  return null
}

const failure = (message, status = null) => Object.assign(new Error(message), { code: 'MOONPAY', upstreamStatus: status })

const createMoonpayClient = ({ keys, baseUrl = DEFAULT_BASE_URL, timeoutMs = TIMEOUT_MS, perMinute = CALLS_PER_MINUTE }) => {
  const base = new URL(baseUrl)
  if (!isSafeUrl(base)) throw new Error('MOONPAY_COMMERCE_API_URL must be https (or a loopback address).')

  const waitingMost = Math.max(1, Math.floor(perMinute * WAITING_SHARE))
  let calls = [] // the calls of the last minute: { at, urgent }
  const takeTurn = (urgent) => {
    const now = Date.now()
    calls = calls.filter((one) => now - one.at < 60_000)
    // `overCap`: nothing was asked, so nothing is known, not even a failure.
    const over = calls.length >= perMinute ? perMinute : !urgent && calls.filter((one) => !one.urgent).length >= waitingMost ? waitingMost : 0
    if (over) throw Object.assign(failure(`not asked: ${over} calls to MoonPay in this minute already`), { overCap: true })
    calls.push({ at: now, urgent })
  }

  const call = async (method, pathname, { body, open = false, urgent = false } = {}) => {
    takeTurn(urgent)
    const url = new URL(pathname, base)
    if (!open) url.searchParams.set('apiKey', keys.publicKey)
    let answer
    let timer
    try {
      // httpRequest does not follow redirects (one would carry the keys somewhere
      // nobody chose): a 3xx is a failure below. Its own timeout is for a silent
      // socket, and an answer cut off halfway never settles it, so the deadline
      // here is what ends every call.
      answer = await Promise.race([
        httpRequest(url, {
          method,
          headers: {
            // An open address gets no keys. It does want an Origin; this is the documented one.
            ...(open ? { Origin: 'https://app.hel.io' } : { Authorization: `Bearer ${keys.secretKey}` }),
            Accept: 'application/json',
            ...(body ? { 'Content-Type': 'application/json' } : {})
          },
          body: body ? JSON.stringify(body) : null,
          timeoutMs,
          signal: AbortSignal.timeout(timeoutMs)
        }),
        new Promise((resolve, reject) => { timer = setTimeout(() => reject(new Error('deadline')), timeoutMs) })
      ])
    } catch {
      throw failure('MoonPay did not answer')
    } finally {
      clearTimeout(timer)
    }
    if (!answer.ok) throw failure(`MoonPay answered ${answer.status}`, answer.status)
    try {
      return JSON.parse(answer.text)
    } catch {
      throw failure('MoonPay sent an answer that is not JSON')
    }
  }

  return {
    // → { token, pageUrl }. The token is the last part of the charge page address.
    createCharge: async ({ paylinkId, orderId, successRedirectUrl, expiresAt }) => {
      const answer = await call('POST', '/v1/charge/api-key', { urgent: true, body: {
        paymentRequestId: paylinkId,
        expiresAt: new Date(expiresAt).toISOString(),
        successRedirectUrl,
        prepareRequestBody: { customerDetails: { additionalJSON: JSON.stringify({ orderId }) } }
      } })
      let page
      try { page = new URL(String(answer?.pageUrl || '')) } catch { throw failure('MoonPay gave no payment page') }
      const token = page.pathname.split('/').filter(Boolean).pop() || ''
      if (!isSafeUrl(page) || !/^[A-Za-z0-9-]{8,80}$/.test(token)) throw failure('MoonPay gave no usable payment page')
      return { token, pageUrl: page.href }
    },
    getCharge: (token, { urgent = false } = {}) => call('GET', `/v1/charge/api-key/${encodeURIComponent(token)}`, { urgent }),
    getPaylink: (id) => call('GET', `/v1/paylink/${encodeURIComponent(id)}/public`, { open: true, urgent: true })
  }
}

// An amount in base units as MoonPay wrote it, or null when it is not one.
const figure = (value) => (/^\d{1,30}$/.test(String(value ?? '')) ? String(value) : null)

// What a charge says about an order: 'none' (nothing paid yet; `pending` when a
// payment has begun), 'paid', or
// 'mismatch' (money moved, but not the money this order asked for — a person
// looks). Paid is SUCCESS and nothing else, on the same pay link, in USDC, once,
// and at least PAID_FROM_PERCENT of the price the order was made at; more is paid
// too. `received` and `fee` are MoonPay's own figures, kept with the order.
const readCharge = (charge, { token, paylinkId, priceUsdc }) => {
  const tx = charge?.paylinkTx
  const meta = tx?.meta
  const status = meta?.transactionStatus
  const signature = typeof meta?.transactionSignature === 'string' ? meta.transactionSignature.slice(0, 200) : ''
  // SETTLED is in MoonPay's list of states but not explained: money probably
  // arrived, so it is neither "paid" nor "nothing".
  if (status !== 'SUCCESS' && status !== 'SETTLED') return { result: 'none', pending: status === 'PENDING' || status === 'INITIATED' }
  const wrong = []
  if (status !== 'SUCCESS') wrong.push('status')
  if (charge.token !== token) wrong.push('charge')
  if (charge.paylink?.id !== paylinkId || (tx.paylinkId !== undefined && tx.paylinkId !== paylinkId)) wrong.push('pay link')
  if (meta.currency?.symbol !== 'USDC' || meta.currency?.decimals !== 6) wrong.push('currency')
  const received = figure(meta.amount)
  if (received === null || BigInt(received) * 100n < BigInt(priceUsdc) * PAID_FROM_PERCENT) wrong.push('amount')
  if (tx.quantity !== undefined && tx.quantity !== 1) wrong.push('quantity')
  if (meta.transactionType === 'REFUND') wrong.push('type')
  if (!signature) wrong.push('signature')
  const said = { signature, received, fee: figure(tx.fee) }
  return wrong.length ? { result: 'mismatch', wrong, ...said } : { result: 'paid', ...said }
}

const usdc = (units) => `${Number(units) / 1e6} USDC`

// Whether a pay link can take the money for an item. → what is wrong with it, in
// words for the admin; an empty list is right; null when the answer lacks a part
// this needs, so that nobody guesses.
const readPaylink = (paylink, { paylinkId, priceUsdc }) => {
  const { price, pricingCurrency, features } = paylink || {}
  if (paylink?.id !== paylinkId || figure(price) === null || !pricingCurrency?.symbol || typeof features?.shouldRedirectOnSuccess !== 'boolean') return null
  const wrong = []
  if (pricingCurrency.symbol !== 'USDC' || pricingCurrency.decimals !== 6) {
    wrong.push(`it is priced in ${String(pricingCurrency.symbol).slice(0, 12)}, not in USDC`)
  } else if (BigInt(price) !== BigInt(priceUsdc)) {
    wrong.push(`it costs ${usdc(price)} and this edition ${usdc(priceUsdc)}`)
  }
  const paidOutIn = [paylink.currency, ...(Array.isArray(paylink.recipients) ? paylink.recipients.map((one) => one?.currency) : [])]
  const other = paidOutIn.find((currency) => currency?.symbol && currency.symbol !== 'USDC')
  if (other) wrong.push(`it pays out in ${String(other.symbol).slice(0, 12)}, not in USDC`)
  if (paylink.dynamic === true || features.canChangePrice === true) wrong.push('its price is not fixed')
  if (!features.shouldRedirectOnSuccess) wrong.push('its redirect after payment is switched off')
  return wrong
}

module.exports = { DEFAULT_BASE_URL, createMoonpayClient, loadMoonpayKeys, readCharge, readPaylink }
