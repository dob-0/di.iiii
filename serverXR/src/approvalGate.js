// The human-approval gate for admin-level writes.
//
// A gated route does not call its store function directly. It calls
// gate.gateOrApply({kind, args, actorState, summary, req, applyNow?}) instead. With the
// gate disabled (the default — APPROVAL_GATE_ENABLED unset) that runs the
// executor immediately and behaves exactly as before this file existed. With
// it enabled, the call is stored as a `pending_actions` row and the route
// returns 202 — nothing runs until a matching decision arrives from di-bo.
//
// Design notes (see docs/architecture — di-bo approval gate plan):
//  - Semantic intent, not request replay. Replaying the stored HTTP request
//    would require re-forging the absent actor's session — a new
//    privilege-granting primitive and the worst possible addition to an auth
//    system. Instead each gated route validates normally, THEN calls this
//    with already-validated args; the executor registry (wired by index.js)
//    calls the same store function the route would have called directly.
//  - intent_hash binds the decision to the exact args. di-bo only ever sees
//    id/summary/intentHash and must echo the hash back — approval for A can
//    never execute B.
//  - Authorization is RE-DERIVED at execution time via the reauthorizers
//    registry, never restored from the actor snapshot. Lost the right during
//    the pending hour → denied, never executes as admin.
//  - Fails closed: bot unreachable → row stays pending, nothing runs, it
//    expires denied at ttlMs. Enabled but unconfigured (no botUrl/secret) →
//    503, no row created at all.

const crypto = require('node:crypto')
const { config } = require('./config')
const { httpRequest } = require('./httpClient')
const logger = require('./logger')
const store = require('./pendingActionStore')

const sha256Hex = (value) => crypto.createHash('sha256').update(String(value)).digest('hex')

