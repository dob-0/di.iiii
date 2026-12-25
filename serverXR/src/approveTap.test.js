// @vitest-environment node
//
// The approve tap (docs/architecture/APPROVE_TAP.md), over real HTTP: a terminal login ASKS for a door step it may not
// take alone, its own person says yes or no in their signed-in browser, the terminal picks the answer up. The real
// cliTokenGate, approvalGate, pendingActionStore (in-memory db) and asksRoutes; the space/project parts are fakes.

import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const express = require('express')
const { initDb, closeDb, getDb } = require('./db.js')
const { config } = require('./config.js')
const { createApprovalGate } = require('./approvalGate.js')
const { createCliTokenGate, askDoorFor } = require('./cliTokenGate.js')
const { refusalFor } = require('./actTokenGate.js')
const { registerAsks } = require('./routes/asksRoutes.js')

const OWNER = 'u-owner'
const OTHER = 'u-other'
const TOKENS = {
  'dii_cli_owner-a': { subject: OWNER, cliTokenId: 'tok-a', cliTokenLabel: 'studio-laptop terminal' },
  'dii_cli_owner-b': { subject: OWNER, cliTokenId: 'tok-b', cliTokenLabel: 'another terminal' },
  'dii_cli_other': { subject: OTHER, cliTokenId: 'tok-o', cliTokenLabel: 'their terminal' }
}

// The world the fakes describe; reset before each test.
let owners
let trashed
let issued
let handlerHits

let server
let base
let savedApproval

beforeAll(async () => {
  savedApproval = { ...config.approval }
  // No console (di.net) here: an ask must still wait on /yes.
  Object.assign(config.approval, { enabled: false, botUrl: '', secret: '' })

  const approvalGate = createApprovalGate()
  approvalGateRef = approvalGate
  const app = express()
  app.use(express.json())
  const router = express.Router()

  // Who is calling: a terminal bearer, or a cookie session named by test headers.
  router.use((req, res, next) => {
    const bearer = (req.get('authorization') || '').replace(/^Bearer\s+/i, '')
    const cli = TOKENS[bearer]
    if (cli) req.authState = { authenticated: true, type: 'session', ...cli }
    else if (req.get('x-test-user')) {
      req.authState = {
        authenticated: true,
        type: 'session',
        subject: req.get('x-test-user'),
        session: { via: req.get('x-test-via') || 'signin' }
      }
    }
    next()
  })

  let asksDoor = null
  router.use(createCliTokenGate({
    readToken: (req) => (req.get('authorization') || '').replace(/^Bearer\s+/i, '') || null,
    resolveState: (req, token) => TOKENS[token] ? { authenticated: true, type: 'session', ...TOKENS[token] } : null,
    cookieName: 'di_session',
    logger: { warn() {}, info() {} },
    onAsk: (req, res, state, door) => asksDoor.onAsk(req, res, state, door)
  }))

  asksDoor = registerAsks(router, {
    approvalGate,
    logger: { warn() {}, info() {} },
    getAuthState: (req) => req.authState || { authenticated: false },
    findUserById: (id) => ([OWNER, OTHER].includes(id) ? { id } : null),
    isSignedInPerson: (state) => state?.session?.via === 'signin',
    hostLabel: () => 'test di',
    resolveProjectContext: async (projectId) => (projectId === 'old-wiki' && !trashed.includes('old-wiki')
      ? { projectId, spaceId: 'space-h', meta: { title: 'Old wiki' } }
      : null),
    loadSpaceMeta: async (spaceId) => (spaceId === 'space-h' ? { id: 'space-h', label: 'Gallery' } : null),
    deleteProject: async (spaceId, projectId) => { trashed.push(projectId) },
    issueJoinCode: ({ spaceId }) => {
      const words = ['one', 'two', 'three', `w${issued.length}`]
      issued.push({ spaceId, words })
      return { code: words.join('-'), words, expiresAt: Date.now() + 600000 }
    },
    ownerOrAdminNow: async (spaceId, subject) => owners[spaceId] === subject
  })

  // The real routes behind the doors: reached only if a gate lets a request through.
  router.delete('/api/projects/:id', (req, res) => { handlerHits += 1; res.json({ ok: true }) })
  router.post('/api/spaces/:id/join-codes', (req, res) => { handlerHits += 1; res.json({ ok: true }) })

  app.use('/serverXR', router)
  server = createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${server.address().port}/serverXR`
})

afterAll(async () => {
  Object.assign(config.approval, savedApproval)
  await new Promise((resolve) => server.close(resolve))
})

let approvalGateRef

const seedLogins = () => {
  const now = Date.now()
  for (const t of Object.values(TOKENS)) {
    getDb().prepare(`INSERT INTO cli_tokens (id, secret_hash, user_id, label, created_from, created_at, last_used_at, expires_at)
      VALUES (?, ?, ?, ?, NULL, ?, ?, ?)`).run(t.cliTokenId, `hash-${t.cliTokenId}`, t.subject, t.cliTokenLabel, now, now, now + 86400000)
  }
}

beforeEach(() => {
  initDb(':memory:')
  seedLogins()
  owners = { 'space-h': OWNER }
  trashed = []
  issued = []
  handlerHits = 0
  delete process.env.DI_CLI_ASKS
})
afterEach(() => { closeDb(); delete process.env.DI_CLI_ASKS })

const call = async (method, path, { token, user, via, ask = false, why, body } = {}) => {
  const headers = { 'Content-Type': 'application/json' }
  if (token) headers.Authorization = `Bearer ${token}`
  if (user) headers['x-test-user'] = user
  if (via) headers['x-test-via'] = via
  if (ask) headers['X-Di-Ask'] = 'yes'
  if (why) headers['X-Di-Ask-Why'] = encodeURIComponent(why)
  const res = await fetch(`${base}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined })
  let json
  try { json = await res.json() } catch { json = null }
  return { status: res.status, body: json }
}

