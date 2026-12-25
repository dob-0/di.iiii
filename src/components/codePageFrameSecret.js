// The secret a code page shows its host, so the host knows a message comes from
// the page di wrote into the frame and not from a document the frame went to.
//
// Why: a code page runs in a sandboxed srcdoc iframe without allow-same-origin.
// EVERY document loaded in such a frame, from any URL (a link the page follows,
// `location.href = 'data:…'`, an https site), has origin "null", and the frame's
// window stays the same object. So `event.source === frame` and
// `event.origin === 'null'` are true for a navigated document too (review of
// #1432, proven live: a data: URL wrote into the project). The origin check
// cannot tell them apart; a secret can.
//
// How: each surface that draws a code page makes ONE secret when it mounts
// (createBridgeSecret) and builds the srcdoc with it
// (buildPresentationPreviewDocument's 5th argument). The bootstrap script puts it
// on `window.diiBridgeSecret`; the page sends it as `secret` on every bridge
// message. A navigated document never saw the srcdoc, so it cannot know it.
// The secret is made in the browser at render time; it is never stored in the
// project.
//
// The read bridge (codePageReadBridge.js) is older than the secret: pages built
// before it send no `secret`. A page whose code names `diiBridgeSecret` is
// strict (a message without the secret is refused); a page that does not is
// served as before. Why not detect the navigation instead: a pagehide
// "leave" message from the old document was tried and, in Chromium, arrived
// AFTER the navigated document's first message (live proof, review of #1432).
// The store bridge takes no message without the secret, ever.

export const CODE_PAGE_SECRET_FIELD = 'secret'
export const CODE_PAGE_SECRET_GLOBAL = 'diiBridgeSecret'

export function createBridgeSecret() {
    const bytes = new Uint8Array(16)
    globalThis.crypto.getRandomValues(bytes)
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

// Same length and every character equal; no early exit.
export function secretMatches(expected, given) {
    if (typeof expected !== 'string' || !expected || typeof given !== 'string') return false
    if (given.length !== expected.length) return false
    let diff = 0
    for (let i = 0; i < expected.length; i += 1) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i)
    return diff === 0
}

// A page whose code uses the secret gets no secretless status reads (codePageReadBridge.js).
export function pageUsesBridgeSecret(html) {
    return typeof html === 'string' && html.includes(CODE_PAGE_SECRET_GLOBAL)
}
