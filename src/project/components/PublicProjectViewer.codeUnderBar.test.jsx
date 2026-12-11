import { useEffect } from 'react'
import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PublicProjectViewer from './PublicProjectViewer.jsx'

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

// A code page under the floating bar (owner N9155, 2026-12-11): on an install the site bar floats on the top edge;
// a code page cannot read --sbar-h, so its window must start under the bar, never behind it. Hosted, embedded
// and preview views draw no bar and keep the whole window.
const local = vi.hoisted(() => ({ isLocal: true }))
vi.mock('../../hooks/useLocalInstall.js', () => ({ default: () => ({ resolved: true, isLocal: local.isLocal }) }))

const codeDoc = {
    version: 1,
    document: {
        projectMeta: { id: 'page', title: 'A page' },
        presentationState: { mode: 'code', entryView: 'code', codeHtml: '<h1>top line</h1>' },
        entities: []
    }
}

describe('a code page and the floating bar', () => {
    afterEach(() => { local.isLocal = true; window.history.replaceState(null, '', '/') })

    it('starts under the bar on an install, and the window still ends at the screen bottom', async () => {
        getProjectDocumentMock.mockResolvedValue(codeDoc)
        listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })
        const { container } = render(<PublicProjectViewer spaceId="main" projectId="page" spaceLabel="Main Space" />)
        const frame = await screen.findByTitle('Main Space')
        expect(container.querySelector('.sbar--float')).not.toBeNull()
        expect(frame.style.marginTop).toBe('var(--sbar-h, 38px)')
        expect(frame.style.height).toBe('calc(100dvh - var(--sbar-h, 38px))')
    })

    it('keeps the whole window where no bar is drawn: hosted, inside another page (?embed=1), a card preview (?preview=1)', async () => {
        for (const [isLocal, url] of [[false, '/main'], [true, '/main?embed=1'], [true, '/main?preview=1']]) {
            local.isLocal = isLocal
            window.history.replaceState(null, '', url)
            getProjectDocumentMock.mockResolvedValue(codeDoc)
            listProjectOpsMock.mockResolvedValue({ ops: [], latestVersion: 1 })
            const { container, unmount } = render(<PublicProjectViewer spaceId="main" projectId="page" spaceLabel="Main Space" />)
            const frame = await screen.findByTitle('Main Space')
            expect(container.querySelector('.sbar--float')).toBeNull()
            expect(frame.style.marginTop).toBe('0px')
            expect(frame.style.height).toBe('calc(100dvh - 0px)')
            unmount()
        }
    })
})
