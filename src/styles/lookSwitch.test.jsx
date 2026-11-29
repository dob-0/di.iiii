import { readFileSync } from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import LookSwitch from '../components/LookSwitch.jsx'
import { useTheme } from '@mui/material'
import { LOOK_STORAGE_KEY, applyLook, bootLook, getLookPreference, lookFromSearch, resetLookMemory, setLookPreference } from './look.js'
import { DiThemeProvider } from './muiTheme.js'
import StudioThemeProvider, { studioThemeForLook } from '../studio/StudioThemeProvider.jsx'

// The switch between the new look and the classic one (2026-11-29, N8230).

const HERE = path.dirname(fileURLToPath(import.meta.url))
const html = readFileSync(path.join(HERE, '../index.html'), 'utf8')
// The script itself, taken out of the document — a copy here would keep passing after the real one broke.
const lookScript = html.match(/<script data-di-look>([\s\S]*?)<\/script>/)?.[1] ?? ''

// Runs the inline script in a fresh realm with this address and these stored values.
function runScript(search, stored = {}, { storageThrows = false } = {}) {
    const store = { ...stored }
    const attrs = {}
    const localStorage = {
        getItem: (k) => { if (storageThrows) throw new Error('blocked'); return k in store ? store[k] : null },
        setItem: (k, v) => { if (storageThrows) throw new Error('blocked'); store[k] = String(v) },
    }
    const document = { documentElement: { setAttribute: (k, v) => { attrs[k] = v } } }
    vm.runInNewContext(lookScript, { location: { search }, localStorage, document, URLSearchParams })
    return { look: attrs['data-look'] ?? null, store }
}

describe('the pre-paint script in src/index.html', () => {
    it('sits after the Iterator shim and before the module', () => {
        expect(lookScript).toContain("'di.look'")
        expect(html.indexOf('<script data-di-look>')).toBeGreaterThan(html.indexOf('<script>'))
        expect(html.indexOf('type="module"')).toBeGreaterThan(html.indexOf('<script data-di-look>'))
    })

    it('is the new look with nothing asked (no attribute)', () => {
        expect(runScript('').look).toBeNull()
    })

    it('sets data-look="classic" from ?look=classic and remembers it', () => {
        const { look, store } = runScript('?look=classic')
        expect(look).toBe('classic')
        expect(store['di.look']).toBe('classic')
    })

    it('sets it from localStorage di.look', () => {
        expect(runScript('', { 'di.look': 'classic' }).look).toBe('classic')
    })

    it('?look=new wins over a stored classic, and is remembered', () => {
        const { look, store } = runScript('?look=new', { 'di.look': 'classic' })
        expect(look).toBeNull()
        expect(store['di.look']).toBe('new')
    })

    it('still honours ?look=classic when storage is blocked', () => {
        expect(runScript('?look=classic', {}, { storageThrows: true }).look).toBe('classic')
        expect(runScript('', {}, { storageThrows: true }).look).toBeNull()
    })
})

describe('look.js and the Look row', () => {
    beforeEach(() => {
        localStorage.clear()
        resetLookMemory()
        delete document.documentElement.dataset.look
    })
    afterEach(() => {
        delete document.documentElement.dataset.look
    })

    it('reads the address the same way the script does', () => {
        expect(lookFromSearch('?look=classic')).toBe('classic')
        expect(lookFromSearch('?look=new')).toBe('new')
        expect(lookFromSearch('?look=pink')).toBeNull()
        expect(lookFromSearch('')).toBeNull()
    })

    it('stores the choice and sets the attribute live, no reload', () => {
        expect(getLookPreference()).toBe('new')
        expect(setLookPreference('classic')).toBe('classic')
        expect(localStorage.getItem(LOOK_STORAGE_KEY)).toBe('classic')
        expect(document.documentElement.dataset.look).toBe('classic')
        expect(setLookPreference('junk')).toBe('new')
        expect(document.documentElement.dataset.look).toBeUndefined()
        applyLook('classic')
        expect(document.documentElement.dataset.look).toBe('classic')
    })

    it('"Look: New · Classic" shows the current look and writes di.look when pressed', () => {
        render(<LookSwitch />)
        const group = screen.getByRole('group', { name: 'Look' })
        expect(group.textContent).toBe('LookNewClassic')
        const [fresh, classic] = [screen.getByRole('button', { name: 'New' }), screen.getByRole('button', { name: 'Classic' })]
        expect(fresh.getAttribute('aria-pressed')).toBe('true')
        expect(classic.getAttribute('aria-pressed')).toBe('false')
        act(() => { fireEvent.click(classic) })
        expect(localStorage.getItem(LOOK_STORAGE_KEY)).toBe('classic')
        expect(document.documentElement.dataset.look).toBe('classic')
        expect(screen.getByRole('button', { name: 'Classic' }).getAttribute('aria-pressed')).toBe('true')
        act(() => { fireEvent.click(screen.getByRole('button', { name: 'New' })) })
        expect(localStorage.getItem(LOOK_STORAGE_KEY)).toBe('new')
        expect(document.documentElement.dataset.look).toBeUndefined()
    })
})

