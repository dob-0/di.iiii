// The approve tap — docs/architecture/APPROVE_TAP.md.
//
// A terminal login (`di login`: the person's own agent) may not open a door alone (cliTokenGate.js). For the ask
// doors it may ASK instead: cliTokenGate answers the request through `onAsk` below with 202 and an ask id; the step
// waits as a pending action (approvalGate.createAsk) until the SAME person says yes — on /yes in their own
// signed-in browser (POST /api/asks/:id/decision here), or in di.net when a console is configured (the signed
// decision route in index.js). Then it runs as that person, with their rights re-checked at that moment.
//
//   GET  /api/asks                     session   your asks: waiting ones and the last day's answered ones
//   POST /api/asks/:id/decision        session   { intentHash, approve } — signed in in person, never a token
//   POST /api/auth/cli/asks/:id        terminal  { pickup } — how my ask stands; a result meant for me, once
//
// The pattern is RFC 8628 (device authorization grant) turned around: the device is already the person, the STEP
// needs the person's approval on a device they trust; the terminal polls with words from §3.5.

const ASK_WHY_HEADER = 'x-di-ask-why'
const TRASH_DAYS = 30

const cleanText = (value, max) => String(value ?? '')
  // eslint-disable-next-line no-control-regex -- control characters are exactly what is taken out
  .replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, max)

const whyOf = (req) => {
  const raw = req.get(ASK_WHY_HEADER)
  if (!raw) return ''
  try { return cleanText(decodeURIComponent(raw), 300) } catch { return cleanText(raw, 300) }
}

const httpError = (status, message) => Object.assign(new Error(message), { status })