const askTrash = (token = 'dii_cli_owner-a') => call('DELETE', '/api/projects/old-wiki', { token, ask: true, why: 'the new wiki replaced it' })
const askWords = (token = 'dii_cli_owner-a') => call('POST', '/api/spaces/space-h/join-codes', { token, ask: true })
const listAsks = (user = OWNER) => call('GET', '/api/asks', { user })
const decide = (id, intentHash, approve, user = OWNER, via = 'signin') =>
  call('POST', `/api/asks/${id}/decision`, { user, via, body: { intentHash, approve } })
const poll = (id, pickup, token = 'dii_cli_owner-a') => call('POST', `/api/auth/cli/asks/${id}`, { token, body: { pickup } })

const askOf = async (id, user = OWNER) => (await listAsks(user)).body.asks.find((a) => a.id === id)

describe('the ask door', () => {
  it('without the ask header a terminal is refused exactly as before, and the route never runs', async () => {
    const res = await call('DELETE', '/api/projects/old-wiki', { token: 'dii_cli_owner-a' })
    expect(res.status).toBe(403)
    expect(handlerHits).toBe(0)
    expect(trashed).toEqual([])
  })

  it('with the header the gate answers 202 with an ask id and a pickup secret; nothing runs', async () => {
    const res = await askTrash()
    expect(res.status).toBe(202)
    expect(res.body.ask).toMatchObject({ kind: 'ask.project.trash', status: 'authorization_pending', what: 'Put "Old wiki" in the trash' })
    expect(res.body.ask.id).toMatch(/^[a-f0-9]{24}$/)
    expect(typeof res.body.pickup).toBe('string')
    expect(res.body.poll.path).toBe(`/api/auth/cli/asks/${res.body.ask.id}`)
    expect(handlerHits).toBe(0)
    expect(trashed).toEqual([])
  })

  it('DI_CLI_ASKS=off turns asking off: the old 403', async () => {
    process.env.DI_CLI_ASKS = 'off'
    const res = await askTrash()
    expect(res.status).toBe(403)
    expect(askDoorFor('DELETE', '/api/projects/x', { 'x-di-ask': 'yes' })).toBeNull()
  })

  it('a person who may not take the step cannot even ask for it, and learns nothing: the same 404 as a missing id', async () => {
    const res = await askTrash('dii_cli_other')
    const missing = await call('DELETE', '/api/projects/nope', { token: 'dii_cli_other', ask: true })
    expect(res.status).toBe(404)
    expect(res.body).toEqual(missing.body)
    expect((await askWords('dii_cli_other')).status).toBe(404)
    expect((await listAsks(OTHER)).body.asks).toEqual([])
  })

  it('a dead terminal login gets 401, and a missing project 404', async () => {
    expect((await call('DELETE', '/api/projects/old-wiki', { token: 'dii_cli_gone', ask: true })).status).toBe(401)
    expect((await call('DELETE', '/api/projects/nope', { token: 'dii_cli_owner-a', ask: true })).status).toBe(404)
  })

  it('a broken %-escape in the path is no ask: the old 403, never a 500', async () => {
    expect((await call('DELETE', '/api/projects/%E0', { token: 'dii_cli_owner-a', ask: true })).status).toBe(403)
  })

  it('the words never carry the Host header the asker wrote', async () => {
    const res = await fetch(`${base}/api/projects/old-wiki`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer dii_cli_owner-a', 'X-Di-Ask': 'yes', Host: 'diiii.xyz.evil.example' }
    })
    expect(res.status).toBe(202)
    const body = await res.json()
    expect(body.ask.where).not.toContain('evil')
    expect(body.ask.where).toBe('test di · space Gallery · project old-wiki')
  })

  it('no more than 10 asks wait for one person at a time', async () => {
    for (let i = 0; i < 10; i += 1) expect((await askWords()).status).toBe(202)
    expect((await askWords()).status).toBe(429)
  })
})

