// The one public top bar (new look, 2026-11-29): wordmark home on the left, the
// account door as a word on the right; the classic look gets each page's old nav.
import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LOOK_STORAGE_KEY, resetLookMemory } from '../../styles/look.js'
import SiteBar, { SITE_BAR_ATTR, siteBarAccount } from './SiteBar.jsx'

const session = { authenticated: false, type: null, label: null }
vi.mock('../../hooks/useAuthSession.js', () => ({ default: () => session }))

afterEach(() => {
    try { localStorage.removeItem(LOOK_STORAGE_KEY) } catch { /* none */ }
    resetLookMemory()
})

describe('SiteBar', () => {
    it('new look: wordmark to / and "Sign in" to /login, as words', () => {
        const { container } = render(<SiteBar links={<a href="/wiki" className="di-site-link">Wiki</a>} />)
        const links = [...container.querySelectorAll('nav.di-site-bar a')].map((a) => [a.textContent, a.getAttribute('href')])
        expect(links).toEqual([['di.iiii', '/'], ['Wiki', '/wiki'], ['Sign in', '/login']])
        expect(document.documentElement.hasAttribute(SITE_BAR_ATTR)).toBe(true)
    })

    it('classic: renders the page\'s old nav instead, and leaves the floating account alone', () => {
        localStorage.setItem(LOOK_STORAGE_KEY, 'classic')
        resetLookMemory()
        render(<SiteBar classic={<nav data-testid="old-nav">old</nav>} />)
        expect(screen.getByTestId('old-nav')).toBeTruthy()
        expect(document.querySelector('.di-site-bar')).toBeNull()
        expect(document.documentElement.hasAttribute(SITE_BAR_ATTR)).toBe(false)
    })

    it('names the account door by who is here', () => {
        expect(siteBarAccount(null)).toEqual({ label: 'Sign in', href: '/login' })
        expect(siteBarAccount({ authenticated: true, type: 'guest' }).label).toBe('Sign in')
        expect(siteBarAccount({ authenticated: true, type: 'account', label: 'dob' })).toEqual({ label: 'dob', href: '/spaces' })
    })
})
