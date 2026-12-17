// Thin client for the parallel Rust `di-core` telemetry & graph daemon
// (http://127.0.0.1:4770). Gracefully no-ops when `di-core` is not running or
// inside jsdom unit tests, so zero regressions and zero console noise.

const DEFAULT_CORE_URL = 'http://127.0.0.1:4770'

const canTalkToCore = () => {
    if (typeof window === 'undefined' || typeof fetch !== 'function') return false
    const host = window.location?.hostname || ''
    return host === 'localhost' || host === '127.0.0.1' || host.endsWith('.localhost')
}

async function fetchCoreJson(path, options = {}) {
    if (!canTalkToCore()) return null
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
    const timer = controller ? setTimeout(() => controller.abort(), 1500) : null
    try {
        const res = await fetch(`${DEFAULT_CORE_URL}${path}`, {
            ...options,
            signal: controller?.signal
        })
        if (!res.ok) return null
        return await res.json()
    } catch {
        return null
    } finally {
        if (timer) clearTimeout(timer)
    }
}

export const fetchDiCoreSummary = () => fetchCoreJson('/core/v1/show/summary')

export const fetchDiNode = () => fetchCoreJson('/core/v1/di-node')

export const fetchDiNodeSpaceProjects = (spaceId) => (
    fetchCoreJson(`/core/v1/di-node/space/${encodeURIComponent(spaceId)}`)
)

export const fetchDiCoreGraph = (scopeKey) => (
    fetchCoreJson(`/core/v1/graph/${encodeURIComponent(scopeKey)}`)
)

export const pushDiCoreMove = (scopeKey, id, x, y) => (
    fetchCoreJson(`/core/v1/graph/${encodeURIComponent(scopeKey)}/move`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, x, y })
    })
)

export const pushDiCoreWire = (scopeKey, wire) => (
    fetchCoreJson(`/core/v1/graph/${encodeURIComponent(scopeKey)}/wire`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            id: wire.id,
            from_id: wire.fromId,
            to_id: wire.toId,
            label: wire.label || 'loop',
            live: Boolean(wire.live)
        })
    })
)

export const deleteDiCoreWire = (scopeKey, wireId) => (
    fetchCoreJson(`/core/v1/graph/${encodeURIComponent(scopeKey)}/wire/${encodeURIComponent(wireId)}`, {
        method: 'DELETE'
    })
)
