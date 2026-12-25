import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AuthGate, { SignInSurface } from './AuthGate.jsx'
import { OUT_OF_SCOPE_EXPLAIN } from './authGateScope.js'
import { resetLookMemory } from '../styles/look.js'

// These tests pin the classic look's cards (2026-11-29, N8230): the new look's
// not-found page is one sentence and quiet links, tested in 'AuthGate new look'.
beforeEach(() => { window.localStorage.setItem('di.look', 'classic'); resetLookMemory() })
afterEach(() => { window.localStorage.removeItem('di.look'); resetLookMemory() })

const mockUseAuthSession = vi.fn()

vi.mock('../hooks/useAuthSession.js', () => ({
    default: () => mockUseAuthSession(),
    announceSessionChanged: () => {}
}))

const providersState = vi.hoisted(() => ({ current: { github: false, google: false } }))

vi.mock('../services/apiClient.js', () => ({
    hasServerApi: true,
    getApiAuthProviders: () => Promise.resolve(providersState.current),
    getOAuthUrl: () => '',
    logoutApiSession: () => mockLogout()
}))

const mockLogout = vi.fn(() => Promise.resolve())

// A desk or an embed frames the page: the provider must open in a tab (review-2 M3).
const framedState = vi.hoisted(() => ({ current: false }))
vi.mock('../utils/oauthNavigate.js', async (importOriginal) => {
    const real = await importOriginal()
    return {
        ...real,
        isFramed: () => framedState.current,
        startOAuth: (url, options = {}) => real.startOAuth(url, { framed: framedState.current, ...options })
    }
})

vi.mock('../services/serverSpaces.js', () => ({
    supportsServerSpaces: true,
    // 'ghost' plays the mistyped id: the server 404s for a space that was
    // never created, and the card must say so instead of talking scope.
    // 'spaces' plays a RESERVED word (RESERVED_APP_SEGMENTS) that fell
    // through routing as if it were a space id — no real space can ever be
    // named 'spaces', so the server 404s it too, same as 'ghost'.
    // 'sandbox-guestgone' plays a guest sandbox the server has just carried
    // onto the account at sign-in: its old id no longer exists.
    getServerSpace: (spaceId) => (spaceId === 'ghost' || spaceId === 'spaces' || spaceId === 'sandbox-guestgone'
        ? Promise.reject(Object.assign(new Error('Space not found.'), { status: 404 }))
        : Promise.resolve({ id: spaceId, isPublic: spaceId === 'pub' }))
}))

const mockAppNavigate = vi.fn()

vi.mock('../utils/appNavigate.js', () => ({
    appNavigate: (...args) => mockAppNavigate(...args)
}))

vi.mock('./AccountButton.jsx', () => ({
    default: () => <div>account-button</div>
}))

const scopedElsewhereSession = (spaces) => ({
    requireAuth: true,
    authenticated: true,
    loading: false,
    error: null,
    spaces,
    openSpaceId: 'open',
    sandboxSpaceId: 'sandbox-guestfa58',
    login: vi.fn(),
    logout: vi.fn(),
    refresh: vi.fn()
})

describe('AuthGate out-of-scope handling', () => {
    afterEach(() => {
        mockAppNavigate.mockClear()
    })

    it('redirects to the live view when the required space is public', async () => {
        mockUseAuthSession.mockReturnValue(scopedElsewhereSession(['main']))
        render(<AuthGate requiredSpaceId="pub">editor</AuthGate>)

        await waitFor(() => {
            expect(mockAppNavigate).toHaveBeenCalledWith('/pub', { replace: true })
        })
        expect(screen.queryByText(/Nothing is open at/)).not.toBeInTheDocument()
        expect(screen.queryByText('editor')).not.toBeInTheDocument()
    })

    it('keeps the restricted card when the required space is private', async () => {
        mockUseAuthSession.mockReturnValue(scopedElsewhereSession(['main']))
        render(<AuthGate requiredSpaceId="secret">editor</AuthGate>)

        expect(await screen.findByText(/Nothing is open at/)).toBeInTheDocument()
        expect(mockAppNavigate).not.toHaveBeenCalled()
    })

    it('renders children untouched when the session is in scope', () => {
        mockUseAuthSession.mockReturnValue(scopedElsewhereSession(['pub']))
        render(<AuthGate requiredSpaceId="pub">editor</AuthGate>)

        expect(screen.getByText('editor')).toBeInTheDocument()
        expect(mockAppNavigate).not.toHaveBeenCalled()
    })
})

