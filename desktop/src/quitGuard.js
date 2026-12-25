'use strict'
// The guard of a locked window (the live desk, a show screen): it keeps the
// app open against one stray Ctrl+Q or close, never against the person or the
// system. The question's "Quit", a second try within 2 s, the menu's "Unlock
// the live desk" or "Leave show mode", or the system ending the session
// (letGo) all let it go. Shared by every di window of the app (main.js), so a
// quit asks once. No Electron import: unit-tested with a stand-in app.

const QUIT_AGAIN_MS = 2000

const createQuitGuard = ({ app, confirmQuit = null, againMs = QUIT_AGAIN_MS, now = Date.now }) => {
    let leaving = false
    let refusedAt = -Infinity
    let asking = false
    // A quit the app asked for itself (Ctrl+Q, File > Quit) goes through the
    // guard. Any other quit comes from outside the window: a kill signal
    // (Electron turns SIGTERM, SIGINT and SIGHUP into a quit; process.on never
    // sees them), a log out, the dock, the system. That one always passes.
    let ownQuit = false

    // One try by a person while something is locked. `reason` says what is
    // locked ('desk' or 'show'), for the question. `yes` runs when the person
    // answers Quit. Returns true when the try may go ahead now.
    const allowTry = (locked, win, reason, yes) => {
        if (leaving || !locked) return true
        const t = now()
        if (t - refusedAt <= againMs) return true
        refusedAt = t
        if (confirmQuit && !asking) {
            asking = true
            Promise.resolve(confirmQuit(win, reason)).then((answer) => {
                asking = false
                if (answer) yes()
            }, () => { asking = false })
        }
        return false
    }

    const api = {
        // A quit of the whole app.
        mayQuit: (locked, win, reason = 'desk') => {
            const ok = allowTry(locked, win, reason, () => { leaving = true; app.quit() })
            if (ok && locked) leaving = true
            return ok
        },
        // One window's close (its own close button, Ctrl+Shift+W on macOS).
        // `close` closes it for good after a Quit in the question.
        mayClose: (locked, win, reason, close) => allowTry(locked, win, reason, close),
        // app 'before-quit': `locked` is whether any window is locked now.
        beforeQuit: (locked, win, reason) => {
            if (!ownQuit) { leaving = true; return true }
            return api.mayQuit(locked, win, reason)
        },
        quitByPerson: () => {
            ownQuit = true
            try { app.quit() } finally { ownQuit = false }
        },
        letGo: () => { leaving = true },
        isLeaving: () => leaving
    }
    return api
}

module.exports = { createQuitGuard, QUIT_AGAIN_MS }
