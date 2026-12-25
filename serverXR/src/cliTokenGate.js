// What a terminal login may reach — the request half. The storage half is
// cliLoginStore.js; the routes that make and end one are routes/cliLoginRoutes.js;
// the method is docs/architecture/CLI_LOGIN.md.
//
// A request carrying `Authorization: Bearer dii_cli_<id>.<secret>` resolves to
// the person's own session-equivalent auth state (index.js), marked
// `actor: 'di.cli'`, and capped like a di.bo member (role no higher than editor,
// no unrestricted reach). That is the whole grant. This gate adds what a key
// that lives in a file on a laptop must never do, even when the person
// themselves could do it in their own browser:
//
//   1. Everything a di.bo act token is refused (actTokenGate.js,
//      REFUSED_THROUGH_DI_BO): accounts, sign-in, keys, integrations, DMs,
//      approvals, invite redeem, ownership. A borrowed key never mints another
//      key. The two routes under /api/auth that a login needs for ITSELF are
//      the only exception (OWN_ROUTES).
//   2. Every route the CATALOGUE marks `reach: 'public'` (serverXR/src/catalogue):
//      opening a space, minting an invite, sharing, deleting a project or a
//      space, changing a space's settings. docs/architecture/SPEC_agent_door.md
//      §6: "never public. There is no flag that lifts this for a key." And any
//      /api route the catalogue does not describe, because a rule cannot be
//      applied to a route nobody classified.
//      Exception, the owner doors (below, OWNER_DOORS): invite, rename, let go of
//      the keep and trash, on a space the caller owns; off with DI_CLI_OWNER_DOORS=off.
//   3. The platform's settings (REFUSED_BELOW_ROOT), as for a di.bo member.
//   4. An unknown, expired or revoked token answers 401 and never falls back to
//      a guest — a terminal that thinks it is signed in must hear that it is not.
//   5. The response can never carry a session cookie: a login in a file must not
//      turn into a 12-hour browser session by way of a route that re-issues the
//      caller's cookie (creating a space does, for a person).
//   6. Every write is logged once, when the response finishes: subject, token
//      id (never the token), method, path, status.
//
// 1-3 are judged BEFORE the token is looked at, so a probe with a dead token
// learns nothing about which routes a live one could reach.

const { refusalFor, tierRefusalFor, holdBackSessionCookie, WRITE_METHODS } = require('./actTokenGate')
const { matchEntries } = require('./catalogue/match')
const { TOKEN_PREFIX } = require('./cliLoginStore')

// The two routes a terminal login may call under /api/auth: ask who it is, and
// end itself. Each affects only the token that is calling.
const OWN_ROUTES = Object.freeze([
  { method: 'GET', test: /^\/api\/auth\/cli\/whoami\/?$/i },
  // The approve tap: the terminal asks how its own ask stands (pickup secret + its own login id; asksRoutes.js).
  { method: 'POST', test: /^\/api\/auth\/cli\/asks\/[a-f0-9]{24}\/?$/i },
  { method: 'DELETE', test: /^\/api\/auth\/cli\/token\/?$/i }
])

const isOwnRoute = (method, path) => {
  const verb = String(method || '').toUpperCase()
  return OWN_ROUTES.some((route) => route.method === verb && route.test.test(String(path || '')))
}

