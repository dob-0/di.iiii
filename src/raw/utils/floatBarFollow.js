// The floating top bar, followed from wherever it is (review #6 of #1430, S4;
// review #7, S1). It may mount after the canvas, or be replaced by a new one:
// the document is watched the whole time, and the size observer always sits on
// the bar that is in the document now, never on a detached one. A bar that goes
// away gives its height back (0).
//
// onHeight(px, { sync }): `sync` is true when the bar's own size changed (the
// caller renders that at once, before the browser paints: RawGraphSurface).

export const FLOAT_BAR_SELECTOR = '.sbar--float'

export const followFloatBar = ({ onHeight, doc = globalThis.document, selector = FLOAT_BAR_SELECTOR } = {}) => {
    if (typeof ResizeObserver !== 'function' || !doc?.body || typeof onHeight !== 'function') return () => {}
    let bar = null
    let sizer = null
    const height = () => (bar ? Math.round(bar.getBoundingClientRect().height) : 0)
    const attach = () => {
        const now = doc.querySelector(selector)
        if (now === bar) return
        sizer?.disconnect()
        sizer = null
        bar = now
        if (bar) {
            const followed = bar
            sizer = new ResizeObserver(() => { if (followed === bar) onHeight(height(), { sync: true }) })
            sizer.observe(bar)
        }
        onHeight(height(), { sync: false })
    }
    attach()
    // Cheap on a busy canvas: the document is only searched again when the
    // followed bar has left it (or none was there yet).
    const watcher = typeof MutationObserver === 'function'
        ? new MutationObserver(() => { if (!bar?.isConnected) attach() })
        : null
    watcher?.observe(doc.body, { childList: true, subtree: true })
    return () => {
        watcher?.disconnect()
        sizer?.disconnect()
        sizer = null
        bar = null
    }
}
