// The two MoonPay Commerce calls an edition needs: make a charge, ask about it.
//   https://dev.commerce.moonpay.com/reference/charge/create.md
//   https://dev.commerce.moonpay.com/reference/charge/retrieve-by-api-key.md
//
// The keys: MoonPay takes the public key in the QUERY of its own address and the
// secret as a bearer. So nothing here ever puts an address, a response body or a
// caught error's own words into what it throws or logs — a failure is named by
// its kind and HTTP status only.

const fs = require('node:fs')
const { httpRequest } = require('../httpClient')

const DEFAULT_BASE_URL = 'https://api.hel.io'
const TIMEOUT_MS = 10_000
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

const createMoonpayClient = ({ keys, baseUrl = DEFAULT_BASE_URL, timeoutMs = TIMEOUT_MS }) => {
  const base = new URL(baseUrl)
  if (!isSafeUrl(base)) throw new Error('MOONPAY_COMMERCE_API_URL must be https (or a loopback address).')

  const call = async (method, pathname, body) => {
    const url = new URL(pathname, base)
    url.searchParams.set('apiKey', keys.publicKey)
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
            Authorization: `Bearer ${keys.secretKey}`,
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
      const answer = await call('POST', '/v1/charge/api-key', {
        paymentRequestId: paylinkId,
        expiresAt: new Date(expiresAt).toISOString(),
        successRedirectUrl,
        prepareRequestBody: { customerDetails: { additionalJSON: JSON.stringify({ orderId }) } }
      })
      let page
      try { page = new URL(String(answer?.pageUrl || '')) } catch { throw failure('MoonPay gave no payment page') }
      const token = page.pathname.split('/').filter(Boolean).pop() || ''
      if (!isSafeUrl(page) || !/^[A-Za-z0-9-]{8,80}$/.test(token)) throw failure('MoonPay gave no usable payment page')
      return { token, pageUrl: page.href }
    },
    getCharge: (token) => call('GET', `/v1/charge/api-key/${encodeURIComponent(token)}`)
  }
}

// What a charge says about an order: 'none' (nothing paid yet; `pending` when a
// payment has begun), 'paid', or
// 'mismatch' (money moved, but not the money this order asked for — a person
// looks). Paid is SUCCESS and nothing else, on the same pay link, in USDC, for
// exactly the price the order was made at, once.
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
  if (String(meta.amount) !== String(priceUsdc)) wrong.push('amount')
  if (tx.quantity !== undefined && tx.quantity !== 1) wrong.push('quantity')
  if (meta.transactionType === 'REFUND') wrong.push('type')
  if (!signature) wrong.push('signature')
  return wrong.length ? { result: 'mismatch', wrong, signature } : { result: 'paid', signature }
}

module.exports = { DEFAULT_BASE_URL, createMoonpayClient, loadMoonpayKeys, readCharge }