// The owner's doors (owner 2026-12-07, N8781 "i dont want to do the manually steps", N8783 "lets change the system",
// N8798 "fix and make all right"). A few "reach: public" moves on a space the caller OWNS may pass for a terminal
// login, because the owner wants his own agent to do them, not his hand:
//   - mint an invite to the space (one named person gets in; a private space stays private to everyone else);
//   - rename the space or change its one-line blurb (PATCH with ONLY label and/or blurb in the body);
//   - let go of the space's keep (PATCH with ONLY permanent: false), so it can be trashed;
//   - move the space to the trash (soft delete, 30 days to restore; restoring is not a public move at all).
// The route handlers still check that the caller owns the space (requireSpaceOwnerOrAdmin*); this only stops the
// gate refusing them up front. Never through here: making anything public, purge, sharing keys, owner change,
// accounts, sign-in, keys (refusalFor above runs first and is untouched). Each pass is logged as `owner-door`.
// One switch turns it off again: DI_CLI_OWNER_DOORS=off.
const OWNER_DOOR_BODY_KEYS = Object.freeze(['label', 'blurb'])
const OWNER_DOORS = Object.freeze([
  { name: 'invite', method: 'POST', test: /^\/api\/spaces\/[^/]+\/invites\/?$/i },
  { name: 'trash', method: 'DELETE', test: /^\/api\/spaces\/[^/]+\/?$/i },
  {
    name: 'unkeep',
    method: 'PATCH',
    test: /^\/api\/spaces\/[^/]+\/?$/i,
    body: (body) => body && typeof body === 'object' && Object.keys(body).length === 1 && body.permanent === false
  },
  {
    name: 'rename',
    method: 'PATCH',
    test: /^\/api\/spaces\/[^/]+\/?$/i,
    body: (body) => {
      const keys = Object.keys(body && typeof body === 'object' ? body : {})
      return keys.length > 0 && keys.every((key) => OWNER_DOOR_BODY_KEYS.includes(key))
    }
  }
])

const ownerDoorsOn = (env = process.env) => String(env.DI_CLI_OWNER_DOORS || '').toLowerCase() !== 'off'

// The owner door a request goes through, or null. Pure: the handler still decides ownership.
const ownerDoorFor = (method, path, body, env = process.env) => {
  if (!ownerDoorsOn(env)) return null
  const verb = String(method || '').toUpperCase()
  const where = String(path || '')
  const door = OWNER_DOORS.find((d) => d.method === verb && d.test.test(where) && (!d.body || d.body(body)))
  return door ? door.name : null
}

// The ask doors (the approve tap, owner 2026-12-11 N9157 "i dont want to do nothing that we have mcp and the api and the
// other ways that u can do", N9159 "yes"; docs/architecture/APPROVE_TAP.md). A few door-opening steps a terminal login is
// refused may instead be ASKED for: the request carries `X-Di-Ask: yes`, the gate answers it itself with 202 and an ask id,
// and NOTHING reaches the route's handler. The step waits for the person's own yes (on /yes with their session, or in
// di.net) and runs then, as that person, re-checked at that moment. Without the header the answer is the 403 it always was.
// One switch turns asking off: DI_CLI_ASKS=off.
const ASK_HEADER = 'x-di-ask'
const ASK_DOORS = Object.freeze([
  { kind: 'ask.project.trash', method: 'DELETE', test: /^\/api\/projects\/([^/]+)\/?$/i },
  { kind: 'ask.space.join-code', method: 'POST', test: /^\/api\/spaces\/([^/]+)\/join-codes\/?$/i },
  // a chat's question for the person: the machine's monitor reporter asks, the person taps a pick in the Monitor's
  // Chats tab, the reporter picks the answer up once and types it into that chat (owner N9179, N9186)
  { kind: 'ask.chat.answer', method: 'POST', test: /^\/api\/monitor\/chats\/([^/]+)\/answer\/?$/i }
])

const asksOn = (env = process.env) => String(env.DI_CLI_ASKS || '').toLowerCase() !== 'off'

// The ask door a request goes through, or null: { kind, target } (target = the id in the path). Pure.
const askDoorFor = (method, path, headers = {}, env = process.env) => {
  if (!asksOn(env)) return null
  if (String(headers[ASK_HEADER] || '').toLowerCase() !== 'yes') return null
  const verb = String(method || '').toUpperCase()
  const where = String(path || '')
  for (const door of ASK_DOORS) {
    if (door.method !== verb) continue
    const m = where.match(door.test)
    if (!m) continue
    try { return { kind: door.kind, target: decodeURIComponent(m[1]) } } catch { return null } // a broken %-escape: no ask
  }
  return null
}

// "Reach: public" is the catalogue's word for a move that opens a door
// (sdk/reach.js). Several entries can match one path; any one being public is
// enough to refuse, because the guard cannot know which handler Express runs.
const reachRefusalFor = (method, path) => {
  const where = String(path || '')
  const entries = matchEntries(method, where)
  const open = entries.find((entry) => entry.reach === 'public')
  if (open) {
    return {
      rule: `${open.route} (reach: public)`,
      reason: 'This opens a door — a new audience could see, edit or reach something, or it deletes — and a terminal login never does that. Do it in the browser, signed in as yourself.'
    }
  }
  if (!entries.length && /^\/api(?:\/|$)/i.test(where)) {
    return {
      rule: 'an /api route the catalogue does not describe',
      reason: 'A terminal login reaches only routes the server has described and classified (serverXR/src/catalogue); this one is not among them.'
    }
  }
  return null
}