// Stable stringify: object keys sorted recursively so the same logical args
// always hash the same way regardless of property insertion order.
function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  const keys = Object.keys(value).sort()
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`
}

function computeIntentHash({ kind, args, actorSubject }) {
  return sha256Hex(canonicalJson({ kind, args, actorSubject: actorSubject || null }))
}

function signPayload(secret, timestamp, rawBody) {
  return crypto.createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex')
}

// Used by the inbound decision route (index.js) — req.rawBody is already
// captured globally by the express.json() verify callback.
function verifyInboundSignature(req) {
  const secret = config.approval.secret
  if (!secret) return false
  const ts = String(req.get('x-dii-timestamp') || '')
  const sig = String(req.get('x-dii-signature') || '').replace(/^sha256=/, '')
  if (!ts || !sig) return false
  // ±5 minutes absorbs clock skew on the bot's side without leaving the
  // window open long enough for a captured signature to be replayed later.
  if (Math.abs(Date.now() - Number(ts)) > 5 * 60 * 1000) return false
  const expected = signPayload(secret, ts, req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body || {}))
  const a = Buffer.from(sig, 'hex')
  const b = Buffer.from(expected, 'hex')
  return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b)
}

function createApprovalGate() {
  // Populated by each route module at registration time (registerExecutor),
  // via closures over that module's own already-destructured deps — not
  // re-wired here. Kept keyed by `kind` (not per-request) so a boot-time
  // recovery pass can replay a row without anything from the original request.
  const executors = {}
  const reauthorizers = {}
  // Kinds whose result goes to the terminal that asked (the approve tap): the yes only marks them approved, and they
  // run when that terminal picks them up, so a secret result (four join words) is handed over once and never stored.
  const deliverOnPickup = new Set()
  const registerExecutor = (kind, fn, { onPickup = false } = {}) => {
    executors[kind] = fn
    if (onPickup) deliverOnPickup.add(kind)
    else deliverOnPickup.delete(kind)
  }
  const registerReauthorizer = (kind, fn) => { reauthorizers[kind] = fn }

  const isEnabled = () => Boolean(config.approval.enabled)
  const isConfigured = () => Boolean(config.approval.enabled && config.approval.botUrl && config.approval.secret)
  // The bot half alone — URL and secret — without the global switch. A kind
  // that must ALWAYS wait for a person (content.apply: someone else's file
  // replacing a space) asks this, because "the admin gate is off" must never
  // mean "a proposal applies itself".
  const isBotConfigured = () => Boolean(config.approval.botUrl && config.approval.secret)

  async function notifyBot(pending) {
    // The bot half only: a requireApproval kind reaches here with the global
    // switch off, and gateOrApply has already refused anything unconfigured.
    if (!isBotConfigured()) return false
    // `server` says which di.iiii is asking. One console serves every tier, and
    // without it a decision for the dev tier would be posted to production
    // (the bot's own DI_SERVER), which answers not_found and applies nothing.
    // The bot uses it only when the URL is on its own allow-list.
    const callbackUrl = config.approval.callbackUrl || null
    const body = JSON.stringify(callbackUrl ? { ...pending, server: callbackUrl } : pending)
    const ts = String(Date.now())
    try {
      const r = await httpRequest(`${config.approval.botUrl}/approvals`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-DII-Timestamp': ts,
          'X-DII-Signature': `sha256=${signPayload(config.approval.secret, ts, body)}`
        },
        body,
        timeoutMs: 15000
      })
      return r.ok
    } catch (e) {
      logger.warn('[approvalGate] notify failed:', e?.message || e)
      return false
    }
  }

  // Route handlers call this in place of the direct store mutation. Returns
  // {applied:true, result} (gate off — unchanged prior behaviour) or
  // {pending:true, id, expiresAt} (gate on — nothing has run yet).
  //
  // `requireApproval` skips the "gate off → apply" path: the row is always
  // created and nothing runs until a decision, whatever APPROVAL_GATE_ENABLED
  // says — and with no bot to ask, it is a 503, never an apply. `ttlMs`
  // overrides the default expiry for a kind a person needs longer to read.
  //
  // `applyNow`: the route has already decided this actor needs no approval for
  // this change — meant for a space's own owner changing what their space shows
  // (owner's decision 2026-09-16: the steward's word is final inside their
  // space; the spaceRoutes.js side of that is a separate landing). It still passes through here,
  // so the net sees a gated route behaving, and the decision is made in one
  // named place rather than by a route quietly answering on its own.
  // When both are set, `requireApproval` wins: a change that must be asked
  // about is never applied on the route's say-so.
  async function gateOrApply({ kind, args, actorState, summary, req, requireApproval = false, applyNow = false, ttlMs = null }) {
    if (!executors[kind]) throw new Error(`approvalGate: no executor registered for kind "${kind}"`)
    // Marks the request as having gone through the gate at all — the net
    // (createGatedRequestNet) only cares whether this ran, not what it
    // returned. A 202 "pending" response is the gate working correctly, not
    // a bypass; only a route that skipped calling this entirely should trip it.
    if (req) req.gateCleared = true
    if (requireApproval) {
      if (!isBotConfigured()) {
        const err = new Error('This change needs an approval, and no approval bot is configured here (APPROVAL_BOT_URL / APPROVAL_SHARED_SECRET missing).')
        err.status = 503
        throw err
      }
    } else if (!isEnabled() || applyNow === true) {
      return { applied: true, result: await executors[kind](args) }
    } else if (!isConfigured()) {
      const err = new Error('Approval gate is enabled but not configured (APPROVAL_BOT_URL / APPROVAL_SHARED_SECRET missing).')
      err.status = 503
      throw err
    }
    const id = crypto.randomBytes(12).toString('hex')
    const decisionToken = crypto.randomBytes(24).toString('base64url')
    const actorSubject = actorState?.subject || null
    const intentHash = computeIntentHash({ kind, args, actorSubject })
    const row = store.createPendingAction({
      id, kind, args, intentHash, summary,
      actor: { subject: actorSubject, type: actorState?.type || 'unknown', role: actorState?.role || null, label: actorState?.label || actorState?.email || actorSubject },
      requestMethod: req.method,
      requestPath: req.originalUrl || req.path,
      requestIp: req.ip,
      decisionToken,
      ttlMs: Number(ttlMs) > 0 ? Number(ttlMs) : config.approval.ttlMs
    })
    const ok = await notifyBot({
      id, kind, summary, intentHash,
      actor: { subject: actorSubject, label: actorState?.label || actorState?.email || actorSubject, role: actorState?.role || null },
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      decisionToken
    })
    store.markNotified(id, ok)
    return { pending: true, id, expiresAt: row.expires_at }
  }

  async function applyIntent(row, { pickup = false } = {}) {
    if (deliverOnPickup.has(row.kind) && !pickup) return { ok: true, deferred: true }
    let args
    try { args = JSON.parse(row.args) } catch { args = null }
    const reauth = reauthorizers[row.kind]
    try {
      if (reauth) {
        const allowed = await reauth(args, row.actor_subject, row.actor_type)
        if (!allowed) {
          store.markExecuted(row.id, 'actor_no_longer_authorized')
          return { ok: false, error: 'actor_no_longer_authorized' }
        }
      }
      const result = await executors[row.kind](args, { subject: row.actor_subject, answer: row.ask_answer ?? null })
      store.markExecuted(row.id, null)
      if (row.ask && result?.outcome) store.setOutcome(row.id, result.outcome)
      return { ok: true, result }
    } catch (e) {
      store.markExecuted(row.id, e?.message || String(e))
      return { ok: false, error: e?.message || String(e) }
    }
  }

  // The inbound decision route (index.js) calls this after verifyInboundSignature
  // has already authenticated the request as genuinely coming from di-bo.
  async function handleDecision({ id, intentHash, decision, decisionToken, decidedBy, note }) {
    if (!['approve', 'deny'].includes(decision)) return { status: 400, body: { error: 'decision must be approve or deny' } }
    const row = store.verifyDecisionToken(id, decisionToken)
    if (!row) return { status: 200, body: { ok: true, status: 'not_found' } } // indistinguishable from wrong-token, on purpose
    // An ask is decided only by the person who asked (decideAsk). The one console serves the owner, not every account, so
    // it never decides an ask until it can prove whose phone it is (APPROVE_TAP.md, "Not validated, and owed").
    if (row.ask) return { status: 200, body: { ok: true, status: 'not_found' } }
    if (row.intent_hash !== intentHash) return { status: 409, body: { error: 'intent hash mismatch — refusing to decide' } }
    // Expiry is re-checked here, not only by the periodic sweep — a stalled
    // sweeper must never let a stale approval through.
    if (row.status !== 'pending' || row.expires_at <= Date.now()) {
      return { status: 200, body: { ok: true, status: row.status === 'pending' ? 'expired' : row.status } }
    }
    const status = decision === 'approve' ? 'approved' : 'denied'
    const changed = store.decideAction(id, { decision: status, decidedBy, note })
    if (!changed) {
      // Someone else's decision landed first — report current state, execute nothing.
      const fresh = store.getPendingActionRow(id)
      return { status: 200, body: { ok: true, status: fresh?.status || 'unknown' } }
    }
    if (status === 'denied') return { status: 200, body: { ok: true, status: 'denied' } }
    const fresh = store.getPendingActionRow(id)
    const result = await applyIntent(fresh)
    return { status: 200, body: { ok: true, status: 'approved', executed: result.deferred ? null : result.ok, error: result.error || null } }
  }

  // ── the approve tap (docs/architecture/APPROVE_TAP.md) ──────────────────
  // A terminal login (`di login`) asked for a step it may not take alone. The row is the same pending action the admin
  // gate keeps, with the words the person reads. It is decided by THAT person: on /yes with their own signed-in session
  // (decideAsk), or in di.net with the console's buttons (handleDecision, when a console is configured). Never by a
  // token. The terminal learns the answer by polling with the pickup secret only it holds (pickupAsk).
  const ASK_TTL_MS = 60 * 60 * 1000
  const PICKUP_WINDOW_MS = 10 * 60 * 1000
  const MAX_WAITING_ASKS = 10
  // A chat's question for the person (the Monitor's Chats tab, owner N9179): its own kind and its own cap, so chat
  // questions never fill the door asks' room (Job D's ask, 12-11). The person's tap carries the pick (ask_answer).
  const CHAT_ANSWER_KIND = 'ask.chat.answer'
  const MAX_WAITING_CHAT_ASKS = 30

  async function createAsk({ kind, args, actorState, ask, req }) {
    if (!executors[kind]) throw new Error(`approvalGate: no executor registered for kind "${kind}"`)
    const subject = actorState?.subject || null
    if (!subject || !actorState?.cliTokenId) {
      const err = new Error('Only a terminal login can ask.')
      err.status = 403
      throw err
    }
    const isChat = kind === CHAT_ANSWER_KIND
    const cap = isChat ? MAX_WAITING_CHAT_ASKS : MAX_WAITING_ASKS
    const waiting = store.countWaitingAsksFor(subject, isChat ? { kinds: [CHAT_ANSWER_KIND] } : { notKinds: [CHAT_ANSWER_KIND] })
    if (waiting >= cap) {
      const err = new Error(`${cap} ${isChat ? 'chat questions' : 'asks'} already wait for this person's ${isChat ? 'answer' : 'yes'}; answer those first.`)
      err.status = 429
      throw err
    }
    const id = crypto.randomBytes(12).toString('hex')
    const decisionToken = crypto.randomBytes(24).toString('base64url')
    const pickup = crypto.randomBytes(24).toString('base64url')
    const intentHash = computeIntentHash({ kind, args, actorSubject: subject })
    const summary = [ask.what, ask.where, ask.undo ? `Undo: ${ask.undo}` : 'No undo.'].filter(Boolean).join(' · ')
    const row = store.createPendingAction({
      id, kind, args, intentHash, summary,
      actor: { subject, type: 'di.cli', role: actorState.cliDbRole || actorState.role || null, label: actorState.label || subject },
      requestMethod: req.method,
      requestPath: req.originalUrl || req.path,
      requestIp: req.ip,
      decisionToken,
      ttlMs: ASK_TTL_MS,
      ask,
      askTokenId: actorState.cliTokenId,
      pickupSecret: pickup
    })
    // No phone ping yet: the one console (di.net) answers for the owner, not for every account, so an ask is not sent
    // there until the console proves it is the asking person's (APPROVE_TAP.md). The ask waits on /yes.
    return { id, intentHash, expiresAt: row.expires_at, pickup }
  }

  const argsOf = (row) => { try { return JSON.parse(row.args) || {} } catch { return {} } }
  const chatOf = (row) => {
    const a = argsOf(row)
    return { host: a.host || '', chatId: a.chatId || '', title: a.title || '', question: a.question || '', picks: Array.isArray(a.picks) ? a.picks : [] }
  }
  const askPublic = (row) => {
    let words
    try { words = JSON.parse(row.ask) || {} } catch { words = {} }
    const expired = row.status === 'pending' && row.expires_at <= Date.now()
    let status = expired ? 'expired' : row.status
    if (status === 'approved' && row.executed_at && row.error) status = 'failed'
    const missedPickup = status === 'approved' && !row.executed_at && deliverOnPickup.has(row.kind) &&
      row.decided_at && Date.now() - row.decided_at > PICKUP_WINDOW_MS
    if (missedPickup) status = 'expired'
    return {
      id: row.id,
      kind: row.kind,
      intentHash: row.intent_hash,
      what: words.what || '',
      where: words.where || '',
      undo: words.undo || '',
      why: words.why || '',
      askedBy: { label: words.askedBy || row.actor_label || '' },
      // a chat's question: its picks and the one the person tapped (null until then)
      ...(row.kind === CHAT_ANSWER_KIND ? { chat: chatOf(row), answer: row.ask_answer || null } : {}),
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      status,
      waitsForPickup: status === 'approved' && !row.executed_at && !row.picked_up_at && deliverOnPickup.has(row.kind),
      outcome: missedPickup ? 'Not picked up in time. Nothing ran.' : row.error ? `It failed: ${row.error}` : (row.outcome || (row.status === 'approved' && !row.executed_at ? 'Yes given; the terminal picks it up next.' : ''))
    }
  }

  // filter: { kinds } or { notKinds }; the /yes page lists door asks, the Chats tab lists chat questions
  function listAsks(subject, filter = {}) {
    return store.listAsksFor(subject, { since: Date.now() - 24 * 60 * 60 * 1000, ...filter }).map(askPublic)
  }

  async function decideAsk({ id, subject, intentHash, approve, answer = null }) {
    const row = store.getPendingActionRow(String(id || ''))
    if (!row || !row.ask || !subject || row.actor_subject !== String(subject)) return { status: 404, body: { error: 'not_found' } }
    if (row.intent_hash !== intentHash) return { status: 409, body: { error: 'intent hash mismatch — refusing to decide' } }
    // a chat's question is answered with one of ITS picks, nothing else; other asks take no answer
    if (row.kind === CHAT_ANSWER_KIND && approve) {
      const picks = Array.isArray(argsOf(row).picks) ? argsOf(row).picks : []
      if (typeof answer !== 'string' || !picks.includes(answer)) return { status: 400, body: { error: 'answer must be one of the picks' } }
    } else if (answer !== null && answer !== undefined) {
      return { status: 400, body: { error: 'this ask takes no answer' } }
    }
    if (row.status !== 'pending' || row.expires_at <= Date.now()) {
      return { status: 200, body: { status: row.status === 'pending' ? 'expired' : row.status, executed: null } }
    }
    if (approve && !store.isAskTokenLive(row.ask_token_id)) {
      store.decideAction(row.id, { decision: 'denied', decidedBy: 'system', note: 'the asking terminal login has ended' })
      store.setOutcome(row.id, 'The terminal login that asked has ended. Nothing ran.')
      return { status: 200, body: { status: 'denied', executed: false, outcome: 'The terminal login that asked has ended. Nothing ran.' } }
    }
    const decision = approve ? 'approved' : 'denied'
    if (!store.decideAction(row.id, { decision, decidedBy: `session:${subject}`, note: row.kind === CHAT_ANSWER_KIND ? 'via the Chats tab' : 'via /yes', answer: row.kind === CHAT_ANSWER_KIND && approve ? answer : null })) {
      const fresh = store.getPendingActionRow(row.id)
      return { status: 200, body: { status: fresh?.status || 'unknown', executed: null } }
    }
    if (!approve) {
      store.setOutcome(row.id, 'You said no. Nothing ran.')
      return { status: 200, body: { status: 'denied', executed: false, outcome: 'You said no. Nothing ran.' } }
    }
    const result = await applyIntent(store.getPendingActionRow(row.id))
    if (result.deferred) {
      return { status: 200, body: { status: 'approved', executed: null, outcome: 'Yes given; the terminal picks it up next.' } }
    }
    const after = store.getPendingActionRow(row.id)
    return { status: 200, body: { status: 'approved', executed: result.ok, error: result.error || null, outcome: askPublic(after).outcome } }
  }

  // RFC 8628 §3.5's words for the terminal's poll: authorization_pending, access_denied, expired_token.
  async function pickupAsk({ id, tokenId, pickup }) {
    const row = store.verifyPickup(String(id || ''), tokenId, pickup)
    if (!row) return { status: 404, body: { error: 'not_found' } }
    if (row.status === 'pending' && row.expires_at > Date.now()) return { status: 200, body: { status: 'authorization_pending' } }
    if (row.status === 'denied') return { status: 200, body: { status: 'access_denied' } }
    if (row.status !== 'approved') return { status: 200, body: { status: 'expired_token' } }
    if (!deliverOnPickup.has(row.kind)) {
      if (!row.executed_at) return { status: 200, body: { status: 'authorization_pending' } } // yes given, still running
      const view = askPublic(row)
      return { status: 200, body: { status: view.status === 'failed' ? 'failed' : 'done', outcome: view.outcome } }
    }
    if (row.executed_at || row.picked_up_at) return { status: 200, body: { status: 'expired_token', error: 'already picked up' } }
    if (!row.decided_at || Date.now() - row.decided_at > PICKUP_WINDOW_MS) {
      store.markExecuted(row.id, 'not picked up in time')
      return { status: 200, body: { status: 'expired_token' } }
    }
    if (!store.claimPickup(row.id)) return { status: 200, body: { status: 'expired_token', error: 'already picked up' } }
    const result = await applyIntent(store.getPendingActionRow(row.id), { pickup: true })
    if (!result.ok) return { status: 200, body: { status: 'failed', error: result.error } }
    const { outcome, ...handed } = result.result || {}
    return { status: 200, body: { status: 'done', outcome: outcome || '', result: handed } }
  }

  // Boot-time recovery: a decision landed but the process died before
  // execution ran. And a periodic sweep of anything that expired meanwhile.
  async function recoverPendingActions() {
    // A kind delivered on pickup is not run here: its result belongs to the terminal that asked.
    const rows = store.listApprovedUnexecuted().filter((row) => !deliverOnPickup.has(row.kind))
    for (const row of rows) {
      logger.warn(`[approvalGate] recovering unexecuted approved action ${row.id} (${row.kind})`)
      await applyIntent(row)
    }
    return rows.length
  }

  function startSweepLoop(intervalMs = 60000) {
    return setInterval(() => {
      try {
        const n = store.sweepExpired()
        if (n) logger.info(`[approvalGate] expired ${n} pending action(s)`)
      } catch (e) {
        logger.warn('[approvalGate] sweep failed:', e?.message || e)
      }
    }, intervalMs).unref()
  }

  return {
    isEnabled,
    isConfigured,
    isBotConfigured,
    registerExecutor,
    registerReauthorizer,
    gateOrApply,
    handleDecision,
    recoverPendingActions,
    startSweepLoop,
    computeIntentHash,
    createAsk,
    listAsks,
    decideAsk,
    pickupAsk
  }
}

