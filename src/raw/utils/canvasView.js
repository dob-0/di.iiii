// "Desk is desk, look is look" (2026-12-06, N8642): the cards, their places
// and the wires are one shared desk; the VIEW of it (zoom and where it looks)
// belongs to each screen alone. Kept in this browser's local storage per
// space and scope, never written to the shared space, so a zoom or a pan on
// one screen never reaches another. As node editors do (Blender, Nuke,
// TouchDesigner: a file reopens at the view it was left at; Home / Frame All
// brings every node back into view): the first open on a screen frames every
// card, a reopen restores this screen's own view, Fit frames all again.
export const VIEW_KEY_PREFIX = 'dii.raw.view.'

/** The local storage key of one screen's view of a space's scope; null when the space has no id. */
export const viewStoreKey = (spaceId, scopeId) => (spaceId ? `${VIEW_KEY_PREFIX}${spaceId}.${scopeId || 'root'}` : null)

const storageOf = (storage) => storage || (typeof window !== 'undefined' ? window.localStorage : null)

/** @returns `{ zoom, panX, panY, at }` this screen kept for `key`, or null */
export const readView = (key, storage) => {
    try {
        const raw = key ? storageOf(storage)?.getItem(key) : null
        const view = raw ? JSON.parse(raw) : null
        return view && [view.zoom, view.panX, view.panY].every(Number.isFinite) && view.zoom > 0
            ? { zoom: view.zoom, panX: view.panX, panY: view.panY, at: Number.isFinite(view.at) ? view.at : 0 }
            : null
    } catch { return null }
}

/** Keeps this screen's view for `key`; a view back at Fit is forgotten (`view` null). */
export const writeView = (key, view, storage) => {
    try {
        const store = key ? storageOf(storage) : null
        if (!store) return
        if (!view) store.removeItem(key)
        // `at`: when this screen kept it, so a reopen knows which machines joined
        // since (keptView.js, review #5 of #1430, S2).
        else store.setItem(key, JSON.stringify({ zoom: view.zoom, panX: Math.round(view.panX * 10) / 10, panY: Math.round(view.panY * 10) / 10, at: Date.now() }))
    } catch { /* private mode: the view is not kept */ }
}
