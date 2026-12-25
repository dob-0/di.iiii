import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { installTextSelection, pressMeaning } from './textSelection.js'

const page = (html) => { document.body.innerHTML = html; return document.body }
const styleOf = (node) => ({ cursor: node.dataset?.cursor || 'default', touchAction: node.dataset?.touch || 'auto' })
const means = (selector, extra = {}) => pressMeaning(document.querySelector(selector), { styleOf, ...extra })
const choose = (node) => { const range = document.createRange(); range.selectNodeContents(node); const s = getSelection(); s.removeAllRanges(); s.addRange(range) }

let undo = null
afterEach(() => { undo?.(); undo = null; getSelection().removeAllRanges(); document.body.innerHTML = '' })

describe('which press may choose words', () => {
    it('words on a page, a link and a field: yes', () => {
        page('<p>Words</p><a href="/x">a link</a><input>')
        expect([means('p'), means('a'), means('input')]).toEqual(['words', 'words', 'words'])
    })
    it('a drag surface and what lies on it: a drag, never words', () => {
        page('<div data-touch="none"><p>card</p></div><h3 data-cursor="grab">window</h3><i data-cursor="ew-resize">scrub</i><canvas></canvas>')
        expect([means('p'), means('h3'), means('i'), means('canvas')]).toEqual(['drag', 'drag', 'drag', 'drag'])
    })
    it('a control and empty space choose nothing', () => {
        page('<button><span>Save</span></button><section><p>Words</p></section>')
        expect([means('button span'), means('section')]).toEqual(['none', 'none'])
    })
    it('a finger chooses nothing, as before', () => {
        page('<p>Words</p>')
        expect(means('p', { pointerType: 'touch' })).toBe('none')
    })
})

describe('on a page', () => {
    const down = (node) => node.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))
    const starts = (node) => node.dispatchEvent(new Event('selectstart', { bubbles: true, cancelable: true }))
    const key = (node) => node.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true, cancelable: true }))

    it('a drag from a canvas starts no choice; one from words does', () => {
        page('<p>Words</p><canvas></canvas>')
        undo = installTextSelection(window, { styleOf })
        const words = document.querySelector('p')
        down(document.querySelector('canvas'))
        expect(starts(words)).toBe(false)
        down(words)
        expect(starts(words)).toBe(true)
    })
    it('chosen words keep Ctrl+C from the editor; none chosen, the editor copies its object', () => {
        page('<p>Words</p><canvas></canvas>')
        undo = installTextSelection(window, { styleOf })
        const editor = vi.fn()
        window.addEventListener('keydown', editor)
        choose(document.querySelector('p'))
        expect(key(document.body)).toBe(true)
        expect(editor).not.toHaveBeenCalled()
        down(document.querySelector('canvas'))
        expect(String(getSelection())).toBe('')
        key(document.body)
        expect(editor).toHaveBeenCalledTimes(1)
        window.removeEventListener('keydown', editor)
    })
    it.each(['<button>Save</button>', '<div role="button" draggable="true"><span>Cube</span></div>', '<div role="option">Cube</div>', '<section></section>'])('words chosen, then %s pressed: Ctrl+C is the editor\'s', (html) => {
        page(`<p>Words</p>${html}`)
        undo = installTextSelection(window, { styleOf })
        const editor = vi.fn()
        window.addEventListener('keydown', editor)
        choose(document.querySelector('p'))
        const picked = document.body.lastElementChild
        down(picked.firstElementChild || picked)
        key(picked)
        window.removeEventListener('keydown', editor)
        expect([String(getSelection()), editor.mock.calls.length]).toEqual(['', 1])
    })
    it('a scrollbar, and Shift+click, keep the chosen words', () => {
        page('<p>Words</p><section></section>')
        undo = installTextSelection(window, { styleOf })
        const long = document.querySelector('section')
        for (const [name, value] of Object.entries({ clientWidth: 90, clientHeight: 50, scrollWidth: 90, scrollHeight: 500 })) Object.defineProperty(long, name, { value })
        const press = (more) => long.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 10, clientY: 10, ...more }))
        choose(document.querySelector('p'))
        press({ clientX: 95 })
        press({ shiftKey: true })
        expect(String(getSelection())).toBe('Words')
        press({})
        expect(String(getSelection())).toBe('')
    })
    it('base.css lets a mouse choose words on every page', () => {
        const css = readFileSync('src/styles/base.css', 'utf8')
        expect(css).toMatch(/@media \(hover: hover\) and \(pointer: fine\) \{\s*html,\s*body,\s*#root\s*\{[^}]*[^-]user-select: auto/)
    })
})
