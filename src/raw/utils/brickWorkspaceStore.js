// Per-scope brick workspace persistence (positions, multi-loop wires, and
// user-added loop portal bricks). Drawn-not-stored: lives in browser storage
// keyed by scope so zero SQLite schema changes are needed.

const STORAGE_PREFIX = 'di.brick.workspace.v1:'

const emptyWorkspace = () => ({
    positions: {},
    wires: [],
    loops: [],
    // Cards whose output picture is hidden in the Output lens (card id -> true).
    hiddenPreviews: {},
    hasCustomWires: false
})

export const readBrickWorkspace = (scopeKey) => {
    if (!scopeKey || typeof window === 'undefined') return emptyWorkspace()
    try {
        const raw = window.localStorage?.getItem(`${STORAGE_PREFIX}${scopeKey}`)
        if (!raw) return emptyWorkspace()
        const parsed = JSON.parse(raw)
        return {
            positions: parsed?.positions && typeof parsed.positions === 'object' ? parsed.positions : {},
            wires: Array.isArray(parsed?.wires) ? parsed.wires : [],
            loops: Array.isArray(parsed?.loops) ? parsed.loops : [],
            hiddenPreviews: parsed?.hiddenPreviews && typeof parsed.hiddenPreviews === 'object' ? parsed.hiddenPreviews : {},
            hasCustomWires: Boolean(parsed?.hasCustomWires)
        }
    } catch {
        return emptyWorkspace()
    }
}

export const writeBrickWorkspace = (scopeKey, state) => {
    if (!scopeKey || typeof window === 'undefined') return
    try {
        window.localStorage?.setItem(`${STORAGE_PREFIX}${scopeKey}`, JSON.stringify({
            positions: state?.positions || {},
            wires: Array.isArray(state?.wires) ? state.wires : [],
            loops: Array.isArray(state?.loops) ? state.loops : [],
            hiddenPreviews: state?.hiddenPreviews && typeof state.hiddenPreviews === 'object' ? state.hiddenPreviews : {},
            hasCustomWires: Boolean(state?.hasCustomWires)
        }))
    } catch {
        // Storage quota or private mode: keep working in memory.
    }
}

export const clearBrickPositions = (scopeKey) => {
    const current = readBrickWorkspace(scopeKey)
    const next = { ...current, positions: {} }
    writeBrickWorkspace(scopeKey, next)
    return next
}

export const makeWireId = (fromId, toId) => `bw:${fromId}->${toId}`
