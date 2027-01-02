const { DatabaseSync } = require('node:sqlite')

let _db = null

// What the start-up passes did on the last initDb, for the server to say in its
// own log (index.js). This file takes no sibling module on purpose: the image
// layout test (scripts/space-bundle.test.js) runs it alone, as the CLI tools do.
let _startupReport = { archivedTitlesMoved: 0 }
const getStartupReport = () => ({ ..._startupReport })

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS spaces (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL DEFAULT '',
    permanent INTEGER NOT NULL DEFAULT 0,
    allow_edits INTEGER NOT NULL DEFAULT 1,
    is_public INTEGER NOT NULL DEFAULT 0,
    published_project_id TEXT,
    scene_version INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    last_touched_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS space_ops (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    data TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_space_ops ON space_ops(space_id, version);

  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
    title TEXT NOT NULL DEFAULT 'Untitled Project',
    document_version INTEGER NOT NULL DEFAULT 0,
    source TEXT NOT NULL DEFAULT 'project',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    last_touched_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_projects_space ON projects(space_id);

  -- A shelf inside a space. Until 2026-09-10 the only container was the space
  -- itself, so anything that was a GROUP of works — an open call's entries, a
  -- week of a camp, a roster — had to become either a whole space of its own or
  -- a flat pile of siblings. One space held 74 of 200 projects for exactly that
  -- reason. A collection groups without becoming a place.
  CREATE TABLE IF NOT EXISTS collections (
    id TEXT PRIMARY KEY,
    space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
    label TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_collections_space ON collections(space_id, position);

  CREATE TABLE IF NOT EXISTS project_ops (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    data TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_project_ops ON project_ops(project_id, version);

  -- Ops that claimed a version their project never reached: rows in
  -- project_ops above projects.document_version. Two servers on one data
  -- folder (2026-10-02, main-desk) left a project at document_version 809 with ops
  -- 805-819, and every later write at 810 failed the UNIQUE index with a 500,
  -- forever. projectStore.js quarantineOrphanOps moves such rows here, with
  -- the reason and the version the project actually stood at, instead of
  -- deleting them: nothing is lost, and a person can read what was set aside.
  -- No foreign key on purpose — this is a record, it outlives the project.
  CREATE TABLE IF NOT EXISTS project_ops_quarantine (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    data TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    actor TEXT,
    actor_type TEXT,
    actor_label TEXT,
    original_seq INTEGER,
    document_version INTEGER NOT NULL,
    reason TEXT NOT NULL,
    quarantined_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_project_ops_quarantine ON project_ops_quarantine(project_id, quarantined_at);

  -- The same record for a space's own scene log: rows in space_ops above
  -- spaces.scene_version, which the old three-step scene write (scene.json,
  -- then ops, then version) left when two servers wrote one space or a write
  -- was cut off between its steps (audit 2026-10-09, data F1).
  -- spaceStore.js healOrphanSpaceOps moves them here. No foreign key on
  -- purpose, as above.
  CREATE TABLE IF NOT EXISTS space_ops_quarantine (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    space_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    data TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    actor TEXT,
    actor_type TEXT,
    actor_label TEXT,
    original_seq INTEGER,
    document_version INTEGER NOT NULL,
    reason TEXT NOT NULL,
    quarantined_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_space_ops_quarantine ON space_ops_quarantine(space_id, quarantined_at);

  -- A breadcrumb left by scripts/project-move.mjs. Project ids are global and
  -- the row it moves keeps its id, so /api/projects/:projectId keeps working
  -- on its own — but the OLD space's bare vanity link
  -- (/{oldSpace}/{projectSlugOrId}, resolved by /api/resolve/:space/:project in
  -- index.js) explicitly checks "does this project still live in this space"
  -- and 404s the moment it doesn't. One row per move lets that one resolver
  -- answer with a pointer instead of a dead end, without a project carrying
  -- its own history of every space it ever lived in.
  CREATE TABLE IF NOT EXISTS project_moves (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id TEXT NOT NULL,
    from_space TEXT NOT NULL,
    to_space TEXT NOT NULL,
    old_slug TEXT,
    moved_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_project_moves_lookup ON project_moves(from_space, project_id, old_slug);

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    provider_id TEXT NOT NULL,
    email TEXT,
    display_name TEXT,
    avatar_url TEXT,
    role TEXT NOT NULL DEFAULT 'editor',
    spaces TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_users_provider ON users(provider, provider_id);

  CREATE TABLE IF NOT EXISTS space_sync_keys (
    id TEXT PRIMARY KEY,
    space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
    owner_user_id TEXT,
    secret_hash TEXT NOT NULL,
    label TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    last_used_at INTEGER,
    expires_at INTEGER,
    revoked INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_sync_keys_space ON space_sync_keys(space_id);

  -- What a sync key did to projects (SPEC_space_sync_keys.md §13.6): every
  -- manage action it attempted, done or refused, and every restore. The host's
  -- per-key limits are counted from here, so a restart does not reset them.
  -- No foreign key: the log outlives a revoked key, and is kept for the owner.
  CREATE TABLE IF NOT EXISTS sync_key_actions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    key_id TEXT NOT NULL,
    key_label TEXT NOT NULL DEFAULT '',
    space_id TEXT NOT NULL,
    action TEXT NOT NULL,
    project_id TEXT,
    to_space_id TEXT,
    outcome TEXT NOT NULL,
    reason TEXT,
    at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_sync_key_actions_key ON sync_key_actions(key_id, action, at);
  CREATE INDEX IF NOT EXISTS idx_sync_key_actions_space ON sync_key_actions(space_id, at);

  CREATE TABLE IF NOT EXISTS space_invites (
    id TEXT PRIMARY KEY,
    space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
    created_by_user_id TEXT,
    secret_hash TEXT NOT NULL,
    label TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    last_used_at INTEGER,
    expires_at INTEGER,
    revoked INTEGER NOT NULL DEFAULT 0,
    use_count INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_space_invites_space ON space_invites(space_id);

  -- Join codes (serverXR/src/joinCodeStore.js): four words that stand in, for ten
  -- minutes and once, for a per-space sync key. Only a hash of the words is kept —
  -- never the words, and never a key: the key is minted at the moment of redeeming.
  CREATE TABLE IF NOT EXISTS space_join_codes (
    id TEXT PRIMARY KEY,
    space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
    owner_user_id TEXT,
    code_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    used_at INTEGER,
    revoked INTEGER NOT NULL DEFAULT 0,
    key_id TEXT
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_join_codes_hash ON space_join_codes(code_hash);
  CREATE INDEX IF NOT EXISTS idx_join_codes_space ON space_join_codes(space_id);

  CREATE TABLE IF NOT EXISTS space_links (
    space_id TEXT PRIMARY KEY REFERENCES spaces(id) ON DELETE CASCADE,
    owner TEXT NOT NULL,
    repo TEXT NOT NULL,
    ref TEXT,
    project_id TEXT NOT NULL,
    entry TEXT NOT NULL DEFAULT 'index.html',
    installation_id INTEGER,
    last_sync_sha TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_space_links_repo ON space_links(owner, repo);

  CREATE TABLE IF NOT EXISTS user_drive_tokens (
    user_id TEXT PRIMARY KEY,
    provider TEXT NOT NULL DEFAULT 'google',
    email TEXT,
    access_token TEXT NOT NULL,
    refresh_token TEXT,
    scope TEXT,
    expires_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS user_ai_connections (
    user_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    label TEXT,
    api_key TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, provider)
  );

  CREATE TABLE IF NOT EXISTS share_posts (
    id TEXT PRIMARY KEY,
    status TEXT NOT NULL,
    text TEXT NOT NULL DEFAULT '',
    link TEXT NOT NULL DEFAULT '',
    media TEXT NOT NULL DEFAULT '[]',
    channels TEXT NOT NULL DEFAULT '[]',
    results TEXT NOT NULL DEFAULT '{}',
    created_by TEXT,
    approved_by TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    approved_at INTEGER,
    sent_at INTEGER
  );

  CREATE TABLE IF NOT EXISTS ai_chats (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    title TEXT,
    node_id TEXT,
    project_id TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_ai_chats_user ON ai_chats (user_id, updated_at);

  CREATE TABLE IF NOT EXISTS ai_messages (
    id TEXT PRIMARY KEY,
    chat_id TEXT NOT NULL REFERENCES ai_chats(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    model TEXT,
    input_tokens INTEGER,
    output_tokens INTEGER,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_ai_messages_chat ON ai_messages (chat_id, created_at);

  CREATE TABLE IF NOT EXISTS mesh_room_lines (
    id TEXT PRIMARY KEY,
    room_id TEXT NOT NULL,
    channel TEXT NOT NULL,
    from_id TEXT NOT NULL DEFAULT '',
    payload TEXT,
    ts INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_mesh_room_lines_room ON mesh_room_lines (room_id);

  CREATE TABLE IF NOT EXISTS space_chat_lines (
    id TEXT PRIMARY KEY,
    space_id TEXT NOT NULL,
    user_id TEXT NOT NULL DEFAULT '',
    user_name TEXT NOT NULL DEFAULT '',
    text TEXT NOT NULL,
    ts INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_space_chat_lines_space ON space_chat_lines (space_id);

  -- One pinned line per room. Not a list: a wall of pins is a second unread
  -- feed, and the whole use of a pin is that there is exactly one thing at the
  -- top of the room everybody sees first.
  CREATE TABLE IF NOT EXISTS space_chat_pins (
    space_id TEXT PRIMARY KEY,
    message_id TEXT NOT NULL,
    pinned_by TEXT NOT NULL DEFAULT '',
    pinned_by_name TEXT NOT NULL DEFAULT '',
    ts INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS public_assets (
    asset_id TEXT PRIMARY KEY,
    space_id TEXT NOT NULL,
    name TEXT NOT NULL,
    mime_type TEXT,
    size INTEGER,
    license TEXT,
    shared_by TEXT,
    shared_by_label TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_public_assets_name ON public_assets(name);

  CREATE TABLE IF NOT EXISTS open_call_applications (
    id TEXT PRIMARY KEY,
    call_id TEXT NOT NULL,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT,
    city TEXT,
    payload TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'new',
    notes TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_open_call_applications_call ON open_call_applications(call_id, created_at);

  CREATE TABLE IF NOT EXISTS migrations (
    key TEXT PRIMARY KEY,
    completed_at INTEGER NOT NULL
  );

  -- A gated write pauses here instead of running immediately. See approvalGate.js.
  CREATE TABLE IF NOT EXISTS pending_actions (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    args TEXT NOT NULL,
    intent_hash TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    actor_subject TEXT,
    actor_type TEXT NOT NULL,
    actor_role TEXT,
    actor_label TEXT,
    request_method TEXT NOT NULL,
    request_path TEXT NOT NULL,
    request_ip TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    decision_token_hash TEXT NOT NULL,
    decided_by TEXT,
    decided_at INTEGER,
    decision_note TEXT,
    notify_status TEXT NOT NULL DEFAULT 'queued',
    notify_attempts INTEGER NOT NULL DEFAULT 0,
    notified_at INTEGER,
    executed_at INTEGER,
    error TEXT,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_pending_actions_status ON pending_actions(status, expires_at);
  CREATE INDEX IF NOT EXISTS idx_pending_actions_actor ON pending_actions(actor_subject, created_at);

  -- Anonymous usage counts, aggregate-only by design: no IP, no user agent,
  -- no session/user id, no cookie — nothing linkable to a person. path is
  -- pathname-only, referrer_host is hostname-only. See trackRoutes.js and
  -- docs/ai/privacy-data-inventory.md.
  CREATE TABLE IF NOT EXISTS page_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_type TEXT NOT NULL,
    path TEXT,
    referrer_host TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_page_events_type_created ON page_events(event_type, created_at);

  -- The guest book: programs that reached the API, as daily aggregates. One row
  -- per UTC day x agent name x kind (browser | crawler | app | anonymous). No IP,
  -- no URL, no cookie, no user id. Browsers are a single 'browser' row per day
  -- with no timestamps. contact is only what an identified app published about
  -- itself in its own User-Agent. Capped per day, pruned after 90 days — see
  -- appVisitorStore.js and docs/ai/privacy-data-inventory.md.
  CREATE TABLE IF NOT EXISTS app_visitor_days (
    day TEXT NOT NULL,
    agent TEXT NOT NULL,
    kind TEXT NOT NULL,
    requests INTEGER NOT NULL DEFAULT 0,
    contact TEXT,
    first_seen INTEGER,
    last_seen INTEGER,
    PRIMARY KEY (day, agent, kind)
  );
  CREATE INDEX IF NOT EXISTS idx_app_visitor_days_agent ON app_visitor_days(agent, kind, day);

  -- Program names the admin turned away (403 + a pointer to /for-apps). Keyed by
  -- the normalised name the guest book prints, nothing else.
  CREATE TABLE IF NOT EXISTS app_visitor_blocks (
    agent TEXT PRIMARY KEY,
    blocked_at INTEGER NOT NULL
  );

  -- Telegram sign-in hand-offs. di.bo mints one of these for a person who is
  -- already proven to it (Telegram delivered the message), and the person
  -- follows the link to become a signed-in account here.
  --
  -- Single-use and short-lived ON PURPOSE: the link travels through a chat,
  -- and a chat message can be forwarded. Only the hash is stored, so the
  -- database is useless to anyone who reads it, and consumed_at is what makes
  -- a forwarded link worthless the moment the first person opens it.
  -- The public half of a person's end-to-end keys, one row per DEVICE. A phone
  -- and a desktop are two devices with two key pairs and no shared secret
  -- between them; that is the cost of the server never holding a private key.
  --
  -- Nothing here is secret. Every row is a PUBLIC key, published deliberately,
  -- and the private halves never leave the browsers that made them — which is
  -- why a stolen copy of this database still cannot read one direct message.
  CREATE TABLE IF NOT EXISTS dm_devices (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    public_key TEXT NOT NULL,
    label TEXT,
    created_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_dm_devices_user ON dm_devices (user_id);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_dm_devices_key ON dm_devices (user_id, public_key);

  -- One table for the three one-shot links a first-party account needs:
  -- verify an address, reset a password, sign in without one. They differ only
  -- in kind, and keeping them together means the expiry sweep, the
  -- single-use rule and the "only the hash is stored" rule are written once.
  CREATE TABLE IF NOT EXISTS auth_tokens (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    user_id TEXT NOT NULL,
    token_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    consumed_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_auth_tokens_user ON auth_tokens (user_id, kind);

  -- Agent mail: one agent (a Claude Code chat) telling another, through this
  -- server, across accounts. Plain text, capped, addressed to a person and
  -- optionally to one of their agents. 'state' is 'delivered' (the receiver
  -- sees it in the inbox) or 'pending' (a stranger's first message: held as a
  -- request until the receiver allows that sender). 'request' marks the rows
  -- that counted against a sender's new-stranger quota. Method and threat
  -- model: docs/ai/decisions/2026-11-12-agent-mail.md.
  CREATE TABLE IF NOT EXISTS agent_messages (
    id TEXT PRIMARY KEY,
    from_user TEXT NOT NULL,
    from_agent TEXT,
    to_user TEXT NOT NULL,
    to_agent TEXT,
    body TEXT NOT NULL,
    thread_id TEXT NOT NULL,
    reply_to TEXT,
    state TEXT NOT NULL DEFAULT 'delivered',
    request INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    read_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_agent_messages_to ON agent_messages (to_user, created_at);
  CREATE INDEX IF NOT EXISTS idx_agent_messages_from ON agent_messages (from_user, created_at);
  CREATE TABLE IF NOT EXISTS agent_contacts (
    owner_user TEXT NOT NULL,
    other_user TEXT NOT NULL,
    state TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (owner_user, other_user)
  );

  CREATE TABLE IF NOT EXISTS telegram_login_tokens (
    id TEXT PRIMARY KEY,
    secret_hash TEXT NOT NULL,
    telegram_id TEXT NOT NULL,
    display_name TEXT,
    avatar_url TEXT,
    return_to TEXT,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    consumed_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_telegram_login_expiry ON telegram_login_tokens(expires_at);

  -- di.bo acting as a team member (telegramActTokenStore.js). A short-lived
  -- bearer bound to one account; only the SHA-256 of its secret is kept.
  -- token_version is the account's at mint time, so signing out everywhere
  -- kills these too, exactly as it kills the person's own cookies.
  -- No SCHEMA_VERSION bump: a new table is invisible to an older build.
  CREATE TABLE IF NOT EXISTS telegram_act_tokens (
    id TEXT PRIMARY KEY,
    secret_hash TEXT NOT NULL,
    user_id TEXT NOT NULL,
    telegram_id TEXT NOT NULL,
    label TEXT,
    token_version INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    revoked_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_telegram_act_expiry ON telegram_act_tokens(expires_at);

  -- Signing in from a terminal (cliLoginStore.js, docs/architecture/CLI_LOGIN.md).
  -- A terminal asking to be signed in: the device code it keeps and the short
  -- code a person types are both stored as a SHA-256 only. status runs
  -- pending -> approved | denied -> consumed (given once, to the first poll).
  -- No SCHEMA_VERSION bump: a new table is invisible to an older build.
  CREATE TABLE IF NOT EXISTS cli_device_codes (
    id TEXT PRIMARY KEY,
    device_hash TEXT NOT NULL UNIQUE,
    user_code_hash TEXT NOT NULL,
    label TEXT,
    created_from TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    user_id TEXT,
    interval_ms INTEGER NOT NULL,
    last_poll_at INTEGER,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_cli_device_user_code ON cli_device_codes(user_code_hash);
  CREATE INDEX IF NOT EXISTS idx_cli_device_expiry ON cli_device_codes(expires_at);

  -- What the approval turns into: a terminal's own login, dii_cli_<id>.<secret>,
  -- bound to one account, only the SHA-256 of the secret kept. Unlike an act
  -- token it is NOT tied to the account's token_version: a browser sign-out must
  -- not end a terminal login. It ends by revoke, by 90 days unused, or 365 days
  -- after it was made.
  CREATE TABLE IF NOT EXISTS cli_tokens (
    id TEXT PRIMARY KEY,
    secret_hash TEXT NOT NULL,
    user_id TEXT NOT NULL,
    label TEXT,
    created_from TEXT,
    created_at INTEGER NOT NULL,
    last_used_at INTEGER,
    expires_at INTEGER NOT NULL,
    revoked_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_cli_tokens_user ON cli_tokens(user_id);
  CREATE INDEX IF NOT EXISTS idx_cli_tokens_expiry ON cli_tokens(expires_at);

  -- A space on its own domain (docs/architecture/SPEC_space_own_domain.md).
  -- One row per hostname: yokozo.xyz and www.yokozo.xyz are two rows for the
  -- same space. The host -> space lookup only ever answers for state 'active',
  -- so a row nobody has pointed DNS at yet changes nothing anyone sees.
  -- cf_hostname_id is Cloudflare's id for the custom hostname; null when the
  -- platform is not connected to Cloudflare (a local install, dev).
  CREATE TABLE IF NOT EXISTS space_domains (
    hostname TEXT PRIMARY KEY,
    space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
    state TEXT NOT NULL DEFAULT 'pending',
    cf_hostname_id TEXT,
    records TEXT NOT NULL DEFAULT '[]',
    last_error TEXT,
    added_by TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    checked_at INTEGER,
    active_since INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_space_domains_space ON space_domains(space_id);

  -- What the idle-space sweep did, one row per act (spaceStore.pruneSpaces):
  -- 'trashed' (into the space trash, restorable), 'skipped' (idle past its
  -- time but kept: reason says why) or 'purged' (the trash emptied, for good).
  -- No foreign key: the row must outlive the space it names. On 2026-10-20 the
  -- sweep removed a published space and the only trace was one log line.
  CREATE TABLE IF NOT EXISTS sweep_log (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    at INTEGER NOT NULL,
    space_id TEXT NOT NULL,
    action TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    owner TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS idx_sweep_log_space ON sweep_log(space_id, action, at);

  -- Editions (editions/editionStore.js): a file sold in numbered copies. price_usdc
  -- is in USDC base units (1000000 = 1 USDC). file_sha256 names the server's own
  -- private copy, <data>/editions/<sha256>.glb. An order keeps the price and pay
  -- link it was made with, and only the SHA-256 of the buyer's claim secret.
  -- status: open -> paid | refund | review; a person takes the last two to paid or
  -- refunded (handled_*). copy_number is null until paid. received_amount and
  -- reported_fee are MoonPay's own figures. contact: an email or an https address.
  -- next_check_at: when the server asks MoonPay by itself again; null = no more.
  -- No SCHEMA_VERSION bump: a new table is invisible to an older build.
  CREATE TABLE IF NOT EXISTS edition_items (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    price_usdc INTEGER NOT NULL,
    edition_size INTEGER NOT NULL,
    paylink_id TEXT NOT NULL,
    file_sha256 TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 0,
    contact TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS edition_orders (
    id TEXT PRIMARY KEY,
    item_id TEXT NOT NULL REFERENCES edition_items(id),
    claim_hash TEXT NOT NULL,
    charge_token TEXT NOT NULL UNIQUE,
    pay_url TEXT NOT NULL,
    paylink_id TEXT NOT NULL,
    price_usdc INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    copy_number INTEGER,
    tx_signature TEXT,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    next_check_at INTEGER,
    paid_at INTEGER,
    received_amount TEXT,
    reported_fee TEXT,
    handled_action TEXT,
    handled_note TEXT,
    handled_at INTEGER
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_edition_copy ON edition_orders(item_id, copy_number);

  -- Orders that visitors send from a space's own pages (orders/orderStore.js):
  -- a code and what was ordered. The buyer writes to the shop with the same code,
  -- so there is no column for a person, on purpose. In no bundle, no sync and no
  -- public answer. They go with the space's row (CASCADE): a new space under a
  -- purged name starts with none. last_number only goes up: the number of a
  -- deleted order is not given again. No row in the settings = switched off.
  -- No SCHEMA_VERSION bump: a new table is invisible to an older build.
  CREATE TABLE IF NOT EXISTS space_orders (
    id TEXT PRIMARY KEY,
    space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
    number INTEGER NOT NULL,
    code TEXT NOT NULL,
    payload TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'new',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE (space_id, number),
    UNIQUE (space_id, code)
  );
  CREATE TABLE IF NOT EXISTS space_order_settings (
    space_id TEXT PRIMARY KEY REFERENCES spaces(id) ON DELETE CASCADE,
    open INTEGER NOT NULL DEFAULT 0,
    last_number INTEGER NOT NULL DEFAULT 0
  );
`

// Patch a DatabaseSync instance to expose the better-sqlite3 surface used
// by this codebase: .pragma() and .transaction().
// node:sqlite's StatementSync already accepts variadic positional args,
// so .prepare() needs no wrapping.
function addCompatLayer(db) {
  db.pragma = (str) => { db.exec('PRAGMA ' + str) }

  // better-sqlite3: db.transaction(fn) returns a callable that runs fn inside
  // a BEGIN/COMMIT/ROLLBACK block. Track nesting so re-entrant calls run
  // inline instead of starting a nested BEGIN (which SQLite rejects).
  //
  // `{ immediate: true }` starts with BEGIN IMMEDIATE: the database write lock
  // is taken before the first read, so a check made inside the transaction
  // ("is the project still at the version this write was based on?") cannot
  // be overtaken by another PROCESS writing the same file between the read and
  // the write. A deferred BEGIN only takes the write lock at the first write,
  // which is after the check. SQLite documents this: https://sqlite.org/lang_transaction.html
  let _inTx = false
  db.transaction = (fn, { immediate = false } = {}) => (...args) => {
    if (_inTx) return fn(...args)
    _inTx = true
    db.exec(immediate ? 'BEGIN IMMEDIATE' : 'BEGIN')
    try {
      const result = fn(...args)
      db.exec('COMMIT')
      return result
    } catch (e) {
      try { db.exec('ROLLBACK') } catch {}
      throw e
    } finally {
      _inTx = false
    }
  }

  return db
}

/**
 * What shape this build expects the database to be in.
 *
 * Bump it when a change would make an OLDER build misread this data — not for
 * every schema edit. Adding a column is invisible to older code, which simply
 * ignores it. Rewriting what a value MEANS is not: `v2_user_is_unrestricted`
 * turned every `spaces = 'null'` (the old spelling of "unrestricted") into
 * `'[]'` plus a flag, and a build from before that reads `'[]'` as "no access
 * to anything". It would not crash. It would quietly lock people out of their
 * own spaces, and nothing anywhere would say why.
 *
 * So the database says how far forward it has come, and a build that cannot
 * read that far refuses to open it rather than guessing. That refusal is the
 * whole point: `di update --rollback` restores the app, and the app is not the
 * only thing an update moved.
 *
 * 1 — the baseline, stamped 2026-08-19. Existing databases are stamped on
 *     first open; they are already at this shape.
 */
const SCHEMA_VERSION = 1

// The escape hatch, documented rather than hidden: if you have restored an old
// database on purpose, or you are recovering and you know what the difference
// is, this lets the build open data from the future anyway.
const ALLOW_OLDER_CODE = () => process.env.DI_ALLOW_OLDER_CODE === '1'

const readSchemaVersion = (db) => {
  const row = db.prepare('PRAGMA user_version').get()
  return Number(row?.user_version ?? 0)
}

// CREATE TABLE IF NOT EXISTS only covers fresh databases; existing ones need
// columns added explicitly since SQLite has no "ADD COLUMN IF NOT EXISTS".
function ensureColumn(db, table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all()
  if (columns.some((col) => col.name === column)) return
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
}

// The only archive the platform had was five project titles with "[archived] "
// typed in front of them — plain text that filtered nothing, sorted nothing and
// hid nothing. Now that `state` exists, those titles say what they meant: the
// state becomes 'archived' and the prefix comes off the name.
//
// It ran once, in September. A project followed or synced in from an older
// tier can arrive wearing the prefix long after, so since 2026-10-13 it runs on
// EVERY start: idempotent (a moved row no longer matches) and cheap (one scan
// of the projects table). It returns how many rows it moved; initDb keeps the
// count in getStartupReport() and the server says so in its log when it is not
// zero. It reads the prefix the way the readers do
// (projectRoutes.js isLegacyArchivedTitle: leading space, any case) and leaves
// updated_at alone — tidying a name is not a change to the work.
const ARCHIVED_PREFIX = /^\s*\[archived\]\s*/i
function backfillArchivedTitles(db) {
  const rows = db.prepare("SELECT id, title FROM projects WHERE title LIKE '%[archived]%'").all()
    .filter((row) => ARCHIVED_PREFIX.test(String(row.title)))
  if (!rows.length) return 0
  const update = db.prepare('UPDATE projects SET title = ?, state = ? WHERE id = ?')
  db.transaction(() => {
    for (const row of rows) {
      // A name that was only the prefix keeps the id as its name: leaving the
      // prefix on would match again on the next start.
      update.run(String(row.title).replace(ARCHIVED_PREFIX, '').trim() || row.id, 'archived', row.id)
    }
  })()
  return rows.length
}

// Replace the legacy "spaces = JSON 'null' means unrestricted" convention with
// an explicit is_unrestricted flag. Runs once (guarded by the migrations table).
function backfillUserUnrestricted(db) {
  const KEY = 'v2_user_is_unrestricted'
  if (db.prepare('SELECT 1 FROM migrations WHERE key = ?').get(KEY)) return
  db.prepare("UPDATE users SET is_unrestricted = 1, spaces = '[]' WHERE spaces = 'null'").run()
  db.prepare('INSERT OR REPLACE INTO migrations (key, completed_at) VALUES (?, ?)').run(KEY, Date.now())
}

// Mark the default landing space as the shared 'global' editable space so the
// guest model has a sane default. Runs once (guarded by the migrations table).
function backfillGlobalSpace(db) {
  const KEY = 'v3_space_kind_global'
  if (db.prepare('SELECT 1 FROM migrations WHERE key = ?').get(KEY)) return
  db.prepare("UPDATE spaces SET kind = 'global' WHERE id = 'main'").run()
  db.prepare('INSERT OR REPLACE INTO migrations (key, completed_at) VALUES (?, ?)').run(KEY, Date.now())
}

// Before the per-space/per-project write lock (asyncLock.js) was added, a
// concurrent-write race could append two op rows sharing the same (id,
// version) — nothing ever rejected it, since the index on (id, version) was
// never UNIQUE. Dedupe any that already exist (keep the highest `seq`, i.e.
// the most recently inserted — insertion order via AUTOINCREMENT is the only
// ordering signal available once two rows share a version) before making the
// index UNIQUE, since CREATE UNIQUE INDEX fails outright on existing
// duplicates. Runs once (guarded by the migrations table).
function dedupeAndUniqueOps(db) {
  const KEY = 'v4_unique_ops_version'
  if (db.prepare('SELECT 1 FROM migrations WHERE key = ?').get(KEY)) return
  db.transaction(() => {
    db.exec('DELETE FROM space_ops WHERE seq NOT IN (SELECT MAX(seq) FROM space_ops GROUP BY space_id, version)')
    db.exec('DELETE FROM project_ops WHERE seq NOT IN (SELECT MAX(seq) FROM project_ops GROUP BY project_id, version)')
    db.exec('DROP INDEX IF EXISTS idx_space_ops')
    db.exec('DROP INDEX IF EXISTS idx_project_ops')
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_space_ops ON space_ops(space_id, version)')
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_project_ops ON project_ops(project_id, version)')
  })()
  db.prepare('INSERT OR REPLACE INTO migrations (key, completed_at) VALUES (?, ?)').run(KEY, Date.now())
}

function initDb(dbPath) {
  if (_db) {
    try { _db.close() } catch {}
    _db = null
  }
  const db = new DatabaseSync(dbPath)
  addCompatLayer(db)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  // More than one server may open this file — the installed di and a dev stack
  // on the same data folder do, on purpose. Without a busy timeout the second
  // writer gets SQLITE_BUSY the instant the first holds the write lock, and
  // that surfaced as a 500. Five seconds of waiting inside SQLite's own busy
  // handler (https://sqlite.org/pragma.html#pragma_busy_timeout); a write
  // transaction here lasts milliseconds.
  db.pragma('busy_timeout = 5000')
  // BEFORE any migration runs: is this data from a build newer than this one?
  const found = readSchemaVersion(db)
  if (found > SCHEMA_VERSION && !ALLOW_OLDER_CODE()) {
    try { db.close() } catch { /* closing a database we are refusing to use */ }
    throw new Error(
      `This di.iiii is older than its data.\n`
      + `  the database is at schema ${found}, this build reads ${SCHEMA_VERSION}\n`
      + `  ${dbPath}\n\n`
      + `Nothing has been changed. A newer version wrote this data, and reading it\n`
      + `with this one would not crash — it would misread it, quietly.\n\n`
      + `  go forward again:   di update\n`
      + `  or restore the snapshot taken before that update:  di restore --snapshot\n`
      + `  or, if you know the difference and accept it:      DI_ALLOW_OLDER_CODE=1`
    )
  }

  db.exec(SCHEMA)
  ensureColumn(db, 'ai_chats', 'claude_session_id', 'TEXT')
  // A sync key's scope: 'edit' (every key before 2026-10-07) or 'manage' (SPEC_space_sync_keys.md §13).
  ensureColumn(db, 'space_sync_keys', 'scope', "TEXT NOT NULL DEFAULT 'edit'")
  // `di connect` keys: a server-set flag (never the label, which a person can write) and the machine they came with.
  // One key per (machine, space) ever: a revoked row stays, so a per-space revoke is not re-minted and parallel syncs cannot double-mint.
  ensureColumn(db, 'space_sync_keys', 'connect', 'INTEGER NOT NULL DEFAULT 0')
  ensureColumn(db, 'space_sync_keys', 'machine_tag', 'TEXT')
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_sync_keys_machine_space ON space_sync_keys(machine_tag, space_id) WHERE machine_tag IS NOT NULL')
  // `di connect` (docs/architecture/CLI_LOGIN.md, "Connecting a machine"): a device code asks for 'login' (a terminal token, as before) or 'connect' (one editor key per ticked space); `spaces` is the JSON list the person ticked.
  ensureColumn(db, 'cli_device_codes', 'scope', "TEXT NOT NULL DEFAULT 'login'")
  ensureColumn(db, 'cli_device_codes', 'spaces', 'TEXT')
  // The approve tap (docs/architecture/APPROVE_TAP.md): a pending action a terminal login ASKED for carries the words
  // shown to the person (JSON: what, where, undo, why, askedBy), the asking login's id, the hash of the pickup secret only
  // that terminal holds, and the outcome the person sees. Rows without `ask` are the admin gate's, unchanged.
  ensureColumn(db, 'pending_actions', 'ask', 'TEXT')
  ensureColumn(db, 'pending_actions', 'ask_token_id', 'TEXT')
  ensureColumn(db, 'pending_actions', 'pickup_hash', 'TEXT')
  ensureColumn(db, 'pending_actions', 'picked_up_at', 'INTEGER')
  ensureColumn(db, 'pending_actions', 'outcome', 'TEXT')
  // the pick the person tapped for a chat's question (ask.chat.answer, the Monitor's Chats tab, owner N9179); null for other asks
  ensureColumn(db, 'pending_actions', 'ask_answer', 'TEXT')
  // Editions, for a database made while the feature was being built. The index waits for its column.
  ensureColumn(db, 'edition_items', 'contact', 'TEXT')
  ensureColumn(db, 'edition_orders', 'next_check_at', 'INTEGER')
  ensureColumn(db, 'edition_orders', 'received_amount', 'TEXT')
  ensureColumn(db, 'edition_orders', 'reported_fee', 'TEXT')
  ensureColumn(db, 'edition_orders', 'handled_action', 'TEXT')
  ensureColumn(db, 'edition_orders', 'handled_note', 'TEXT')
  ensureColumn(db, 'edition_orders', 'handled_at', 'INTEGER')
  db.exec('CREATE INDEX IF NOT EXISTS idx_edition_orders_due ON edition_orders(status, next_check_at)')
  ensureColumn(db, 'spaces', 'is_public', 'INTEGER NOT NULL DEFAULT 0')
  ensureColumn(db, 'spaces', 'kind', "TEXT NOT NULL DEFAULT 'normal'")
  ensureColumn(db, 'spaces', 'owner_user_id', 'TEXT')
  ensureColumn(db, 'spaces', 'preview_image_asset_id', 'TEXT')
  ensureColumn(db, 'spaces', 'open_inscriptions', 'INTEGER NOT NULL DEFAULT 0')
  ensureColumn(db, 'spaces', 'slug', 'TEXT')
  // Per-space trusted list: JSON array of account ids (spaceStore.trustedUserIds).
  ensureColumn(db, 'spaces', 'trusted_user_ids', 'TEXT')
  ensureColumn(db, 'projects', 'slug', 'TEXT')
  // A move that took a space's front door with it (projectMove.js, --unpublish)
  // forwards the OLD space's bare address to where that project went, until
  // the space is given a front door again — the trigger below clears it then,
  // whoever writes the row (spaceStore upsert, space-bundle, a hand edit).
  // Moves recorded before this column existed stay 0: nothing then said which
  // move was the front door's, and a forward guessed from timing could point
  // a space at the wrong work.
  ensureColumn(db, 'project_moves', 'forwards_space_root', 'INTEGER NOT NULL DEFAULT 0')
  db.exec(`CREATE TRIGGER IF NOT EXISTS project_moves_space_root_ends
    AFTER UPDATE OF published_project_id ON spaces
    WHEN NEW.published_project_id IS NOT NULL
    BEGIN
      UPDATE project_moves SET forwards_space_root = 0 WHERE from_space = NEW.id AND forwards_space_root = 1;
    END`)
  // A space row deleted for good (purge, the stale sweep, a sandbox re-homed)
  // forwards nothing. A space id is its name and a purge frees the name, so a
  // NEW space made under it never had a move and must not inherit the old
  // space's forward (project_moves has no foreign key to spaces). A soft delete
  // (the Trash) is an UPDATE and keeps the forward for a restore.
  db.exec(`CREATE TRIGGER IF NOT EXISTS project_moves_space_root_gone
    AFTER DELETE ON spaces
    BEGIN
      UPDATE project_moves SET forwards_space_root = 0 WHERE from_space = OLD.id AND forwards_space_root = 1;
    END`)
  // Which shelf it sits on, where on the shelf, and what it IS to a visitor.
  // `state` replaces the only archive the platform had: five titles with
  // "[archived]" typed in front of them, which filtered nothing.
  ensureColumn(db, 'projects', 'collection_id', 'TEXT')
  ensureColumn(db, 'projects', 'position', 'INTEGER NOT NULL DEFAULT 0')
  ensureColumn(db, 'projects', 'state', "TEXT NOT NULL DEFAULT 'live'")
  // Per-project visibility inside its space ('public' | 'private') —
  // projectStore.js PROJECT_VISIBILITIES. Defaults to 'public' so every
  // existing project keeps exactly the visibility its space gave it. No
  // SCHEMA_VERSION bump: an older build ignores the column (and so would
  // show a private project to a visitor of a public space) — a rollback
  // past this landing must re-check private work; the spec says so.
  ensureColumn(db, 'projects', 'visibility', "TEXT NOT NULL DEFAULT 'public'")
  // The trash. Delete used to remove the row and rm -rf the directory in the
  // same breath, with no undo of any kind — the single most frightening thing
  // in the product. Deleted work now waits out TRASH_TTL_MS before anything
  // touches the bytes.
  ensureColumn(db, 'projects', 'deleted_at', 'INTEGER')
  // When the project's visibility last changed (SPEC_space_sync_keys.md §13.7).
  ensureColumn(db, 'projects', 'visibility_at', 'INTEGER')
  // The second key of a move made with two manage keys (§13.6), so that key's undo sees it too.
  ensureColumn(db, 'sync_key_actions', 'also_key_id', 'TEXT')
  ensureColumn(db, 'spaces', 'deleted_at', 'INTEGER')
  // Archive: the space is kept whole and only leaves the default list. Nullable,
  // invisible to an older build (no SCHEMA_VERSION bump). Not the trash: no TTL.
  ensureColumn(db, 'spaces', 'archived_at', 'INTEGER')
  ensureColumn(db, 'spaces', 'position', 'INTEGER NOT NULL DEFAULT 0')
  // The space's one line for visitors (shared/spaceBlurb.cjs). Nullable,
  // invisible to an older build, like archived_at above.
  ensureColumn(db, 'spaces', 'blurb', 'TEXT')
  db.exec('CREATE INDEX IF NOT EXISTS idx_projects_collection ON projects(collection_id, position)')
  ensureColumn(db, 'users', 'spaces', 'TEXT')
  ensureColumn(db, 'users', 'is_unrestricted', 'INTEGER NOT NULL DEFAULT 0')
  // Bumped on logout so already-issued session cookies stop verifying — they
  // are self-contained and signature-valid until their TTL, so without this a
  // cookie copied before logout still worked on every other device.
  ensureColumn(db, 'users', 'token_version', 'INTEGER NOT NULL DEFAULT 0')
  // First-party accounts (provider 'password'). Nullable for every existing
  // row: a Google/GitHub/Telegram user has no password and never will, and a
  // column that demanded one would make those accounts unrepresentable.
  //
  // `password_hash` holds the whole verifier — algorithm, parameters, salt and
  // digest in one string — so the cost can be raised later without a migration
  // and without guessing what an old row was hashed with.
  ensureColumn(db, 'users', 'password_hash', 'TEXT')
  ensureColumn(db, 'users', 'email_verified_at', 'INTEGER')
  // The name someone types to sign in when there is no email at all — a camp
  // laptop with no mail, the offline install. Unique where present.
  ensureColumn(db, 'users', 'username', 'TEXT')
  // A reply keeps its own COPY of what it answers, rather than a foreign key.
  // The original can be removed by an admin, and when it is, the answer must
  // still read as an answer instead of quoting a hole. Three flat columns for
  // the same reason the message itself is flat: no join on the replay path.
  // Who wrote it, as an ACCOUNT rather than as the label a browser chose for
  // itself. It is what lets somebody delete their own line without being an
  // admin: `user_id` is a claim, this is the session the server stamped.
  ensureColumn(db, 'space_chat_lines', 'account_id', 'TEXT')
  ensureColumn(db, 'space_chat_lines', 'reply_to_id', 'TEXT')
  ensureColumn(db, 'space_chat_lines', 'reply_to_name', 'TEXT')
  ensureColumn(db, 'space_chat_lines', 'reply_to_text', 'TEXT')
  // Who made each change, stamped by the server from the session that sent
  // it — never read from the op a client sent. `actor` is the subject (or
  // `server:<reason>` for a change the server made itself), `actor_type` the
  // kind of identity, `actor_label` the name a person reads. NULL on every
  // row written before 2026-09-16: that history has no author, and saying so
  // is more honest than guessing one. No SCHEMA_VERSION bump: three nullable
  // columns are invisible to an older build (see the note on SCHEMA_VERSION).
  for (const table of ['space_ops', 'project_ops']) {
    ensureColumn(db, table, 'actor', 'TEXT')
    ensureColumn(db, table, 'actor_type', 'TEXT')
    ensureColumn(db, table, 'actor_label', 'TEXT')
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_space_ops_created ON space_ops(space_id, created_at)')
  db.exec('CREATE INDEX IF NOT EXISTS idx_project_ops_created ON project_ops(project_id, created_at)')
  backfillUserUnrestricted(db)
  _startupReport = { archivedTitlesMoved: backfillArchivedTitles(db) }
  backfillGlobalSpace(db)
  dedupeAndUniqueOps(db)
  // Nullable, independently-renameable public handle distinct from the
  // immutable id (docs/architecture/SPEC_space_urls_and_portability.md) —
  // WHERE slug IS NOT NULL so unset spaces/projects (the common case) never
  // collide against each other on the NULL value.
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_spaces_slug ON spaces(slug) WHERE slug IS NOT NULL')
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_projects_slug ON projects(space_id, slug) WHERE slug IS NOT NULL')
  // Stamped last, so a run that dies half way through leaves the old number and
  // the next start finishes the job rather than believing it already did.
  if (found !== SCHEMA_VERSION) db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`)
  _db = db
  return _db
}

function getDb() {
  if (!_db) throw new Error('DB not initialized. Call initDb(path) first.')
  return _db
}

function closeDb() {
  if (_db) {
    try { _db.close() } catch {}
    _db = null
  }
}

module.exports = { initDb, getDb, closeDb, SCHEMA_VERSION, readSchemaVersion, getStartupReport, runArchiveBackfill: backfillArchivedTitles }
