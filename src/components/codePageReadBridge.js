// Read-only status bridge for sandboxed code pages.
//
// A code page runs in a srcdoc iframe with no allow-same-origin (origin
// "null"), and the light desk sends no CORS headers, so the page cannot fetch
// the desk's status itself. The host (PresentationCanvas) does the GET for it
// on a fixed allowlist and posts the parsed JSON back.
//
// page -> host: { type: 'di-code-page-read', id, path, secret }
// host -> page: { type: 'di-code-page-read-result', id, ok, status, body }
//
// `secret` is window.diiBridgeSecret (codePageFrameSecret.js). A wrong one is
// refused. A page written before the secret sends none and is served as before
// (requireSecret() false); a page whose code names diiBridgeSecret is strict.

import { CODE_PAGE_SECRET_FIELD, secretMatches } from './codePageFrameSecret.js'

export const CODE_PAGE_READ_TYPE = 'di-code-page-read'
export const CODE_PAGE_READ_RESULT_TYPE = 'di-code-page-read-result'
export const CODE_PAGE_READ_ALLOWLIST = Object.freeze(['/light/api/summary', '/light/api/state', '/light/api/dmx'])
export const CODE_PAGE_READ_MAX_PER_SECOND = 10
export const CODE_PAGE_READ_TIMEOUT_MS = 5000

export function stripQuery(path) {
    const text = String(path ?? '')
    const cut = text.search(/[?#]/)
    return cut === -1 ? text : text.slice(0, cut)
}

export function isAllowedReadPath(path) {
    return typeof path === 'string' && CODE_PAGE_READ_ALLOWLIST.includes(stripQuery(path))
}

// At most `max` hits per rolling `windowMs`; extras are refused.
export function createReadLimiter({ max = CODE_PAGE_READ_MAX_PER_SECOND, windowMs = 1000, now = () => Date.now() } = {}) {
    let hits = []
    return function allow() {
        const t = now()
        hits = hits.filter((h) => t - h < windowMs)
        if (hits.length >= max) return false
        hits.push(t)
        return true
    }
}

async function readStatus(path, { fetchImpl, timeoutMs }) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
        const response = await fetchImpl(path, {
            method: 'GET',
            credentials: 'same-origin',
            signal: controller.signal
        })
        let body = null
        try {
            body = await response.json()
        } catch {
            body = null
        }
        return { ok: Boolean(response.ok) && body !== null, status: response.status, body }
    } catch (error) {
        return {
            ok: false,
            status: 0,
            body: null,
            error: error?.name === 'AbortError' ? 'timeout' : 'fetch failed'
        }
    } finally {
        clearTimeout(timer)
    }
}

// Only what a status page needs leaves the host: no output targets, LAN addresses,
// serial ports, scenes or any other part of the desk's state (review of #1380).
export function sanitizeReadBody(path, body) {
    if (!body || typeof body !== 'object') return body
    const route = stripQuery(path)
    if (route === '/light/api/state') {
        return {
            master: body.master,
            blackout: body.blackout,
            fixtures: (Array.isArray(body.fixtures) ? body.fixtures : []).map((f) => ({
                id: f?.id, name: f?.name, universe: f?.universe, address: f?.address, profile: f?.profile,
                // the light's place on the stage plan, so a page can draw the rig as the desk's minimap does
                x: f?.x, y: f?.y,
                // channel names in profile order, with their levels; nothing else of the fixture
                values: f?.values && typeof f.values === 'object' ? { ...f.values } : {}
            }))
        }
    }
    if (route === '/light/api/summary') {
        const { output, input, ...rest } = body
        const o = output && typeof output === 'object' ? output : {}
        return {
            ...rest,
            output: {
                driver: o.driver, enabled: o.enabled, connected: o.connected,
                packetsSent: o.packetsSent, lastError: o.lastError ? 'error' : null,
                bus: { status: o.bus?.status, routes: (o.bus?.routes || []).map((r) => ({ name: r?.name, driver: r?.driver, status: r?.status })) }
            }
        }
    }
    return body
}

// Returns a handler for window 'message' events. `getFrameWindow` gives the
// current iframe contentWindow; messages from any other source are ignored.
// `getSecret` gives the secret this surface put into the srcdoc; `requireSecret`
// says whether a message without it is refused (pageUsesBridgeSecret of the page code).
export function createCodePageReadBridge({
    getFrameWindow,
    getSecret = () => '',
    requireSecret = () => false,
    fetchImpl = (...args) => globalThis.fetch(...args),
    limiter = createReadLimiter(),
    timeoutMs = CODE_PAGE_READ_TIMEOUT_MS
} = {}) {
    return async function handleMessage(event) {
        const frame = getFrameWindow?.()
        if (!frame || event?.source !== frame) return
        // the sandboxed page is origin "null"; with deviceAccess (allow-same-origin) it is ours.
        // NOT enough on its own: a document the frame navigated to (any URL) is origin
        // "null" in the same window too — hence the secret (codePageFrameSecret.js).
        const ownOrigin = typeof window !== 'undefined' ? window.location.origin : null
        if (event.origin !== 'null' && event.origin !== ownOrigin) return
        const data = event.data
        if (data?.type !== CODE_PAGE_READ_TYPE) return
        const id = typeof data.id === 'string' ? data.id : ''
        // target '*' is required: the iframe origin is null. Body is read-only status.
        const reply = (result) => {
            try {
                frame.postMessage({ type: CODE_PAGE_READ_RESULT_TYPE, id, body: null, ...result }, '*')
            } catch {
                // frame went away
            }
        }
        const given = data[CODE_PAGE_SECRET_FIELD]
        const secretOk = given === undefined ? !requireSecret() : secretMatches(getSecret(), given)
        if (!secretOk) return reply({ ok: false, status: 403, error: 'refused' })
        if (!limiter()) return reply({ ok: false, status: 429, error: 'rate limited' })
        if (!isAllowedReadPath(data.path)) return reply({ ok: false, status: 403, error: 'not allowed' })
        const result = await readStatus(stripQuery(data.path) + queryOf(data.path), { fetchImpl, timeoutMs })
        reply({ ...result, body: sanitizeReadBody(data.path, result.body) })
    }
}

function queryOf(path) {
    const text = String(path)
    const q = text.indexOf('?')
    if (q === -1) return ''
    const h = text.indexOf('#', q)
    return h === -1 ? text.slice(q) : text.slice(q, h)
}
