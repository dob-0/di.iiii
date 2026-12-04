import { render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import RootApp from './RootApp.jsx'
import { setHostSpace } from './utils/hostSpace.js'

const mockUseAuthSession = vi.fn(() => ({
    requireAuth: false,
    authenticated: true,
    loading: false,
    login: vi.fn(),
    logout: vi.fn(),
    refresh: vi.fn()
}))

vi.mock('./hooks/useAuthSession.js', () => ({
    default: () => mockUseAuthSession()
}))

const mockSpacePublicOverrides = {}
const mockVanityResolutions = {}
// What GET /api/resolve/:space answers for a bare space address, by space.
const mockSpaceRootResolutions = {}
// Every id the app asked the server about. A reserved word can never BE a
// space, so asking is itself the defect — the answer is 404 by construction.
const mockSpaceLookups = vi.hoisted(() => [])

// What the server says about itself. ModeMark asks on every surface, and it
// decides what "/" renders, so tests set it per case.
const mockServerConfig = vi.hoisted(() => ({ value: { local: true } }))

vi.mock('./services/serverSpaces.js', () => ({
    supportsServerSpaces: true,
    getServerConfig: () => Promise.resolve(mockServerConfig.value),
    listServerSpaces: () => Promise.resolve([]),
    getServerSpace: (spaceId) => {
        mockSpaceLookups.push(spaceId)
        return Promise.resolve({
            id: spaceId,
            isPublic: spaceId === 'pub' || Boolean(mockSpacePublicOverrides[spaceId])
        })
    },
    resolveVanityProjectLink: (spaceSegment, projectSegment) => {
        // An Error entry stands for a failed question (a 401, the network);
        // no entry is the server's 404, which the real service turns into null.
        const answer = mockVanityResolutions[`${spaceSegment}/${projectSegment}`]
        return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer || null)
    },
    resolveSpaceRoot: (spaceSegment) => Promise.resolve(mockSpaceRootResolutions[spaceSegment] || null)
}))

vi.mock('./components/AuthGate.jsx', () => ({
    default: function MockAuthGate({ children, requiredSpaceId = null, showAccountButton = true }) {
        const { requireAuth, authenticated, spaces } = mockUseAuthSession()
        const chip = showAccountButton ? <div>mock-account-chip</div> : null
        if (!requireAuth) return <>{chip}{children}</>
        if (!authenticated) {
            return <div>Enter your access token to continue.</div>
        }
        if (requiredSpaceId && Array.isArray(spaces) && !spaces.includes(requiredSpaceId)) {
            return <div>Access restricted — your session isn&apos;t scoped to &ldquo;{requiredSpaceId}&rdquo;.</div>
        }
        return children
    }
}))

vi.mock('./SpaceSurfaceApp.jsx', () => ({
    default: function MockSpaceSurfaceApp({ routeState }) {
        return (
            <div>
                space-surface-app:{routeState?.page}:{routeState?.spaceId || 'main'}
            </div>
        )
    }
}))

vi.mock('./raw/RawApp.jsx', () => ({
    default: function MockRawApp({ initialRoute }) {
        return <div>raw-app:{initialRoute.page}</div>
    }
}))

vi.mock('./studio/StudioApp.jsx', () => ({
    default: function MockStudioApp({ initialRoute }) {
        return (
            <div>
                studio-app:{initialRoute?.page}:{initialRoute?.spaceId}
            </div>
        )
    }
}))

vi.mock('./wccSite/WccExperience.jsx', () => ({
    default: function MockWccExperience({ initialMode }) {
        return <div>wcc-experience:{initialMode}</div>
    }
}))

vi.mock('./algoVrithm/AlgoVrithmExperience.jsx', () => ({
    default: function MockAlgoVrithmExperience() {
        return <div>algovrithm-experience</div>
    }
}))