// Review-1 (2026-11-29): SHOULD-3, 4, 6, 7 and NIT-9.
describe('bootLook and the live MUI theme', () => {
    const fakeWindow = (href, blocked = false) => {
        const calls = []
        const listeners = {}
        return {
            calls,
            listeners,
            location: { href, search: new URL(href).search },
            history: { state: null, replaceState: (_s, _t, url) => calls.push(url) },
            addEventListener: (type, fn) => { listeners[type] = fn },
            dispatchEvent: (event) => window.dispatchEvent(event),
            blocked,
        }
    }
    beforeEach(() => {
        localStorage.clear()
        resetLookMemory()
        delete document.documentElement.dataset.look
    })
    afterEach(() => {
        delete document.documentElement.dataset.look
        resetLookMemory()
    })

    it('drops ?look= from the address once read, keeping the rest (SHOULD-7)', () => {
        const win = fakeWindow('http://x.test/spaces?a=1&look=classic#h')
        expect(bootLook(win)).toBe('classic')
        expect(win.calls).toEqual(['/spaces?a=1#h'])
        expect(localStorage.getItem(LOOK_STORAGE_KEY)).toBe('classic')
        expect(document.documentElement.dataset.look).toBe('classic')
    })

    it('with storage blocked, the Look row still lights the look on screen (SHOULD-6)', () => {
        const original = Storage.prototype.setItem
        const originalGet = Storage.prototype.getItem
        Storage.prototype.setItem = () => { throw new Error('blocked') }
        Storage.prototype.getItem = () => { throw new Error('blocked') }
        try {
            bootLook(fakeWindow('http://x.test/?look=classic'))
            expect(getLookPreference()).toBe('classic')
            render(<LookSwitch />)
            expect(screen.getByRole('button', { name: 'Classic' }).getAttribute('aria-pressed')).toBe('true')
        } finally {
            Storage.prototype.setItem = original
            Storage.prototype.getItem = originalGet
        }
    })

    it('a choice made in another tab reaches this page without a Look row (NIT-9)', () => {
        const win = fakeWindow('http://x.test/')
        bootLook(win)
        localStorage.setItem(LOOK_STORAGE_KEY, 'classic')
        act(() => { win.listeners.storage({ key: LOOK_STORAGE_KEY }) })
        expect(document.documentElement.dataset.look).toBe('classic')
    })

    it('MUI menus and Studio follow a live switch, no reload (SHOULD-3, SHOULD-4)', () => {
        const seen = []
        const Probe = () => { const t = useTheme(); seen.push(t.shadows[8]); return null }
        render(<DiThemeProvider><Probe /></DiThemeProvider>)
        render(<StudioThemeProvider><Probe /></StudioThemeProvider>)
        expect(seen.slice(-2)).toEqual(['none', 'none'])
        act(() => { setLookPreference('classic') })
        expect(seen.slice(-2).every((s) => s !== 'none')).toBe(true)
        expect(studioThemeForLook('new').shadows[8]).toBe('none')
        expect(studioThemeForLook('classic').shadows[8]).not.toBe('none')
    })
})
