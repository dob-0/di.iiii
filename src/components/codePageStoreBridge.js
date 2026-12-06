// Keep-what-I-picked bridge for sandboxed code pages.
//
// A code page runs in a srcdoc iframe with no allow-same-origin (origin "null"):
// its localStorage is the memory shim in utils/presentationPreviewDocument.js,
// so whatever it keeps is gone on reload and never reaches another machine.
// This bridge lets the page keep small JSON values IN THE PROJECT DOCUMENT,
// through the project's own write path (ops), so a reload, `di follow` and
// every other machine see the same values.
//
// page -> host: { type: 'di-code-page-store', id, op: 'get' | 'set' | 'merge', key, value, secret }
// host -> page: { type: 'di-code-page-store-result', id, ok, value, found?, queued?, error?, reason? }
//
// `secret` is window.diiBridgeSecret, which the host put into the srcdoc
// (codePageFrameSecret.js); a message without it, or with another, is refused.
//
// Where it lives: document.presentationState.pageStore = { [key]: stored }.
// - `set` stores the value as its JSON TEXT, so a set REPLACES the value (the
//   setPresentationState patch merges objects key by key; a string is atomic).
//   `set` with value null removes the key (the key stays as null in the
//   document; readers treat null as absent).
// - `merge` keeps the key as a MAP of entry -> JSON text and changes only the
//   entries it names ({ entry: value } sets, { entry: null } removes). The op is
//   the nested patch { pageStore: { key: { entry: text } } }; the project's merge
//   patch applies it entry by entry on whatever version the server holds, so two
//   machines that change different entries both keep theirs (no read, no
//   compare, nothing to lose). `get` of a map key answers the plain object.
//
// Rules (docs/architecture/CODE_PAGE_STORE.md):
// - get: any viewer of the page, a card thumbnail too; 20 per second per frame.
// - set / merge: only a viewer who may edit the project (the server's own editor gate
//   is the final word); a read-only viewer, a card thumbnail or an embed gets
//   { ok: false, error: 'read only', reason }. 5 per second per frame.
// - JSON only (null, true/false, finite numbers, strings, arrays, plain
//   objects; depth <= 32); anything else is refused, never silently changed.
// - Key: 1..64 of A-Z a-z 0-9 _ - . : ; at most 64 keys; at most 256 KB of
//   key + JSON text per page in all.
// - Conflicts: a set is a one-key patch, so it commutes with every other edit;
//   on 409 (stale baseVersion) it is resent on the server's latestVersion, at
//   most 3 tries. Studio sends it through its own sync queue, which does the same.
//   A set of a whole value is last-writer-wins; use merge for a map that two
//   machines change.

import { CODE_PAGE_SECRET_FIELD, secretMatches } from './codePageFrameSecret.js'

export const CODE_PAGE_STORE_TYPE = 'di-code-page-store'
export const CODE_PAGE_STORE_RESULT_TYPE = 'di-code-page-store-result'
export const CODE_PAGE_STORE_FIELD = 'pageStore'
export const CODE_PAGE_STORE_MAX_BYTES = 256 * 1024
export const CODE_PAGE_STORE_MAX_KEYS = 64
export const CODE_PAGE_STORE_MAX_DEPTH = 32
export const CODE_PAGE_STORE_KEY_PATTERN = /^[A-Za-z0-9_.:-]{1,64}$/
export const CODE_PAGE_STORE_READS_PER_SECOND = 20
export const CODE_PAGE_STORE_WRITES_PER_SECOND = 5
export const CODE_PAGE_STORE_MAX_ATTEMPTS = 3
export const CODE_PAGE_STORE_PENDING_TTL_MS = 10_000
export const CODE_PAGE_STORE_MAX_ENTRY_LENGTH = 1024

const textBytes = (text) => {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text).length
    return unescape(encodeURIComponent(text)).length
}

// At most `max` hits per rolling `windowMs`; extras are refused.
export function createStoreLimiter({ max, windowMs = 1000, now = () => Date.now() } = {}) {
    let hits = []
    return function allow() {
        const t = now()
        hits = hits.filter((h) => t - h < windowMs)
        if (hits.length >= max) return false
        hits.push(t)
        return true
    }
}

// Names an object treats as special: mergePatch would drop them silently.
const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

export function isValidStoreKey(key) {
    return typeof key === 'string' && CODE_PAGE_STORE_KEY_PATTERN.test(key) && !RESERVED_KEYS.has(key)
}

// True only for values JSON carries unchanged.
export function isPlainJson(value, depth = 0) {
    if (depth > CODE_PAGE_STORE_MAX_DEPTH) return false
    if (value === null) return true
    const kind = typeof value
    if (kind === 'string' || kind === 'boolean') return true
    if (kind === 'number') return Number.isFinite(value)
    if (Array.isArray(value)) return value.every((item) => isPlainJson(item, depth + 1))
    if (kind === 'object') {
        const proto = Object.getPrototypeOf(value)
        if (proto !== Object.prototype && proto !== null) return false
        return Object.values(value).every((item) => isPlainJson(item, depth + 1))
    }
    return false
}