vi.mock('./algoVrithm/landing/AlgoVrithmLanding.jsx', () => ({
    default: function MockAlgoVrithmLanding() {
        return <div>algovrithm-landing</div>
    }
}))

vi.mock('./landing/LandingPage.jsx', () => ({
    default: function MockLandingPage() {
        return <div>landing-page</div>
    }
}))

vi.mock('./world/SpacesWorld.jsx', () => ({
    default: function MockSpacesWorld() {
        return <div>spaces-world</div>
    }
}))

vi.mock('./landing/LocalHome.jsx', () => ({
    default: function MockLocalHome() {
        return <div>local-home</div>
    }
}))

// `di up` used to open a tour of a hosted product, to somebody who had just
// finished installing it, with their own spaces two clicks away.
describe('what "/" opens', () => {
    afterEach(() => {
        window.history.pushState({}, '', '/')
        mockServerConfig.value = { local: true }
    })

    it('opens your spaces on a local install, not the landing page', async () => {
        window.history.pushState({}, '', '/')
        render(<RootApp />)
        expect(await screen.findByText('local-home')).toBeInTheDocument()
        expect(screen.queryByText('landing-page')).toBeNull()
    })

    // Moved, not deleted.
    it('still shows the front door at /?tour=1: the spaces world', async () => {
        window.history.pushState({}, '', '/?tour=1')
        render(<RootApp />)
        expect(await screen.findByText('spaces-world')).toBeInTheDocument()
    })

    // The page before the world: kept, one switch away (owner rule: a build adds; what it replaces survives).
    it('keeps the landing page at ?world=classic, and the two earlier worlds', async () => {
        mockServerConfig.value = { local: false }
        for (const world of ['classic', 'new', 'start']) {
            window.history.pushState({}, '', `/?world=${world}`)
            const { unmount } = render(<RootApp />)
            expect(await screen.findByText('landing-page')).toBeInTheDocument()
            expect(screen.queryByText('spaces-world')).toBeNull()
            unmount()
        }
    })

    // The front door is the room — and the landing IS the front door. It was
    // briefly the other way round (#283): `/` opened `main` directly, because
    // the landing was only a picture of the room. It is not a picture of it
    // any more. Every element on that page now stands in that room at its own
    // depth, and the door flies the camera off the flat view rather than
    // navigating, so `/` is the landing and the room is one gesture inside it.
    it('opens the front door on a hosted server, not the bare room', async () => {
        mockServerConfig.value = { local: false }
        window.history.pushState({}, '', '/')
        render(<RootApp />)
        expect(await screen.findByText('spaces-world')).toBeInTheDocument()
        expect(screen.queryByText('local-home')).toBeNull()
    })

    // For anyone who wants the space itself and not the door.
    it('opens the room bare at /?room=1', async () => {
        mockServerConfig.value = { local: false }
        window.history.pushState({}, '', '/?room=1')
        render(<RootApp />)
        expect(await screen.findByText(/space-surface-app:.*:main/)).toBeInTheDocument()
        expect(screen.queryByText('landing-page')).toBeNull()
    })

    // Two promises at once. The name never appears in the bar ("i don't want
    // have main"), AND a link already handed out keeps showing what it showed.
    // `/main` opened the room for months; healing it to the bare `/` kept the
    // first promise and broke the second, because `/` is the landing now.
    it('heals /main to the room, without the name reaching the bar', async () => {
        mockServerConfig.value = { local: false }
        window.history.pushState({}, '', '/main')
        render(<RootApp />)
        expect(await screen.findByText(/space-surface-app:.*:main/)).toBeInTheDocument()
        expect(window.location.pathname).toBe('/')
        expect(new URLSearchParams(window.location.search).get('room')).toBe('1')
    })

    it('leaves the editor and project addresses inside that space alone', async () => {
        mockServerConfig.value = { local: false }
        window.history.pushState({}, '', '/main/studio')
        render(<RootApp />)
        expect(await screen.findByText(/studio-app/)).toBeInTheDocument()
        expect(window.location.pathname).toBe('/main/studio')
    })

    // Someone serving other people from their own machine has turned auth ON.
    // They get the ordinary front door, because their visitors are not them.
    it('opens the front door on a local install that requires auth', async () => {
        mockServerConfig.value = { local: true, requireAuth: true }
        window.history.pushState({}, '', '/')
        render(<RootApp />)
        expect(await screen.findByText('spaces-world')).toBeInTheDocument()
    })
})

