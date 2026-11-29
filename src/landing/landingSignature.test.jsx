import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The front page of 2026-11-29 (owner-approved sketch, N8184): the live room,
// two lines, one door, an index of spaces, a mono footer. The classic page it
// replaced is kept whole at /?landing=classic, and that is pinned here too.
const bgProps = vi.hoisted(() => ({ current: null }))
vi.mock('../components/GridFloorBackground.jsx', () => ({
    default: (props) => {
        bgProps.current = props
        return <div data-testid="mock-grid-bg" />
    }
}))
vi.mock('../services/serverSpaces.js', () => ({ getServerConfig: () => Promise.resolve({}) }))
vi.mock('../hooks/useAuthSession.js', () => ({ default: () => ({ authenticated: false, type: null }) }))
vi.mock('../services/apiClient.js', () => ({
    getApiSession: vi.fn(() => Promise.resolve({ sandboxSpaceId: 'sandbox-guestabc', type: 'guest' }))
}))
const enterFromElement = vi.hoisted(() => vi.fn((event) => event.preventDefault()))
vi.mock('../components/entryTransition/entryTransition.js', () => ({ enterFromElement }))
vi.mock('./enterFlight.js', async (importOriginal) => {
    const actual = await importOriginal()
    return { ...actual, flyInside: ({ onDone }) => { onDone?.(); return () => {} } }
})

// One stub for every media query the page asks: which ones match is per test.
const matching = { current: new Set() }
const realMatchMedia = window.matchMedia
beforeEach(() => {
    bgProps.current = null
    matching.current = new Set()
    enterFromElement.mockClear()
    window.matchMedia = (query) => ({
        matches: [...matching.current].some((q) => query.includes(q)),
        addEventListener: () => {},
        removeEventListener: () => {}
    })
})
afterEach(() => {
    window.matchMedia = realMatchMedia
    window.history.replaceState(null, '', '/')
})

import LandingPage from './LandingPage.jsx'
import { FRONT_INDEX } from './frontIndex.js'

const settle = () => new Promise((resolve) => setTimeout(resolve, 30))

describe('the front page (2026-11-29)', () => {
    it('says the two lines, the one line under them, and has one door', () => {
        render(<LandingPage />)
        const h1 = screen.getByRole('heading', { level: 1 })
        expect(h1.innerHTML).toBe('A link while it runs.<br>A file when it ends.')
        expect(screen.getByText(/^Public spaces on the open web — scenes, light, laser and projection, made and played in a browser\. No app, no store, nothing to install\.$/)).toBeTruthy()
        expect(screen.getAllByRole('link', { name: 'Step inside' })).toHaveLength(1)
        expect(screen.getByText('the di.iiii scene · press Step inside to walk in')).toBeTruthy()
    })

    it('has only the wordmark and Sign in above the room', () => {
        const { container } = render(<LandingPage />)
        const bar = container.querySelector('.lp-sig-bar')
        const links = within(bar).getAllByRole('link')
        expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([['di.iiii', '/'], ['Sign in', '/login']])
    })

    it('lists the seven spaces in order, each with its address', () => {
        const { container } = render(<LandingPage />)
        const rows = [...container.querySelectorAll('.lp-sig-row')]
        expect(rows.map((row) => [
            row.querySelector('.lp-sig-name').textContent,
            row.querySelector('.lp-sig-address').textContent,
            row.getAttribute('href')
        ])).toEqual([
            ['Open Space', 'diiii.xyz/open', '/open'],
            ['WCC Exhibition', 'diiii.xyz/wcc', '/wcc'],
            ['Beyond Form', 'diiii.xyz/beyond-form', '/beyond-form'],
            ['Dilijan', 'diiii.xyz/dilijan', '/dilijan'],
            ['br_id_ge', 'diiii.xyz/br-id-ge', '/br-id-ge'],
            ['The network', 'diiii.xyz/network', '/network'],
            ['taronx', 'yokozo.xyz', 'https://yokozo.xyz']
        ])
        expect(rows).toHaveLength(FRONT_INDEX.length)
    })

    it('a space row goes through the entering move; the outside one is a plain link', () => {
        const { container } = render(<LandingPage />)
        const rows = [...container.querySelectorAll('.lp-sig-row')]
        fireEvent.click(rows[1])
        expect(enterFromElement).toHaveBeenCalledWith(expect.anything(), '/wcc', { holdPage: true })
        enterFromElement.mockClear()
        fireEvent.click(rows[6])
        expect(enterFromElement).not.toHaveBeenCalled()
    })

    it('ends in the five footer links: Wiki, Support, GitHub, Privacy, Terms', () => {
        const { container } = render(<LandingPage />)
        const foot = container.querySelector('.lp-sig-foot')
        expect(within(foot).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
            ['Wiki', '/wiki'],
            ['Support', '/support'],
            ['GitHub', 'https://github.com/dob-0/di.iiii'],
            ['Privacy', '/privacy'],
            ['Terms', '/terms']
        ])
    })

    it('shows none of the classic page', () => {
        const { container } = render(<LandingPage />)
        for (const gone of ['.lp-eyebrow', '.lp-wordmark', '.lp-tagline', '.lp-room-tags-strip', '.lp-section', '.lp-audience-card', '.lp-hero-space-row', '.lp-scroll-hint', '.lp-nav', '.lp-footer']) {
            expect(container.querySelector(gone), gone).toBeNull()
        }
    })
})

