// di Create's two small records (createRoutes.js, /{space}/create):
//
//   the daily share   one row per account x UTC day: how many things the person
//                     made that day. Counted only when a thing was made and
//                     saved; a refusal or a GPU failure costs nothing. The
//                     default share is DI_CREATE_DAILY_MAX (20); setMax() gives
//                     one person their own number (for a later admin page).
//   what was made     one row per made file: which space and asset, the words,
//                     the kind, the model, the GPU seconds and who made it.
//                     GET /create lists these newest first.
//
// Owner 2026-12-06/07: "di open tools and everyone can login and create",
// "we dont sell" — the share is a fair split of a rented GPU, not a price.
//
// The tables are created here on first use (as monitorHub.js does), so db.js
// does not change. Keyed by the db handle, not a flag: a test that closes and
// reopens the database gets its tables again.

const DEFAULT_DAILY_MAX = 20
const MAX_LIST = 200

const readyHandles = new WeakSet()

const dayOf = (timestamp) => new Date(timestamp).toISOString().slice(0, 10)

const parseDailyMax = (value, fallback = DEFAULT_DAILY_MAX) => {
    const n = Number.parseInt(String(value ?? '').trim(), 10)
    return Number.isFinite(n) && n >= 0 ? n : fallback
}

function createCreateStore({ getDb, now = Date.now, defaultMax = DEFAULT_DAILY_MAX } = {}) {
    if (typeof getDb !== 'function') throw new Error('createCreateStore needs getDb')

    const db = () => {
        const handle = getDb()
        if (!readyHandles.has(handle)) {
            handle.exec(`
              CREATE TABLE IF NOT EXISTS create_share_days (
                account TEXT NOT NULL,
                day TEXT NOT NULL,
                used INTEGER NOT NULL DEFAULT 0,
                tries INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (account, day)
              );
              CREATE TABLE IF NOT EXISTS create_gpu_days (
                day TEXT PRIMARY KEY,
                tries INTEGER NOT NULL DEFAULT 0
              );
              CREATE TABLE IF NOT EXISTS create_share_limits (
                account TEXT PRIMARY KEY,
                max INTEGER NOT NULL,
                set_by TEXT,
                set_at INTEGER NOT NULL
              );
              CREATE TABLE IF NOT EXISTS create_made (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                space_id TEXT NOT NULL,
                asset_id TEXT NOT NULL,
                name TEXT NOT NULL,
                mime TEXT NOT NULL,
                size INTEGER NOT NULL DEFAULT 0,
                kind TEXT NOT NULL,
                model TEXT NOT NULL,
                prompt TEXT NOT NULL DEFAULT '',
                gpu_seconds REAL,
                account TEXT NOT NULL,
                by_label TEXT NOT NULL,
                created_at INTEGER NOT NULL
              );
              CREATE INDEX IF NOT EXISTS idx_create_made_space ON create_made(space_id, created_at);
            `)
            readyHandles.add(handle)
        }
        return handle
    }

    const maxFor = (account) => {
        const row = db().prepare('SELECT max FROM create_share_limits WHERE account = ?').get(String(account))
        return row ? Number(row.max) : defaultMax
    }

    // { used, max, day } for the account today (UTC).
    const getShare = (account) => {
        const day = dayOf(now())
        const row = db().prepare('SELECT used FROM create_share_days WHERE account = ? AND day = ?').get(String(account), day)
        return { used: row ? Number(row.used) : 0, max: maxFor(account), day }
    }

    // One made thing, counted. Returns the share after counting.
    const countOne = (account) => {
        const day = dayOf(now())
        db().prepare(`
          INSERT INTO create_share_days (account, day, used) VALUES (?, ?, 1)
          ON CONFLICT(account, day) DO UPDATE SET used = used + 1
        `).run(String(account), day)
        return getShare(account)
    }

    // One person's own daily number; null (or undefined) puts them back on the default.
    const setMax = (account, max, { setBy = null } = {}) => {
        if (!account) throw new Error('setMax needs an account')
        if (max === null || max === undefined) {
            db().prepare('DELETE FROM create_share_limits WHERE account = ?').run(String(account))
            return getShare(account)
        }
        const n = Number(max)
        if (!Number.isInteger(n) || n < 0 || n > 100000) throw new Error('max must be a whole number from 0 to 100000')
        db().prepare(`
          INSERT INTO create_share_limits (account, max, set_by, set_at) VALUES (?, ?, ?, ?)
          ON CONFLICT(account) DO UPDATE SET max = excluded.max, set_by = excluded.set_by, set_at = excluded.set_at
        `).run(String(account), n, setBy ? String(setBy) : null, now())
        return getShare(account)
    }

    const recordMade = ({ spaceId, assetId, name, mime, size = 0, kind, model, prompt = '', gpuSeconds = null, account, byLabel, at = now() }) => {
        const info = db().prepare(`
          INSERT INTO create_made (space_id, asset_id, name, mime, size, kind, model, prompt, gpu_seconds, account, by_label, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(String(spaceId), String(assetId), String(name), String(mime), Number(size) || 0, String(kind), String(model),
            String(prompt || ''), Number.isFinite(gpuSeconds) ? gpuSeconds : null, String(account), String(byLabel), at)
        return Number(info.lastInsertRowid)
    }

    // Newest first. The account id stays in the server; callers get the label.
    const listMade = (spaceId, { limit = 60 } = {}) => {
        const n = Math.max(1, Math.min(MAX_LIST, Number(limit) || 60))
        return db().prepare(`
          SELECT id, space_id, asset_id, name, mime, size, kind, model, prompt, gpu_seconds, by_label, created_at
          FROM create_made WHERE space_id = ? ORDER BY created_at DESC, id DESC LIMIT ?
        `).all(String(spaceId), n).map((row) => ({
            id: Number(row.id),
            spaceId: row.space_id,
            assetId: row.asset_id,
            name: row.name,
            mime: row.mime,
            size: Number(row.size) || 0,
            kind: row.kind,
            model: row.model,
            prompt: row.prompt,
            gpuSeconds: row.gpu_seconds === null ? null : Number(row.gpu_seconds),
            by: row.by_label,
            at: Number(row.created_at)
        }))
    }

    // Every call that reaches the GPU costs money, made or not: counted per person and for the whole
    // server per UTC day, so failures, timeouts and refusals cannot be retried without end.
    const triesToday = (account) => {
        const day = dayOf(now())
        const mine = db().prepare('SELECT tries FROM create_share_days WHERE account = ? AND day = ?').get(String(account), day)
        const all = db().prepare('SELECT tries FROM create_gpu_days WHERE day = ?').get(day)
        return { mine: Number(mine?.tries) || 0, all: Number(all?.tries) || 0 }
    }
    const addTry = (account) => {
        const day = dayOf(now())
        const handle = db()
        handle.prepare('INSERT INTO create_share_days (account, day, used, tries) VALUES (?, ?, 0, 1) ON CONFLICT(account, day) DO UPDATE SET tries = tries + 1').run(String(account), day)
        handle.prepare('INSERT INTO create_gpu_days (day, tries) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET tries = tries + 1').run(day)
    }

    return { getShare, countOne, setMax, recordMade, listMade, maxFor, triesToday, addTry }
}

module.exports = { createCreateStore, parseDailyMax, DEFAULT_DAILY_MAX, dayOf }