// The restricted card used to be a dead end: raw session ids as prose
// ("Allowed: open, sandbox-guestfa58…") and not a single way onward. The user
// hit it himself by mistyping a space name. It now offers doors — the spaces
// the session CAN use, named, never as ids — plus the sign-in buttons, and a
// mistyped address gets its own honest sentence instead of scope language
// about a space that never existed.
describe('AuthGate restricted card doors', () => {
    afterEach(() => {
        mockAppNavigate.mockClear()
        providersState.current = { github: false, google: false }
    })

    it('never prints raw session space ids', async () => {
        mockUseAuthSession.mockReturnValue(scopedElsewhereSession(['open', 'sandbox-guestfa58']))
        render(<AuthGate requiredSpaceId="secret">editor</AuthGate>)

        await screen.findByText(/Nothing is open at/)
        expect(screen.queryByText(/sandbox-guestfa58/)).not.toBeInTheDocument()
        expect(screen.queryByText(/Allowed:/)).not.toBeInTheDocument()
    })

    it('offers the open space and the private sandbox as doors', async () => {
        mockUseAuthSession.mockReturnValue(scopedElsewhereSession(['open', 'sandbox-guestfa58']))
        render(<AuthGate requiredSpaceId="secret">editor</AuthGate>)

        fireEvent.click(await screen.findByRole('button', { name: 'Open Space' }))
        expect(mockAppNavigate).toHaveBeenCalledWith('/open')

        fireEvent.click(screen.getByRole('button', { name: 'Your private sandbox' }))
        expect(mockAppNavigate).toHaveBeenCalledWith('/sandbox-guestfa58')
    })

    it('offers the sign-in buttons when OAuth providers are on', async () => {
        providersState.current = { github: true, google: true }
        mockUseAuthSession.mockReturnValue(scopedElsewhereSession(['open']))
        render(<AuthGate requiredSpaceId="secret">editor</AuthGate>)

        expect(await screen.findByRole('button', { name: /Continue with GitHub/ })).toBeInTheDocument()
        expect(screen.getByRole('button', { name: /Continue with Google/ })).toBeInTheDocument()
    })

    it('says nothing lives at a mistyped address instead of talking scope', async () => {
        mockUseAuthSession.mockReturnValue(scopedElsewhereSession(['open', 'sandbox-guestfa58']))
        render(<AuthGate requiredSpaceId="ghost">editor</AuthGate>)

        expect(await screen.findByText(/Nothing is open at/)).toBeInTheDocument()
        // the same doors are still on the card
        expect(screen.getByRole('button', { name: 'Open Space' })).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Your private sandbox' })).toBeInTheDocument()
    })

    // Every address that fell through to a space lookup and found nothing —
    // /login before it got a route, a mistyped space, a 404 — used to carry
    // the same tab title as every other page. The card that says "nothing
    // lives here" is the one honest 404 this SPA has; it must say so in the
    // tab too. The scoped-but-real card next to it must NOT: the space is not
    // missing, only out of reach.
    it('titles the tab "Not found", but only for the card that means it', async () => {
        mockUseAuthSession.mockReturnValue(scopedElsewhereSession(['open', 'sandbox-guestfa58']))
        render(<AuthGate requiredSpaceId="ghost">editor</AuthGate>)
        await screen.findByText(/Nothing is open at/)
        expect(document.title).toBe('Not found — di.iiii')
    })

    it('titles a private space exactly as a missing one (names must not leak)', async () => {
        mockUseAuthSession.mockReturnValue(scopedElsewhereSession(['main']))
        render(<AuthGate requiredSpaceId="secret">editor</AuthGate>)
        await screen.findByText(/Nothing is open at/)
        expect(document.title).toBe('Not found — di.iiii')
    })
})