describe('RootApp', () => {
    afterEach(() => {
        window.history.pushState({}, '', '/')
    })

    it('renders the spaces index on /studio', async () => {
        window.history.pushState({}, '', '/studio')
        render(<RootApp />)

        expect(await screen.findByText('studio-app:spaces:')).toBeInTheDocument()
    })

    it('renders the space-scoped studio editor route on /gallery/studio/projects/:id', async () => {
        window.history.pushState({}, '', '/gallery/studio/projects/test-project')
        render(<RootApp />)

        expect(await screen.findByText('studio-app:project:gallery')).toBeInTheDocument()
    })

    it('routes /wcc and /wcc/scene to the WCC experience, named in the tab', async () => {
        window.history.pushState({}, '', '/wcc')
        const { unmount } = render(<RootApp />)
        expect(await screen.findByText('wcc-experience:landing')).toBeInTheDocument()
        // A work is a real space (works.js) and names itself the same way one
        // does — the naming rule in docs/ai/vocabulary.md.
        expect(document.title).toBe('WCC Exhibition — di.iiii')
        unmount()

        window.history.pushState({}, '', '/wcc/scene')
        render(<RootApp />)
        expect(await screen.findByText('wcc-experience:scene')).toBeInTheDocument()
        expect(document.title).toBe('WCC Exhibition — di.iiii')
    })

    it('routes /algovrithm to the landing page and /algovrithm/scene to the piece, named in the tab', async () => {
        // The split is load-bearing: entering costs three.js and a strobing
        // piece, so the bare URL must never mount the experience.
        window.history.pushState({}, '', '/algovrithm')
        const { unmount } = render(<RootApp />)
        expect(await screen.findByText('algovrithm-landing')).toBeInTheDocument()
        expect(screen.queryByText('algovrithm-experience')).not.toBeInTheDocument()
        expect(document.title).toBe('algovrithm — di.iiii')
        unmount()

        window.history.pushState({}, '', '/algovrithm/scene')
        render(<RootApp />)
        expect(await screen.findByText('algovrithm-experience')).toBeInTheDocument()
        expect(document.title).toBe('algovrithm — di.iiii')
    })

    it('keeps legacy routes intact, and retired Beta URLs fall through like any unclaimed space', async () => {
        // Beta was retired 2026-08-06 (absorbed into Raw) — 'beta' stays a
        // reserved segment (see RESERVED_APP_SEGMENTS) so it can never collide
        // with a real space slug, but no lane claims it anymore. A visitor on
        // an old /beta link lands on the same unclaimed-space path as any
        // other nonexistent space id, not a broken/blank screen.
        window.history.pushState({}, '', '/beta')
        const { unmount } = render(<RootApp />)
        expect(await screen.findByText('space-surface-app:editor:beta')).toBeInTheDocument()
        unmount()

        // A local install keeps `/main` as a plain space address: there `/` is
        // the owner's own home, so the heal deliberately does not apply.
        window.history.pushState({}, '', '/main')
        render(<RootApp />)
        expect(await screen.findByText('space-surface-app:editor:main')).toBeInTheDocument()
    })
})

