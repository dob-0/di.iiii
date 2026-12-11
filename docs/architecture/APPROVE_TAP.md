# The approve tap: an agent asks, the person says yes

**Decision.** The owner, 2026-12-11 (N9157): "i dont want to do nothing that we have mcp and the api and the other ways that
u can do"; N9159: "yes" to the plan below. Spec: the agent reports' `SPEC-hayfilm-culture-next.md`, Job D.

**Before.** A terminal login (`di login`, [CLI_LOGIN.md](CLI_LOGIN.md)) acts as its person but is refused every step that opens a
door: putting a project in the trash, making four join words for a machine to follow a space, and the rest the catalogue marks
`reach: public`. The answer was a 403 and the work stopped; the person had to do the step by hand in the browser.

**After.** For a few named steps the terminal may *ask* instead. The step waits, unrun, until the same person says yes on `/yes`
in their own signed-in browser (desk or phone). Then it runs as that person, with
their right read again at that moment. No answer within an hour is a no. Nothing else changes: without the ask header every
refusal is the 403 it was.

## Method (established, not invented)

| Part | Source |
|---|---|
| A device asks, the person approves on a device they trust, the device polls with `authorization_pending` / `access_denied` / `expired_token` | OAuth 2.0 Device Authorization Grant, **RFC 8628** §3.4–3.5, turned around: the device is already the person, the *step* needs their yes |
| The pending step, its intent hash, its expiry, re-authorization at run time, recovery after a restart | the existing approval gate (`serverXR/src/approvalGate.js`, `pendingActionStore.js`), reused, not copied |
| The account holder confirms a sensitive step again, in person, before it runs | the same shape as GitHub's "sudo mode" |
| Least privilege: the token itself still can never do the step | NIST SP 800-53 AC-6 |

## The flow

1. The terminal sends the refused request with `X-Di-Ask: yes` (and, optionally, `X-Di-Ask-Why: <url-encoded reason>`).
2. `cliTokenGate` sees an ask door, checks the login is alive, and hands it to `asksRoutes.onAsk`. **The route's handler never
   runs.** The kind's `prepare` checks the person may take this step now and writes the words the person will read.
3. `approvalGate.createAsk` stores a pending action (kind, args, intent hash, the words, the asking login's id, the SHA-256 of a
   fresh pickup secret). No phone ping yet (see "owed"). The answer is **202**:
   `{ ask: { id, kind, what, where, undo, status: 'authorization_pending', expiresAt }, pickup, poll: { method, path, interval: 5 }, yes: '/yes' }`.
4. The person opens `/yes`: `GET /api/asks` lists their waiting asks and the last day's answered ones. "Yes, do it" or "No" is
   `POST /api/asks/:id/decision { intentHash, approve }`.
5. On a yes the step runs at once, as the person, after its re-authorization, and only if the asking login is still alive. A kind whose result belongs to the terminal (the
   four join words) is only marked approved; it runs when the terminal picks it up.
6. The terminal polls `POST /api/auth/cli/asks/:id { pickup }` with the **same** login: `authorization_pending`, then
   `done` once the step has run (with `outcome`, and `result` for a pickup kind), `access_denied`, `failed` or `expired_token`.

## The ask doors (today)

| Kind | Request | Runs | Undo |
|---|---|---|---|
| `ask.project.trash` | `DELETE /api/projects/:id` | at the yes | restore from the space's trash within 30 days |
| `ask.space.join-code` | `POST /api/spaces/:id/join-codes` | at the asking terminal's pickup, within 10 minutes of the yes; the words go to it once and are never stored | end the machine's key: Manage → Machines → End |

A new door is one entry in `ASK_DOORS` (`cliTokenGate.js`) and one kind in `asksRoutes.js` (`prepare`, `run`), with its test.
`DI_CLI_ASKS=off` turns asking off on a server.

## Threats and what answers them

| Threat | Answer |
|---|---|
| A token (terminal, di.bo, sync key) says yes to itself | `/api/asks/**` is refused to terminal and di.bo tokens before any route (`actTokenGate`'s di.bo refusals, which the terminal gate applies too); every other kind of key (sync key, API token, guest) is stopped by the route, which accepts only a cookie session of a real account. The decision needs a cookie session of a real account, and a **yes** needs one that signed in in person (`via: 'signin'`), as approving a machine does. |
| Someone else decides, or sees, my ask | Every read and decision is filtered by the asking account; another account gets 404. The one console (di.net) answers for the owner, so `handleDecision` refuses every ask row (`not_found`), and asks are not sent to it. |
| A stolen terminal login asks, and is ended before the person answers | A yes checks the asking login is still alive; an ended or expired one turns the yes into "nothing ran". |
| Asking is used to probe private ids | A project or space that does not exist and one the person may not act on answer the same 404, as the project routes do. |
| The step changes between the ask and the yes | The decision carries the intent hash the person was shown; a mismatch is 409. The args are stored server-side and never come back over the wire. |
| The right is gone by the time of the yes | The kind's re-authorizer re-reads owner/admin at run time; a lost right is `actor_no_longer_authorized` and nothing runs. The trash step also checks the project is still in the space the ask named. |
| Another machine of mine collects the four words | The pickup needs the asking login's id **and** its pickup secret (only a hash is stored); either wrong is the same 404. |
| The words are handed out twice | The first pickup claims the row in one `UPDATE … WHERE picked_up_at IS NULL`; a second sees `expired_token`. |
| A flood of asks on the person's phone | At most 10 waiting asks per account (429); each ends after an hour. |
| Cross-site request decides | Session cookie `SameSite=Lax`, JSON body required, as in CLI_LOGIN.md. |
| Words that mislead (control characters, bidi overrides, a forged Host) | Every shown text is cleaned of control and bidi characters and capped; the server's name in "where" comes from its own setting (`APPROVAL_CALLBACK_URL`), never from the request's Host header; the machine label is shown as text, never as a person's name. |

## Where it lives

- `serverXR/src/cliTokenGate.js`: `ASK_DOORS`, `askDoorFor`, the gate's ask branch.
- `serverXR/src/routes/asksRoutes.js`: the kinds, `onAsk`, the three routes.
- `serverXR/src/approvalGate.js`: `createAsk`, `listAsks`, `decideAsk`, `pickupAsk`; pickup kinds are skipped by boot recovery.
- `serverXR/src/pendingActionStore.js` + `db.js`: five columns on `pending_actions` (`ask`, `ask_token_id`, `pickup_hash`,
  `picked_up_at`, `outcome`).
- `src/pages/YesPage.jsx` (`/yes`): the person's page. Its look waits for the owner's yes on the sketch.
- Tests: `serverXR/src/approveTap.test.js` (real HTTP through the real gates, in-memory database) and one case in
  `cliLoginContracts.test.js` (a spawned serverXR: ask, yes, project in the trash, four words picked up once).

## Not validated, and owed

- The `/yes` page look (sketch shown 2026-12-11, owner's yes pending) and its pictures at every size.
- di.net's Yes/No ping: off for asks until the console proves whose phone it is (a configured account per console, checked
  against the ask's account in `handleDecision`); then the console on the Mac is updated and the secret set (the owner's window).
- The four words come back without the follow addresses the normal join-code route returns; add them when the terminal
  helper is written.
- No pause after a No: a terminal may ask again at once (the cap of 10 waiting asks still holds).
- A `di` command that asks and polls (today: curl with the login token).
- First real uses: the old wiki project to the trash; four words for a machine to follow the Hayfilm space.
