import { describe, expect, it } from 'vitest'
import { PAGE_SANDBOX, publicPageSandbox } from './pageFramePermissions.js'

const words = (list) => list.split(' ')

describe('publicPageSandbox', () => {
    it('lets a visited page save a file', () => {
        expect(words(publicPageSandbox())).toEqual(words(PAGE_SANDBOX))
        expect(words(publicPageSandbox())).toContain('allow-downloads')
    })

    it('never lets a preview save a file, and changes nothing else', () => {
        for (const deviceAccess of [false, true]) {
            const full = words(publicPageSandbox({ deviceAccess }))
            expect(words(publicPageSandbox({ deviceAccess, isPreview: true }))).toEqual(full.filter((w) => w !== 'allow-downloads'))
        }
    })

    it('adds allow-same-origin only for deviceAccess', () => {
        expect(words(publicPageSandbox())).not.toContain('allow-same-origin')
        expect(words(publicPageSandbox({ deviceAccess: true }))).toContain('allow-same-origin')
    })
})