// visiting /spaces/nope used to answer "Nothing lives at 'spaces'" — the
// FIRST path segment, which is a real reserved address (RESERVED_APP_SEGMENTS),
// not the part the visitor actually got wrong — inside the same card as a
// full sign-in form (PasswordSignIn + OAuth). Neither is right: a reserved
// word can never be the missing thing, and nobody can sign into an address
// that never existed. This is the third time this exact message has named
// the wrong thing (see RootApp.test.jsx's 'RootApp bare reserved addresses'
// comment for the first two, /login and /make).
describe('AuthGate not-found card', () => {
    afterEach(() => {
        window.history.replaceState({}, '', '/')
        providersState.current = { github: false, google: false }
    })

    it('names the part of the address that is actually missing when the required id is itself reserved', async () => {
        window.history.pushState({}, '', '/spaces/nope')
        mockUseAuthSession.mockReturnValue(scopedElsewhereSession(['open']))
        render(<AuthGate requiredSpaceId="spaces">editor</AuthGate>)

        expect(await screen.findByText(/Nothing is open at “nope”/)).toBeInTheDocument()
        expect(screen.queryByText(/Nothing is open at “spaces”/)).not.toBeInTheDocument()
    })

    it('leaves an ordinary mistyped space id named exactly as typed', async () => {
        mockUseAuthSession.mockReturnValue(scopedElsewhereSession(['open']))
        render(<AuthGate requiredSpaceId="ghost">editor</AuthGate>)

        expect(await screen.findByText(/Nothing is open at “ghost”/)).toBeInTheDocument()
    })

    it('P13: a private space and a missing one get the same words and the same sign-in door', async () => {
        providersState.current = { github: true, google: true }
        const answer = async (id) => {
            mockUseAuthSession.mockReturnValue(scopedElsewhereSession(['open']))
            const view = render(<AuthGate requiredSpaceId={id}>editor</AuthGate>)
            await screen.findByText(/Nothing is open at/)
            const text = view.container.textContent.replaceAll(`“${id}”`, '“X”')
            const signIn = Boolean(screen.queryByRole('button', { name: /Continue with GitHub/ }))
            view.unmount()
            return { text, signIn }
        }
        const privateSpace = await answer('secret')
        const missing = await answer('ghost')
        expect(privateSpace.text).toBe(missing.text)
        expect(privateSpace.signIn).toBe(true)
        expect(missing.signIn).toBe(true)
        expect(privateSpace.text).not.toMatch(/restricted|scoped/i)
    })
})

// On a local install (`di up`) the server reports requireAuth: false, and
// AuthGate lets every space through — there is no scope, so the restricted
// card is unreachable no matter what the URL names. The NOT-FOUND card is
// not: the gate used to wave an address that names no space (a typo)
// through to a silent empty room with Enter VR/AR on it, while the live site
// said "Nothing lives at …" (festival-machine inventory, 2026-09-06). The
// session shape mirrors what the server sends with auth off: authenticated,
// type 'disabled', no scope list, the open space named, no sandbox.
const localSession = () => ({
    requireAuth: false,
    local: true,
    authenticated: true,
    type: 'disabled',
    role: 'admin',
    loading: false,
    error: null,
    spaces: null,
    openSpaceId: 'open',
    sandboxSpaceId: null,
    login: vi.fn(),
    logout: vi.fn(),
    refresh: vi.fn()
})

describe('AuthGate on a local install (requireAuth off)', () => {
    afterEach(() => {
        mockAppNavigate.mockClear()
    })

    it('renders children for a space that exists and never shows a card', async () => {
        mockUseAuthSession.mockReturnValue(localSession())
        render(<AuthGate requiredSpaceId="anything-at-all">editor</AuthGate>)

        expect(await screen.findByText('editor')).toBeInTheDocument()
        expect(screen.queryByText(/Access restricted/)).not.toBeInTheDocument()
        expect(screen.queryByText(/We could not find/)).not.toBeInTheDocument()
        expect(screen.queryByText(/Sign in/)).not.toBeInTheDocument()
    })

    it('renders children at once when no space is required', () => {
        mockUseAuthSession.mockReturnValue(localSession())
        render(<AuthGate>editor</AuthGate>)

        expect(screen.getByText('editor')).toBeInTheDocument()
    })

    it('says nothing lives at a mistyped address, with the open space as the door', async () => {
        mockUseAuthSession.mockReturnValue(localSession())
        render(<AuthGate requiredSpaceId="ghost">editor</AuthGate>)

        expect(await screen.findByText(/We could not find/)).toBeInTheDocument()
        expect(screen.queryByText('editor')).not.toBeInTheDocument()
        expect(screen.queryByText(/Access restricted/)).not.toBeInTheDocument()
        // Nothing to sign in to on a local install: no provider buttons, no
        // account chip, no sandbox (the session has none).
        expect(screen.queryByText(/Sign in/)).not.toBeInTheDocument()
        expect(screen.queryByText('account-button')).not.toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Your private sandbox' })).not.toBeInTheDocument()

        fireEvent.click(screen.getByRole('button', { name: 'Open Space' }))
        expect(mockAppNavigate).toHaveBeenCalledWith('/open')
    })

    // Audit F071 (2026-10-28): the card's one button was "Open Space" (the
    // shared space of that name, not the way home), it spoke of "doors", and
    // the di.iiii mark was plain text.
    it('names the address it could not find and gives the three ways out', async () => {
        mockUseAuthSession.mockReturnValue(localSession())
        render(<AuthGate requiredSpaceId="ghost">editor</AuthGate>)

        expect(await screen.findByText(/We could not find “ghost”\. There is no space with that address\. Check the spelling\./)).toBeInTheDocument()
        expect(screen.queryByText(/your own doors/)).not.toBeInTheDocument()
        // getByText + closest, not getByRole: role queries over the MUI card
        // are slow enough in jsdom to time the test out.
        const link = (name) => screen.getByText(name).closest('a')
        expect(screen.getByTestId('not-found-brand')).toHaveAttribute('href', '/')
        expect(link('Go to the front page')).toHaveAttribute('href', '/')
        expect(link('See spaces')).toHaveAttribute('href', '/spaces')
        expect(link('Get help')).toHaveAttribute('href', '/wiki')
        fireEvent.click(link('See spaces'))
        expect(mockAppNavigate).toHaveBeenCalledWith('/spaces')
    })

    // A bare /make or /light no longer reaches this card at all: those words
    // are reserved, no space can be named one, and RootApp answers them with
    // the card that names what the word IS (ReservedAddressCard) instead of
    // blaming the spelling. What remains here is the mistyped id above.

    // The room must not paint for a frame before the lookup answers — that
    // frame is a whole 3D viewer mounting and unmounting.
    it('holds the room back until the lookup has answered', () => {
        mockUseAuthSession.mockReturnValue(localSession())
        render(<AuthGate requiredSpaceId="ghost">editor</AuthGate>)

        expect(screen.queryByText('editor')).not.toBeInTheDocument()
        expect(screen.getByRole('status')).toHaveTextContent(/Finding this space/)
    })
})

