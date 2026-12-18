import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SpaceBrickSurface from './SpaceBrickSurface.jsx'
import { appNavigate } from '../../utils/appNavigate.js'

const listSpaceContents = vi.fn()
const listProjects = vi.fn()
const createProject = vi.fn()
const getServerSpace = vi.fn()
const listServerSpaces = vi.fn()
const createServerSpace = vi.fn()

vi.mock('../../utils/appNavigate.js', () => ({
    appNavigate: vi.fn(),
    setAppNavigate: () => {}
}))

vi.mock('../../project/services/projectsApi.js', () => ({
    listSpaceContents: (...args) => listSpaceContents(...args),
    listProjects: (...args) => listProjects(...args),
    createProject: (...args) => createProject(...args)
}))

vi.mock('../../services/serverSpaces.js', () => ({
    getServerSpace: (...args) => getServerSpace(...args),
    listServerSpaces: (...args) => listServerSpaces(...args),
    createServerSpace: (...args) => createServerSpace(...args),
    getServerConfig: () => Promise.resolve({ local: true, requireAuth: false })
}))

vi.mock('../../hooks/useAuthSession.js', () => ({
    default: () => ({ loading: false, error: null, requireAuth: false, authenticated: true, role: 'admin', spaceIds: [] })
}))

vi.mock('../../hooks/useLocalInstall.js', () => ({
    default: () => ({ resolved: true, isLocal: true })
}))

const NOW = Date.now()
const SAMPLE_SPACES = [
    { id: 'hayfilm', slug: 'hayfilm', label: 'Hayfilm', projectCount: 7, isPublic: false, lastTouchedAt: NOW - 60_000 },
    { id: 'reika', slug: 'reika', label: 'Reika', projectCount: 1, isPublic: false, lastTouchedAt: NOW - 3_600_000 }
]

const SAMPLE_PROJECTS = [
    { id: 'proj-old', slug: 'film-one', title: 'Film One', mode: 'scene', updatedAt: NOW - 7_200_000 },
    { id: 'proj-new', slug: 'reel-latest', title: 'Reel Latest', mode: 'scene', updatedAt: NOW - 120_000 },
    { id: 'proj-page', slug: 'manifesto', title: 'Manifesto', mode: 'code', updatedAt: NOW - 86_400_000 }
]

const SAMPLE_MEMBER_ROWS = [
    { id: 'proj-old', title: 'Film One', layers: { nodes: 4, objects: 2, things: 2 } },
    { id: 'proj-new', title: 'Reel Latest', layers: { nodes: 12, wires: 5 } },
    { id: 'proj-page', title: 'Manifesto', layers: { page: true, pageBytes: 4096 } }
]

