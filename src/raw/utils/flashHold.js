// One lane's flash guard for the nodes that move a real room (Light Desk, Clip;
// 2026-12-17): before a value is sent, would it make this lane flash more than
// the limit in any one second? Counted with the shared flash rule
// (src/project/nodes/flashRule.js — the same hysteresis and window as the Flash
// Guard node and the offline checks). A value that would break it is HELD (not
// sent, not counted): the lane stays where it was until the window allows.
// Stricter than the rule by one change: at most 2 × limit changes in a second,
// so a held lane never ends a window on an unfinished extra flash.
import { FLASH_WINDOW_MS, flashLimitOf, flashStep } from '../../project/nodes/flashRule.js'

export const createFlashHold = () => {
    let state = null
    const turns = []
    return {
        // true = send it; false = held. `at` in ms; `limit` flashes a second (≤ 3).
        accept(value, at, limit) {
            const v = Number(value)
            if (!Number.isFinite(v)) return false
            const next = flashStep(state, v)
            if (next.turned) {
                while (turns.length && at - turns[0] >= FLASH_WINDOW_MS) turns.shift()
                if (turns.length + 1 > 2 * flashLimitOf(limit)) return false
                turns.push(at)
            }
            state = next
            return true
        },
    }
}

// "Bulbs, Beams, , Strobe" → ['Bulbs', 'Beams', '', 'Strobe']: a name per lane, by position.
export const namesByLane = (text, lanes = 4) => {
    const parts = String(text ?? '').split(',').map((part) => part.trim())
    return Array.from({ length: lanes }, (_, i) => parts[i] ?? '')
}