// A bare reserved word is not a space id. `make` and `light` are in
// RESERVED_APP_SEGMENTS so that no space can ever be named one — which made
// `GET /api/spaces/make` a question with only one possible answer, and made
// its answer ("Nothing lives at “make” — check the spelling") wrong twice:
// the spelling was right, and the toybox exists at a longer address. On a
// hosted tier the same card was the whole of what a visitor asking for the
// lighting desk ever saw, with nginx's SPA catch-all serving index.html and
// serverXR's local-runtime 404 never reaching the browser at all.
describe('RootApp bare reserved addresses', () => {
    afterEach(() => {
        window.history.pushState({}, '', '/')
        mockServerConfig.value = { local: true }
        mockSpaceLookups.length = 0
        // The /spaces/nope case below overrides the session mock to get an
        // authenticated, scoped-elsewhere session — restore the module's
        // own default so it does not leak into every test after it.
        mockUseAuthSession.mockReturnValue({
            requireAuth: false,
            authenticated: true,
            loading: false,
            login: vi.fn(),
            logout: vi.fn(),
            refresh: vi.fn()
        })
    })

    it('explains the toybox at /make instead of hunting for a space called make', async () => {
        window.history.pushState({}, '', '/make')
        render(<RootApp />)

        expect(await screen.findByText(/The toybox opens one project/)).toBeInTheDocument()
        expect(screen.queryByText(/space-surface-app/)).toBeNull()
        expect(mockSpaceLookups).not.toContain('make')
    })

    // Audit F154 (2026-10-28): bare /scan answered "Not found" — a routed
    // address that only said it was missing. It now says where scanning lives.
    it('says where scanning lives at /scan instead of hunting for a space called scan', async () => {
        window.history.pushState({}, '', '/scan')
        render(<RootApp />)

        expect(await screen.findByText(/Scanning happens inside a space\. Open the space first/)).toBeInTheDocument()
        expect(screen.queryByText(/space-surface-app/)).toBeNull()
        expect(mockSpaceLookups).not.toContain('scan')
    })

    it('says where the lighting desk lives when /light is asked of a hosted tier', async () => {
        mockServerConfig.value = { local: false }
        window.history.pushState({}, '', '/light')
        render(<RootApp />)

        expect(await screen.findByText(/runs on a di\.iiii that is on your own machine/)).toBeInTheDocument()
        expect(screen.queryByText(/space-surface-app/)).toBeNull()
        expect(mockSpaceLookups).not.toContain('light')
    })

    // The lane words are bare reserved segments too, and they answer for
    // themselves further up the dispatch. This card must never shadow them.
    it('leaves the lanes that claim their own bare word alone', async () => {
        window.history.pushState({}, '', '/spaces')
        const { unmount } = render(<RootApp />)
        expect(await screen.findByText('studio-app:spaces:')).toBeInTheDocument()
        unmount()

        window.history.pushState({}, '', '/raw')
        render(<RootApp />)
        expect(await screen.findByText(/raw-app:/)).toBeInTheDocument()
    })

    // 'spaces' only claims the BARE address above — a tail after it (a
    // mistyped one, most commonly) names no page of Studio's spaces hub, so
    // routing falls through to the generic space gate with 'spaces' itself
    // read as the required id. This is the third time that fallthrough has
    // handed a reserved word to the gate as if it were a real space (see
    // /login and /make in the comment above); this time it is AuthGate.jsx
    // that turns it back into the honest missing name using the real
    // address bar, since a reserved word can never itself be one (see
    // AuthGate.test.jsx's 'AuthGate not-found card' — the 404 and the
    // "nope" in /spaces/nope are pinned there, not here).
    it('hands /spaces/nope to the generic space gate rather than the spaces hub', async () => {
        mockUseAuthSession.mockReturnValue({
            requireAuth: true,
            authenticated: true,
            loading: false,
            spaces: ['open'],
            login: vi.fn(),
            logout: vi.fn(),
            refresh: vi.fn()
        })
        window.history.pushState({}, '', '/spaces/nope')
        render(<RootApp />)

        const restricted = await screen.findByText(/Access restricted/)
        expect(restricted).toHaveTextContent('spaces')
        expect(screen.queryByText('studio-app:spaces:')).toBeNull()
    })
})

