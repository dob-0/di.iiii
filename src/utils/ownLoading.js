// The page's own loading picture (serverXR/src/pageLoading.js writes it into the
// shell, over everything). It goes when the page it stood in for is up, or when
// there is something else to read: an error, or a view that is not the page.
const OWN_LOADING_ID = 'di-own-loading'

export function endOwnLoading() {
    const frame = typeof document !== 'undefined' ? document.getElementById(OWN_LOADING_ID) : null
    if (!frame || frame.classList.contains('done')) return
    frame.classList.add('done')
    setTimeout(() => frame.remove(), 400)
}