function registerAsks(router, {
  approvalGate,
  logger,
  getAuthState,
  findUserById,
  isSignedInPerson,
  // The server's own name for itself (never the request's Host header, which the asker writes); '' = left out.
  hostLabel = () => '',
  resolveProjectContext,
  loadSpaceMeta,
  ensureSpaceWritable = async () => {},
  deleteProject,
  issueJoinCode,
  joinCodeTtlSeconds = 600,
  ownerOrAdminNow,
  tellFollows = () => {}
}) {
  // ── the kinds: what each ask does, re-checked when it runs ─────────────────

  const KINDS = {
    'ask.project.trash': {
      async prepare(target, state, req) {
        // Not there and not yours answer the same 404, as the project routes do: an ask never confirms a private id.
        const project = await resolveProjectContext(target)
        if (!project || !(await ownerOrAdminNow(project.spaceId, state.subject))) throw httpError(404, 'Project not found, or not one you may put in the trash.')
        const meta = await loadSpaceMeta(project.spaceId).catch(() => null)
        const title = cleanText(project.meta?.title || project.projectId, 120)
        return {
          args: { projectId: project.projectId, spaceId: project.spaceId },
          words: {
            what: `Put "${title}" in the trash`,
            where: [cleanText(hostLabel(req), 80), `space ${cleanText(meta?.label || project.spaceId, 80)}`, `project ${cleanText(project.projectId, 120)}`].filter(Boolean).join(' · '),
            undo: `Restore it from the space's trash within ${TRASH_DAYS} days.`
          }
        }
      },
      async run({ projectId, spaceId }) {
        const now = await resolveProjectContext(projectId)
        if (!now || now.spaceId !== spaceId) throw new Error('the project is no longer in the space this ask named; nothing was changed')
        await ensureSpaceWritable(spaceId)
        await deleteProject(spaceId, projectId)
        tellFollows(spaceId)
        return { outcome: `In the trash. Restore it within ${TRASH_DAYS} days.` }
      }
    },
    'ask.space.join-code': {
      onPickup: true,
      async prepare(target, state, req) {
        const meta = await loadSpaceMeta(target).catch(() => null)
        if (!meta || !(await ownerOrAdminNow(meta.id || target, state.subject))) throw httpError(404, 'Space not found, or not one you may let a machine follow.')
        const machine = cleanText(state.cliTokenLabel || 'the terminal that asked', 80)
        return {
          args: { spaceId: meta.id || target },
          words: {
            what: `Let ${machine} follow the space "${cleanText(meta.label || target, 80)}"`,
            where: [cleanText(hostLabel(req), 80), `space ${cleanText(meta.label || meta.id || target, 120)}`].filter(Boolean).join(' · '),
            undo: 'On that machine: its sync light → Stop following. Edits stop crossing; nothing is deleted.'
          }
        }
      },
      // Runs only when the asking terminal picks it up: the four words go to it, once, and are never stored.
      async run({ spaceId }, { subject }) {
        const issued = issueJoinCode({ spaceId, ownerUserId: subject || null })
        return {
          outcome: `Four words handed to the terminal; they work once, for ${Math.round(joinCodeTtlSeconds / 60)} minutes.`,
          code: issued.code,
          words: issued.words,
          expiresAt: issued.expiresAt,
          ttlSeconds: joinCodeTtlSeconds
        }
      }
    },
    // A chat's open question (the Monitor's Chats tab, owner N9179/N9186). The machine's monitor reporter asks with the
    // chat's question and its picks; the person taps one; the reporter picks the answer up ONCE and types it into that
    // chat as the person's own line (di-chat-say). Nothing runs on the server: the answer is handed to the asker only.
    'ask.chat.answer': {
      onPickup: true,
      async prepare(target, state, req) {
        const body = req.body || {}
        const chatId = cleanText(target, 80)
        const question = cleanText(body.question, 240)
        const picks = Array.isArray(body.picks) ? body.picks.map((p) => cleanText(p, 40)).filter(Boolean) : []
        if (!chatId || !question) throw httpError(400, 'A chat question needs the chat and the question.')
        if (picks.length < 2 || picks.length > 4 || new Set(picks).size !== picks.length) throw httpError(400, 'A chat question needs 2 to 4 different picks.')
        const title = cleanText(body.title || chatId, 80)
        const host = cleanText(body.host || state.cliTokenLabel || '', 63)
        return {
          args: { chatId, host, title, question, picks },
          words: {
            what: `Answer "${title}": ${question}`,
            where: [host, `chat ${title}`].filter(Boolean).join(' · '),
            undo: 'Your answer is typed into that chat; to change it, tell the chat.'
          }
        }
      },
      // only the person who asked through their own terminal login reaches this; their own chat, no other right needed
      reauthorize: async () => true,
      async run({ question }, { answer }) {
        if (!answer) throw new Error('no answer was given')
        // the exact line the chat receives; the Chats tab shows the same line before the tap
        return { outcome: 'Handed to the machine; it types it into the chat.', text: `${answer} — to your question: ${question}` }
      }
    }
  }

  for (const [kind, def] of Object.entries(KINDS)) {
    approvalGate.registerExecutor(kind, (args, actor) => def.run(args, actor || {}), { onPickup: Boolean(def.onPickup) })
    // The right is the account's own, read again when the step runs: an hour can pass, ownership can move.
    approvalGate.registerReauthorizer(kind, def.reauthorize || ((args, subject) => ownerOrAdminNow(args?.spaceId, subject)))
  }

  // ── the terminal's side ────────────────────────────────────────────────────

  // Called by cliTokenGate for an ask door, with the terminal login's live state. Never runs the step.
  async function onAsk(req, res, state, door) {
    const def = KINDS[door.kind]
    if (!def) throw httpError(404, 'This step cannot be asked for.')
    const prepared = await def.prepare(door.target, state, req)
    const label = cleanText(state.cliTokenLabel || 'a terminal login', 80)
    const ask = { ...prepared.words, why: whyOf(req), askedBy: label }
    const made = await approvalGate.createAsk({ kind: door.kind, args: prepared.args, actorState: state, ask, req })
    res.set('Cache-Control', 'no-store')
    res.status(202).json({
      ask: {
        id: made.id,
        kind: door.kind,
        what: ask.what,
        where: ask.where,
        undo: ask.undo,
        status: 'authorization_pending',
        expiresAt: made.expiresAt
      },
      // Only this terminal holds it; the poll needs it, with this same login.
      pickup: made.pickup,
      poll: { method: 'POST', path: `/api/auth/cli/asks/${made.id}`, interval: 5 },
      yes: '/yes'
    })
  }

  router.post('/api/auth/cli/asks/:id', async (req, res, next) => {
    try {
      res.set('Cache-Control', 'no-store')
      const state = getAuthState(req)
      if (!state?.cliTokenId) return res.status(401).json({ error: 'cli_token_required' })
      const outcome = await approvalGate.pickupAsk({ id: req.params.id, tokenId: state.cliTokenId, pickup: req.body?.pickup })
      if (outcome.body?.status === 'done' || outcome.body?.status === 'failed') {
        logger.info(`[asks] picked up ${JSON.stringify({ id: req.params.id, subject: state.subject, status: outcome.body.status })}`)
      }
      res.status(outcome.status).json(outcome.body)
    } catch (error) { next(error) }
  })

  // ── the person's side: /yes ────────────────────────────────────────────────

  const requirePerson = (req, res) => {
    const state = getAuthState(req)
    if (!state?.authenticated) { res.status(401).json({ error: 'auth_required' }); return null }
    const subject = state.subject ? String(state.subject) : ''
    // A cookie session of a real account; a token (state.actor) never reaches here (actTokenGate refuses /api/asks/**).
    const isCookieSession = state.type === 'session' && !state.actor && subject && !subject.startsWith('guest:')
    const user = isCookieSession ? findUserById(subject) : null
    if (!user) { res.status(403).json({ error: 'account_required' }); return null }
    return { state, user }
  }

  router.get('/api/asks', (req, res, next) => {
    try {
      res.set('Cache-Control', 'no-store')
      const who = requirePerson(req, res)
      if (!who) return
      // ?kind=chat: the Chats tab's questions; else the door asks for /yes (chat questions are answered in the Chats tab)
      const chat = req.query?.kind === 'chat'
      res.json({ asks: approvalGate.listAsks(who.user.id, chat ? { kinds: ['ask.chat.answer'] } : { notKinds: ['ask.chat.answer'] }) })
    } catch (error) { next(error) }
  })

  router.post('/api/asks/:id/decision', async (req, res, next) => {
    try {
      res.set('Cache-Control', 'no-store')
      const who = requirePerson(req, res)
      if (!who) return
      if (typeof req.body?.approve !== 'boolean') return res.status(400).json({ error: 'approve must be true or false' })
      if (typeof req.body?.intentHash !== 'string') return res.status(400).json({ error: 'intentHash is required' })
      // A yes runs a door step as the person: it needs a person who signed in, as approving a machine does.
      if (req.body.approve && !isSignedInPerson(who.state)) return res.status(403).json({ error: 'signin_required' })
      const answer = req.body.answer === undefined ? null : req.body.answer
      const outcome = await approvalGate.decideAsk({ id: req.params.id, subject: who.user.id, intentHash: req.body.intentHash, approve: req.body.approve, answer })
      logger.info(`[asks] decision ${JSON.stringify({ id: req.params.id, subject: who.user.id, approve: req.body.approve, status: outcome.body?.status || null })}`)
      res.status(outcome.status).json(outcome.body)
    } catch (error) { next(error) }
  })

  return { onAsk, KINDS }
}

module.exports = { registerAsks, ASK_WHY_HEADER }
