'use strict'
// Text that is not saved is never lost without a question (N11699, N11717).
// A page says "not saved" through its own `beforeunload`. Electron shows no
// question for it: a close dropped the text, a reload or a link did nothing
// and said nothing (both measured 2026-12-25). Two halves:
// - before a tab, a window or the app closes, every page is asked (hasUnsaved);
// - a reload, back, a link or a new address that a page holds back
//   (`will-prevent-unload`) becomes a question, and goes on after a yes
//   (createLeaveAsk). Asked only after the person did something, once for each
//   thing they did: a page's own script that keeps trying to leave just stays
//   put, silently (review 2026-12-25: 13 questions in 4 s over a locked desk).
//   The question never blocks the app: a show or a live desk
//   in another window goes on (so no showMessageBoxSync here).

// A page that gives no answer in this time (frozen, crashed) never holds a close.
const ASK_PAGE_MS = 600
// How long a yes to "leave" is good for the leaving it was asked for.
const PASS_MS = 5000
// How long after an action of the window a held page is that action's.
const INTENT_MS = 5000
const AGAIN_MS = 100

// Runs in the page: a real BeforeUnloadEvent, so a page's listener and its
// `onbeforeunload` both answer as they do in a browser. As in Chromium, only a
// page the person has touched may hold anything back.
const PROBE = `(() => {
    try {
        if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return false
        const event = document.createEvent('BeforeUnloadEvent')
        event.initEvent('beforeunload', false, true)
        window.dispatchEvent(event)
        return Boolean(event.defaultPrevented || event.returnValue)
    } catch { return false }
})()`

const within = (promise, ms, fallback) => new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms)
    const done = (value) => { clearTimeout(timer); resolve(value) }
    Promise.resolve(promise).then(done, () => done(fallback))
})

const hasUnsaved = async (contents, ms = ASK_PAGE_MS) => {
    try {
        if (!contents || contents.isDestroyed() || (contents.isCrashed && contents.isCrashed())) return false
        const frames = contents.mainFrame.framesInSubtree
        const answers = await Promise.all(frames.map((frame) => {
            try { return within(frame.executeJavaScript(PROBE), ms, false) } catch { return false }
        }))
        return answers.some((answer) => answer === true)
    } catch {
        return false
    }
}

// One per tab. `ask(again)` resolves true for "leave"; `again` says that the app
// cannot know where the page was going, so the person presses it once more.
// `held(event)` is the will-prevent-unload listener; `doing(go)` notes what the
// window is doing, so a yes does the same again; `acted(mouse)` notes a click or
// Enter in the page; `linkUnder()` is the link the pointer is on, for a click.
const createLeaveAsk = ({ ask, linkUnder = () => null, now = Date.now }) => {
    let intent = null
    let passUntil = -Infinity
    let asking = false
    return {
        doing: (go) => { intent = { go, at: now() }; go() },
        acted: (mouse) => { intent = { mouse: Boolean(mouse), at: now() } },
        // the page left: a yes is used up
        left: () => { passUntil = -Infinity; intent = null },
        // the page moved inside itself: a Back is done and never repeated; a
        // click on a "#" link moves too, and its script may still be leaving
        moved: () => { if (intent && intent.go) intent = null },
        held: (event) => {
            if (now() <= passUntil) { passUntil = -Infinity; event.preventDefault(); return null }
            if (asking) return null
            const act = intent && now() - intent.at <= INTENT_MS ? intent : null
            intent = null
            if (!act) return null
            const go = act.go || (act.mouse ? linkUnder() : null)
            asking = true
            return Promise.resolve().then(() => ask(!go)).then((yes) => {
                asking = false
                if (yes !== true) return false
                // with nothing to do again (a page's own script left), the next try passes
                passUntil = now() + PASS_MS
                // Electron drops a leaving started right after the one held back (measured: 1 ms later: dropped)
                if (go) setTimeout(go, AGAIN_MS)
                return true
            }, () => { asking = false; return false })
        }
    }
}

module.exports = { hasUnsaved, createLeaveAsk, PROBE, ASK_PAGE_MS, PASS_MS, INTENT_MS, AGAIN_MS }