describe('the person decides on /yes', () => {
  it('lists the ask with the words they read, and only to them', async () => {
    const made = await askTrash()
    const mine = await askOf(made.body.ask.id)
    expect(mine).toMatchObject({
      status: 'pending',
      what: 'Put "Old wiki" in the trash',
      why: 'the new wiki replaced it',
      askedBy: { label: 'studio-laptop terminal' }
    })
    expect(mine.where).toContain('Gallery')
    expect(mine.undo).toMatch(/30 days/)
    expect((await listAsks(OTHER)).body.asks).toEqual([])
  })

  it('a yes runs the step once, as the person; the terminal then reads "done"', async () => {
    const made = await askTrash()
    const { intentHash } = await askOf(made.body.ask.id)
    const yes = await decide(made.body.ask.id, intentHash, true)
    expect(yes.status).toBe(200)
    expect(yes.body).toMatchObject({ status: 'approved', executed: true })
    expect(trashed).toEqual(['old-wiki'])
    expect(handlerHits).toBe(0)
    const again = await decide(made.body.ask.id, intentHash, true)
    expect(again.body.status).toBe('approved')
    expect(trashed).toEqual(['old-wiki'])
    const polled = await poll(made.body.ask.id, made.body.pickup)
    expect(polled.body).toMatchObject({ status: 'done' })
    expect(polled.body.outcome).toMatch(/trash/i)
  })

  it('a no runs nothing, and the terminal reads access_denied', async () => {
    const made = await askTrash()
    const { intentHash } = await askOf(made.body.ask.id)
    const no = await decide(made.body.ask.id, intentHash, false)
    expect(no.body).toMatchObject({ status: 'denied', executed: false })
    expect(trashed).toEqual([])
    expect((await poll(made.body.ask.id, made.body.pickup)).body.status).toBe('access_denied')
  })

  it('a yes needs a person who signed in; a no does not', async () => {
    const made = await askTrash()
    const { intentHash } = await askOf(made.body.ask.id)
    const yes = await decide(made.body.ask.id, intentHash, true, OWNER, 'connect')
    expect(yes.status).toBe(403)
    expect(yes.body.error).toBe('signin_required')
    expect(trashed).toEqual([])
    expect((await decide(made.body.ask.id, intentHash, false, OWNER, 'connect')).body.status).toBe('denied')
  })

  it('another person cannot see or decide it; a wrong intent hash is refused', async () => {
    const made = await askTrash()
    const { intentHash } = await askOf(made.body.ask.id)
    expect((await decide(made.body.ask.id, intentHash, true, OTHER)).status).toBe(404)
    expect((await decide(made.body.ask.id, 'f'.repeat(64), true)).status).toBe(409)
    expect(trashed).toEqual([])
  })

  it('no session at all: 401; a terminal login: refused before the route', async () => {
    expect((await call('GET', '/api/asks')).status).toBe(401)
    const made = await askTrash()
    const { intentHash } = await askOf(made.body.ask.id)
    const byToken = await call('POST', `/api/asks/${made.body.ask.id}/decision`, { token: 'dii_cli_owner-a', body: { intentHash, approve: true } })
    expect(byToken.status).toBe(403)
    expect(trashed).toEqual([])
  })

  it('an ask dies with the login that made it: ended before the yes = nothing runs', async () => {
    const made = await askTrash()
    const { intentHash } = await askOf(made.body.ask.id)
    getDb().prepare('UPDATE cli_tokens SET revoked_at = ? WHERE id = ?').run(Date.now(), 'tok-a')
    const yes = await decide(made.body.ask.id, intentHash, true)
    expect(yes.body).toMatchObject({ status: 'denied', executed: false })
    expect(trashed).toEqual([])
  })

  it('di.net (the one console) never decides an ask, even with a valid-looking decision', async () => {
    const made = await askTrash()
    const { intentHash } = await askOf(made.body.ask.id)
    // Give the row a decision token we know, so the refusal below is the ask rule and not a wrong token.
    const { sha256Hex } = require('./pendingActionStore.js')
    getDb().prepare('UPDATE pending_actions SET decision_token_hash = ? WHERE id = ?').run(sha256Hex('known'), made.body.ask.id)
    const out = await approvalGateRef.handleDecision({ id: made.body.ask.id, intentHash, decision: 'approve', decisionToken: 'known', decidedBy: 'bot' })
    expect(out.body.status).toBe('not_found')
    expect((await askOf(made.body.ask.id)).status).toBe('pending')
    expect(trashed).toEqual([])
  })

  it('the right is read again at the yes: ownership lost in between = nothing runs', async () => {
    const made = await askTrash()
    const { intentHash } = await askOf(made.body.ask.id)
    owners['space-h'] = OTHER
    const yes = await decide(made.body.ask.id, intentHash, true)
    expect(yes.body).toMatchObject({ status: 'approved', executed: false, error: 'actor_no_longer_authorized' })
    expect(trashed).toEqual([])
  })
})