describe('SpaceBrickSurface — unified native di.iiii bricks & SurfaceBar parity', () => {
    beforeEach(() => {
        appNavigate.mockClear()
        listSpaceContents.mockResolvedValue(SAMPLE_PROJECTS)
        listProjects.mockResolvedValue(SAMPLE_MEMBER_ROWS)
        getServerSpace.mockResolvedValue({ id: 'hayfilm', slug: 'hayfilm', label: 'Hayfilm', publishedProjectId: null })
        listServerSpaces.mockResolvedValue(SAMPLE_SPACES)
        window.localStorage.clear()
    })

    afterEach(() => {
        vi.clearAllMocks()
    })

    it('renders native brick cards with port rows, real counts only, and a focused Lens Dock on selection', async () => {
        const { container } = render(
            <SpaceBrickSurface
                spaceId="hayfilm"
                space={{ id: 'hayfilm', slug: 'hayfilm', label: 'Hayfilm', publishedProjectId: null }}
                initialProjects={SAMPLE_PROJECTS}
            />
        )

        const cards = container.querySelectorAll('.raw-graph-brick-card')
        expect(cards).toHaveLength(3)

        await waitFor(() => {
            expect(screen.getByText(/12 nodes · 5 wires/)).toBeInTheDocument()
        })

        const newCard = container.querySelector('[data-brick-id="proj-new"]')
        expect(within(newCard).getByText('Reel Latest')).toBeInTheDocument()
        expect(within(newCard).getByText('2m ago')).toBeInTheDocument()
        expect(newCard.querySelector('[data-brick-port="in"]')).toBeInTheDocument()
        expect(newCard.querySelector('[data-brick-port="out"]')).toBeInTheDocument()
        // no drawn mini-map: it was made up (N10462); the card says only its real counts
        expect(newCard.querySelector('.raw-brick-minimap')).toBeNull()

        // No button spam on idle cards; focused .raw-cell strip appears ONLY when selected
        expect(container.querySelector('.raw-brick-dock')).not.toBeInTheDocument()
        fireEvent.click(newCard)

        const dock = screen.getByRole('toolbar', { name: 'Lenses for Reel Latest' })
        expect(within(dock).getByRole('button', { name: /Dive In/ })).toBeInTheDocument()
        expect(within(dock).getByRole('link', { name: 'Studio' }).getAttribute('href')).toBe('/hayfilm/studio/projects/proj-new')
        expect(within(dock).getByRole('link', { name: 'Perform' }).getAttribute('href')).toBe('/hayfilm/perform/proj-new?from=raw')
        expect(within(dock).getByRole('link', { name: 'Projection' }).getAttribute('href')).toBe('/hayfilm/map/proj-new')

        // Double-clicking dives inside
        fireEvent.doubleClick(newCard)
        expect(appNavigate).toHaveBeenCalledWith('/hayfilm/raw/projects/proj-new')

        // Clicking Studio lens navigates directly
        appNavigate.mockClear()
        fireEvent.click(within(dock).getByRole('link', { name: 'Studio' }))
        expect(appNavigate).toHaveBeenCalledWith('/hayfilm/studio/projects/proj-new')

        // Double-clicking a code/page brick opens its public page
        appNavigate.mockClear()
        const pageCard = container.querySelector('[data-brick-id="proj-page"]')
        fireEvent.doubleClick(pageCard)
        expect(appNavigate).toHaveBeenCalledWith('/hayfilm/manifesto')
    })

    it('shares the exact same SurfaceBar + .raw-bar-tools .raw-cell chrome as RawEditor', async () => {
        render(
            <SpaceBrickSurface
                spaceId="hayfilm"
                space={{ id: 'hayfilm', slug: 'hayfilm', label: 'Hayfilm', publishedProjectId: null }}
                initialProjects={SAMPLE_PROJECTS}
            />
        )

        const bar = document.querySelector('.sbar')
        expect(bar).toBeInTheDocument()
        const tools = screen.getByTestId('brick-topbar-tools')
        expect(within(tools).getByRole('button', { name: '+ Brick' })).toBeInTheDocument()
        expect(within(tools).getByText('3 bricks')).toBeInTheDocument()
        expect(within(tools).getByRole('button', { name: '3D' })).toBeInTheDocument()
        expect(within(tools).getByRole('button', { name: 'Scratch' })).toBeInTheDocument()
    })

    it('renders Level 0 di.iiii root space bricks on the exact same canvas & SurfaceBar and supports adding multi-loop portals', async () => {
        const { container } = render(
            <SpaceBrickSurface level="root" initialSpaces={SAMPLE_SPACES} />
        )

        expect(screen.getByTestId('root-brick-surface')).toBeInTheDocument()
        const cards = container.querySelectorAll('.raw-graph-brick-card')
        expect(cards).toHaveLength(2)

        const hayfilmBrick = container.querySelector('[data-brick-id="hayfilm"]')
        expect(within(hayfilmBrick).getByText('Hayfilm')).toBeInTheDocument()
        expect(within(hayfilmBrick).getByText('7 bricks inside')).toBeInTheDocument()
        expect(hayfilmBrick.querySelector('.raw-brick-minimap')).toBeNull()

        // Double-clicking a space brick dives straight into that space
        fireEvent.doubleClick(hayfilmBrick)
        expect(appNavigate).toHaveBeenCalledWith('/hayfilm')

        // Opening + Brick lets the user add a multi-loop portal brick right onto the canvas
        fireEvent.click(screen.getByRole('button', { name: '+ Brick' }))
        fireEvent.click(screen.getByRole('button', { name: /Light Desk · Live/ }))
        expect(container.querySelectorAll('.raw-graph-brick-card')).toHaveLength(3)
    })

    it('steps up to /spaces when pressing U (leave level) on the space canvas', async () => {
        render(
            <SpaceBrickSurface
                spaceId="hayfilm"
                space={{ id: 'hayfilm', slug: 'hayfilm', label: 'Hayfilm', publishedProjectId: null }}
                initialProjects={SAMPLE_PROJECTS}
            />
        )

        const canvas = screen.getByRole('group', { name: 'Node canvas' })
        canvas.focus()
        fireEvent.keyDown(canvas, { key: 'u', code: 'KeyU' })
        expect(appNavigate).toHaveBeenCalledWith('/spaces')
    })
})
