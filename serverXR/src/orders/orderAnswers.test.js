// @vitest-environment node

import { createRequire } from 'node:module'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const express = require('express')
const { orderAnswers, orderBody } = require('./orderAnswers.js')

const PATH = '/serverXR/api/spaces/shop/orders'
let server
let url

beforeAll(async () => {
  const app = express()
  app.use(orderAnswers)
  // What may say no before the route: a full disk, the bouncer, a crash.
  app.use((req, res, next) => {
    const refuse = req.get('x-refuse')
    if (refuse === 'disk') return res.status(507).json({ error: 'Only 12 bytes free on /dev/sda1.', code: 'insufficient_storage' })
    if (refuse === 'bouncer') return res.status(403).json({ error: 'This program is not welcome here.', see: '/for-apps' })
    if (refuse === 'crash') return res.status(500).json({ error: 'Server error: no such table' })
    next()
  })
  app.use(orderBody)
  app.use(express.json({ limit: '10mb' }))
  app.use((req, res) => res.status(req.get('x-status') || 201).json({ got: req.body }))
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve) })
  url = `http://127.0.0.1:${server.address().port}`
})
afterAll(() => new Promise((resolve) => { server.close(resolve) }))

const call = async (pathname, { method = 'POST', headers = {}, body = '{"code":"FOX-1234"}' } = {}) => {
  const response = await fetch(`${url}${pathname}`, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: method === 'GET' ? undefined : body })
  return { status: response.status, json: await response.json() }
}

describe('the answer to a sent order', () => {
  it.each([
    ['disk', 507, 'insufficient_storage', 'Something went wrong here and the order was not sent. Please try again later.'],
    ['crash', 500, 'server_error', 'Something went wrong here and the order was not sent. Please try again later.'],
    ['bouncer', 403, 'refused', 'This program is not welcome here.']
  ])('is a clear no when something before the route refuses: %s', async (refuse, status, code, error) => {
    expect(await call(PATH, { headers: { 'x-refuse': refuse } })).toEqual({ status, json: { ok: false, code, error } })
  })

  it('leaves a yes, and every other request, as it is', async () => {
    expect(await call(PATH)).toEqual({ status: 201, json: { got: { code: 'FOX-1234' } } })
    for (const [pathname, method] of [[PATH, 'GET'], [`${PATH}/1`, 'PATCH'], ['/serverXR/api/editions/fox/orders', 'POST'], ['/serverXR/api/spaces/shop/ops', 'POST']]) {
      expect((await call(pathname, { method, headers: { 'x-refuse': 'crash' } })).json, pathname).toEqual({ error: 'Server error: no such table' })
    }
  })

  it('reads its own body, up to a size, and only for an order', async () => {
    const big = JSON.stringify({ note: 'x'.repeat(500_000) })
    expect(await call(PATH, { body: big })).toMatchObject({ status: 413, json: { ok: false, code: 'too_large' } })
    expect((await call('/serverXR/api/spaces/shop/ops', { body: big })).status).toBe(201)
    expect(await call(PATH, { body: '{"code":"FOX' })).toMatchObject({ status: 400, json: { ok: false, code: 'bad_request' } })
  })
})
