'use strict'
// The toolbar of the di window is a local page served through the app's own
// scheme, di-app://chrome/..., not file:// (the shipped app turns the
// GrantFileProtocolExtraPrivileges fuse off; see offlineProtocol.js). Only the
// files named here are served. No Electron import, so it unit-tests in plain Node.

const SCHEME = 'di-app'
const HOST = 'chrome'
const FILES = Object.freeze({
    'toolbar.html': 'text/html; charset=utf-8',
    'toolbar.css': 'text/css; charset=utf-8',
    'toolbar.js': 'text/javascript; charset=utf-8',
    'fonts/inter-latin-wght-normal.woff2': 'font/woff2',
    'fonts/jetbrains-mono-latin-wght-normal.woff2': 'font/woff2'
})
// The toolbar runs its own script and styles and nothing else.
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'"

const TOOLBAR_URL = `${SCHEME}://${HOST}/toolbar.html`

const serveApp = (requestUrl, read) => {
    let url
    try {
        url = new URL(requestUrl)
    } catch {
        return { status: 400, type: 'text/plain', body: 'bad request', headers: {} }
    }
    const name = url.pathname.replace(/^\//, '')
    if (url.protocol !== `${SCHEME}:` || url.host !== HOST || !Object.prototype.hasOwnProperty.call(FILES, name)) {
        return { status: 404, type: 'text/plain', body: 'not found', headers: {} }
    }
    return { status: 200, type: FILES[name], body: read(name), headers: { 'content-security-policy': CSP } }
}

module.exports = { SCHEME, HOST, FILES, CSP, TOOLBAR_URL, serveApp }