describe('a result meant for the terminal (four join words)', () => {
  it('the yes does not make the words; the asking terminal gets them once, on pickup', async () => {
    const made = await askWords()
    expect(made.status).toBe(202)
    const id = made.body.ask.id
    expect((await poll(id, made.body.pickup)).body.status).toBe('authorization_pending')
    const { intentHash, what } = await askOf(id)
    expect(what).toBe('Let studio-laptop terminal follow the space "Gallery"')
    const yes = await decide(id, intentHash, true)
    expect(yes.body).toMatchObject({ status: 'approved', executed: null })
    expect((await askOf(id)).waitsForPickup).toBe(true)
    expect(issued).toEqual([])

    // Wrong secret, or the right secret from another login of the same person: not found.
    expect((await poll(id, 'wrong')).status).toBe(404)
    expect((await poll(id, made.body.pickup, 'dii_cli_owner-b')).status).toBe(404)
    expect(issued).toEqual([])

    const got = await poll(id, made.body.pickup)
    expect(got.body.status).toBe('done')
    expect(got.body.result.words).toHaveLength(4)
    expect(issued).toHaveLength(1)
    expect((await askOf(id)).waitsForPickup).toBe(false)

    const twice = await poll(id, made.body.pickup)
    expect(twice.body.status).toBe('expired_token')
    expect(issued).toHaveLength(1)

    // The words were handed over, never stored: /yes shows only that it happened.
    const after = await askOf(id)
    expect(JSON.stringify(after)).not.toContain(got.body.result.words[3])
  })

  it('a pickup after the window gets nothing', async () => {
    const made = await askWords()
    const id = made.body.ask.id
    const { intentHash } = await askOf(id)
    await decide(id, intentHash, true)
    const realNow = Date.now
    Date.now = () => realNow() + 11 * 60 * 1000
    try {
      expect((await askOf(id)).status).toBe('expired')
      expect((await poll(id, made.body.pickup)).body.status).toBe('expired_token')
    } finally {
      Date.now = realNow
    }
    expect(issued).toEqual([])
  })
})

