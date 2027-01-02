import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Phone Studio: the "Deleted … / Undo" notice sat 16 px under the bottom bar
// (UX fix S02, measured Undo y 770-814, bar top 798 at 390x844). One shared
// offset, --di-bottom-offset, is read by the notice and the question box.
const here = dirname(fileURLToPath(import.meta.url))
const ui = readFileSync(resolve(here, 'ui.css'), 'utf8')
const bar = readFileSync(resolve(here, '../phoneBar.css'), 'utf8')
const rule = (source, selector) => {
    const at = source.indexOf(`${selector} {`)
    return at < 0 ? '' : source.slice(at, source.indexOf('}', at))
}

describe('the bottom offset shared by notices and questions', () => {
    it('defaults to the safe area and is raised by the phone bar', () => {
        expect(rule(ui, ':root')).toMatch(/--di-bottom-offset:\s*env\(safe-area-inset-bottom\)/)
        expect(rule(bar, ':root.has-phone-bar')).toMatch(/--di-bottom-offset:\s*var\(--phone-bar-h\)/)
        expect(rule(bar, ':root.has-phone-bar')).toMatch(/--phone-bar-h:\s*calc\(56px \+ env\(safe-area-inset-bottom, 0px\)\)/)
    })

    it('outranks the :root default whatever order the stylesheets load in', () => {
        // :root and a lone class tie (0,1,0); a lazily loaded ui.css would win.
        expect(bar).toMatch(/:root\.has-phone-bar\s*\{/)
    })

    it('the bar is as tall as the offset it announces', () => {
        expect(rule(bar, '.pbar-items')).toMatch(/height:\s*var\(--phone-bar-h\)/)
    })

    it('the Undo notice sits above the offset', () => {
        expect(rule(ui, '.di-undo-notice')).toMatch(/bottom:\s*calc\([^;]*var\(--di-bottom-offset\)/)
    })

    it('the question box keeps clear of the offset on a phone', () => {
        const phone = ui.slice(ui.indexOf('@media (max-width: 600px)'))
        expect(rule(phone, '.di-ask-backdrop')).toMatch(/var\(--di-bottom-offset\)/)
    })

    it('on a phone the question box fits the screen: its width counts its padding and border', () => {
        const phone = ui.slice(ui.indexOf('@media (max-width: 600px)'))
        expect(rule(phone, '.di-ask-dialog')).toMatch(/box-sizing:\s*border-box/)
        expect(rule(phone, '.di-ask-dialog')).toMatch(/width:\s*100%/)
    })
})