// docs/architecture/SPEC_space_urls_and_portability.md — the bare
// /{space}/{project} public link shape.
describe('RootApp /out chrome', () => {
    afterEach(() => {
        window.history.pushState({}, '', '/')
    })

    // The projector image: the gate stays, the floating account chip must not
    // hang over the show (plan PR 1.2).
    it('renders no account chip over the /out route', async () => {
        window.history.pushState({}, '', '/gallery/raw/out')
        render(<RootApp />)
        expect(await screen.findByText('raw-app:out')).toBeInTheDocument()
        expect(screen.queryByText('mock-account-chip')).toBeNull()
    })

    it('keeps the account chip on the ordinary editor route', async () => {
        window.history.pushState({}, '', '/gallery/raw')
        render(<RootApp />)
        expect(await screen.findByText('raw-app:canvas')).toBeInTheDocument()
        expect(screen.getByText('mock-account-chip')).toBeInTheDocument()
    })

    // A projector link that signs its audience out is not a projector link.
    // /out is the only Raw address meant for people who are not authoring, and
    // it was gated like the editor — so "Copy projector link" handed a show
    // machine a sign-in card. The space viewer next door has had this bypass
    // all along.
    describe('the projector image of a public space', () => {
        // These tests need a session scoped to nothing, and the auth mock is
        // shared file-wide — restore it or every later test inherits it.
        afterEach(() => {
            mockUseAuthSession.mockReturnValue({
                requireAuth: false,
                authenticated: true,
                loading: false,
                login: vi.fn(),
                logout: vi.fn(),
                refresh: vi.fn()
            })
        })

        const scopedOut = () => {
            mockUseAuthSession.mockReturnValue({
                requireAuth: true,
                authenticated: true,
                loading: false,
                spaces: [],
                login: vi.fn(),
                logout: vi.fn(),
                refresh: vi.fn()
            })
        }

        it('opens a public space\'s /out to a session scoped to nothing', async () => {
            scopedOut()
            window.history.pushState({}, '', '/pub/raw/projects/team-1/out')
            render(<RootApp />)
            expect(await screen.findByText('raw-app:out')).toBeInTheDocument()
        })

        it('still gates the EDITOR of that same public space', async () => {
            scopedOut()
            window.history.pushState({}, '', '/pub/raw/projects/team-1')
            render(<RootApp />)
            expect(await screen.findByText(/Access restricted/)).toBeInTheDocument()
        })

        it('still gates /out of a PRIVATE space', async () => {
            scopedOut()
            window.history.pushState({}, '', '/secret/raw/projects/team-1/out')
            render(<RootApp />)
            expect(await screen.findByText(/Access restricted/)).toBeInTheDocument()
        })

        it('still gates a space CANVAS /out, which has no project', async () => {
            // It renders the viewer's own localStorage, so opening it to a
            // stranger would show them their own empty canvas — nothing is
            // gained, and the surface stays an authoring one.
            scopedOut()
            window.history.pushState({}, '', '/pub/raw/out')
            render(<RootApp />)
            expect(await screen.findByText(/Access restricted/)).toBeInTheDocument()
        })
    })
})

