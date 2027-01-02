import { afterEach, describe, expect, it, vi } from 'vitest'
import { endOwnLoading } from './ownLoading.js'
import { bundleCodeFiles } from './codeFilesBundle.js'

describe('endOwnLoading', () => {
    afterEach(() => { vi.useRealTimers(); document.body.innerHTML = '' })
    it('fades the picture out, then takes it off the page', () => {
        vi.useFakeTimers()
        document.body.innerHTML = '<iframe id="di-own-loading"></iframe><div id="root"></div>'
        endOwnLoading()
        endOwnLoading()
        expect(document.getElementById('di-own-loading').className).toBe('done')
        vi.advanceTimersByTime(500)
        expect(document.getElementById('di-own-loading')).toBe(null)
        expect(document.getElementById('root')).not.toBe(null)
    })
    it('is quiet on a page without one', () => {
        expect(() => endOwnLoading()).not.toThrow()
    })
})

describe('loading.html among the files of a page', () => {
    const file = (name) => ({ name, content: name })
    it('is never the page while there is another .html file', () => {
        expect(bundleCodeFiles([file('loading.html'), file('home.html')])).toBe('home.html')
        expect(bundleCodeFiles([file('loading.html')])).toBe('loading.html')
    })
})