const isMap = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key)

// A map entry name: any text of 1..1024 characters an object keeps as-is.
export function isValidEntryName(name) {
    return typeof name === 'string' && name.length > 0 && name.length <= CODE_PAGE_STORE_MAX_ENTRY_LENGTH && !RESERVED_KEYS.has(name)
}

// The page's kept values as { key: JSON text | { entry: JSON text | null } | null };
// junk left out. A removed key stays as null: it still counts against the key cap.
export function readPageStore(document) {
    const raw = document?.presentationState?.[CODE_PAGE_STORE_FIELD]
    const out = {}
    if (!isMap(raw)) return out
    for (const [key, stored] of Object.entries(raw)) {
        if (!isValidStoreKey(key)) continue
        if (stored === null || typeof stored === 'string') {
            out[key] = stored
        } else if (isMap(stored)) {
            const map = {}
            for (const [entry, text] of Object.entries(stored)) {
                if (isValidEntryName(entry) && (text === null || typeof text === 'string')) map[entry] = text
            }
            out[key] = map
        }
    }
    return out
}

export function pageStoreBytes(store) {
    return Object.entries(store).reduce((sum, [key, stored]) => {
        if (isMap(stored)) {
            return sum + textBytes(key) + Object.entries(stored).reduce((s2, [entry, text]) => s2 + textBytes(entry) + textBytes(text ?? 'null'), 0)
        }
        return sum + textBytes(key) + textBytes(stored ?? 'null')
    }, 0)
}

export function getStoreValue(document, key) {
    if (!isValidStoreKey(key)) return { ok: false, error: 'bad key' }
    const store = readPageStore(document)
    const stored = has(store, key) ? store[key] : null
    if (stored === null) return { ok: true, found: false, value: null }
    try {
        if (!isMap(stored)) return { ok: true, found: true, value: JSON.parse(stored) }
        const value = {}
        for (const [entry, text] of Object.entries(stored)) if (text !== null) value[entry] = JSON.parse(text)
        return { ok: true, found: true, value }
    } catch {
        return { ok: false, error: 'stored value is not JSON' }
    }
}

export function buildStoreOp(key, stored) {
    return { type: 'setPresentationState', payload: { patch: { [CODE_PAGE_STORE_FIELD]: { [key]: stored } } } }
}

// What a store patch for one key does to what is stored there (the project's mergePatch, one level).
const applyKeyPatch = (stored, patch) => (isMap(patch) ? { ...(isMap(stored) ? stored : {}), ...patch } : patch)

// A write that does not make the page bigger is always taken, so a page over a cap
// (two machines can each fill it, or the cap went down) can still remove and shrink.
const checkSize = (store, key, patch, { maxBytes, maxKeys }) => {
    const next = { ...store, [key]: applyKeyPatch(store[key], patch) }
    const keys = Object.keys(next).length
    if (keys > maxKeys && keys > Object.keys(store).length) return { ok: false, error: 'too many keys', reason: `at most ${maxKeys} keys per page (a removed key still counts; reuse its name)` }
    const bytes = pageStoreBytes(next)
    if (bytes > maxBytes && bytes > pageStoreBytes(store)) return { ok: false, error: 'too big', reason: `${bytes} bytes; at most ${maxBytes} per page` }
    return null
}

// Checks a set against the page's current values; returns the op to send or why not.
export function planStoreSet(document, key, value, {
    maxBytes = CODE_PAGE_STORE_MAX_BYTES,
    maxKeys = CODE_PAGE_STORE_MAX_KEYS
} = {}) {
    if (!isValidStoreKey(key)) return { ok: false, error: 'bad key', reason: 'key: 1-64 of A-Z a-z 0-9 _ - . :' }
    if (value === undefined) return { ok: false, error: 'not json', reason: 'value is missing; use null to remove a key' }
    if (!isPlainJson(value)) return { ok: false, error: 'not json', reason: 'only null, booleans, finite numbers, strings, arrays and plain objects' }
    // Always an op, even when the value looks unchanged: the document a host
    // holds can lag behind a write still on its way (review of this change).
    const store = readPageStore(document)
    const text = value === null ? null : JSON.stringify(value)
    const tooMuch = checkSize(store, key, text, { maxBytes, maxKeys })
    if (tooMuch) return tooMuch
    return { ok: true, op: buildStoreOp(key, text) }
}