describe('RootApp vanity project links', () => {
    afterEach(() => {
        window.history.pushState({}, '', '/')
        for (const key of Object.keys(mockVanityResolutions)) delete mockVanityResolutions[key]
    })

    it('resolves a real slug pair to the REAL ids, not the raw URL segments', async () => {
        mockVanityResolutions['wcc/artistplace'] = {
            space: { id: 'wcc-space-real-id', isPublic: true },
            project: { id: 'artistplace-project-real-id' }
        }
        window.history.pushState({}, '', '/wcc/artistplace')
        render(<RootApp />)

        expect(await screen.findByText('space-surface-app:editor:wcc-space-real-id')).toBeInTheDocument()
    })

    // Audit F010 (2026-10-28): a mistyped project address used to open the
    // space's own front page under the wrong address, so a visitor could not
    // tell the project was missing. The server's 404 now gets its own card.
    it('says there is no such project when the server answers 404, instead of opening the space', async () => {
        // No entry in mockVanityResolutions for 'somespace/randomtext' — the
        // hook resolves to null (mocked 404), same as production.
        window.history.pushState({}, '', '/somespace/randomtext')
        render(<RootApp />)

        expect(await screen.findByTestId('missing-project-card')).toHaveTextContent(
            'There is no project called “randomtext” in the space “somespace”.'
        )
        expect(screen.queryByText(/space-surface-app/)).toBeNull()
        expect(screen.getByRole('link', { name: 'See what is in this space' })).toHaveAttribute('href', '/somespace/projects')
        expect(screen.getByRole('link', { name: 'Go to the front page' })).toHaveAttribute('href', '/')
        expect(window.location.pathname).toBe('/somespace/randomtext')
    })

    it('still opens the space when the question failed rather than answered 404', async () => {
        mockVanityResolutions['somespace/randomtext'] = Object.assign(new Error('Unauthorized'), { status: 401 })
        window.history.pushState({}, '', '/somespace/randomtext')
        render(<RootApp />)

        expect(await screen.findByText('space-surface-app:editor:somespace')).toBeInTheDocument()
        expect(screen.queryByTestId('missing-project-card')).toBeNull()
    })

    it('a moved project still forwards, and the bare space still opens', async () => {
        mockVanityResolutions['oldspace/moved'] = { space: null, project: null, movedTo: { spaceId: 'newspace', projectId: 'p-1' } }
        window.history.pushState({}, '', '/oldspace/moved')
        const { unmount } = render(<RootApp />)
        await waitFor(() => expect(window.location.pathname).toBe('/newspace/p/p-1'))
        expect(screen.queryByTestId('missing-project-card')).toBeNull()
        unmount()

        window.history.pushState({}, '', '/somespace')
        render(<RootApp />)
        expect(await screen.findByText('space-surface-app:editor:somespace')).toBeInTheDocument()
    })
})

// The old space's bare address after its front door moved to another space:
// the server's { movedTo } is followed with the same replace() an old project
// link gets (SlugProjectRoute). No answer: the space opens as before.
describe('RootApp space root forward', () => {
    afterEach(() => {
        window.history.pushState({}, '', '/')
        for (const key of Object.keys(mockSpaceRootResolutions)) delete mockSpaceRootResolutions[key]
    })

    it('sends /old-space on to its front door\'s new address, query and hash kept', async () => {
        mockSpaceRootResolutions['old-space'] = { movedTo: { spaceId: 'new-space', projectId: 'old-door' } }
        window.history.pushState({}, '', '/old-space?embed=1#top')
        render(<RootApp />)

        expect(await screen.findByText('space-surface-app:editor:new-space')).toBeInTheDocument()
        expect(window.location.pathname).toBe('/new-space/p/old-door')
        expect(window.location.search).toBe('?embed=1')
        expect(window.location.hash).toBe('#top')
    })

    it('opens a space with nothing to forward exactly as before', async () => {
        window.history.pushState({}, '', '/quiet-space')
        render(<RootApp />)

        expect(await screen.findByText('space-surface-app:editor:quiet-space')).toBeInTheDocument()
        expect(window.location.pathname).toBe('/quiet-space')
    })

    it('asks only for the bare address: a project link inside the old space stays put', async () => {
        mockSpaceRootResolutions['old-space'] = { movedTo: { spaceId: 'new-space', projectId: 'old-door' } }
        window.history.pushState({}, '', '/old-space/p/kept')
        render(<RootApp />)

        expect(await screen.findByText('space-surface-app:editor:old-space')).toBeInTheDocument()
        expect(window.location.pathname).toBe('/old-space/p/kept')
    })

    it('on the space\'s own domain the space opens as before: another space has no address there', async () => {
        // `/` on the domain IS the space. /new-space/p/old-door stays domain-relative
        // and reads back as a project slug of the host space (spaceRouting withHostSpace).
        mockSpaceRootResolutions['old-space'] = { movedTo: { spaceId: 'new-space', projectId: 'old-door' } }
        setHostSpace({ id: 'old-space', slug: 'old-space', platformOrigin: 'https://diiii.xyz' })
        try {
            window.history.pushState({}, '', '/')
            render(<RootApp />)

            expect(await screen.findByText('space-surface-app:editor:old-space')).toBeInTheDocument()
            expect(window.location.pathname).toBe('/')
        } finally {
            setHostSpace(null)
        }
    })
})

