// SAVED VIEWS of the brick canvas: a way of looking, kept under a name and
// switched back to. A view holds what the person set, never the content:
//   lens            'names' | 'output'
//   hiddenPreviews  the Output lens's per-card preview switches (card id -> bool)
//   positions       where the cards were moved to (card id -> { x, y })
//   viewport        the graph point in the middle of the screen and the zoom,
//                   { cx, cy, zoom }: a middle point, not a pan, so the view
//                   lands the same in a narrower window.
// Kept in browser storage beside the brick workspace (brickWorkspaceStore.js),
// one list per scope (a space, or the all-spaces level): no server schema.
// Undo: delete the view in the menu, or remove the key `di.brick.views.v1:<scope>`.

const STORAGE_PREFIX = 'di.brick.views.v1:'
export const VIEW_NAME_MAX = 40

const emptyViews = () => ({ views: [], activeId: null })

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

const cleanViewport = (viewport) => {
    if (!isObject(viewport)) return null
    const { cx, cy, zoom } = viewport
    if (![cx, cy, zoom].every((n) => typeof n === 'number' && Number.isFinite(n)) || zoom <= 0) return null
    return { cx, cy, zoom }
}

const cleanView = (view) => {
    if (!isObject(view) || typeof view.id !== 'string' || typeof view.name !== 'string') return null
    return {
        id: view.id,
        name: view.name,
        lens: view.lens === 'output' ? 'output' : 'names',
        hiddenPreviews: isObject(view.hiddenPreviews) ? view.hiddenPreviews : {},
        positions: isObject(view.positions) ? view.positions : {},
        viewport: cleanViewport(view.viewport),
        savedAt: typeof view.savedAt === 'number' ? view.savedAt : 0
    }
}

export const cleanViewName = (name) => String(name || '').replace(/\s+/g, ' ').trim().slice(0, VIEW_NAME_MAX)

export const readBrickViews = (scopeKey) => {
    if (!scopeKey || typeof window === 'undefined') return emptyViews()
    try {
        const raw = window.localStorage?.getItem(`${STORAGE_PREFIX}${scopeKey}`)
        if (!raw) return emptyViews()
        const parsed = JSON.parse(raw)
        const views = Array.isArray(parsed?.views) ? parsed.views.map(cleanView).filter(Boolean) : []
        const activeId = views.some((v) => v.id === parsed?.activeId) ? parsed.activeId : null
        return { views, activeId }
    } catch {
        return emptyViews()
    }
}

export const writeBrickViews = (scopeKey, state) => {
    if (!scopeKey || typeof window === 'undefined') return
    try {
        window.localStorage?.setItem(`${STORAGE_PREFIX}${scopeKey}`, JSON.stringify({
            views: Array.isArray(state?.views) ? state.views : [],
            activeId: state?.activeId || null
        }))
    } catch {
        // Storage quota or private mode: keep working in memory.
    }
}

const newViewId = () => `view:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 7)}`

// Save the current way of looking. The same name (case ignored) replaces that
// view, so saving again is how a view is updated. Returns the next state; an
// empty name changes nothing.
export const saveView = (state, { name, lens, hiddenPreviews, positions, viewport }, now = Date.now()) => {
    const clean = cleanViewName(name)
    if (!clean) return state
    const existing = state.views.find((v) => v.name.toLowerCase() === clean.toLowerCase())
    const view = cleanView({
        id: existing?.id || newViewId(),
        name: clean,
        lens,
        hiddenPreviews: { ...(hiddenPreviews || {}) },
        positions: { ...(positions || {}) },
        viewport,
        savedAt: now
    })
    const views = existing
        ? state.views.map((v) => (v.id === existing.id ? view : v))
        : [...state.views, view]
    return { views, activeId: view.id }
}

// A rename to an empty name, or to another view's name, changes nothing.
export const renameView = (state, id, name) => {
    const clean = cleanViewName(name)
    if (!clean) return state
    if (state.views.some((v) => v.id !== id && v.name.toLowerCase() === clean.toLowerCase())) return state
    return { ...state, views: state.views.map((v) => (v.id === id ? { ...v, name: clean } : v)) }
}

export const deleteView = (state, id) => ({
    views: state.views.filter((v) => v.id !== id),
    activeId: state.activeId === id ? null : state.activeId
})

export const activateView = (state, id) => (
    state.views.some((v) => v.id === id) ? { ...state, activeId: id } : state
)