// Checks a merge ({ entry: value | null }) against the page's current values; returns the op or why not.
// The op names only the changed entries, so it never overwrites an entry another machine wrote.
export function planStoreMerge(document, key, changes, {
    maxBytes = CODE_PAGE_STORE_MAX_BYTES,
    maxKeys = CODE_PAGE_STORE_MAX_KEYS
} = {}) {
    if (!isValidStoreKey(key)) return { ok: false, error: 'bad key', reason: 'key: 1-64 of A-Z a-z 0-9 _ - . :' }
    if (!isMap(changes) || (Object.getPrototypeOf(changes) !== Object.prototype && Object.getPrototypeOf(changes) !== null)) {
        return { ok: false, error: 'not json', reason: 'merge takes a plain object { entry: value | null }' }
    }
    const entries = Object.entries(changes)
    if (!entries.length) return { ok: false, error: 'not json', reason: 'merge names no entry' }
    const patch = {}
    for (const [entry, value] of entries) {
        if (!isValidEntryName(entry)) return { ok: false, error: 'bad key', reason: `entry: 1-${CODE_PAGE_STORE_MAX_ENTRY_LENGTH} characters, not __proto__, constructor or prototype` }
        if (value === undefined || !isPlainJson(value, 1)) return { ok: false, error: 'not json', reason: `entry ${JSON.stringify(entry.slice(0, 80))}: only null, booleans, finite numbers, strings, arrays and plain objects` }
        patch[entry] = value === null ? null : JSON.stringify(value)
    }
    const store = readPageStore(document)
    const stored = has(store, key) ? store[key] : null
    let op = buildStoreOp(key, patch)
    if (typeof stored === 'string') {
        // The key holds a whole value from an earlier set: turn it into a map once
        // (this one write sends every entry; from then on merges name only their own).
        let whole
        try {
            whole = JSON.parse(stored)
        } catch {
            whole = undefined
        }
        if (!isMap(whole)) return { ok: false, error: 'not a map', reason: 'this key holds a value that is not an object; set it to null or to an object first' }
        const full = {}
        for (const [entry, value] of Object.entries(whole)) if (isValidEntryName(entry)) full[entry] = JSON.stringify(value)
        for (const [entry, text] of Object.entries(patch)) {
            if (text === null) delete full[entry]
            else full[entry] = text
        }
        op = buildStoreOp(key, full)
    }
    const tooMuch = checkSize(store, key, op.payload.patch[CODE_PAGE_STORE_FIELD][key], { maxBytes, maxKeys })
    if (tooMuch) return tooMuch
    return { ok: true, op }
}

