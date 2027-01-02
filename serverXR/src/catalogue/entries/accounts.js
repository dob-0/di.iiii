// Catalogue entries: accounts. Shape and rules: ../index.js.

module.exports = [
  {
    route: "POST /api/auth/password/forgot",
    summary: "request a password-reset email",
    reach: "private",
    role: "guest",
    agent: false,
    note: "answers the same way ('a message is on its way') whether or not the address has an account — never confirm which addresses exist."
  },
  {
    route: "POST /api/auth/password/login",
    summary: "sign in with an email/username and password, mints a session cookie",
    reach: "private",
    role: "guest",
    agent: false
  },
  {
    route: "GET /api/auth/password/magic",
    summary: "consume a passwordless sign-in link and redirect back signed in (or to an error state)",
    reach: "read",
    role: "guest",
    agent: false
  },
  {
    route: "POST /api/auth/password/magic",
    summary: "request a passwordless sign-in link by email",
    reach: "private",
    role: "guest",
    agent: false
  },
  {
    route: "POST /api/auth/password/register",
    summary: "create a first-party account with an email or a username and a password",
    reach: "private",
    role: "guest",
    agent: false,
    note: "registration never grants a role or space access — a fresh account is scoped to nothing."
  },
  {
    route: "GET /api/auth/password/reset",
    summary: "hand a password-reset token to the frontend's reset form via a redirect",
    reach: "read",
    role: "guest",
    agent: false
  },
  {
    route: "POST /api/auth/password/reset",
    summary: "set a new password using a reset token, then sign in",
    reach: "private",
    role: "guest",
    agent: false
  },
  {
    route: "GET /api/auth/password/verify",
    summary: "consume an email-verification token and redirect back",
    reach: "read",
    role: "guest",
    agent: false
  },
  {
    route: "GET /api/auth/github",
    summary: "sign in with GitHub: this server's own registration if it has one, otherwise through the sign-in hub (docs/architecture/AUTH_HUB.md)",
    reach: "read",
    role: "guest",
    agent: false,
    note: "a browser redirect, not an API: it ends in a session cookie. Offered only when GET /api/auth/providers says github: true."
  },
  {
    route: "GET /api/auth/google",
    summary: "sign in with Google: this server's own registration if it has one, otherwise through the sign-in hub (docs/architecture/AUTH_HUB.md)",
    reach: "read",
    role: "guest",
    agent: false,
    note: "a browser redirect, not an API: it ends in a session cookie. Offered only when GET /api/auth/providers says google: true."
  },
  {
    route: "GET /api/auth/hub/callback",
    summary: "where the sign-in hub returns a person with a signed pass; the pass is checked (signature, this address, this browser, once) and becomes a session here",
    reach: "read",
    role: "guest",
    agent: false,
    note: "only the hub's own redirect lands here; a pass without the matching di_hub cookie in the same browser is refused."
  },
  {
    route: "GET /api/auth/providers",
    summary: "which sign-in methods this server offers (github/google/telegram/password), whether it can send mail, and whether the sign-in hub answered (hub.reachable, hub.via)",
    reach: "read",
    role: "guest",
    agent: false
  },
  {
    route: "DELETE /api/auth/session",
    summary: "sign out: clears the session cookie and bumps the account's token version, revoking every other copy of it",
    reach: "private",
    role: "guest",
    agent: false
  },
  {
    route: "GET /api/auth/session",
    summary: "who the caller is right now — role, space scope, sandbox id, space-creation quota — minting a fresh guest session if there wasn't one",
    reach: "read",
    role: "guest",
    agent: false,
    note: "issuing a new guest session provisions a real sandbox space (filesystem + DB writes)."
  },
  {
    route: "POST /api/auth/session",
    summary: "sign in with a static API token, or acknowledge auth-disabled mode",
    reach: "private",
    role: "guest",
    agent: false
  },
  {
    route: "POST /api/auth/telegram/login-link",
    summary: "di.bo only: mint a one-time, 10-minute sign-in link for a Telegram id (the callback creates the account if it is new)",
    reach: "private",
    role: "guest",
    agent: false,
    note: "guarded by the x-telegram-login-secret header, not by a role; registered only when TELEGRAM_LOGIN_SECRET is set."
  },
  {
    route: "POST /api/auth/telegram/whoami",
    summary: "di.bo only: whether a Telegram id is bound to an account, and the spaces that account reaches — a lookup, never a login",
    reach: "private",
    role: "guest",
    agent: false,
    note: "guarded by the x-telegram-login-secret header; registered only when TELEGRAM_LOGIN_SECRET is set."
  },
  {
    route: "GET /api/auth/telegram/callback",
    summary: "a person opens their Telegram sign-in link here; the single-use token becomes a session",
    reach: "read",
    role: "guest",
    agent: false,
    note: "a browser redirect, not an API. Every failure (unknown, expired, spent, forged) lands on the same ?auth=error."
  },
  {
    route: "POST /api/auth/telegram/act-token",
    summary: "di.bo only: a 15-minute bearer (dii_tgact_) that acts as the account already bound to a Telegram id — that person's own role and spaces, marked actor di.bo",
    reach: "private",
    role: "guest",
    agent: false,
    input: {
      body: {
        type: "object",
        required: ["telegramId"],
        properties: { telegramId: { type: "string", pattern: "^[0-9]{1,20}$" } }
      }
    },
    note: "guarded by the x-telegram-login-secret header. 404 {bound:false} for an id with no account — it never creates one. The token is refused on /api/auth/*, /api/users*, sync keys, integrations, DMs, approvals, invite redeem and space ownership (serverXR/src/actTokenGate.js); every write it makes is logged and stamped 'via di.bo'. Tiers (actTokenTier.js, server env ACT_TOKEN_ROOT_TELEGRAM_IDS / ACT_TOKEN_ADMIN_TELEGRAM_IDS): root = the account's reach; admin = that minus platform settings (config, /api/admin, estate, commons moderation, deleting a whole space); member (default) = role capped at editor, own spaces only, same refusals as admin."
  },
  {
    route: "POST /api/invites/redeem",
    summary: "redeem an invite token, adding the invited space to the caller's own session scope",
    reach: "private",
    role: "editor",
    agent: false,
    note: "the door was already opened when the invite was minted (POST /api/spaces/:spaceId/invites, reach public) — this only lets the holder of that token exercise it."
  },
  {
    route: "GET /api/users",
    summary: "list every account: email, role, space scope, unrestricted flag",
    reach: "read",
    role: "admin",
    agent: false
  },
  {
    route: "PATCH /api/users/:userId",
    summary: "change a user's role, space scope, or unrestricted (reaches-everything) flag",
    reach: "public",
    role: "admin",
    agent: false,
    note: "grants roles and/or space access directly — may go through the approval gate."
  },
  {
    route: "POST /api/auth/device/start",
    summary: "a terminal asks to be signed in: gets a secret it keeps and a short code a person types in the browser (di login)",
    reach: "private",
    role: "guest",
    agent: false,
    note: "opens no access by itself: nothing is signed in until a person with an account approves the code at /device. 404 login_not_available where there are no accounts (a `di up` install). docs/architecture/CLI_LOGIN.md."
  },
  {
    route: "POST /api/auth/connect/sync",
    summary: "a connected machine shows one of its connect keys and gets keys for spaces its person gained since",
    reach: "private",
    role: "guest",
    agent: false,
    note: "stays connected: covered by the first consent, ended by Disconnect. Any other bearer answers 404 not_found. docs/architecture/CLI_LOGIN.md, Connecting a machine."
  },
  {
    route: "GET /api/auth/connect/machines",
    summary: "the signed-in person's connected machines, each with the spaces it follows",
    reach: "read",
    role: "editor",
    agent: false,
    note: "account cookie session only; lists the caller's own machines. No key is ever returned."
  },
  {
    route: "DELETE /api/auth/connect/machines/:id",
    summary: "Disconnect one of the person's machines: ends every connect key it holds",
    reach: "private",
    role: "editor",
    agent: false,
    note: "account cookie session only; another person's machine answers 404. Local work on that machine is not touched."
  },
  {
    route: "POST /api/auth/connect/revoke",
    summary: "a machine that `di connect` connected ends one of its own keys (di disconnect): the key in the bearer header ends itself",
    reach: "private",
    role: "guest",
    agent: false,
    note: "only an edit key whose label starts `connect ` may end itself here; any other key, or none, answers 404 not_found. Ends nothing but the caller's own key. docs/architecture/CLI_LOGIN.md, Connecting a machine."
  },
  {
    route: "POST /api/auth/device/token",
    summary: "the terminal's poll: authorization_pending until the person answers, then its login, once",
    reach: "private",
    role: "guest",
    agent: false,
    note: "400 {error} is the protocol's way of saying not yet: authorization_pending, slow_down, access_denied, expired_token. The token is in the one 200 and is never shown again."
  },
  {
    route: "POST /api/auth/device/lookup",
    summary: "a signed-in person types a terminal's code and sees what is asking (its label, when, from where)",
    reach: "private",
    role: "viewer",
    agent: false,
    note: "an account's own cookie session only — a guest, a sync key, a di.bo token or a terminal login is refused. Rate limited per address and per account."
  },
  {
    route: "POST /api/auth/device/decision",
    summary: "a signed-in person approves or denies the terminal that showed a code",
    reach: "private",
    role: "viewer",
    agent: false,
    note: "approving hands that terminal a login that acts as this person (never public, never accounts or keys). An account's own cookie session only."
  },
  {
    route: "GET /api/auth/cli/tokens",
    summary: "list this account's signed-in terminals: label, when made, when last used, when it would expire",
    reach: "read",
    role: "viewer",
    agent: false
  },
  {
    route: "DELETE /api/auth/cli/tokens/:id",
    summary: "end one of this account's signed-in terminals",
    reach: "private",
    role: "viewer",
    agent: false,
    note: "closing a door: it takes effect on the terminal's next request."
  },
  {
    route: "POST /api/auth/cli/asks/:id",
    summary: "a terminal asks how a step it asked for stands (the approve tap); a result meant for it is handed over once",
    reach: "private",
    role: "viewer",
    agent: false,
    note: "answers only to the terminal login that made the ask, with the pickup secret it got then (body { pickup }). Status words from RFC 8628 §3.5: authorization_pending, access_denied, expired_token; then done or failed. docs/architecture/APPROVE_TAP.md."
  },
  {
    route: "GET /api/asks",
    summary: "the steps your own terminal logins asked for: the waiting ones and the last day's answered ones (the /yes page)",
    reach: "read",
    role: "viewer",
    agent: false,
    note: "a signed-in account's own cookie session only; refused to every token (a key never answers an ask)."
  },
  {
    route: "POST /api/asks/:id/decision",
    summary: "say yes or no to a step one of your terminal logins asked for; a yes runs it as you, re-checked now",
    reach: "private",
    role: "viewer",
    agent: false,
    input: { body: { type: "object", required: ["intentHash", "approve"], properties: { intentHash: { type: "string" }, approve: { type: "boolean" } } } },
    note: "a person who signed in (not a cookie made another way) for a yes; only asks made by the same account. Refused to every token."
  },
  {
    route: "GET /api/auth/cli/whoami",
    summary: "a terminal asks who its login is and when it ends",
    reach: "read",
    role: "viewer",
    agent: false,
    note: "answers only to a terminal's own login (Authorization: Bearer dii_cli_…); everything else under /api/auth is refused to that login."
  },
  {
    route: "DELETE /api/auth/cli/token",
    summary: "a terminal ends its own login (di logout)",
    reach: "private",
    role: "viewer",
    agent: false
  },
]