// readToken(req)           -> the bearer, or null
// resolveState(req, token) -> the auth state the token stands for, or null
// onAsk(req, res, state, door) -> answers an ask door itself (asksRoutes.js); absent = asking is not offered here
const createCliTokenGate = ({ readToken, resolveState, cookieName, logger, onAsk = null }) => (req, res, next) => {
  const token = readToken(req)
  if (!token || !String(token).startsWith(TOKEN_PREFIX)) return next()

  const ask = typeof onAsk === 'function' ? askDoorFor(req.method, req.path, req.headers) : null
  if (ask) {
    const state = resolveState(req, token)
    if (!state) {
      return res.status(401).json({
        error: 'cli_token_invalid',
        reason: 'This terminal login is unknown, expired or ended. Run `di login` again.'
      })
    }
    holdBackSessionCookie(res, cookieName, () => {})
    logger.warn(`[cli-token] ask ${JSON.stringify({ kind: ask.kind, subject: state.subject, tokenId: state.cliTokenId || null, method: req.method, path: req.path })}`)
    // Answered here, never by the route: the step itself runs only after the person's yes.
    return Promise.resolve(onAsk(req, res, state, ask)).catch((error) => {
      if (!res.headersSent) res.status(error?.status || 500).json({ error: error?.status ? error.message : 'The ask could not be made.' })
    })
  }

  const door = isOwnRoute(req.method, req.path) ? null : ownerDoorFor(req.method, req.path, req.body)
  if (!isOwnRoute(req.method, req.path)) {
    const refusal = refusalFor(req.method, req.path, req.body) || (door ? null : reachRefusalFor(req.method, req.path))
    if (refusal) {
      logger.info(`[cli-token] refused ${JSON.stringify({ method: req.method, path: req.path, rule: refusal.rule })}`)
      return res.status(403).json({ error: 'not_through_cli', rule: refusal.rule, reason: refusal.reason })
    }
  }

  const state = resolveState(req, token)
  if (!state) {
    return res.status(401).json({
      error: 'cli_token_invalid',
      reason: 'This terminal login is unknown, expired or ended. Run `di login` again.'
    })
  }

  if (!isOwnRoute(req.method, req.path)) {
    // The trash door is the one owner door the below-root list also names (DELETE /api/spaces/:spaceId):
    // it passes that list too, and the handler still checks the caller owns the space.
    const tierRefusal = door === 'trash' ? null : tierRefusalFor('member', req.method, req.path)
    if (tierRefusal) {
      logger.info(`[cli-token] refused ${JSON.stringify({ method: req.method, path: req.path, rule: tierRefusal.rule })}`)
      return res.status(403).json({ error: 'not_through_cli', rule: tierRefusal.rule, reason: tierRefusal.reason })
    }
  }

  // Logged only once the token is known to be live, so a dead-token probe leaves no owner-door line.
  if (door) logger.warn(`[cli-token] owner-door ${JSON.stringify({ door, subject: state.subject, method: req.method, path: req.path })}`)

  holdBackSessionCookie(res, cookieName, () => {
    logger.warn(`[cli-token] held back a session cookie ${JSON.stringify({ subject: state.subject, method: req.method, path: req.path })}`)
  })

  if (WRITE_METHODS.has(String(req.method).toUpperCase())) {
    const path = req.path
    res.on('finish', () => {
      logger.info(`[cli-token] write ${JSON.stringify({
        subject: state.subject,
        actor: 'di.cli',
        tokenId: state.cliTokenId || null,
        method: req.method,
        path,
        status: res.statusCode
      })}`)
    })
  }
  next()
}

module.exports = { createCliTokenGate, reachRefusalFor, ownerDoorFor, askDoorFor, isOwnRoute, OWN_ROUTES, ASK_DOORS, ASK_HEADER }
