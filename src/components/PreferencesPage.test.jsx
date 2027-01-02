/* global __APP_VERSION__ */
import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PreferencesPage from './PreferencesPage.jsx'
import {
    ActionsContext,
    SceneContext,
    SceneSettingsContext,
    SpacesContext,
    SyncContext,
    UiContext,
    XrContext
} from '../contexts/AppContexts.js'

vi.mock('../hooks/useRuntimeConsole.js', () => ({
    useRuntimeConsole: () => ({
        entries: [
            {
                id: 'log-1',
                timestamp: '2026-04-07T06:00:00.000Z',
                level: 'info',
                message: 'boot complete'
            },
            {
                id: 'log-2',
                timestamp: '2026-04-07T06:05:00.000Z',
                level: 'warn',
                message: 'socket jitter detected'
            }
        ],
        clearEntries: vi.fn()
    })
}))

vi.mock('../hooks/useStatusItems.js', () => ({
    useStatusItems: () => ([
        {
            key: 'socket',
            label: 'Socket',
            detail: 'connected',
            percent: 100
        }
    ])
}))

afterEach(() => {
    vi.restoreAllMocks()
})

function renderPreferencesPage() {
    const objects = [
        {
            id: 'obj-1',
            name: 'Hero Totem',
            type: 'mesh',
            position: [1, 2, 3],
            rotation: [0, 0, 0],
            scale: [1, 1, 1],
            isVisible: true
        },
        {
            id: 'obj-2',
            name: 'Light Ring',
            type: 'light',
            position: [4, 1, -2],
            rotation: [0, 0, 0],
            scale: [1, 1, 1],
            isVisible: false
        }
    ]

    return render(
        <SceneContext.Provider value={{
            objects,
            selectedObjectId: 'obj-1',
            selectedObjectIds: ['obj-1'],
            sceneVersion: 12
        }}
        >
            <SceneSettingsContext.Provider value={{
                backgroundColor: '#05070b',
                gridSize: 20,
                ambientLight: { color: '#ffffff', intensity: 0.8 },
                directionalLight: { color: '#ffffff', intensity: 1.1 },
                cameraSettings: { orthographic: false },
                renderSettings: { shadows: true, antialias: true },
                gridAppearance: { fadeDistance: 42 },
                transformSnaps: { translation: 0.1 }
            }}
            >
                <UiContext.Provider value={{
                    isUiVisible: true,
                    uiDefaultVisible: true,
                    interactionMode: 'edit',
                    isSelectionLocked: false,
                    isAdminMode: true,
                    isViewPanelVisible: true,
                    setIsViewPanelVisible: vi.fn(),
                    isWorldPanelVisible: false,
                    setIsWorldPanelVisible: vi.fn(),
                    isMediaPanelVisible: false,
                    setIsMediaPanelVisible: vi.fn(),
                    isAssetPanelVisible: false,
                    setIsAssetPanelVisible: vi.fn(),
                    isOutlinerPanelVisible: true,
                    setIsOutlinerPanelVisible: vi.fn(),
                    isSpacesPanelVisible: true,
                    setIsSpacesPanelVisible: vi.fn(),
                    setIsUiVisible: vi.fn(),
                    toggleUiDefaultVisible: vi.fn(),
                    toggleInteractionMode: vi.fn(),
                    setIsSelectionLocked: vi.fn(),
                    setIsAdminMode: vi.fn()
                }}
                >
                    <SyncContext.Provider value={{
                        spaceId: 'main',
                        displayName: 'Operator',
                        setDisplayName: vi.fn(),
                        effectiveDisplayName: 'Operator',
                        isSocketConnected: true,
                        isSceneStreamConnected: true,
                        sceneStreamState: 'streaming',
                        sceneStreamError: '',
                        participantRoster: [{ socketId: 'sock-1', displayName: 'Operator', isSelf: true, sessionTail: '1234' }],
                        collaborators: [{ socketId: 'sock-1' }],
                        liveSyncFeatureEnabled: true,
                        isLiveSyncEnabled: true,
                        canPublishToServer: true,
                        supportsServerSpaces: true,
                        isReadOnly: false,
                        serverSyncInfo: { label: 'Up to date', ts: '2026-04-07T06:05:00.000Z' },
                        isOfflineMode: false,
                        canSyncServerScene: true,
                        shouldSyncServerScene: true,
                        setOfflineMode: vi.fn(),
                        setIsLiveSyncEnabled: vi.fn(),
                        isStatusPanelVisible: false,
                        setIsStatusPanelVisible: vi.fn()
                    }}
                    >
                        <SpacesContext.Provider value={{
                            spaces: [{ id: 'main', label: 'Main Space', isPermanent: true, allowEdits: true }]
                        }}
                        >
                            <ActionsContext.Provider value={{
                                selectObject: vi.fn(),
                                handleCopySpaceLink: vi.fn(),
                                handleReloadFromServer: vi.fn(),
                                handlePublishToServer: vi.fn(),
                                handleToggleSpaceEditLock: vi.fn()
                            }}
                            >
                                <XrContext.Provider value={{
                                    getXrDiagnosticsSnapshot: () => ({
                                        support: { ar: true, vr: false },
                                        environment: { secureContext: true, visibilityState: 'visible' }
                                    }),
                                    showXrDiagnostics: vi.fn()
                                }}
                                >
                                    <PreferencesPage onNavigateToEditor={vi.fn()} />
                                </XrContext.Provider>
                            </ActionsContext.Provider>
                        </SpacesContext.Provider>
                    </SyncContext.Provider>
                </UiContext.Provider>
            </SceneSettingsContext.Provider>
        </SceneContext.Provider>
    )
}