const signedOutSession = () => ({
    requireAuth: true,
    authenticated: false,
    loading: false,
    error: null,
    spaces: null,
    login: vi.fn(),
    logout: vi.fn(),
    refresh: vi.fn()
})

// Regression guard: the sign-in card used to lead with the machine-oriented
// access-token field while OAuth (the human path) popped in late below an
// "or" divider (UX audit 2026-07-10).
describe('AuthGate sign-in card priority', () => {
    afterEach(() => {
        providersState.current = { github: false, google: false }
    })

    it('leads with OAuth and keeps the token behind a disclosure', async () => {
        providersState.current = { github: true, google: true }
        mockUseAuthSession.mockReturnValue(signedOutSession())
        render(<AuthGate>editor</AuthGate>)

        expect(await screen.findByRole('button', { name: /Continue with GitHub/ })).toBeInTheDocument()
        expect(screen.getByRole('button', { name: /Continue with Google/ })).toBeInTheDocument()
        expect(screen.queryByPlaceholderText('Access token')).not.toBeInTheDocument()

        fireEvent.click(screen.getByRole('button', { name: 'Use an access token instead' }))
        expect(screen.getByPlaceholderText('Access token')).toBeInTheDocument()
    })

    it('falls back to the token form when no OAuth provider is enabled', async () => {
        mockUseAuthSession.mockReturnValue(signedOutSession())
        render(<AuthGate>editor</AuthGate>)

        expect(await screen.findByPlaceholderText('Access token')).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /Continue with/ })).not.toBeInTheDocument()
    })

    // F9 (a11y audit 2026-10-01): placeholder is not a name.
    it('gives the access-token field an accessible name, not only a placeholder', async () => {
        mockUseAuthSession.mockReturnValue(signedOutSession())
        render(<AuthGate>editor</AuthGate>)
        const field = await screen.findByLabelText('Access token')
        expect(field).toHaveAttribute('type', 'password')
        expect(field).toHaveFocus()
    })

    // Design audit D16: the card drew MUI's 8 px corner, the field and the
    // button its 4 px one. Owner, 2026-10-21: 0 px for every control.
    it('draws the card, the field and the button square', async () => {
        mockUseAuthSession.mockReturnValue(signedOutSession())
        const { container } = render(<AuthGate>editor</AuthGate>)
        await screen.findByLabelText('Access token')
        const round = [...container.querySelectorAll('*')]
            .filter((el) => !['', '0px'].includes(getComputedStyle(el).borderRadius))
            .map((el) => `${el.tagName.toLowerCase()}.${[...el.classList].find((c) => c.startsWith('Mui')) || ''} ${getComputedStyle(el).borderRadius}`)
        expect(round).toEqual([])
        for (const button of screen.getAllByRole('button', { name: 'Sign in' })) {
            expect(getComputedStyle(button).borderRadius).toBe('0px')
        }
    })
})

