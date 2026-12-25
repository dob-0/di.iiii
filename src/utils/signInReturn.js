// The sign-in page's return path (review-2 M3, 2026-11-29): a door that sends a
// person to /login carries where they stood as ?next=, and /login sends them back
// there once they are in, instead of always to the front page.
//
// Only a same-site path is ever followed: it must start with one "/" (never "//"
// or "/\", which a browser reads as another host), hold no control character or
// backslash, resolve to the same origin, and must not be /login itself.
import { SIGN_IN_SEGMENT } from './spaceRouting.js'

export const SIGN_IN_RETURN_PARAM = 'next'

const signInPath = `/${SIGN_IN_SEGMENT}`

export const safeReturnPath = (value) => {
    if (typeof value !== 'string' || !value.startsWith('/')) return null
    if (value.startsWith('//') || value.startsWith('/\\')) return null
    // A browser drops tab/newline and reads a backslash as "/" before it parses a
    // URL, so "/\t/evil.com" would still leave the site: refuse any control
    // character or backslash, then resolve it and demand the same origin.
    if ([...value].some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 || ch === '\\')) return null
    try {
        const base = 'https://same.invalid'
        if (new URL(value, base).origin !== base) return null
    } catch { return null }
    const path = value.split(/[?#]/)[0].replace(/\/+$/, '')
    if (path === signInPath) return null
    return value
}

// /login, or /login?next=<where you are> when there is somewhere to come back to.
export const buildSignInHref = (returnTo = null) => {
    const back = safeReturnPath(returnTo)
    if (!back || back === '/') return signInPath
    return `${signInPath}?${SIGN_IN_RETURN_PARAM}=${encodeURIComponent(back)}`
}

// Where the person stands now (path + query + hash), for a door on this page.
export const currentReturnPath = () => {
    if (typeof window === 'undefined') return null
    const { pathname, search, hash } = window.location
    return `${pathname}${search}${hash}`
}

// The return path /login was given, or null.
export const readSignInReturn = (search = typeof window === 'undefined' ? '' : window.location.search) => {
    try { return safeReturnPath(new URLSearchParams(search).get(SIGN_IN_RETURN_PARAM)) } catch { return null }
}