describe('keys never decide', () => {
  it('a di.bo key is refused on every /api/asks route', () => {
    expect(refusalFor('GET', '/api/asks')).toBeTruthy()
    expect(refusalFor('POST', '/api/asks/abc/decision')).toBeTruthy()
  })
})

// The Monitor's Chats tab (owner N9179, N9186): a chat's question is an ask of its own kind; the person taps a pick;
// the machine's reporter picks up the exact line it types into the chat, once.
describe('a chat question answered with one tap', () => {
  const Q = { title: 'Wiki content · Job E', host: 'studio-laptop', question: 'Publish the content fixes when?', picks: ['Now', 'After Job A', 'Tomorrow'] }
  const askChat = (body = Q, token = 'dii_cli_owner-a', chat = 'sess-e') => call('POST', `/api/monitor/chats/${chat}/answer`, { token, ask: true, body })
  const listChat = (user = OWNER) => call('GET', '/api/asks?kind=chat', { user })
  const answer = (id, intentHash, pick, user = OWNER) => call('POST', `/api/asks/${id}/decision`, { user, via: 'signin', body: { intentHash, approve: true, answer: pick } })

  it('asks, lists only in the Chats tab, hands the exact line to the asker once', async () => {
    const made = await askChat()
    expect(made.status).toBe(202)
    expect(made.body.ask.kind).toBe('ask.chat.answer')
    expect((await listAsks()).body.asks.find((a) => a.id === made.body.ask.id)).toBeUndefined() // not on /yes
    const row = (await listChat()).body.asks.find((a) => a.id === made.body.ask.id)
    expect(row.chat).toMatchObject({ chatId: 'sess-e', question: Q.question, picks: Q.picks })
    expect(row.answer).toBeNull()
    expect((await poll(made.body.ask.id, made.body.pickup)).body.status).toBe('authorization_pending')
    const d = await answer(made.body.ask.id, row.intentHash, 'After Job A')
    expect(d.status).toBe(200)
    expect((await listChat()).body.asks.find((a) => a.id === made.body.ask.id).answer).toBe('After Job A')
    const got = await poll(made.body.ask.id, made.body.pickup)
    expect(got.body.status).toBe('done')
    expect(got.body.result.text).toBe('After Job A — to your question: Publish the content fixes when?')
    expect((await poll(made.body.ask.id, made.body.pickup)).body.status).toBe('expired_token') // once
  })

  it('an answer that is not one of the picks, or none, is refused; a door ask takes no answer', async () => {
    const made = await askChat()
    const row = (await listChat()).body.asks[0]
    expect((await answer(made.body.ask.id, row.intentHash, 'Never')).status).toBe(400)
    expect((await answer(made.body.ask.id, row.intentHash, undefined)).status).toBe(400)
    const door = await askTrash()
    const doorRow = await askOf(door.body.ask.id)
    expect((await answer(door.body.ask.id, doorRow.intentHash, 'Yes')).status).toBe(400)
  })

  it('needs 2 to 4 different picks and a question; another person cannot see or answer it', async () => {
    expect((await askChat({ ...Q, picks: ['Yes'] })).status).toBe(400)
    expect((await askChat({ ...Q, picks: ['A', 'A'] })).status).toBe(400)
    expect((await askChat({ ...Q, question: '' })).status).toBe(400)
    const made = await askChat()
    const row = (await listChat()).body.asks[0]
    expect((await listChat(OTHER)).body.asks).toHaveLength(0)
    expect((await answer(made.body.ask.id, row.intentHash, 'Now', OTHER)).status).toBe(404)
  })

  it('chat questions have their own cap: they never fill the door asks\' room', async () => {
    for (let i = 0; i < 12; i++) expect((await askChat(Q, 'dii_cli_owner-a', `sess-${i}`)).status).toBe(202)
    expect((await askTrash()).status).toBe(202)
  })
})