// F17: the raw error was the message.
describe('AuthGate when the backend is unreachable', () => {
    it('says it in one plain sentence with a next step, keeping the raw error out of the text', () => {
        mockUseAuthSession.mockReturnValue({ ...signedOutSession(), error: 'ECONNREFUSED 127.0.0.1:3001' })
        render(<AuthGate>editor</AuthGate>)
        const alert = screen.getByRole('alert')
        expect(alert).toHaveTextContent(/can.t reach the server.*try again/i)
        expect(alert).not.toHaveTextContent('ECONNREFUSED')
        expect(alert).toHaveAttribute('title', 'ECONNREFUSED 127.0.0.1:3001')
    })
})

// An invite link lands on this card before it can be redeemed. It used to say
// only "Sign in to continue" — the invitee was never told what they were
// accepting, nor that the grant follows whichever account they pick.
describe('AuthGate invite arrival', () => {
    afterEach(() => {
        window.history.replaceState({}, '', '/')
    })

    it('names the space and points at the collaborator guide', async () => {
        window.history.replaceState({}, '', '/?invite=dii_invite_x.y')
        mockUseAuthSession.mockReturnValue(signedOutSession())
        render(<AuthGate requiredSpaceId="secret">editor</AuthGate>)

        expect(await screen.findByText(/You’ve been invited to “secret”/)).toBeInTheDocument()
        expect(screen.getByRole('link', { name: /What a collaborator can do/ }))
            .toHaveAttribute('href', expect.stringContaining('#joining-a-space'))
    })

    it('says nothing extra when there is no invite in the URL', async () => {
        mockUseAuthSession.mockReturnValue(signedOutSession())
        render(<AuthGate requiredSpaceId="secret">editor</AuthGate>)

        expect(await screen.findByText('Sign in to continue.')).toBeInTheDocument()
        expect(screen.queryByRole('link', { name: /What a collaborator can do/ })).not.toBeInTheDocument()
    })
})

// Sign in with Telegram, the client half. Unlike GitHub and Google this is not
// an OAuth hop: the bot mints the single-use link, so the button is a plain
// link to the bot and the server has to name the bot for it to exist at all.
describe('AuthGate Telegram sign-in', () => {
    afterEach(() => {
        providersState.current = { github: false, google: false }
    })

    it('offers Continue with Telegram, pointed at the bot with the login payload', async () => {
        providersState.current = { github: true, google: true, telegram: true, telegramBot: 'diiii111bot' }
        mockUseAuthSession.mockReturnValue(signedOutSession())
        render(<AuthGate>editor</AuthGate>)

        const button = await screen.findByRole('link', { name: /Continue with Telegram/ })
        expect(button).toHaveAttribute('href', 'https://t.me/diiii111bot?start=login')
    })

    it('leaves the button out when the server says telegram is off', async () => {
        providersState.current = { github: true, google: true, telegram: false }
        mockUseAuthSession.mockReturnValue(signedOutSession())
        render(<AuthGate>editor</AuthGate>)

        expect(await screen.findByRole('button', { name: /Continue with GitHub/ })).toBeInTheDocument()
        expect(screen.queryByRole('link', { name: /Continue with Telegram/ })).not.toBeInTheDocument()
    })

    // /api/auth/providers reports telegram without telegramBot when
    // TELEGRAM_BOT_USERNAME is unset. There is no address to send anyone to,
    // so a button here would be a dead end.
    it('leaves the button out when the bot has no username to open', async () => {
        providersState.current = { github: true, google: false, telegram: true }
        mockUseAuthSession.mockReturnValue(signedOutSession())
        render(<AuthGate>editor</AuthGate>)

        expect(await screen.findByRole('button', { name: /Continue with GitHub/ })).toBeInTheDocument()
        expect(screen.queryByRole('link', { name: /Continue with Telegram/ })).not.toBeInTheDocument()
    })
})

// /login — a place, not a mistyped space (see RootApp.jsx's isSignInPath).
// It carried the platform's own tab title until now, same as every other
// route with no title of its own.
describe('/login', () => {
    beforeEach(() => {
        document.title = 'di.iiii — public spaces on the open web'
    })

    it('names itself in the tab', () => {
        mockUseAuthSession.mockReturnValue(signedOutSession())
        render(<SignInSurface />)
        expect(document.title).toBe('Sign in — di.iiii')
    })
})

