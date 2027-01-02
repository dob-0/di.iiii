// Permissions Policy `allow` list for a code page's iframe (Presentation / Studio / public viewer).
// A page the owner opts into `deviceAccess` also gets Web MIDI (a music page driving a
// controller such as the Akai APC40). Without the opt-in the list is unchanged.
// Docs: https://developer.chrome.com/docs/privacy-security/permissions-policy (iframe `allow`
// attribute, `midi` feature) and https://developer.mozilla.org/docs/Web/HTTP/Reference/Headers/Permissions-Policy/midi
export const PAGE_ALLOW = 'camera; microphone; fullscreen; xr-spatial-tracking; accelerometer; gyroscope; magnetometer'

export function pageAllow(deviceAccess) {
    return deviceAccess ? `${PAGE_ALLOW}; midi` : PAGE_ALLOW
}

// What a code page may do inside di's frame. ONE list for the public page, the Studio preview, the space preview and the
// raw editor's live app, so a page never works in one of them and fails in another.
// allow-downloads: a page can hand the visitor a file (a picture to keep, a ticket). Without it the browser drops the click
// silently: no file, no error for the page to show (seen 2026-12-25, a shop's "Save the picture").
// allow-same-origin is NOT here: the public page and the Studio preview add it only for deviceAccess (owner opt-in in
// presentationState), because getUserMedia is impossible in an opaque origin.
export const PAGE_SANDBOX = 'allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation allow-modals allow-downloads'

// A preview (`?preview=1`: a hub card, a map surface on a wall) is looked at, not used, so it may not save files: the list
// lets a page save without a click too, and a save dialog must never open over a wall.
export function publicPageSandbox({ deviceAccess = false, isPreview = false } = {}) {
    const list = isPreview ? PAGE_SANDBOX.replace(' allow-downloads', '') : PAGE_SANDBOX
    return deviceAccess ? `${list} allow-same-origin` : list
}