describe('the classic front page stays at /?landing=classic', () => {
    it('renders the old page whole, and none of the new one', () => {
        window.history.replaceState(null, '', '/?landing=classic')
        const { container } = render(<LandingPage />)
        expect(container.querySelector('.lp-root--signature')).toBeNull()
        expect(container.querySelector('.lp-sig-index')).toBeNull()
        expect(container.querySelector('.lp-eyebrow')).toBeTruthy()
        expect(container.querySelector('.lp-wordmark')).toBeTruthy()
        expect(container.querySelector('.lp-nav')).toBeTruthy()
        expect(container.querySelector('.lp-footer')).toBeTruthy()
        expect(container.querySelector('.lp-tagline').textContent).toContain('A link while it runs, a file when it ends.')
    })
})

describe('the room behind the front page', () => {
    it('is live by default on a wide screen', async () => {
        render(<LandingPage />)
        await settle()
        expect(bgProps.current).not.toBeNull()
        expect(bgProps.current.interactive).toBe(false)
    })

    it('is a still for anyone who asked for less motion', async () => {
        matching.current.add('prefers-reduced-motion')
        const { container } = render(<LandingPage />)
        await settle()
        expect(bgProps.current).toBeNull()
        expect(container.querySelector('img.lp-sig-still').getAttribute('src')).toMatch(/landing-room\.webp$/)
    })

    it('is a still with ?scene=0', async () => {
        window.history.replaceState(null, '', '/?scene=0')
        const { container } = render(<LandingPage />)
        await settle()
        expect(bgProps.current).toBeNull()
        expect(container.querySelector('img.lp-sig-still')).toBeTruthy()
    })

    it('is a still on a phone (700px and under), and the door still brings the room', async () => {
        matching.current.add('(max-width: 700px)')
        const { container } = render(<LandingPage />)
        await settle()
        expect(bgProps.current).toBeNull()
        expect(container.querySelector('img.lp-sig-still')).toBeTruthy()
        fireEvent.click(screen.getByRole('link', { name: 'Step inside' }))
        await waitFor(() => expect(screen.getByRole('button', { name: /View mode/ })).toBeTruthy())
        await waitFor(() => expect(bgProps.current?.interactive).toBe(true))
        expect(screen.getByRole('button', { name: /Back/ })).toBeTruthy()
    })
})
