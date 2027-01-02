// The page that sends an order must always hear a clear yes or no: 201 with
// { ok: true, number }, or { ok: false, code, error }. Many things say no before
// the route runs (the send limit, a full disk, a program the bouncer stops), each
// in its own shape, so the shape is made here, for this one request, around them all.
//
// The body is also read here and not by the server's own JSON reader: that one
// takes 10 MB, and when a body is broken it writes a piece of it into the log.
// A page can send anything, also a name that the order would be refused for.
const express = require('express')
const { refusal, tooLarge } = require('./orderForm')

const SEND_ORDER = /\/api\/spaces\/[^/]+\/orders\/?$/i
const isSendOrder = (req) => req.method === 'POST' && SEND_ORDER.test(req.path)

const CODES = { 413: 'too_large', 429: 'too_many' }

// Mounted before everything that can refuse.
const orderAnswers = (req, res, next) => {
  if (!isSendOrder(req)) return next()
  const send = res.json.bind(res)
  res.json = (body) => {
    if (res.statusCode < 400) return send(body)
    const down = res.statusCode >= 500
    return send({
      ok: false,
      code: body?.code || CODES[res.statusCode] || (down ? 'server_error' : 'refused'),
      error: down ? 'Something went wrong here and the order was not sent. Please try again later.' : body?.error || 'The order was not sent.'
    })
  }
  next()
}

// 60 000 characters of payload are at most 360 KB when a page escapes them all.
const readBody = express.json({ limit: '400kb' })

// Mounted right before the server's own JSON reader, which skips a body that was read.
const orderBody = (req, res, next) => {
  if (!isSendOrder(req)) return next()
  readBody(req, res, (error) => {
    if (!error) return next()
    const no = error.status === 413 ? tooLarge() : refusal(400, 'bad_request', 'The order could not be read. Send it as JSON.')
    res.status(no.status).json({ code: no.code, error: no.message })
  })
}

module.exports = { orderAnswers, orderBody }