describe('PreferencesPage', () => {
    it('the Monitor entry shows only after GET /api/monitor answered 200; a 404 hides it silently', async () => {
        window.location.hash = ''
        const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: false, status: 404, json: async () => ({}) })
        const hidden = renderPreferencesPage()
        await screen.findByRole('heading', { level: 1, name: 'Spaces and users' })
        await new Promise((r) => setTimeout(r, 50))
        expect(spy.mock.calls.filter(([url]) => String(url).endsWith('/api/monitor')).length).toBe(1)
        expect(screen.queryByRole('button', { name: /^Monitor/ })).toBeNull()
        hidden.unmount?.()
        spy.mockResolvedValue({ ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ panels: {} }), text: async () => '{}' })
        renderPreferencesPage()
        expect(await screen.findByRole('button', { name: /^Monitor/ })).toBeTruthy()
    })

    it('Tool ring is listed only where the ring answers; its own link always opens it and says why not', async () => {
        window.location.hash = ''
        const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, status: 200, json: async () => ({ ok: false, missing: true, said: 'The tool ring is not installed on this computer.' }) })
        const none = renderPreferencesPage()
        await waitFor(() => expect(spy.mock.calls.some(([url]) => String(url).endsWith('/api/monitor/ring'))).toBe(true))
        await act(async () => {})
        expect(screen.queryByRole('button', { name: 'Tool ring' })).toBeNull()
        none.unmount?.()
        window.location.hash = '#ring'
        const link = renderPreferencesPage()
        expect(await screen.findByText('The tool ring is not installed on this computer.')).toBeTruthy()
        link.unmount?.()
        window.location.hash = ''
        spy.mockImplementation(async (url) => (String(url).endsWith('/api/monitor/ring') ? { ok: true, status: 200, json: async () => ({ ok: true }) } : { ok: false, status: 404, json: async () => ({}) }))
        renderPreferencesPage()
        expect(await screen.findByRole('button', { name: 'Tool ring' })).toBeTruthy()
    })

    it('#monitor/chat/<id> and #monitor-full/chat/<id> open the Monitor on first load, and on a hash change', async () => {
        const ok = { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ panels: {} }), text: async () => '{}' }
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(ok)
        for (const hash of ['#monitor/chat/abc', '#monitor-full/chat/abc']) {
            window.location.hash = hash
            const view = renderPreferencesPage()
            expect(await screen.findByRole('heading', { level: 1, name: 'Monitor' })).toBeTruthy()
            view.unmount?.()
        }
        window.location.hash = ''
        renderPreferencesPage()
        await screen.findByRole('button', { name: /^Monitor/ })
        act(() => { window.location.hash = '#monitor/chat/xyz'; window.dispatchEvent(new HashChangeEvent('hashchange')) })
        expect(await screen.findByRole('heading', { level: 1, name: 'Monitor' })).toBeTruthy()
    })

    it('#monitor shows no Monitor text while the server has not answered, or on a 404; only a 200 mounts it', async () => {
        const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: false, status: 404, json: async () => ({}) })
        window.location.hash = '#monitor-full'
        const first = renderPreferencesPage()
        // pending or refused: the default admin section, nothing of the Monitor
        expect(screen.getByRole('heading', { level: 1, name: 'Spaces and users' })).toBeTruthy()
        await new Promise((r) => setTimeout(r, 50))
        expect(screen.queryByRole('heading', { level: 1, name: 'Monitor' })).toBeNull()
        expect(screen.queryByText(/lists machines and session titles/)).toBeNull()
        expect(screen.queryByText(/Only on the machine you are sitting at/)).toBeNull()
        first.unmount?.()
        spy.mockResolvedValue({ ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ panels: {} }), text: async () => '{}' })
        renderPreferencesPage()
        expect(await screen.findByRole('heading', { level: 1, name: 'Monitor' })).toBeTruthy()
        window.location.hash = '#nonsense'
        cleanup()
        renderPreferencesPage()
        expect(screen.getByRole('heading', { level: 1, name: 'Spaces and users' })).toBeTruthy()
        window.location.hash = ''
    })

    it('renders runtime build metadata and updates the node inspector when a node is selected', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue({
            ok: true,
            json: async () => ({
                mode: 'development',
                nodeVersion: 'v22.22.0',
                release: {
                    deployEnv: 'dev',
                    sourceRef: 'dev',
                    gitCommit: 'abcdef1234567890',
                    releaseId: 'cpanel-20260415-150000',
                    generatedAt: '2026-04-15T15:00:00.000Z'
                }
            })
        })

        renderPreferencesPage()

        // The admin UI is now section-tabbed (SECTIONS in PreferencesPage.jsx):
        // only the active section's modules are mounted, so each assertion below
        // navigates to its owning section first via the "Admin sections" nav.
        const nav = screen.getByRole('navigation', { name: 'Admin sections' })
        const gotoSection = (label) => fireEvent.click(within(nav).getByRole('button', { name: new RegExp(label) }))

        // System section — frontend build + backend release metadata.
        gotoSection('Log and settings')
        expect(await screen.findByText('Build / Release')).toBeInTheDocument()
        // The build's own version, not a literal. It was '0.2.0', which is what
        // package.json happened to say for three releases — so this assertion
        // was really testing that nobody had touched package.json, and it broke
        // the moment someone did.
        expect(screen.getByText(__APP_VERSION__)).toBeInTheDocument()
        expect(await screen.findByText('cpanel-20260415-150000')).toBeInTheDocument()
        expect(screen.getByText('abcdef1234567890')).toBeInTheDocument()

        const snapshotSection = screen.getByText('Session Snapshot').closest('section')
        expect(snapshotSection).toBeTruthy()
        expect(within(snapshotSection).getByText('/main/studio')).toBeInTheDocument()
        expect(within(snapshotSection).getByText('/main/raw/projects')).toBeInTheDocument()

        // Inspect section (topology + objects + session merged, 2026-08-08) —
        // clicking a node in the architecture map updates the inline Node
        // Inspector ("Node Inspector — <label>" after selection).
        gotoSection('This scene')
        const architectureSection = screen.getByText('System Architecture').closest('section')
        expect(architectureSection).toBeTruthy()

        // The node button renders kicker/label/status only; the latest log
        // message lives in `detail` (tooltip + inspector), so match on the label.
        const runtimeNode = within(architectureSection).getAllByRole('button').find((button) => (
            button.textContent?.includes('Runtime')
        ))
        expect(runtimeNode).toBeTruthy()
        fireEvent.click(runtimeNode)

        // Scope to the inspector itself — 'socket jitter detected' also appears in
        // the node button, so an unscoped match would be ambiguous.
        const inspector = screen.getByText(/Node Inspector — /).closest('.preferences-node-inspector')
        expect(inspector).toBeTruthy()
        expect(within(inspector).getByText('socket jitter detected')).toBeInTheDocument()
        expect(within(inspector).getByText('Copy Log')).toBeInTheDocument()

        // Object radar renders in the same Inspect section.
        expect(screen.getByText('Object Radar')).toBeInTheDocument()

        // Per-space route shortcuts, also under Inspect.
        const spacesHeading = screen.getAllByText('Spaces').find((node) => node.tagName === 'H2')
        expect(spacesHeading).toBeTruthy()
        const spacesSection = spacesHeading.closest('section')
        expect(spacesSection).toBeTruthy()
        expect(within(spacesSection).getByRole('button', { name: 'View live' })).toBeInTheDocument()
        expect(within(spacesSection).getByRole('button', { name: 'Projects' })).toBeInTheDocument()
        expect(within(spacesSection).getByRole('button', { name: 'Nodes' })).toBeInTheDocument()
        expect(within(spacesSection).getByRole('button', { name: 'Admin' })).toBeInTheDocument()
    })

})
