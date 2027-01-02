// The browser half of the approve tap (/yes, src/pages/YesPage.jsx). Wire format:
// docs/architecture/APPROVE_TAP.md. The browser's own cookie session, through the
// same call layer /device uses (cliLoginApi.js), so a call that never answers ends
// with `.isTimeout` instead of a spinner for ever.

import { apiFetch } from './apiClient.js'

export const REQUEST_TIMEOUT_MS = 15000

const call = async (path, options = {}) => {
    const controller = new AbortController()
    let timedOut = false
    const timer = setTimeout(() => {
        timedOut = true
        controller.abort()
    }, REQUEST_TIMEOUT_MS)
    try {
        return await apiFetch(path, { ...options, signal: controller.signal })
    } catch (error) {
        if (timedOut) {
            const timeout = new Error('The server did not answer in time.')
            timeout.isTimeout = true
            throw timeout
        }
        throw error
    } finally {
        clearTimeout(timer)
    }
}

// What your own terminal logins asked for: { asks: [{ id, kind, intentHash, what, where, undo, why,
// askedBy: { label }, createdAt, expiresAt, status, outcome }] } — waiting ones first, then the
// last day's decided ones.
export const listAsks = () => call('/api/asks')

// Your answer to one ask. intentHash is echoed back so a yes for one step can never run another.
// { status: 'approved' | 'denied' | 'expired' | …, executed, error }
export const decideAsk = (id, intentHash, approve) => call(`/api/asks/${encodeURIComponent(id)}/decision`, {
    method: 'POST',
    body: { intentHash, approve: Boolean(approve) }
})