// ── fail-loud net ────────────────────────────────────────────────────────
// Mounted once on the API router (index.js, right after the blanket role
// gates). It does NOT enforce anything by itself — the per-route
// requireAdminAlways etc. already ran, or hasn't, by the time this runs at
// that depth. It only catches the case a gated route was added later and
// someone forgot to call gateOrApply: a 2xx response where the registry says
// a decision was required and none was recorded is refused, turning a silent
// bypass into a loud failure.

// The registry the net matches against. pathTest sees the router-relative
// path (leading `/api/...`), which is why the net must be mounted WITHOUT a
// path prefix — `router.use('/api', net)` would strip `/api` off req.path
// and no pattern here could ever match (that exact bug shipped once; see
// approvalGate.test.js). `bodyTest` on spaces.patch mirrors the "only
// sensitive fields gate" rule in routes/spaceRoutes.js — the net must agree
// with the route on WHEN a response is required to have cleared the gate, or
// every ordinary space edit would trip it.
const SENSITIVE_SPACE_PATCH_FIELDS = ['isPublic', 'publishedProjectId', 'slug', 'openInscriptions', 'ownerUserId', 'kind', 'permanent']
const GATED_ROUTES = [
  { method: 'PATCH', pathTest: (p) => /^\/api\/users\/[^/]+$/.test(p), kind: 'users.patch' },
  { method: 'PATCH', pathTest: (p) => p === '/api/config', kind: 'config.patch' },
  { method: 'POST', pathTest: (p) => p === '/api/admin/sandboxes/purge', kind: 'sandboxes.purge' },
  { method: 'DELETE', pathTest: (p) => /^\/api\/spaces\/[^/]+$/.test(p), kind: 'spaces.delete' },
  { method: 'DELETE', pathTest: (p) => /^\/api\/spaces\/[^/]+\/purge$/.test(p), kind: 'spaces.purge' },
  { method: 'DELETE', pathTest: (p) => /^\/api\/commons\/assets\/[^/]+$/.test(p), kind: 'commons.asset.delete' },
  {
    method: 'PATCH',
    pathTest: (p) => /^\/api\/spaces\/[^/]+$/.test(p),
    kind: 'spaces.patch',
    bodyTest: (body) => SENSITIVE_SPACE_PATCH_FIELDS.some((f) => body && Object.prototype.hasOwnProperty.call(body, f))
  }
]

