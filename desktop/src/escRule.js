'use strict'
// The Esc rule of app full screen (round 3, 2026-12-05). One switch, for the
// owner to pick:
//
//   ESC_TAP_LEAVES_FULL_SCREEN = false: a TAP of Esc stays the page's,
//     because the di pages use Esc for their own things (98 files of src/:
//     closing a dialog, a list, a selection, the perform windows, the Light
//     desk). Esc leaves full screen only when the bar is revealed (pointer at
//     the top edge, Ctrl+L) or when Esc is held 1 s, as in Chrome.
//   ESC_TAP_LEAVES_FULL_SCREEN = true (now, the owner 2026-12-06: "yes"): a tap of Esc always leaves full screen
//     (and the page does not get that Esc).
//
// Either way: never on the live desk (/light), never in the page's own HTML
// full screen (Chromium's Esc ends that), never in show mode. F11, View > Full
// screen and the drawn button always leave.
const ESC_TAP_LEAVES_FULL_SCREEN = true
// A held Esc (as in Chrome's "press and hold Esc") leaves full screen.
const ESC_HOLD_MS = 1000

// The state of one key: when Esc went down, until it comes up. A held key
// sends repeated keyDowns; some paths (sendInputEvent, some X servers) do not
// mark them isAutoRepeat, so any keyDown without a keyUp in between counts.
const createEscTracker = (now = () => Date.now()) => {
    let downAt = null
    return {
        // returns how long Esc has been held at this keyDown (0 at the first)
        feed (input) {
            if (input.key !== 'Escape') return 0
            if (input.type === 'keyUp') { downAt = null; return 0 }
            if (input.type !== 'keyDown' && input.type !== 'rawKeyDown') return 0
            if (downAt === null) { downAt = now(); return 0 }
            return now() - downAt
        },
        reset () { downAt = null }
    }
}

// Whether this Esc leaves app full screen.
const escLeavesFullScreen = ({ appFull, show, htmlFull, live, revealed, heldMs = 0, tapLeaves = ESC_TAP_LEAVES_FULL_SCREEN }) => {
    if (!appFull || show || htmlFull || live) return false
    if (tapLeaves || revealed) return true
    return heldMs >= ESC_HOLD_MS
}

// Esc pressed in the toolbar, when it had nothing of its own to close (its
// list, its address edit, the corner question): the bar is in view, so it
// counts as revealed, and it is a tap. The same never-list holds: the live
// desk, the page's own full screen, show mode (review, 2026-12-06).
const toolbarEscLeavesFullScreen = ({ appFull, show, htmlFull, live, tapLeaves = ESC_TAP_LEAVES_FULL_SCREEN }) =>
    escLeavesFullScreen({ appFull, show, htmlFull, live, revealed: true, heldMs: 0, tapLeaves })

module.exports = { ESC_TAP_LEAVES_FULL_SCREEN, ESC_HOLD_MS, createEscTracker, escLeavesFullScreen, toolbarEscLeavesFullScreen }