const newOpId = () => `page-store-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

// Sends the ops straight to the project (the page view has no Studio sync queue).
// 409 = stale baseVersion: the one-key patch commutes, so resend on latestVersion.
export function createDirectStoreCommitter({
    projectId,
    getVersion,
    submit,
    applyLocal = () => {},
    maxAttempts = CODE_PAGE_STORE_MAX_ATTEMPTS
}) {
    return async function commit(ops) {
        const stamped = ops.map((op) => ({ opId: newOpId(), ...op }))
        let baseVersion = Number(getVersion?.()) || 0
        for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
            try {
                const response = await submit(projectId, baseVersion, stamped)
                const version = Number(response?.newVersion ?? response?.version) || null
                applyLocal(stamped, version)
                return { ok: true, version }
            } catch (error) {
                const status = Number(error?.status) || 0
                if (status === 409 && Number.isInteger(Number(error?.data?.latestVersion))) {
                    baseVersion = Number(error.data.latestVersion)
                    continue
                }
                if (status === 401 || status === 403) return { ok: false, error: 'read only', reason: 'the server refused: no edit rights' }
                return { ok: false, error: 'write failed', reason: String(error?.data?.error || error?.message || 'unknown') }
            }
        }
        return { ok: false, error: 'conflict', reason: `still behind after ${maxAttempts} tries` }
    }
}

// Studio: the edit goes through the Studio's own sync queue (applied at once,
// kept in the browser, sent and rebased on 409 by useProjectDocumentSync),
// outside the undo history — a page's kept pick is not an edit to undo.
export function createQueuedStoreCommitter(applyOps) {
    return async function commit(ops) {
        applyOps(ops)
        return { ok: true, queued: true }
    }
}

// Returns a handler for window 'message' events.
// - getFrameWindow: the iframe's current contentWindow (others are ignored)
// - getSecret: the secret this surface put into the srcdoc (codePageFrameSecret.js);
//   a message without it, or with another, is refused
// - getDocument: the project document as this surface holds it now; absent = this
//   surface keeps nothing (every op answers 'no store')
// - canWrite: () => true | { ok: false, reason }; anything not true refuses set and merge
// - commit: async (ops) => { ok, error?, reason? }; absent = reads only (a card thumbnail)
export function createCodePageStoreBridge({
    getFrameWindow,
    getSecret = () => '',
    getDocument = null,
    canWrite = () => false,
    commit = null,
    readLimiter = createStoreLimiter({ max: CODE_PAGE_STORE_READS_PER_SECOND }),
    writeLimiter = createStoreLimiter({ max: CODE_PAGE_STORE_WRITES_PER_SECOND }),
    limits = {},
    pendingTtlMs = CODE_PAGE_STORE_PENDING_TTL_MS,
    now = () => Date.now()
} = {}) {
    // What this frame wrote and the held document may not show yet (Studio's
    // copy updates on the next render, the page view's on the stream's echo):
    // key -> { patch, at }, patch = what the op put at pageStore[key] (text, null,
    // or the entries a merge named). An entry goes once the document shows it, or
    // after pendingTtlMs (another machine may have changed it since).
    const pending = new Map()
    const shows = (stored, patch) => {
        if (!isMap(patch)) return stored === patch
        if (!isMap(stored)) return false
        return Object.entries(patch).every(([entry, text]) => (has(stored, entry) ? stored[entry] : null) === text)
    }
    const effectiveDocument = () => {
        const live = getDocument()
        if (!pending.size) return live
        const store = readPageStore(live)
        const t = now()
        for (const [key, entry] of pending) {
            const stored = has(store, key) ? store[key] : null
            if (shows(stored, entry.patch) || t - entry.at > pendingTtlMs) {
                pending.delete(key)
                continue
            }
            store[key] = applyKeyPatch(stored, entry.patch)
        }
        return { presentationState: { [CODE_PAGE_STORE_FIELD]: store } }
    }
    // One write at a time per frame, in the order the page sent them.
    let writing = Promise.resolve()

    const runWrite = async (data) => {
        const doc = effectiveDocument()
        const plan = data.op === 'merge'
            ? planStoreMerge(doc, data.key, data.value, limits)
            : planStoreSet(doc, data.key, data.value, limits)
        if (!plan.ok) return plan
        let result
        try {
            result = await commit([plan.op])
        } catch (error) {
            result = { ok: false, error: 'write failed', reason: String(error?.message || error) }
        }
        if (!result?.ok) return { ok: false, error: result?.error || 'write failed', reason: result?.reason }
        const patch = plan.op.payload.patch[CODE_PAGE_STORE_FIELD][data.key]
        const before = pending.get(data.key)
        pending.set(data.key, { patch: before && isMap(patch) && isMap(before.patch) ? { ...before.patch, ...patch } : patch, at: now() })
        const queued = result.queued ? { queued: true } : {}
        // a merge answers the whole map as this host sees it now (other machines' entries included)
        if (data.op === 'merge') return { ...getStoreValue(effectiveDocument(), data.key), ...queued }
        return { ok: true, value: data.value, ...queued }
    }

    return async function handleMessage(event) {
        const frame = getFrameWindow?.()
        if (!frame || event?.source !== frame) return
        // origin "null" (sandboxed), or our own with deviceAccess (allow-same-origin).
        // NOT enough on its own: a document the frame navigated to (any URL) is
        // origin "null" in the same window too — hence the secret below.
        const ownOrigin = typeof window !== 'undefined' ? window.location.origin : null
        if (event.origin !== 'null' && event.origin !== ownOrigin) return
        const data = event.data
        if (data?.type !== CODE_PAGE_STORE_TYPE) return
        const id = typeof data.id === 'string' ? data.id : ''
        const reply = (result) => {
            try {
                // target '*' is required: the iframe origin is null.
                frame.postMessage({ type: CODE_PAGE_STORE_RESULT_TYPE, id, value: null, ...result }, '*')
            } catch {
                // frame went away
            }
        }
        if (!secretMatches(getSecret(), data[CODE_PAGE_SECRET_FIELD])) {
            return reply({ ok: false, error: 'refused', reason: 'send window.diiBridgeSecret as secret with every message' })
        }
        if (typeof getDocument !== 'function') {
            return reply({ ok: false, error: 'no store', reason: 'this view keeps no page data' })
        }
        if (data.op === 'get') {
            if (!readLimiter()) return reply({ ok: false, error: 'rate limited' })
            return reply(getStoreValue(effectiveDocument(), data.key))
        }
        if (data.op !== 'set' && data.op !== 'merge') return reply({ ok: false, error: 'bad op', reason: "op is 'get', 'set' or 'merge'" })
        if (!writeLimiter()) return reply({ ok: false, error: 'rate limited' })
        if (!commit) return reply({ ok: false, error: 'read only', reason: 'a preview shows kept values and keeps nothing' })
        const allowed = canWrite()
        if (allowed !== true) {
            return reply({ ok: false, error: 'read only', reason: allowed?.reason || 'only someone who may edit this project can keep values' })
        }
        const done = writing.then(() => runWrite(data))
        writing = done.catch(() => {})
        return reply(await done)
    }
}
