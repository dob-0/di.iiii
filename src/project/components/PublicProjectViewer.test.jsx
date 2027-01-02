import { useEffect } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LOW_QUERY, PHONE_QUERY } from '../../hooks/usePhone.js'
import PublicProjectViewer from './PublicProjectViewer.jsx'
import { PREVIEW_ENTER_EXHIBITION_KIND, PREVIEW_HOST_MESSAGE_TYPE, PREVIEW_PAINT_CONFIRMED_KIND } from '../../utils/presentationPreviewDocument.js'
import { getSpeedPreference, getTurnPreference, resetNavigationPreferenceMemory } from '../../studio/navigation/preference.js'

// One wait here may take 5 s (setupTests.js), as long as vitest gives the whole test. On a busy CI
// runner the first test to load the 3D surface was stopped before its wait ended (known-fixes, SpaceHub).
vi.setConfig({ testTimeout: 20000 })

const {
    syncState,
    getProjectDocumentMock,
    listProjectOpsMock,
    buildProjectEventsUrlMock
} = vi.hoisted(() => ({
    syncState: {
        connectArgs: null,
        disconnect: vi.fn()
    },
    getProjectDocumentMock: vi.fn(),
    listProjectOpsMock: vi.fn(),
    buildProjectEventsUrlMock: vi.fn((projectId) => `/api/projects/${projectId}/events`)
}))

vi.mock('../services/projectSyncService.js', () => ({
    createProjectSyncService: () => ({
        connect: (args) => {
            syncState.connectArgs = args
        },
        disconnect: (...args) => syncState.disconnect(...args)
    })
}))

vi.mock('../services/projectsApi.js', () => ({
    getProjectDocument: (...args) => getProjectDocumentMock(...args),
    listProjectOps: (...args) => listProjectOpsMock(...args),
    // a code page keeping a value (components/codePageStoreBridge.js); these cases never write
    submitProjectOps: vi.fn(async () => ({ newVersion: 1 })),
    buildProjectEventsUrl: (...args) => buildProjectEventsUrlMock(...args),
    // The viewer asks how many things are on show in this space, to decide
    // whether there is a rest of the space worth offering a way to. One room
    // by default: these cases are about the room, not about its neighbours.
    listSpaceContents: (...args) => listSpaceContentsMock(...args),
    DEFAULT_PROJECT_SPACE_ID: 'main'
}))

const listSpaceContentsMock = vi.fn(async () => [{ id: 'p', slug: null, title: 'p', mode: 'scene', updatedAt: 0 }])

const authState = vi.hoisted(() => ({ session: { requireAuth: false, authenticated: false, role: null, spaces: null } }))
vi.mock('../../hooks/useAuthSession.js', () => ({ default: () => authState.session }))
vi.mock('../../hooks/useXrAr.js', () => ({
    default: () => ({
        xrStore: {},
        supportedXrModes: { vr: false, ar: false },
        isXrPresenting: false,
        handleEnterXrSession: vi.fn(),
        handleExitXrSession: vi.fn()
    })
}))

vi.mock('../../raw/PublicGraphSurface.jsx', () => ({
    default: function MockPublicGraphSurface({ interactive }) {
        return (
            <div>
                <div>viewer-graph</div>
                <div>graph-interactive:{String(Boolean(interactive))}</div>
            </div>
        )
    }
}))

vi.mock('../../studio/components/StudioViewport.jsx', () => ({
    default: function MockStudioViewport({ document, enableNavigation, showChrome, lowPower, playTimelines, smartView }) {
        const layers = smartView?.layers
        const onBuilding = smartView?.onBuilding
        useEffect(() => { if (globalThis.__mockBuilding) onBuilding?.(true) }, [onBuilding])
        return (
            <div>
                <div data-testid="viewport-layers">{`cut:${layers?.cut !== false} roof:${layers?.roof !== false}`}</div>
                <div>viewer-scene:{document.presentationState?.entryView || 'scene'}</div>
                <div data-testid="viewport-flags">{`nav:${enableNavigation} chrome:${showChrome} low:${lowPower}`}</div>
                <div data-testid="viewport-timelines">{`play:${Boolean(playTimelines)}`}</div>
                <div data-testid="viewport-fly">{`fly:${Boolean(smartView?.flyOn)}`}</div>
            </div>
        )
    }
}))

vi.mock('../../components/LiveProjectScene.jsx', () => ({
    default: function MockLiveProjectScene({ onExit, exitLabel }) {
        return (
            <div>
                <button type="button" onClick={onExit}>{exitLabel}</button>
            </div>
        )
    }
}))

