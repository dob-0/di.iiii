// Keep-what-I-picked bridge for sandboxed code pages.
//
// A code page runs in a srcdoc iframe with no allow-same-origin (origin "null"):
// its localStorage is the memory shim in utils/presentationPreviewDocument.js,
// so whatever it keeps is gone on reload and never reaches another machine.
// This bridge lets the page keep small JSON values IN THE PROJECT DOCUMENT,
// through the project's own write path (ops), so a reload, `di follow` and
// every other machine see the same values.
//
// page -> host: { type: 'di-code-page-store', id, op: 'get' | 'set', key, value }
// host -> page: { type: 'di-code-page-store-result', id, ok, value, found?, error?, reason? }
//
// Where it lives: document.presentationState.pageStore = { [key]: '<JSON text>' }.
// Each value is stored as its JSON TEXT, so a set REPLACES the value (the
// setPresentationState patch merges objects key by key; a string is atomic).
// `set` with value null removes the key (the key stays as null in the
// document; readers treat null as absent).
//
// Rules (docs/architecture/CODE_PAGE_STORE.md):
// - get: any viewer of the page; 20 per second per frame.
// - set: only a viewer who may edit the project (the server's own editor gate
//   is the final word); a read-only viewer, a card thumbnail or an embed gets
//   { ok: false, error: 'read only', reason }. 5 per second per frame.
// - JSON only (null, true/false, finite numbers, strings, arrays, plain
//   objects; depth <= 32); anything else is refused, never silently changed.
// - Key: 1..64 of A-Z a-z 0-9 _ - . : ; at most 64 keys; at most 256 KB of
//   key + JSON text per page in all.
// - Conflicts: a set is a one-key patch, so it commutes with every other edit;
//   on 409 (stale baseVersion) it is resent on the server's latestVersion, at
//   most 3 tries. Studio sends it through its own sync queue, which does the same.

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

// The page's kept values as { key: JSON text }; absent / null / junk entries left out.
export function readPageStore(document) {
    const raw = document?.presentationState?.[CODE_PAGE_STORE_FIELD]
    const out = {}
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
    for (const [key, text] of Object.entries(raw)) {
        if (isValidStoreKey(key) && typeof text === 'string') out[key] = text
    }
    return out
}

export function pageStoreBytes(store) {
    return Object.entries(store).reduce((sum, [key, text]) => sum + textBytes(key) + textBytes(text), 0)
}

export function getStoreValue(document, key) {
    if (!isValidStoreKey(key)) return { ok: false, error: 'bad key' }
    const store = readPageStore(document)
    if (!Object.prototype.hasOwnProperty.call(store, key)) return { ok: true, found: false, value: null }
    try {
        return { ok: true, found: true, value: JSON.parse(store[key]) }
    } catch {
        return { ok: false, error: 'stored value is not JSON' }
    }
}

export function buildStoreOp(key, text) {
    return { type: 'setPresentationState', payload: { patch: { [CODE_PAGE_STORE_FIELD]: { [key]: text } } } }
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
    if (value === null) return { ok: true, op: buildStoreOp(key, null) }
    const store = readPageStore(document)
    const text = JSON.stringify(value)
    const next = { ...store, [key]: text }
    if (Object.keys(next).length > maxKeys) return { ok: false, error: 'too many keys', reason: `at most ${maxKeys} keys per page` }
    const bytes = pageStoreBytes(next)
    if (bytes > maxBytes) return { ok: false, error: 'too big', reason: `${bytes} bytes; at most ${maxBytes} per page` }
    return { ok: true, op: buildStoreOp(key, text) }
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
// - getDocument: the project document as this surface holds it now
// - canWrite: () => true | { ok: false, reason }; anything not true refuses sets
// - commit: async (ops) => { ok, error?, reason? }; absent = this surface keeps nothing
export function createCodePageStoreBridge({
    getFrameWindow,
    getDocument,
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
    // key -> { text, at }. An entry goes once the document shows the same
    // value, or after pendingTtlMs (another machine may have changed it since).
    const pending = new Map()
    const effectiveDocument = () => {
        const live = getDocument()
        if (!pending.size) return live
        const store = readPageStore(live)
        const t = now()
        for (const [key, entry] of pending) {
            const liveText = Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null
            if (liveText === entry.text || t - entry.at > pendingTtlMs) {
                pending.delete(key)
                continue
            }
            if (entry.text === null) delete store[key]
            else store[key] = entry.text
        }
        return { presentationState: { [CODE_PAGE_STORE_FIELD]: store } }
    }
    // One write at a time per frame, in the order the page sent them.
    let writing = Promise.resolve()

    const runSet = async (data) => {
        const plan = planStoreSet(effectiveDocument(), data.key, data.value, limits)
        if (!plan.ok) return plan
        let result
        try {
            result = await commit([plan.op])
        } catch (error) {
            result = { ok: false, error: 'write failed', reason: String(error?.message || error) }
        }
        if (!result?.ok) return { ok: false, error: result?.error || 'write failed', reason: result?.reason }
        const text = plan.op.payload.patch[CODE_PAGE_STORE_FIELD][data.key]
        pending.set(data.key, { text, at: now() })
        return { ok: true, value: data.value, ...(result.queued ? { queued: true } : {}) }
    }

    return async function handleMessage(event) {
        const frame = getFrameWindow?.()
        if (!frame || event?.source !== frame) return
        // origin "null" (sandboxed), or our own with deviceAccess (allow-same-origin);
        // a page that navigated its frame elsewhere keeps the window, not the origin.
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
        if (!commit || typeof getDocument !== 'function') {
            return reply({ ok: false, error: 'no store', reason: 'this view keeps no page data' })
        }
        if (data.op === 'get') {
            if (!readLimiter()) return reply({ ok: false, error: 'rate limited' })
            return reply(getStoreValue(effectiveDocument(), data.key))
        }
        if (data.op !== 'set') return reply({ ok: false, error: 'bad op', reason: "op is 'get' or 'set'" })
        if (!writeLimiter()) return reply({ ok: false, error: 'rate limited' })
        const allowed = canWrite()
        if (allowed !== true) {
            return reply({ ok: false, error: 'read only', reason: allowed?.reason || 'only someone who may edit this project can keep values' })
        }
        const done = writing.then(() => runSet(data))
        writing = done.catch(() => {})
        return reply(await done)
    }
}