// A brand-new account is scoped to nothing (spaces: []). The server still lets
// it into two places — the communal open space and its own sandbox, which is
// where its guest work was carried at sign-in — and reports them as
// openSpaceId / sandboxSpaceId. The gate used to read only the list, so the
// owner got "Access restricted" on their own sandbox and "Sign in to open the
// editor" on the Open Space, while the API answered 200 to both.
describe('AuthGate for a brand-new account', () => {
    const freshAccount = (overrides = {}) => ({
        ...scopedElsewhereSession([]),
        type: 'session',
        role: 'editor',
        subject: '22b50e95-3822-40d7-99c2-3535f92123be',
        sandboxSpaceId: 'sandbox-22b50e95382240d7',
        ...overrides
    })

    afterEach(() => {
        mockAppNavigate.mockClear()
        try { window.localStorage.clear() } catch { /* jsdom always has it */ }
        window.history.replaceState(null, '', '/')
    })

    it('opens its own sandbox, where the guest work was carried', () => {
        mockUseAuthSession.mockReturnValue(freshAccount())
        render(<AuthGate requiredSpaceId="sandbox-22b50e95382240d7">editor</AuthGate>)

        expect(screen.getByText('editor')).toBeInTheDocument()
        expect(screen.queryByText(/Nothing is open at/)).not.toBeInTheDocument()
    })

    it('opens the Open Space editor', () => {
        mockUseAuthSession.mockReturnValue(freshAccount())
        render(<AuthGate requiredSpaceId="open" outOfScopeBehavior={OUT_OF_SCOPE_EXPLAIN}>editor</AuthGate>)

        expect(screen.getByText('editor')).toBeInTheDocument()
        expect(screen.queryByText(/Sign in to open the editor/)).not.toBeInTheDocument()
    })

    it('still keeps it out of somebody else\'s sandbox', async () => {
        mockUseAuthSession.mockReturnValue(freshAccount())
        render(<AuthGate requiredSpaceId="sandbox-someoneelse0000">editor</AuthGate>)

        expect(await screen.findByText(/Nothing is open at/)).toBeInTheDocument()
        expect(screen.queryByText('editor')).not.toBeInTheDocument()
    })

    it('follows the carried work from the page it signed in on', async () => {
        window.localStorage.setItem('dii.guestSandboxSpaceId', 'sandbox-guestgone')
        window.history.replaceState(null, '', '/sandbox-guestgone/studio?auth=ok#here')
        mockUseAuthSession.mockReturnValue(freshAccount())
        render(<AuthGate requiredSpaceId="sandbox-guestgone">editor</AuthGate>)

        await waitFor(() => {
            expect(mockAppNavigate).toHaveBeenCalledWith('/sandbox-22b50e95382240d7/studio?auth=ok#here', { replace: true })
        })
        expect(screen.queryByText(/Nothing is open at/)).not.toBeInTheDocument()
    })

    it('says nothing lives at a gone guest sandbox this browser never held', async () => {
        window.history.replaceState(null, '', '/sandbox-guestgone/studio')
        mockUseAuthSession.mockReturnValue(freshAccount())
        render(<AuthGate requiredSpaceId="sandbox-guestgone">editor</AuthGate>)

        expect(await screen.findByText(/Nothing is open at/)).toBeInTheDocument()
        expect(mockAppNavigate).not.toHaveBeenCalled()
    })
})