describe('PublicProjectViewer', () => {
    afterEach(() => {
        syncState.connectArgs = null
        syncState.disconnect.mockReset()
        getProjectDocumentMock.mockReset()
        listProjectOpsMock.mockReset()
        buildProjectEventsUrlMock.mockClear()
    })

    it('opens the plain project view, not an empty 3D room, for a project with no scene and no code', async () => {
        getProjectDocumentMock.mockResolvedValue({
            version: 1,
            document: { projectMeta: { id: 'cinema', title: 'Sample Hall' }, entities: [] }
        })
        listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })

        render(<PublicProjectViewer spaceId="sample-hall" projectId="cinema" spaceLabel="Sample Hall" />)

        expect(await screen.findByTestId('project-plain-view')).toHaveTextContent('Sample Hall')
        expect(screen.queryByText(/viewer-scene/)).toBeNull()
    })

    it('opening a space whose one project is empty lands in the project view, with the choices for an editor', async () => {
        authState.session = { requireAuth: true, authenticated: true, role: 'admin', spaces: null }
        try {
            getProjectDocumentMock.mockResolvedValue({
                version: 1,
                document: { projectMeta: { id: 'only', title: 'Only' }, entities: [], nodes: [] }
            })
            listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })

            render(<PublicProjectViewer spaceId="sample-hall" projectId="only" spaceLabel="Sample Hall" />)

            expect(await screen.findByTestId('project-plain-view')).toBeInTheDocument()
            const choices = screen.getByTestId('project-choices')
            // Each choice goes where it is done: the scene to the editor, code to the Code panel, pictures to Create.
            expect(screen.getByTestId('choice-scene').getAttribute('href')).toMatch(/\/studio$/)
            expect(screen.getByTestId('choice-code').getAttribute('href')).toMatch(/\/studio\?open=files$/)
            expect(screen.getByTestId('choice-pictures').getAttribute('href')).toMatch(/\/studio\?open=create$/)
            expect(choices).toHaveTextContent('Add a scene')
            expect(screen.queryByText(/viewer-scene/)).toBeNull()
        } finally {
            authState.session = { requireAuth: false, authenticated: false, role: null, spaces: null }
        }
    })

    it('updates the public surface live when Studio changes the presentation entry view', async () => {
        getProjectDocumentMock.mockResolvedValue({
            version: 1,
            document: {
                projectMeta: {
                    id: 'live-project',
                    title: 'Live Project'
                },
                presentationState: {
                    mode: 'scene',
                    entryView: 'scene',
                    codeHtml: ''
                },
                entities: [{ id: 'e1', type: 'cube' }]
            }
        })
        listProjectOpsMock.mockResolvedValue({
            ops: [],
            latestVersion: 1
        })

        const { container } = render(
            <PublicProjectViewer
                spaceId="main"
                projectId="live-project"
                spaceLabel="Main Space"
            />
        )

        expect(await screen.findByText('viewer-scene:scene')).toBeInTheDocument()
        await waitFor(() => {
            expect(syncState.connectArgs?.onProjectOp).toEqual(expect.any(Function))
        })

        await act(async () => {
            syncState.connectArgs?.onProjectOp?.({
                version: 2,
                ops: [{
                    type: 'setPresentationState',
                    payload: {
                        patch: {
                            mode: 'code',
                            entryView: 'code',
                            codeHtml: '<main>Live code</main>'
                        }
                    }
                }]
            })
        })

        await waitFor(() => {
            const iframe = container.querySelector('iframe')
            expect(iframe).not.toBeNull()
            expect(iframe?.getAttribute('srcdoc')).toContain('Live code')
            expect(iframe?.getAttribute('srcdoc')).toContain(PREVIEW_HOST_MESSAGE_TYPE)
            // published pages run getUserMedia (e.g. br_id_ge rite); without
            // delegation the sandboxed iframe hard-denies camera on mobile
            expect(iframe?.getAttribute('allow')).toContain('camera')
            // no deviceAccess opt-in → the page must stay origin-isolated
            expect(iframe?.getAttribute('sandbox')).not.toContain('allow-same-origin')
            // A visitor can keep a file the page offers (a shop's picture, a ticket).
            expect(iframe?.getAttribute('sandbox')).toContain('allow-downloads')
            expect(iframe?.getAttribute('allow')).not.toContain('midi')
        })
    })

    it('renders the code-mode page without ever mounting a scene renderer', async () => {
        getProjectDocumentMock.mockResolvedValue({
            version: 1,
            document: {
                projectMeta: { id: 'code-only', title: 'Code Only' },
                presentationState: { mode: 'code', entryView: 'code', codeHtml: '<main>page</main>' },
                entities: [{ id: 'e1', type: 'cube' }]
            }
        })
        listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })

        const { container } = render(
            <PublicProjectViewer spaceId="main" projectId="code-only" spaceLabel="Main Space" />
        )

        await waitFor(() => {
            expect(container.querySelector('iframe')).not.toBeNull()
        })
        expect(screen.queryByText(/^viewer-scene:/)).toBeNull()
    })

    // One name per space (owner, 2026-09-14). /camp announced itself as
    // "Welcome", /network as "who makes di.iiii", /br-id-ge as "the landing —
    // the door": the door project's title, in the heading a screen reader and a
    // crawler read and in the page frame's accessible name, while the tab, the
    // card and the list all said the space's name.
    describe('names itself after the space unless the URL named the project', () => {
        const codeDoor = () => {
            getProjectDocumentMock.mockResolvedValue({
                version: 1,
                document: {
                    projectMeta: { id: 'landing', title: 'the landing — the door' },
                    presentationState: { mode: 'code', entryView: 'code', codeHtml: '<main>door</main>' },
                    entities: [{ id: 'e1', type: 'cube' }]
                }
            })
            listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })
        }

        it('the space\'s own door carries the space\'s name', async () => {
            codeDoor()
            const { container } = render(
                <PublicProjectViewer spaceId="br-id-ge" projectId="landing" spaceLabel="br_id_ge" />
            )
            await waitFor(() => expect(container.querySelector('.room-text-layer h1')).not.toBeNull())
            expect(container.querySelector('.room-text-layer h1').textContent).toBe('br_id_ge')
            expect(container.querySelector('iframe').getAttribute('title')).toBe('br_id_ge')
            expect(container.textContent).not.toContain('the landing — the door')
        })

        it('a project link keeps the project\'s own title', async () => {
            codeDoor()
            const { container } = render(
                <PublicProjectViewer spaceId="br-id-ge" projectId="landing" spaceLabel="br_id_ge" showProjectInTitle />
            )
            await waitFor(() => expect(container.querySelector('.room-text-layer h1')).not.toBeNull())
            expect(container.querySelector('.room-text-layer h1').textContent).toBe('the landing — the door')
            expect(container.querySelector('iframe').getAttribute('title')).toBe('the landing — the door')
        })
    })

    it('grants a real origin (allow-same-origin) only when the owner opts into deviceAccess', async () => {
        getProjectDocumentMock.mockResolvedValue({
            version: 1,
            document: {
                projectMeta: { id: 'rite', title: 'the rite' },
                presentationState: {
                    mode: 'code',
                    entryView: 'code',
                    codeHtml: '<main>the lamp</main>',
                    deviceAccess: true
                },
                entities: [{ id: 'e1', type: 'cube' }]
            }
        })
        listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })

        const { container } = render(
            <PublicProjectViewer spaceId="br-id-ge" projectId="rite" spaceLabel="br_id_ge" />
        )

        await waitFor(() => {
            const iframe = container.querySelector('iframe')
            expect(iframe).not.toBeNull()
            // getUserMedia is impossible in an opaque origin: opted-in pages need both
            // the permission delegation and a real origin
            expect(iframe?.getAttribute('allow')).toContain('camera')
            expect(iframe?.getAttribute('sandbox')).toContain('allow-same-origin')
            // a music page driving a controller (Akai APC40) needs Web MIDI delegated too
            expect(iframe?.getAttribute('allow')).toContain('midi')
        })
    })

    it('swaps the code view for the 3D scene when the embedded page posts an enter-exhibition message', async () => {
        getProjectDocumentMock.mockResolvedValue({
            version: 1,
            document: {
                projectMeta: {
                    id: 'wcc-project',
                    title: 'WCC'
                },
                presentationState: {
                    mode: 'code',
                    entryView: 'code',
                    codeHtml: '<button onclick="diiEnterExhibition()">Enter</button>'
                },
                entities: [{ id: 'e1', type: 'cube' }]
            }
        })
        listProjectOpsMock.mockResolvedValue({
            ops: [],
            latestVersion: 1
        })

        const { container } = render(
            <PublicProjectViewer
                spaceId="wcc"
                projectId="wcc-project"
                spaceLabel="WCC"
            />
        )

        const iframe = await waitFor(() => {
            const node = container.querySelector('iframe')
            expect(node).not.toBeNull()
            return node
        })
        Object.defineProperty(iframe, 'contentWindow', {
            configurable: true,
            value: window
        })
        await act(async () => {})

        await act(async () => {
            const event = new MessageEvent('message', {
                data: { type: PREVIEW_HOST_MESSAGE_TYPE, kind: PREVIEW_ENTER_EXHIBITION_KIND }
            })
            Object.defineProperty(event, 'source', {
                configurable: true,
                value: window
            })
            window.dispatchEvent(event)
        })

        expect(await screen.findByText('viewer-scene:code')).toBeInTheDocument()
        expect(container.querySelector('iframe')).toBeNull()
    })

    const sceneDocumentResponse = {
        version: 1,
        document: {
            projectMeta: { id: 'live-project', title: 'Live Project' },
            presentationState: { mode: 'scene', entryView: 'scene', codeHtml: '' },
            entities: [{ id: 'e1', type: 'cube' }]
        }
    }

    it('renders a static scene without navigation or chrome in ?preview=1 mode', async () => {
        window.history.replaceState(null, '', '/main?preview=1')
        try {
            getProjectDocumentMock.mockResolvedValue(sceneDocumentResponse)
            listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })

            render(<PublicProjectViewer spaceId="main" projectId="live-project" spaceLabel="Main Space" />)

            expect(await screen.findByText('viewer-scene:scene')).toBeInTheDocument()
            expect(screen.getByTestId('viewport-flags').textContent).toBe('nav:false chrome:false low:true')
            expect(screen.queryByRole('button', { name: 'Walk / Fly' })).toBeNull()
            // hub-card preview thumbnails must not carry the view→create badge
            expect(screen.queryByText('Made with di.iiii')).toBeNull()
            // Regression guard: a Studio space-card thumbnail is a still picture
            // by design (SpaceHub.jsx's SpaceCardPreview) -- a directory page can
            // render many of these at once, and authored animation/fog/render
            // effects running in every one is exactly the laptop-killer the
            // picture/live-card split (SpaceHub's SpaceCardLive) exists to avoid.
            expect(screen.getByTestId('viewport-timelines').textContent).toBe('play:false')
        } finally {
            window.history.replaceState(null, '', '/')
        }
    })

    // Facade audit wave 3 (2026-09-14) first tried replacing every code-mode
    // preview with a static placeholder outright — which also hid the LIVE
    // picture for a piece that renders fine (br_id_ge, network,
    // platform-recordar all measured painting in 2-5s against real content).
    // Reworked: the card keeps showing the real iframe immediately, and only
    // a piece that genuinely never gets anywhere (the "INITIALIZING SPACE...
    // 0%" case) times out into a quiet stand-in.
    it('shows the live code page immediately in ?preview=1 mode — no placeholder while it might still paint', async () => {
        window.history.replaceState(null, '', '/main?preview=1')
        try {
            getProjectDocumentMock.mockResolvedValue({
                version: 1,
                document: {
                    projectMeta: { id: 'heavy-piece', title: 'Heavy Piece' },
                    presentationState: { mode: 'code', entryView: 'code', codeHtml: '<main>the piece</main>' },
                    entities: [{ id: 'e1', type: 'cube' }]
                }
            })
            listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })

            const { container } = render(
                <PublicProjectViewer spaceId="main" projectId="heavy-piece" spaceLabel="Main Space" />
            )

            await waitFor(() => {
                const iframe = container.querySelector('iframe')
                expect(iframe).not.toBeNull()
                expect(iframe.getAttribute('srcdoc')).toContain('the piece')
            })
            expect(screen.queryByText('Heavy Piece')).toBeNull()
        } finally {
            window.history.replaceState(null, '', '/')
        }
    })

    it('swaps a stuck code preview for a quiet named stand-in once its paint window runs out', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true })
        window.history.replaceState(null, '', '/main?preview=1')
        try {
            getProjectDocumentMock.mockResolvedValue({
                version: 1,
                document: {
                    projectMeta: { id: 'heavy-piece', title: 'Heavy Piece' },
                    presentationState: { mode: 'code', entryView: 'code', codeHtml: '<main>INITIALIZING SPACE... 0%</main>' },
                    entities: [{ id: 'e1', type: 'cube' }]
                }
            })
            listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })

            const { container } = render(
                <PublicProjectViewer spaceId="main" projectId="heavy-piece" spaceLabel="Main Space" />
            )

            await waitFor(() => {
                expect(container.querySelector('iframe')).not.toBeNull()
            })

            await act(async () => {
                await vi.advanceTimersByTimeAsync(10000)
            })

            expect(container.querySelector('iframe')).toBeNull()
            // The space's own name, never instructional copy ("open to view.",
            // "custom page") — a quiet stand-in, not a call to action.
            expect(screen.getAllByText('Main Space').length).toBeGreaterThan(0)
            expect(screen.queryByText(/open to view/i)).toBeNull()
        } finally {
            vi.useRealTimers()
            window.history.replaceState(null, '', '/')
        }
    })

    // The regression this guards: a first version of the paint window applied
    // to EVERY code preview with no way to cancel it, so a piece that painted
    // perfectly well in 2s still got swapped out once the clock ran past its
    // window regardless — caught by screenshotting real content, not by a
    // unit test, which is exactly why this one exists now. The srcdoc's own
    // bootstrap script (presentationPreviewDocument.js) posts
    // PREVIEW_PAINT_CONFIRMED_KIND the moment it sees any sign of life; that
    // must cancel the timer for good, even long after it would otherwise fire.
    it('never swaps out a code preview that reported a sign of life, no matter how long the window runs', async () => {
        // Fake timers with NO real-time coupling on purpose: shouldAdvanceTime
        // ties the fake clock to actual wall-clock time so testing-library's
        // waitFor can keep polling, but that makes this exact test race a
        // loaded CI box — real setup time (resolving a mocked promise,
        // re-rendering) eats into the 10s window before the confirmation
        // message ever gets dispatched, and a big enough stall makes the
        // component's OWN timer fire for a test-harness reason that has
        // nothing to do with the behaviour under test. Every step below is
        // either synchronous or a plain microtask flush (`Promise.resolve()`,
        // which runs at native speed regardless of fake timers) — never a
        // real timer tick — so no real time can pass at all.
        vi.useFakeTimers()
        window.history.replaceState(null, '', '/main?preview=1')
        try {
            getProjectDocumentMock.mockResolvedValue({
                version: 1,
                document: {
                    projectMeta: { id: 'br-id-ge', title: 'br_id_ge' },
                    presentationState: { mode: 'code', entryView: 'code', codeHtml: '<h1>a bridge between worlds</h1>' },
                    entities: [{ id: 'e1', type: 'cube' }]
                }
            })
            listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })

            const { container } = render(
                <PublicProjectViewer spaceId="main" projectId="br-id-ge" spaceLabel="br_id_ge" />
            )

            // Let the mocked getProjectDocument promise settle and the
            // component re-render with its document loaded. A plain
            // microtask flush, not a timer of either kind.
            await act(async () => {
                await Promise.resolve()
                await Promise.resolve()
                await Promise.resolve()
            })

            const iframe = container.querySelector('iframe')
            expect(iframe).not.toBeNull()
            Object.defineProperty(iframe, 'contentWindow', { configurable: true, value: window })

            await act(async () => {
                const event = new MessageEvent('message', {
                    data: { type: PREVIEW_HOST_MESSAGE_TYPE, kind: PREVIEW_PAINT_CONFIRMED_KIND }
                })
                Object.defineProperty(event, 'source', { configurable: true, value: window })
                window.dispatchEvent(event)
            })

            await act(async () => {
                await vi.advanceTimersByTimeAsync(30000)
            })

            expect(container.querySelector('iframe')).not.toBeNull()
            // Just the room heading (RoomTextLayer) — not doubled by the
            // fallback card, which would also read the space's name.
            expect(screen.getAllByText('br_id_ge')).toHaveLength(1)
        } finally {
            vi.useRealTimers()
            window.history.replaceState(null, '', '/')
        }
    })

    it('still opens the real code page — no ?preview=1 — once a visitor clicks the card into "live"', async () => {
        getProjectDocumentMock.mockResolvedValue({
            version: 1,
            document: {
                projectMeta: { id: 'heavy-piece', title: 'Heavy Piece' },
                presentationState: { mode: 'code', entryView: 'code', codeHtml: '<main>the piece</main>' },
                entities: [{ id: 'e1', type: 'cube' }]
            }
        })
        listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })

        const { container } = render(
            <PublicProjectViewer spaceId="main" projectId="heavy-piece" spaceLabel="Main Space" />
        )

        await waitFor(() => {
            const iframe = container.querySelector('iframe')
            expect(iframe).not.toBeNull()
            expect(iframe.getAttribute('srcdoc')).toContain('the piece')
        })
        expect(screen.queryByText('Custom page — open to view.')).toBeNull()
    })

    // ?embed=1 is what br_id_ge's ending has been asking for since it started
    // opening the field inside itself. Without it the viewer paints #05070a and
    // the embedded page can only answer with opaque paper of its own, which is
    // how a window became a rectangle pasted across the closing words.
    it('is glass, not paper, in ?embed=1 mode — no shell, no badge, no Walk / Fly', async () => {
        window.history.replaceState(null, '', '/main?embed=1')
        try {
            getProjectDocumentMock.mockResolvedValue(sceneDocumentResponse)
            listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })

            const { container } = render(<PublicProjectViewer spaceId="main" projectId="live-project" spaceLabel="Main Space" />)

            expect(await screen.findByText('viewer-scene:scene')).toBeInTheDocument()
            expect(container.querySelector('main').style.background).toBe('transparent')
            expect(screen.queryByRole('button', { name: 'Walk / Fly' })).toBeNull()
            expect(screen.queryByText('Made with di.iiii')).toBeNull()
        } finally {
            window.history.replaceState(null, '', '/')
        }
    })

    // A code page is the case that actually matters here: br_id_ge's field is
    // an HTML project, so the srcdoc iframe is the surface that was opaque.
    it('leaves a code page its own ground in ?embed=1 mode', async () => {
        window.history.replaceState(null, '', '/main?embed=1')
        try {
            getProjectDocumentMock.mockResolvedValue({
                version: 1,
                document: {
                    projectMeta: { id: 'live-project', title: 'Live Project' },
                    presentationState: { mode: 'code', entryView: 'code', codeHtml: '<p>the field</p>' },
                    entities: [{ id: 'e1', type: 'cube' }]
                }
            })
            listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })

            const { container } = render(<PublicProjectViewer spaceId="main" projectId="live-project" spaceLabel="Main Space" />)

            // Named after the SPACE: this is the space's own door, not a URL
            // that named the project (docs/ai/vocabulary.md, one name per space).
            const frame = await screen.findByTitle('Main Space')
            expect(frame.style.background).toBe('transparent')
            expect(container.querySelector('main').style.background).toBe('transparent')
        } finally {
            window.history.replaceState(null, '', '/')
        }
    })

    // The viewer's own shell going transparent was never enough: html/body/#root
    // carry --di-black, so an embedded page viewed on its own was still a black
    // box on both tiers after the mode shipped. Guards the class AND the shadow
    // trap — `document` is rebound inside this component, so a bare reference
    // would resolve to a project document and quietly do nothing.
    it('clears the document background in ?embed=1 mode, and gives it back on unmount', async () => {
        window.history.replaceState(null, '', '/main?embed=1')
        try {
            getProjectDocumentMock.mockResolvedValue(sceneDocumentResponse)
            listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })

            const { unmount } = render(<PublicProjectViewer spaceId="main" projectId="live-project" spaceLabel="Main Space" />)
            expect(await screen.findByText('viewer-scene:scene')).toBeInTheDocument()
            expect(window.document.documentElement.classList.contains('dii-embed')).toBe(true)
            unmount()
            expect(window.document.documentElement.classList.contains('dii-embed')).toBe(false)
        } finally {
            window.history.replaceState(null, '', '/')
        }
    })

    it('keeps the dark shell and the badge when nothing asks to be embedded', async () => {
        getProjectDocumentMock.mockResolvedValue(sceneDocumentResponse)
        listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })

        // A visitor space, not `main`: the badge is deliberately absent on
        // di.iiii's own front room, where its href would lead back into the
        // room the visitor is standing in (madeWithBadge.test.jsx).
        const { container } = render(<PublicProjectViewer spaceId="wcc" projectId="live-project" spaceLabel="WCC" />)

        expect(await screen.findByText('viewer-scene:scene')).toBeInTheDocument()
        expect(container.querySelector('main').style.background).toBe('rgb(5, 7, 10)')
        expect(await screen.findByText('Made with di.iiii')).toBeInTheDocument()
    })

    it('keeps navigation and Walk / Fly outside preview mode', async () => {
        getProjectDocumentMock.mockResolvedValue(sceneDocumentResponse)
        listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })

        render(<PublicProjectViewer spaceId="main" projectId="live-project" spaceLabel="Main Space" />)

        expect(await screen.findByText('viewer-scene:scene')).toBeInTheDocument()
        expect(screen.getByTestId('viewport-flags').textContent).toBe('nav:true chrome:true low:false')
        expect(await screen.findByRole('button', { name: 'Walk / Fly' })).toBeInTheDocument()
    })

    it('a phone on its side has the room\'s buttons in one line, not in a column that runs off the picture', async () => {
        window.matchMedia = (query) => ({ matches: query === LOW_QUERY, addEventListener() {}, removeEventListener() {} })
        getProjectDocumentMock.mockResolvedValue(sceneDocumentResponse)
        listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })

        render(<PublicProjectViewer spaceId="main" projectId="live-project" spaceLabel="Main Space" />)

        const fly = await screen.findByRole('button', { name: 'Auto fly' })
        const line = fly.parentElement
        expect(line.style.display).toBe('flex')
        expect(line).toContainElement(screen.getByRole('button', { name: 'Walk / Fly' }))
        expect(fly.style.position).toBe('')
        delete window.matchMedia
    })

    // Auto fly (viewport/autoFly.js): a button beside Walk / Fly; ?fly=1 starts the flight on open.
    it('offers Auto fly beside Walk / Fly, and the button starts and stops the flight', async () => {
        getProjectDocumentMock.mockResolvedValue(sceneDocumentResponse)
        listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })

        render(<PublicProjectViewer spaceId="main" projectId="live-project" spaceLabel="Main Space" />)

        const button = await screen.findByRole('button', { name: 'Auto fly' })
        expect(button.style.borderRadius || '').not.toMatch(/999|50%/)
        expect(screen.getByTestId('viewport-fly').textContent).toBe('fly:false')
        fireEvent.click(button)
        expect(screen.getByTestId('viewport-fly').textContent).toBe('fly:true')
        expect(button.getAttribute('aria-pressed')).toBe('true')
        fireEvent.click(button)
        expect(screen.getByTestId('viewport-fly').textContent).toBe('fly:false')
    })

    it('starts the flight on open with ?fly=1', async () => {
        getProjectDocumentMock.mockResolvedValue(sceneDocumentResponse)
        listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })
        window.history.replaceState(null, '', '/main?fly=1')
        try {
            render(<PublicProjectViewer spaceId="main" projectId="live-project" spaceLabel="Main Space" />)
            await screen.findByRole('button', { name: 'Auto fly' })
            expect(screen.getByTestId('viewport-fly').textContent).toBe('fly:true')
        } finally {
            window.history.replaceState(null, '', '/')
        }
    })

    // The standard move's settings (owner, 2026-10-13: "settable in settings that you can set how you want"): one small Move
    // button with the other corner controls, writing the same per-device preference the Studio's Scene window writes.
    it('offers Move with the other corner controls outside preview mode, and it sets the move', async () => {
        resetNavigationPreferenceMemory()
        try { window.localStorage.clear() } catch { /* no storage */ }
        getProjectDocumentMock.mockResolvedValue(sceneDocumentResponse)
        listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })

        render(<PublicProjectViewer spaceId="main" projectId="live-project" spaceLabel="Main Space" />)

        fireEvent.click(await screen.findByRole('button', { name: 'Move' }))
        fireEvent.change(screen.getByLabelText('Speed (metres a step)'), { target: { value: '2' } })
        fireEvent.click(screen.getByRole('button', { name: 'Where you stand' }))
        expect(getSpeedPreference()).toBe(2)
        expect(getTurnPreference()).toBe('place')
        resetNavigationPreferenceMemory()
        try { window.localStorage.clear() } catch { /* no storage */ }
    })

    it('has no Move button where there is no navigation (?preview=1)', async () => {
        window.history.replaceState(null, '', '/main?preview=1')
        try {
            getProjectDocumentMock.mockResolvedValue(sceneDocumentResponse)
            listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })

            render(<PublicProjectViewer spaceId="main" projectId="live-project" spaceLabel="Main Space" />)

            expect(await screen.findByText('viewer-scene:scene')).toBeInTheDocument()
            expect(screen.queryByRole('button', { name: 'Move' })).toBeNull()
        } finally {
            window.history.replaceState(null, '', '/')
        }
    })

    // Regression guard: the published viewer's default (orbit) view is
    // StudioViewport, where authored keyframes used to play ONLY while the
    // editor's Timeline scrubber was being dragged. Published scenes therefore
    // sat frozen on their authored pose forever, and the failure was invisible
    // -- the scene rendered perfectly, it just never moved. Walk mode animated
    // fine, which made it read as a data problem rather than a viewer one.
    it('tells the scene viewport to play authored timelines when published', async () => {
        getProjectDocumentMock.mockResolvedValue(sceneDocumentResponse)
        listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })

        render(<PublicProjectViewer spaceId="main" projectId="live-project" spaceLabel="Main Space" />)

        expect(await screen.findByText('viewer-scene:scene')).toBeInTheDocument()
        expect(screen.getByTestId('viewport-timelines').textContent).toBe('play:true')
    })

    // Regression guard: walking/flying then clicking the scene's own exit
    // button used to say "← Exit" -- indistinguishable from actually leaving
    // the page, when it really just swaps back to the orbit viewer in place.
    // Confirmed live: the button worked correctly all along (round-trips back
    // to Walk / Fly), the bug was purely the misleading label.
    it('labels the walk-mode exit button "View mode", not a generic "Exit", and it returns to Walk / Fly', async () => {
        getProjectDocumentMock.mockResolvedValue(sceneDocumentResponse)
        listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })

        render(<PublicProjectViewer spaceId="main" projectId="live-project" spaceLabel="Main Space" />)

        const walkButton = await screen.findByRole('button', { name: 'Walk / Fly' })
        fireEvent.click(walkButton)

        const viewModeButton = await screen.findByRole('button', { name: '← View mode' })
        expect(screen.queryByRole('button', { name: '← Exit' })).toBeNull()

        fireEvent.click(viewModeButton)
        expect(await screen.findByRole('button', { name: 'Walk / Fly' })).toBeInTheDocument()
    })

    // Owner, 2026-09-30: in walk mode the only way to another version was Esc. Now one
    // collapsed control stays, and switching does not need the orbit view.
    it('keeps a version control in walk mode on a rig set (no Esc needed)', async () => {
        getProjectDocumentMock.mockResolvedValue({
            version: 1,
            document: {
                ...sceneDocumentResponse.document,
                entities: [{ id: 'show', components: { rigVariant: { set: 's', id: 'a', title: 'A', siblings: [{ id: 'a', projectId: 'live-project', title: 'A' }, { id: 'b', projectId: 'p2', title: 'B' }] } } }]
            }
        })
        listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })
        listSpaceContentsMock.mockResolvedValue([{ id: 'live-project' }, { id: 'p2' }])
        render(<PublicProjectViewer spaceId="main" projectId="live-project" spaceLabel="Main Space" />)
        fireEvent.click(await screen.findByRole('button', { name: 'Walk / Fly' }))
        await screen.findByRole('button', { name: '← View mode' })
        const versions = await screen.findByRole('button', { name: 'Versions · A' })
        fireEvent.click(versions)
        expect(screen.getByRole('link', { name: 'B' })).toBeInTheDocument()
        listSpaceContentsMock.mockResolvedValue([{ id: 'p', slug: null, title: 'p', mode: 'scene', updatedAt: 0 }])
    })

    // THE SCENE IS THE PAGE (owner 2026-10-13): a rig room opens with a few small closed controls, and the author's switches
    // (presentationState.visitorChrome, set in the Studio under "What visitors see") take each one off.
    describe('the view page of a rig room: clear by default, the author decides what exists', () => {
        const rigDocument = (visitorChrome) => ({
            version: 1,
            document: {
                ...sceneDocumentResponse.document,
                presentationState: { ...sceneDocumentResponse.document.presentationState, ...(visitorChrome ? { visitorChrome } : {}) },
                entities: [
                    { id: 'lamp', components: { fixture: { type: 'spot' } } },
                    { id: 'show', components: { rigVariant: { set: 's', id: 'a', title: 'A', siblings: [{ id: 'a', projectId: 'live-project', title: 'A' }, { id: 'b', projectId: 'p2', title: 'B' }] } } }
                ]
            }
        })
        const visit = async (visitorChrome) => {
            window.localStorage.clear()
            getProjectDocumentMock.mockResolvedValue(rigDocument(visitorChrome))
            listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })
            listSpaceContentsMock.mockResolvedValue([{ id: 'live-project' }, { id: 'p2' }])
            render(<PublicProjectViewer spaceId="main" projectId="live-project" spaceLabel="Main Space" />)
            await screen.findByText('viewer-scene:scene')
        }
        it('first load: one Versions chip with its row closed, Walk / Fly, Display closed, nothing else open', async () => {
            await visit()
            const chip = await screen.findByTestId('rig-versions-chip')
            expect(chip.getAttribute('aria-expanded')).toBe('false')
            expect(screen.queryByRole('link', { name: 'B' })).toBeNull()
            expect(screen.getByTestId('display-chip').getAttribute('aria-expanded')).toBe('false')
            expect(screen.queryByTestId('scene-layers')).toBeNull()
            expect(screen.getByRole('button', { name: 'Walk / Fly' })).toBeInTheDocument()
            fireEvent.click(chip)
            expect(await screen.findByRole('link', { name: 'B' })).toBeInTheDocument()
            expect(window.localStorage.getItem('di.panel.versions')).toBe('1')
        })
        it('the versions switch takes the chip away', async () => {
            await visit({ versions: false })
            await screen.findByRole('button', { name: 'Walk / Fly' })
            expect(screen.queryByTestId('rig-versions-chip')).toBeNull()
        })
        it('the walk switch takes Walk / Fly and Quality away', async () => {
            await visit({ walk: false })
            await screen.findByTestId('rig-versions-chip')
            expect(screen.queryByRole('button', { name: 'Walk / Fly' })).toBeNull()
            expect(screen.queryByRole('button', { name: /^(Low|High)$/ })).toBeNull()
        })
        it('on a phone, a di with accounts gives the one who may edit the bar with Edit, and a visitor the work alone', async () => {
            window.matchMedia = (query) => ({ matches: query === PHONE_QUERY, addEventListener() {}, removeEventListener() {} })
            authState.session = { requireAuth: true, authenticated: true, role: 'editor', spaces: ['main'] }
            await visit()
            const bar = await screen.findByRole('navigation', { name: 'Phone bar' })
            expect([...bar.children].map((word) => word.textContent)).toEqual(['Spaces', 'Move', 'Edit', 'More'])
            expect(screen.queryByRole('navigation', { name: 'di.iiii' })).toBeNull()
            cleanup()
            authState.session = { requireAuth: true, authenticated: false, role: null, spaces: null }
            await visit()
            await screen.findByRole('button', { name: 'Walk' })
            expect(screen.queryByRole('navigation', { name: 'Phone bar' })).toBeNull()
            authState.session = { requireAuth: false, authenticated: false, role: null, spaces: null }
            delete window.matchMedia
        })
        it('Edit in Studio is offered to a session that can edit, and not to one that cannot', async () => {
            authState.session = { requireAuth: true, authenticated: true, role: 'editor', spaces: ['main'] }
            await visit()
            expect(await screen.findByTestId('edit-in-studio')).toBeInTheDocument()
            cleanup()
            authState.session = { requireAuth: true, authenticated: false, role: null, spaces: null }
            await visit()
            await screen.findByTestId('rig-versions-chip')
            expect(screen.queryByTestId('edit-in-studio')).toBeNull()
            authState.session = { requireAuth: false, authenticated: false, role: null, spaces: null }
        })
    })

    describe('the scene bar of a rig room never wraps from 900 px (owner 2026-10-15: "why is the UI messed")', () => {
        const visitRig = async () => {
            window.localStorage.clear()
            getProjectDocumentMock.mockResolvedValue({
                version: 1,
                document: { ...sceneDocumentResponse.document, entities: [{ id: 'lamp', components: { fixture: { type: 'spot' } } }, { id: 'show', components: { rigVariant: { set: 's', id: 'a', title: 'A', siblings: [{ id: 'a', projectId: 'live-project', title: 'A' }, { id: 'b', projectId: 'p2', title: 'B' }] } } }] }
            })
            listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })
            listSpaceContentsMock.mockResolvedValue([{ id: 'live-project' }, { id: 'p2' }])
            render(<PublicProjectViewer spaceId="main" projectId="live-project" spaceLabel="Main Space" />)
            await screen.findByText('viewer-scene:scene')
            return screen.findByTestId('scene-bar')
        }
        it('is one row: two groups, the left one shrinks, the rules wrap only under 900 px', async () => {
            const bar = await visitRig()
            expect(bar.className).toBe('scene-bar')
            expect(bar.style.flexWrap).toBe('') // the wrap is a media-query rule, never an inline style
            expect(screen.getByTestId('scene-bar-left').className).toBe('scene-bar__left')
            expect(screen.getByTestId('scene-bar-right').className).toBe('scene-bar__right')
            const css = bar.querySelector('style').textContent
            expect(css).toContain('.scene-bar{flex-wrap:nowrap}')
            expect(css).toMatch(/\.scene-bar__left\{[^}]*flex:1 1 auto;flex-wrap:nowrap/)
            expect(css).toMatch(/\.scene-bar__right\{[^}]*flex:0 0 auto;flex-wrap:nowrap/)
            expect(css).toMatch(/@media \(max-width:899px\)\{\.scene-bar\{flex-wrap:wrap\}/)
            // the versions chip is inside the left group (so it can take an ellipsis before the bar wraps), the Display chip in the right
            expect(screen.getByTestId('scene-bar-left').contains(screen.getByTestId('rig-versions-chip'))).toBe(true)
            expect(screen.getByTestId('scene-bar-right').contains(screen.getByTestId('display-chip'))).toBe(true)
        })
        describe('the building stands whole on the room page (owner 2026-10-15)', () => {
            const openDisplay = async (search = '') => {
                globalThis.__mockBuilding = true
                window.history.replaceState(null, '', `/main/p/live-project${search}`)
                await visitRig()
                fireEvent.click(screen.getByTestId('display-chip'))
            }
            afterEach(() => { globalThis.__mockBuilding = false; window.history.replaceState(null, '', '/') })
            it('Cut starts off, with no address parameter', async () => {
                await openDisplay()
                expect(await screen.findByTestId('viewport-layers')).toHaveTextContent('cut:false')
                expect(screen.getByTestId('layer-cut').getAttribute('aria-pressed')).toBe('false')
                expect(window.location.search).toBe('')
            })
            it('?layers= names the layers and wins', async () => {
                await openDisplay('?layers=roof,walls,machines,outside,cut')
                expect(await screen.findByTestId('viewport-layers')).toHaveTextContent('cut:true')
            })
            it('the Cut item toggles the cutaway and writes the address', async () => {
                await openDisplay()
                const cut = await screen.findByTestId('layer-cut')
                expect(cut.title).toBe('Cut away the roof and the walls facing you from outside')
                fireEvent.click(cut)
                expect(screen.getByTestId('viewport-layers')).toHaveTextContent('cut:true')
                expect(new URLSearchParams(window.location.search).get('layers')).toBe('roof,walls,machines,outside,cut')
                fireEvent.click(screen.getByTestId('layer-cut'))
                expect(screen.getByTestId('viewport-layers')).toHaveTextContent('cut:false')
                expect(window.location.search).toBe('')
            })
        })
        it('the Display menu lists its items as one width on the chip\'s left edge, rectangles', async () => {
            await visitRig()
            fireEvent.click(screen.getByTestId('display-chip'))
            const menu = await screen.findByTestId('scene-display')
            expect(menu.style.left).toBe('0px')
            expect(menu.style.right).toBe('auto')
            expect(parseFloat(menu.style.borderRadius)).toBeLessThanOrEqual(2)
            // the rule must skip the <style> element itself, or the CSS text shows in the menu (2026-10-15)
            expect(menu.querySelector('style').textContent).toContain('.scene-display>:not(style){display:flex;width:100%')
            expect(menu.querySelector('style').textContent).not.toContain('.scene-display>*{')
            const items = [...menu.querySelectorAll('button')]
            expect(items.length).toBeGreaterThanOrEqual(2)
            items.forEach((b) => expect(parseFloat(b.style.borderRadius || '2')).toBeLessThanOrEqual(2))
        })
    })

    // Regression guard: the public viewer is the platform's widest audience and
    // used to offer no path from viewing into creating (UX audit 2026-07-10).
    it('offers the Made with di.iiii affordance to public visitors', async () => {
        getProjectDocumentMock.mockResolvedValue(sceneDocumentResponse)
        listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })

        render(<PublicProjectViewer spaceId="wcc" projectId="live-project" spaceLabel="WCC" />)

        expect(await screen.findByText('viewer-scene:scene')).toBeInTheDocument()
        const badge = screen.getByRole('link', { name: /build your own space/i })
        expect(badge).toHaveAttribute('href', '/')
    })

    // A project made in the node lane used to publish here as an EMPTY ROOM:
    // this viewer rendered `entities` only. It now renders the graph too — the
    // node editor's own viewport shows spatial nodes AND root-scope entities in
    // one room, and the published page had simply never been pointed at it.
    describe('a project whose work is a node graph', () => {
        const graphDocument = {
            version: 1,
            document: {
                projectMeta: { id: 'live-project', title: 'Live Project' },
                presentationState: { mode: 'scene', entryView: 'scene', codeHtml: '' },
                nodes: [{ id: 'n1', typeId: 'geom.cube' }],
                entities: []
            }
        }

        it('renders the graph instead of an empty entity room', async () => {
            getProjectDocumentMock.mockResolvedValue(graphDocument)
            listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })

            render(<PublicProjectViewer spaceId="camp" projectId="live-project" spaceLabel="Camp" />)

            expect(await screen.findByText('viewer-graph')).toBeInTheDocument()
            expect(screen.queryByText(/^viewer-scene:/)).toBeNull()
            // A visitor may look around; an author's affordances stay behind.
            expect(screen.getByText('graph-interactive:true')).toBeInTheDocument()
        })

        // DO NOT relax this into "a graph may be walked". Walk mode enters
        // LiveProjectScene, which reads `entities` and nothing else. With a
        // graph and no entity beside it there is literally nothing for it to
        // put in front of the visitor, so the button would swap the work they
        // are looking at for an empty room they would read as the room rather
        // than as the mode. It stays hidden until walk mode can render a graph;
        // the mixed case below is offered because its entities are real, not
        // because the graph became walkable.
        it('does not offer Walk / Fly, which would render the room without its work', async () => {
            getProjectDocumentMock.mockResolvedValue(graphDocument)
            listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })

            render(<PublicProjectViewer spaceId="camp" projectId="live-project" spaceLabel="Camp" />)

            // the visitor IS looking at work — that is what makes the swap a loss
            expect(await screen.findByText('viewer-graph')).toBeInTheDocument()
            expect(graphDocument.document.entities).toHaveLength(0)
            expect(screen.queryByRole('button', { name: /Walk \/ Fly/i })).toBeNull()
        })

        // The owner's settled model: ONE document carries both lanes. Wires,
        // scene and light live in the node editor; anything that must survive
        // for a visitor is made as an entity. Such a room used to be refused
        // walk mode purely because a graph sat beside it — which also meant no
        // headset entry at all, since Enter VR / Enter AR live inside
        // LiveProjectScene and walk mode is the only way in.
        it('offers Walk / Fly on a mixed room, where the entities are real', async () => {
            getProjectDocumentMock.mockResolvedValue({
                version: 1,
                document: {
                    projectMeta: { id: 'live-project', title: 'Live Project' },
                    presentationState: { mode: 'scene', entryView: 'scene', codeHtml: '' },
                    nodes: [{ id: 'n1', typeId: 'geom.cube' }],
                    entities: [{ id: 'e1', type: 'box', components: { transform: { position: [0, 0, 0] } } }]
                }
            })
            listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })

            render(<PublicProjectViewer spaceId="camp" projectId="live-project" spaceLabel="Camp" />)

            // orbit still shows the renderer that can hold both lanes
            expect(await screen.findByText('viewer-graph')).toBeInTheDocument()
            const walkButton = await screen.findByRole('button', { name: 'Walk / Fly' })

            // and it really reaches LiveProjectScene — the only door to XR
            fireEvent.click(walkButton)
            expect(await screen.findByRole('button', { name: '← View mode' })).toBeInTheDocument()
        })

        // Hidden entities are dropped with their whole subtree by
        // LiveProjectScene, so a graph room whose only entities are hidden is
        // the empty-room case wearing an entity array.
        it('does not count hidden entities as something to walk into', async () => {
            getProjectDocumentMock.mockResolvedValue({
                version: 1,
                document: {
                    projectMeta: { id: 'live-project', title: 'Live Project' },
                    presentationState: { mode: 'scene', entryView: 'scene', codeHtml: '' },
                    nodes: [{ id: 'n1', typeId: 'geom.cube' }],
                    entities: [{ id: 'e1', type: 'box', components: { runtime: { visible: false } } }]
                }
            })
            listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })

            render(<PublicProjectViewer spaceId="camp" projectId="live-project" spaceLabel="Camp" />)

            expect(await screen.findByText('viewer-graph')).toBeInTheDocument()
            expect(screen.queryByRole('button', { name: /Walk \/ Fly/i })).toBeNull()
        })

        it('leaves an entities-only project on the entity renderer', async () => {
            // The overwhelming majority of published pages. Nothing about them
            // may change.
            getProjectDocumentMock.mockResolvedValue(sceneDocumentResponse)
            listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })

            render(<PublicProjectViewer spaceId="main" projectId="live-project" spaceLabel="Main Space" />)

            expect(await screen.findByText('viewer-scene:scene')).toBeInTheDocument()
            expect(screen.queryByText('viewer-graph')).toBeNull()
        })
    })

    // A composed opening shot and a room the visitor may walk are two unrelated
    // things, but the gate used to require entryView === 'scene', so choosing
    // 'fixed-camera' silently cost the room its Walk / Fly button — and with it
    // headset entry, which is only reachable through walk mode.
    describe('which entry views open onto a room', () => {
        const roomEntities = [{ id: 'e1', type: 'box', components: { transform: { position: [0, 0, 0] } } }]

        it('offers Walk / Fly on a fixed-camera room — the shot is where the visit starts, not a cage', async () => {
            getProjectDocumentMock.mockResolvedValue({
                version: 1,
                document: {
                    projectMeta: { id: 'live-project', title: 'Live Project' },
                    presentationState: {
                        mode: 'scene',
                        entryView: 'fixed-camera',
                        codeHtml: '',
                        fixedCamera: { locked: true, position: [0, 2, 6], target: [0, 1, 0] }
                    },
                    entities: roomEntities
                }
            })
            listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })

            render(<PublicProjectViewer spaceId="main" projectId="live-project" spaceLabel="Main Space" />)

            expect(await screen.findByText('viewer-scene:fixed-camera')).toBeInTheDocument()
            // the authored shot still holds the orbit view still
            expect(screen.getByTestId('viewport-flags').textContent).toBe('nav:false chrome:true low:false')

            const walkButton = await screen.findByRole('button', { name: 'Walk / Fly' })
            fireEvent.click(walkButton)
            expect(await screen.findByRole('button', { name: '← View mode' })).toBeInTheDocument()
        })

        it('offers nothing to walk into on a code page, which has no room at all', async () => {
            getProjectDocumentMock.mockResolvedValue({
                version: 1,
                document: {
                    projectMeta: { id: 'code-only', title: 'Code Only' },
                    presentationState: { mode: 'code', entryView: 'code', codeHtml: '<main>page</main>' },
                    entities: roomEntities
                }
            })
            listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })

            const { container } = render(<PublicProjectViewer spaceId="main" projectId="code-only" spaceLabel="Main Space" />)

            await waitFor(() => {
                expect(container.querySelector('iframe')).not.toBeNull()
            })
            // entities present and walkable — the entry view is the whole reason
            expect(screen.queryByRole('button', { name: /Walk \/ Fly/i })).toBeNull()
        })
    })
    it('catches up from the version it just loaded, not from 0, when the stream is ready first', async () => {
        // The ordering that caused the bug: SSE onReady fires while the
        // snapshot GET is still in flight. versionRef is 0 until it resolves,
        // and ?since=0 replays the whole retained log -- every replaceDocument
        // op in it another full copy of the document (measured 2026-08-27 on
        // staging: 3.97 MB of ops behind a 1.98 MB document, 67% discarded).
        let resolveDocument
        getProjectDocumentMock.mockReturnValue(new Promise((resolve) => {
            resolveDocument = resolve
        }))
        listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 7 })

        render(<PublicProjectViewer spaceId="camp" projectId="the-yard" spaceLabel="camp" />)

        await waitFor(() => {
            expect(syncState.connectArgs?.onReady).toEqual(expect.any(Function))
        })
        // Stream ready while the snapshot is still pending: nothing may be
        // asked for yet, because the version to ask from is not known yet.
        let readyPromise
        act(() => {
            readyPromise = syncState.connectArgs.onReady()
        })
        expect(listProjectOpsMock).not.toHaveBeenCalled()

        await act(async () => {
            resolveDocument({
                version: 7,
                document: {
                    projectMeta: { id: 'the-yard', title: 'The Yard' },
                    presentationState: { mode: 'code', entryView: 'code', codeHtml: '<main>yard</main>' },
                    entities: [{ id: 'e1', type: 'cube' }]
                }
            })
            await readyPromise
        })

        expect(listProjectOpsMock).toHaveBeenCalledTimes(1)
        expect(listProjectOpsMock).toHaveBeenCalledWith('the-yard', 7)
    })

    // utils/ownLoading.js: the page's own loading picture, written into the shell by the server.
    describe('the page’s own loading picture', () => {
        const codePage = { projectMeta: { id: 'p1', title: 'P' }, presentationState: { mode: 'code', entryView: 'code', codeHtml: '<main>page</main>' }, entities: [] }
        const picture = () => document.getElementById('di-own-loading')
        const open = (answer) => {
            const frame = document.createElement('iframe')
            frame.id = 'di-own-loading'
            document.body.prepend(frame)
            if (answer instanceof Error) getProjectDocumentMock.mockRejectedValue(answer)
            else getProjectDocumentMock.mockImplementation(async () => ({ version: 1, document: await answer }))
            listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })
            return render(<PublicProjectViewer spaceId="main" projectId="p1" spaceLabel="Main" />)
        }
        const leaves = () => waitFor(() => expect(picture()?.className ?? 'done').toBe('done'))
        afterEach(() => { picture()?.remove(); window.history.replaceState(null, '', '/') })

        it('stands until the page’s frame has loaded, on the clean ?embed=1 link too', async () => {
            for (const query of ['', '?embed=1']) {
                window.history.replaceState(null, '', `/main${query}`)
                let answer
                const { container, unmount } = open(new Promise((resolve) => { answer = resolve }).then(() => codePage))
                await act(async () => { await new Promise((r) => setTimeout(r, 30)) })
                expect(picture().className, query).toBe('')
                // jsdom loads the page's frame by itself: what matters is that the
                // picture never goes before that frame is there
                const pageThere = []
                const watch = new MutationObserver(() => pageThere.push(Boolean(container.querySelector('iframe'))))
                watch.observe(picture(), { attributes: true, attributeFilter: ['class'] })
                await act(async () => { answer() })
                await waitFor(() => expect(container.querySelector('iframe')).not.toBeNull())
                fireEvent.load(container.querySelector('iframe'))
                await leaves()
                expect(pageThere, query).toEqual([true])
                watch.disconnect()
                unmount()
                picture()?.remove()
            }
        })

        it('leaves when there is an error to read', async () => {
            open(new Error('offline'))
            await leaves()
        })

        it('leaves when the project opens as a scene', async () => {
            open({ projectMeta: { id: 'p1', title: 'P' }, presentationState: { entryView: 'scene' }, entities: [{ id: 'e1', type: 'cube' }] })
            await leaves()
        })

        it('leaves at once on a ?preview=1 card, without waiting for the page', async () => {
            window.history.replaceState(null, '', '/main?preview=1')
            open(codePage)
            await leaves()
        })
    })

    // Owner, rigbuilder.7: the version switch's "Full" opened a project the space did not
    // hold and the page said only "Project not found." — no which, no where, no way back.
    it('says which project is missing from which space, with the way back, on a 404', async () => {
        const missing = Object.assign(new Error('Project not found.'), { status: 404 })
        getProjectDocumentMock.mockRejectedValue(missing)

        render(<PublicProjectViewer spaceId="molen" projectId="molen-hall-full" spaceLabel="molen" />)

        expect(await screen.findByText(/There is no project “molen-hall-full” in molen\./)).toBeTruthy()
        expect(screen.getByRole('link', { name: 'Open molen' }).getAttribute('href')).toBe('/molen')
        expect(screen.getByRole('link', { name: 'Everything in molen' }).getAttribute('href')).toMatch(/^\/molen\/projects$/)
        expect(screen.queryByText('Project not found.')).toBe(null)
    })

    it('keeps the plain message for any other failure', async () => {
        getProjectDocumentMock.mockRejectedValue(new Error('offline'))
        render(<PublicProjectViewer spaceId="molen" projectId="molen-hall" spaceLabel="molen" />)
        expect(await screen.findByText('offline')).toBeTruthy()
        expect(screen.queryByRole('link', { name: 'Open molen' })).toBe(null)
    })

    it('retries the snapshot instead of replaying the whole log when the document load failed', async () => {
        getProjectDocumentMock.mockRejectedValue(new Error('offline'))
        listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 7 })

        render(<PublicProjectViewer spaceId="camp" projectId="the-yard" spaceLabel="camp" />)

        await waitFor(() => {
            expect(syncState.connectArgs?.onReady).toEqual(expect.any(Function))
        })
        await waitFor(() => {
            expect(getProjectDocumentMock.mock.calls.length).toBeGreaterThan(0)
        })
        const loadsBefore = getProjectDocumentMock.mock.calls.length

        await act(async () => {
            await syncState.connectArgs.onReady()
        })

        // No document to apply ops onto -- the log would be fetched and thrown
        // away, which on the-yard is 3.97 MB.
        expect(listProjectOpsMock).not.toHaveBeenCalled()
        expect(getProjectDocumentMock.mock.calls.length).toBeGreaterThan(loadsBefore)
    })

})