function createGatedRequestNet(routeRegistry) {
  return function markGatedRequest(req, res, next) {
    const match = routeRegistry.find(
      (r) => r.method === req.method && r.pathTest(req.path) && (!r.bodyTest || r.bodyTest(req.body))
    )
    if (!match) return next()
    req.gateRequired = match.kind
    // Intercept end/write, NOT writeHead: writeHead runs inside node's own
    // end() when headers are implicit, and calling res.end from there is a
    // recursive end — ERR_INTERNAL_ASSERTION and a crashed response. Here the
    // response is swapped before the original end ever runs.
    const originalWrite = res.write.bind(res)
    const originalEnd = res.end.bind(res)
    const originalWriteHead = res.writeHead.bind(res)
    let blocked = false
    const mustBlock = (statusCode) =>
      !blocked && !res.headersSent && statusCode >= 200 && statusCode < 300 && req.gateRequired && !req.gateCleared
    const block = () => {
      blocked = true
      logger.error(`[approvalGate] BLOCKED unguarded response on gated route ${req.method} ${req.path} (kind=${req.gateRequired}) — a route was added without calling gateOrApply`)
      const body = JSON.stringify({ error: 'approval gate misconfigured — route not wired to gateOrApply' })
      res.statusCode = 500
      res.removeHeader('Content-Length')
      res.removeHeader('ETag')
      res.setHeader('Content-Type', 'application/json')
      res.setHeader('Content-Length', Buffer.byteLength(body))
      originalEnd(body)
    }
    res.write = (...args) => {
      if (mustBlock(res.statusCode)) { block(); return true }
      if (blocked) return true
      return originalWrite(...args)
    }
    res.end = (...args) => {
      if (mustBlock(res.statusCode)) { block(); return res }
      if (blocked) return res
      return originalEnd(...args)
    }
    // Explicit res.writeHead(2xx) sends headers before end can intercept —
    // catch that shape too. block() ends with statusCode 500, so the
    // implicit-header call from inside originalEnd passes straight through.
    res.writeHead = (statusCode, ...rest) => {
      if (mustBlock(statusCode)) { block(); return res }
      // Once blocked, the only legitimate caller left is the implicit-header
      // path inside block()'s originalEnd — let it send the 500; swallow any
      // later attempt after headers went out.
      if (blocked && res.headersSent) return res
      return originalWriteHead(statusCode, ...rest)
    }
    next()
  }
}

module.exports = { createApprovalGate, createGatedRequestNet, verifyInboundSignature, computeIntentHash, GATED_ROUTES, SENSITIVE_SPACE_PATCH_FIELDS }