// Regression guard: every gate card sat in a full-height flex frame centred
// with align-items:center and no overflow, inside a fixed full-viewport
// parent. A card taller than the window (682px access-restricted card at
// 882x611) was clipped equally top and bottom with nothing to scroll — the
// logo and "Continue with Google" were unreachable. The frame must scroll and
// the card must centre with margin:auto (safe centring), on every card.
describe('gate cards stay reachable in a short window', () => {
    afterEach(() => {
        mockAppNavigate.mockClear()
    })

    const expectScrollableFrame = () => {
        // The mark is an H6 on the sign-in card and a link to the front page on
        // the not-found cards (audit F071); either way its parent is the card.
        const logo = screen.getAllByText((_, el) => (el?.tagName === 'H6' || el?.dataset?.testid === 'not-found-brand') && el.textContent.trim() === 'di.iiii')[0]
        const card = logo.parentElement
        const frame = card.parentElement
        const frameStyle = window.getComputedStyle(frame)
        const cardStyle = window.getComputedStyle(card)
        expect(frameStyle.overflowY).toBe('auto')
        expect(frameStyle.display).toBe('flex')
        // align-items:center is what clipped the card; it must not come back.
        expect(frameStyle.alignItems).not.toBe('center')
        expect(cardStyle.marginTop).toBe('auto')
        expect(cardStyle.marginBottom).toBe('auto')
    }

    it('the access-restricted card', async () => {
        mockUseAuthSession.mockReturnValue(scopedElsewhereSession(['main']))
        render(<AuthGate requiredSpaceId="secret">editor</AuthGate>)
        await screen.findByText(/Nothing is open at/)
        expectScrollableFrame()
    })

    it('the sign-in-to-edit card', async () => {
        mockUseAuthSession.mockReturnValue(scopedElsewhereSession(['main']))
        render(<AuthGate requiredSpaceId="pub" outOfScopeBehavior={OUT_OF_SCOPE_EXPLAIN}>editor</AuthGate>)
        await screen.findByText(/Sign in to open the editor/)
        expectScrollableFrame()
    })

    it('the signed-out sign-in card', async () => {
        mockUseAuthSession.mockReturnValue(signedOutSession())
        render(<AuthGate requiredSpaceId="secret">editor</AuthGate>)
        await waitFor(() => expect(screen.queryByText('editor')).not.toBeInTheDocument())
        expectScrollableFrame()
    })

    it('the /login surface', () => {
        mockUseAuthSession.mockReturnValue(signedOutSession())
        render(<SignInSurface />)
        expectScrollableFrame()
    })
})

describe('AuthGate new look', () => {
    beforeEach(() => { window.localStorage.removeItem('di.look'); resetLookMemory() })
    afterEach(() => { mockUseAuthSession.mockReset(); mockAppNavigate.mockReset() })

    it('a mistyped address is one sentence, one door to the front page, and quiet links', async () => {
        mockUseAuthSession.mockReturnValue(localSession())
        render(<AuthGate requiredSpaceId="ghost">editor</AuthGate>)
        const line = await screen.findByTestId('closed-door-uniform')
        expect(line.textContent).toMatch(/Nothing is open at “ghost”\. There is no space with that address\./)
        expect(screen.getByTestId('not-found-simple')).toBeInTheDocument()
        const link = (name) => screen.getByText(name).closest('a')
        expect(link('Go to the front page')).toHaveAttribute('href', '/')
        expect(link('spaces')).toHaveAttribute('href', '/spaces')
        expect(link('help')).toHaveAttribute('href', '/wiki')
        expect(screen.queryByText('See spaces')).not.toBeInTheDocument()
        fireEvent.click(link('spaces'))
        expect(mockAppNavigate).toHaveBeenCalledWith('/spaces')
    })
})