describe('RootApp public space gating', () => {
    afterEach(() => {
        window.history.pushState({}, '', '/')
        mockUseAuthSession.mockReturnValue({
            requireAuth: false,
            authenticated: true,
            loading: false,
            login: vi.fn(),
            logout: vi.fn(),
            refresh: vi.fn()
        })
        delete mockSpacePublicOverrides.wcc
    })

    it('gates /wcc behind login when the wcc space is not marked public, like any other space', async () => {
        mockUseAuthSession.mockReturnValue({
            requireAuth: true,
            authenticated: false,
            loading: false,
            login: vi.fn(),
            logout: vi.fn(),
            refresh: vi.fn()
        })
        window.history.pushState({}, '', '/wcc')
        render(<RootApp />)

        expect(await screen.findByText('Enter your access token to continue.')).toBeInTheDocument()
        expect(screen.queryByText('wcc-experience:landing')).not.toBeInTheDocument()
    })

    it('lets an unauthenticated visitor into /wcc once the space is marked public', async () => {
        mockSpacePublicOverrides.wcc = true
        mockUseAuthSession.mockReturnValue({
            requireAuth: true,
            authenticated: false,
            loading: false,
            login: vi.fn(),
            logout: vi.fn(),
            refresh: vi.fn()
        })
        window.history.pushState({}, '', '/wcc')
        render(<RootApp />)

        expect(await screen.findByText('wcc-experience:landing')).toBeInTheDocument()
        expect(screen.queryByText('Enter your access token to continue.')).not.toBeInTheDocument()
    })

    it('bypasses the login gate for a space marked isPublic', async () => {
        mockUseAuthSession.mockReturnValue({
            requireAuth: true,
            authenticated: false,
            loading: false,
            login: vi.fn(),
            logout: vi.fn(),
            refresh: vi.fn()
        })
        window.history.pushState({}, '', '/pub')
        render(<RootApp />)

        expect(await screen.findByText('space-surface-app:editor:pub')).toBeInTheDocument()
        expect(screen.queryByText('Enter your access token to continue.')).not.toBeInTheDocument()
    })

    it('still shows the login gate for a non-public space', async () => {
        mockUseAuthSession.mockReturnValue({
            requireAuth: true,
            authenticated: false,
            loading: false,
            login: vi.fn(),
            logout: vi.fn(),
            refresh: vi.fn()
        })
        window.history.pushState({}, '', '/main')
        render(<RootApp />)

        expect(await screen.findByText('Enter your access token to continue.')).toBeInTheDocument()
        expect(screen.queryByText('space-surface-app:editor:main')).not.toBeInTheDocument()
    })

    it('shows an access-restricted message for an authenticated but out-of-scope session', async () => {
        mockUseAuthSession.mockReturnValue({
            requireAuth: true,
            authenticated: true,
            spaces: ['main'],
            loading: false,
            login: vi.fn(),
            logout: vi.fn(),
            refresh: vi.fn()
        })
        window.history.pushState({}, '', '/gallery')
        render(<RootApp />)

        expect(await screen.findByText(/Access restricted/)).toBeInTheDocument()
        expect(screen.queryByText('space-surface-app:editor:gallery')).not.toBeInTheDocument()
    })
})
