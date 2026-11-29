// The sign-in page's return path (review-2 M3): only a same-site path is followed.
import { describe, expect, it } from 'vitest'
import { buildSignInHref, readSignInReturn, safeReturnPath } from './signInReturn.js'

describe('signInReturn', () => {
    it('builds /login?next= for a real place, plain /login otherwise', () => {
        expect(buildSignInHref('/lab/show')).toBe('/login?next=%2Flab%2Fshow')
        expect(buildSignInHref('/')).toBe('/login')
        expect(buildSignInHref(null)).toBe('/login')
        expect(buildSignInHref('/login')).toBe('/login')
    })

    it('never follows another host or /login itself', () => {
        for (const bad of ['//evil.example/x', '/\\\\evil.example', 'https://evil.example', 'javascript:alert(1)', '/login', '/login/?next=/x', '']) {
            expect(safeReturnPath(bad)).toBeNull()
        }
        expect(safeReturnPath('/secret?invite=abc#x')).toBe('/secret?invite=abc#x')
    })

    it('refuses tab, newline and backslash tricks a browser would read as another host', () => {
        for (const bad of ['/\t/evil.example', '/\n/evil.example', '/\r\n/evil.example', '/x\\..\\/evil', '/\u0000/evil.example']) {
            expect(safeReturnPath(bad)).toBeNull()
        }
        expect(readSignInReturn('?next=%2F%09%2Fevil.example')).toBeNull()
        expect(readSignInReturn('?next=%2F%0A%2Fevil.example')).toBeNull()
    })

    it('reads ?next= back', () => {
        expect(readSignInReturn('?next=%2Fsecret')).toBe('/secret')
        expect(readSignInReturn('?next=%2F%2Fevil.example')).toBeNull()
        expect(readSignInReturn('')).toBeNull()
    })
})