describe('arrive walking', () => {
    it('enters walk mode when the arrive-walking flag is set and the room is walkable', async () => {
        window.sessionStorage.setItem('dii:arrive-walking', '1')
        getProjectDocumentMock.mockResolvedValue({
            version: 1,
            document: {
                projectMeta: { id: 'room-3', title: 'Room 3' },
                presentationState: { mode: 'scene', entryView: 'scene', codeHtml: '' },
                entities: [{
                    id: 'e-floor',
                    type: 'box',
                    name: 'Floor',
                    components: { transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] } }
                }]
            }
        })
        listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })

        render(<PublicProjectViewer spaceId="camp" projectId="room-3" spaceLabel="camp" />)

        await waitFor(() => {
            expect(screen.getByText('← View mode')).toBeInTheDocument()
        })
        expect(window.sessionStorage.getItem('dii:arrive-walking')).toBe(null)
    })
})

// The naming rule (docs/ai/vocabulary.md): a space's own name is what a
// visitor sees for it; a project's name shows only when the URL named that
// project. This page renders both shapes — the bare space's published front
// page, and the explicit /{space}/p/{project} link — and only the caller
// (SpaceSurfaceApp.jsx) knows which one a given render is.
describe('document title', () => {
    beforeEach(() => {
        document.title = 'di.iiii — public spaces on the open web'
    })
    afterEach(() => {
        document.title = 'di.iiii — public spaces on the open web'
    })

    it('names the space when the URL did not name a project', async () => {
        getProjectDocumentMock.mockResolvedValue({
            version: 1,
            document: {
                projectMeta: { id: 'front-page', title: 'Front Page' },
                presentationState: { mode: 'scene', entryView: 'scene', codeHtml: '' },
                entities: [{ id: 'e1', type: 'cube' }]
            }
        })
        listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })

        render(<PublicProjectViewer spaceId="camp" projectId="front-page" spaceLabel="Sample Camp" />)

        await waitFor(() => expect(document.title).toBe('Sample Camp — di.iiii'))
        // the project's own title never leaks into the tab on this branch
        expect(document.title).not.toContain('Front Page')
    })

    it('names the project, then the space, when the URL named the project', async () => {
        getProjectDocumentMock.mockResolvedValue({
            version: 1,
            document: {
                projectMeta: { id: 'sample-user-b2', title: 'Sample User B2' },
                presentationState: { mode: 'scene', entryView: 'scene', codeHtml: '' },
                entities: [{ id: 'e1', type: 'cube' }]
            }
        })
        listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })

        render(
            <PublicProjectViewer
                spaceId="wcc"
                projectId="sample-user-b2"
                spaceLabel="WCC Exhibition"
                showProjectInTitle
            />
        )

        await waitFor(() => expect(document.title).toBe('Sample User B2 — WCC Exhibition — di.iiii'))
    })

    it('leaves the tab title alone for the platform’s own space', async () => {
        getProjectDocumentMock.mockResolvedValue({
            version: 1,
            document: {
                projectMeta: { id: 'room', title: 'The Room' },
                presentationState: { mode: 'scene', entryView: 'scene', codeHtml: '' },
                entities: [{ id: 'e1', type: 'cube' }]
            }
        })
        listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })

        render(<PublicProjectViewer spaceId="main" projectId="room" spaceLabel="Home" spaceAddress="di-iiii" showProjectInTitle />)

        await screen.findByText('viewer-scene:scene')
        expect(document.title).toBe('di.iiii — public spaces on the open web')
    })

    // One name per space: the viewer is handed the word that was typed (/di-iiii) as spaceId, so the tab is asked of the
    // record's id (spaceRecordId). "di.iiii — di.iiii" was the tab on the platform's own space reached by its address.
    it('leaves the tab title alone for the platform\'s own space, reached by its address too', async () => {
        getProjectDocumentMock.mockResolvedValue({
            version: 1,
            document: {
                projectMeta: { id: 'room', title: 'The Room' },
                presentationState: { mode: 'scene', entryView: 'scene', codeHtml: '' },
                entities: [{ id: 'e1', type: 'cube' }]
            }
        })
        listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })

        const { unmount } = render(<PublicProjectViewer spaceId="di-iiii" projectId="room" spaceLabel="Home" spaceAddress="di-iiii" spaceRecordId="main" />)
        await screen.findByText('viewer-scene:scene')
        expect(document.title).toBe('di.iiii — public spaces on the open web')
        unmount()

        // and on a project the address named
        render(<PublicProjectViewer spaceId="di-iiii" projectId="room" spaceLabel="Home" spaceAddress="di-iiii" spaceRecordId="main" showProjectInTitle />)
        await screen.findByText('viewer-scene:scene')
        expect(document.title).toBe('di.iiii — public spaces on the open web')
    })

    it('names a space that has no name by its address', async () => {
        getProjectDocumentMock.mockResolvedValue({
            version: 1,
            document: {
                projectMeta: { id: 'room', title: 'The Room' },
                presentationState: { mode: 'scene', entryView: 'scene', codeHtml: '' },
                entities: [{ id: 'e1', type: 'cube' }]
            }
        })
        listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })

        render(<PublicProjectViewer spaceId="queerlab" projectId="room" spaceAddress="queer-lab" />)

        await waitFor(() => expect(document.title).toBe('queer-lab — di.iiii'))
    })
})