// Review-2 M3: the new look's plain not-found page is only for the TRUE not-found
// case (a local install). Hosted, a private space that exists — and, by P13, a
// missing one, which must look the same to a stranger — keeps every door.
describe('AuthGate new look: a private space keeps its door', () => {
    beforeEach(() => { window.localStorage.removeItem('di.look'); resetLookMemory() })
    afterEach(() => {
        mockUseAuthSession.mockReset(); mockAppNavigate.mockReset(); mockLogout.mockClear()
        providersState.current = { github: false, google: false }
        framedState.current = false
    })

    const wrongAccount = () => ({ ...scopedElsewhereSession(['open', 'sandbox-guestfa58']), type: 'user', label: 'dob' })

    it('signed in on the wrong account: the sentence, Sign out, the inline sign-in, Open Space and the sandbox', async () => {
        providersState.current = { github: true, google: true }
        const session = wrongAccount()
        mockUseAuthSession.mockReturnValue(session)
        render(<AuthGate requiredSpaceId="secret">editor</AuthGate>)
        const line = await screen.findByTestId('closed-door-uniform')
        expect(line.textContent).toMatch(/Nothing is open at “secret”\. It may not exist, or it may be private\./)
        expect(screen.getByTestId('closed-door-account').textContent).toMatch(/Signed in as dob\./)
        expect(await screen.findByRole('button', { name: /Continue with GitHub/ })).toBeInTheDocument()
        expect(screen.getByRole('button', { name: /Continue with Google/ })).toBeInTheDocument()
        fireEvent.click(screen.getByText('Open Space'))
        expect(mockAppNavigate).toHaveBeenCalledWith('/open')
        fireEvent.click(screen.getByText('Your private sandbox'))
        expect(mockAppNavigate).toHaveBeenCalledWith('/sandbox-guestfa58')
        // Sign out, in the column and in the shared bar.
        const signOuts = screen.getAllByRole('button', { name: 'Sign out' })
        expect(signOuts.length).toBe(2)
        fireEvent.click(signOuts[0])
        await waitFor(() => expect(mockLogout).toHaveBeenCalledTimes(1))
        await waitFor(() => expect(session.refresh).toHaveBeenCalled())
    })

    it('a missing space shows the same doors as a private one (P13: no tell for a stranger)', async () => {
        providersState.current = { github: true, google: false }
        mockUseAuthSession.mockReturnValue(wrongAccount())
        const a = render(<AuthGate requiredSpaceId="secret">editor</AuthGate>)
        await screen.findByRole('button', { name: /Continue with GitHub/ })
        const doorsOf = () => [...document.querySelectorAll('.di-door-column a, .di-door-column button')].map((n) => n.textContent)
        const privateDoors = doorsOf()
        a.unmount()
        render(<AuthGate requiredSpaceId="ghost">editor</AuthGate>)
        await screen.findByRole('button', { name: /Continue with GitHub/ })
        expect(doorsOf()).toEqual(privateDoors)
    })

    it('inside a frame, the provider opens in a tab and the door waits for the session, as before', async () => {
        framedState.current = true
        providersState.current = { github: true, google: false }
        const open = vi.spyOn(window, 'open').mockReturnValue({})
        try {
            mockUseAuthSession.mockReturnValue(wrongAccount())
            render(<AuthGate requiredSpaceId="secret">editor</AuthGate>)
            fireEvent.click(await screen.findByRole('button', { name: /Continue with GitHub/ }))
            expect(open).toHaveBeenCalledTimes(1)
            expect(open.mock.calls[0][1]).toBe('_blank')
            expect(await screen.findByText(/Signing in continues in the new tab/)).toBeInTheDocument()
        } finally {
            open.mockRestore()
        }
    })

    it('the bar\'s "Sign in" carries the space asked for, and opens a tab when framed', async () => {
        framedState.current = true
        window.history.replaceState(null, '', '/secret')
        try {
            mockUseAuthSession.mockReturnValue({ ...scopedElsewhereSession(['open']), type: 'guest' })
            render(<AuthGate requiredSpaceId="secret">editor</AuthGate>)
            await screen.findByTestId('closed-door-uniform')
            const signIn = screen.getByText('Sign in', { selector: 'nav.di-site-bar a' })
            expect(signIn).toHaveAttribute('href', '/login?next=%2Fsecret')
            expect(signIn).toHaveAttribute('target', '_blank')
        } finally {
            window.history.replaceState(null, '', '/')
        }
    })

    it('a local install keeps the plain not-found page: one door to the front page, no sign-in', async () => {
        mockUseAuthSession.mockReturnValue(localSession())
        render(<AuthGate requiredSpaceId="ghost">editor</AuthGate>)
        await screen.findByTestId('closed-door-uniform')
        expect(screen.getByText('Go to the front page').closest('a')).toHaveAttribute('href', '/')
        expect(screen.queryByTestId('closed-door-signin')).not.toBeInTheDocument()
    })
})

describe('/login return path (review-2 M3)', () => {
    afterEach(() => { mockUseAuthSession.mockReset(); mockAppNavigate.mockReset() })

    it('signed in with nowhere to return: "Go in" goes to the front page, as before', async () => {
        mockUseAuthSession.mockReturnValue({ ...signedOutSession(), authenticated: true, type: 'user', label: 'dob' })
        render(<SignInSurface />)
        fireEvent.click(await screen.findByRole('button', { name: 'Go in' }))
        expect(mockAppNavigate).toHaveBeenCalledWith('/')
    })

    it('new look, signed in: the bar carries Sign out and "Go in" is the 44px door (12-01 picture walk)', async () => {
        window.localStorage.removeItem('di.look'); resetLookMemory()
        mockUseAuthSession.mockReturnValue({ ...signedOutSession(), authenticated: true, type: 'user', label: 'dob' })
        render(<SignInSurface />)
        expect(await screen.findByRole('button', { name: 'Go in' })).toHaveClass('di-signin-submit')
        expect(screen.getByText('Sign out', { selector: 'nav.di-site-bar button' })).toBeInTheDocument()
    })

    it('new look, a guest: no "Sign in" word in the bar of the sign-in page itself', async () => {
        window.localStorage.removeItem('di.look'); resetLookMemory()
        mockUseAuthSession.mockReturnValue(signedOutSession())
        const { container } = render(<SignInSurface />)
        await waitFor(() => expect(container.querySelector('nav.di-site-bar')).not.toBeNull())
        expect(screen.queryByText('Sign in', { selector: 'nav.di-site-bar a' })).not.toBeInTheDocument()
    })
})
