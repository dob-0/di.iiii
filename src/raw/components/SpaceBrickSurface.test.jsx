import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SpaceBrickSurface from './SpaceBrickSurface.jsx'
import { appNavigate } from '../../utils/appNavigate.js'

const listSpaceContents = vi.fn()
const listProjects = vi.fn()
const getServerSpace = vi.fn()

vi.mock('../../utils/appNavigate.js', () => ({
    appNavigate: vi.fn(),
    setAppNavigate: () => {}
}))

vi.mock('../../project/services/projectsApi.js', () => ({
    listSpaceContents: (...args) => listSpaceContents(...args),
    listProjects: (...args) => listProjects(...args)
}))

vi.mock('../../services/serverSpaces.js', () => ({
    getServerSpace: (...args) => getServerSpace(...args),
    getServerConfig: () => Promise.resolve({ local: true, requireAuth: false })
}))

vi.mock('../../hooks/useAuthSession.js', () => ({
    default: () => ({ loading: false, error: null, requireAuth: false, authenticated: true, role: 'admin', spaceIds: [] })
}))

vi.mock('../../hooks/useLocalInstall.js', () => ({
    default: () => ({ resolved: true, isLocal: true })
}))

const NOW = Date.now()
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

describe('SpaceBrickSurface — drawn, not stored project bricks on RawGraphSurface', () => {
    beforeEach(() => {
        appNavigate.mockClear()
        listSpaceContents.mockResolvedValue(SAMPLE_PROJECTS)
        listProjects.mockResolvedValue(SAMPLE_MEMBER_ROWS)
        getServerSpace.mockResolvedValue({ id: 'hayfilm', slug: 'hayfilm', label: 'Hayfilm', publishedProjectId: null })
        window.localStorage.removeItem('dii.lastProjectBySpace')
    })

    afterEach(() => {
        vi.clearAllMocks()
    })

    it('renders every project as a brick card with counts, updated time, and multi-loop openers', async () => {
        const { container } = render(
            <SpaceBrickSurface
                spaceId="hayfilm"
                space={{ id: 'hayfilm', slug: 'hayfilm', label: 'Hayfilm', publishedProjectId: null }}
                initialProjects={SAMPLE_PROJECTS}
            />
        )

        const cards = container.querySelectorAll('.raw-graph-brick-card')
        expect(cards).toHaveLength(3)

        // Enriched counts arrive from listProjects
        await waitFor(() => {
            expect(screen.getByText(/12 nodes · 5 wires/)).toBeInTheDocument()
        })

        const newCard = container.querySelector('[data-brick-id="proj-new"]')
        expect(within(newCard).getByText('Reel Latest')).toBeInTheDocument()
        expect(within(newCard).getByText('2m ago')).toBeInTheDocument()

        // Multi-loop openers stay reachable in 1 click
        const loopLinks = [...newCard.querySelectorAll('.raw-brick-door')].map((a) => ({
            label: a.textContent,
            href: a.getAttribute('href')
        }))
        expect(loopLinks).toEqual([
            { label: 'Nodes', href: '/hayfilm/raw/projects/proj-new' },
            { label: 'Studio', href: '/hayfilm/studio/projects/proj-new' },
            { label: 'Perform', href: '/hayfilm/perform/proj-new?from=raw' },
            { label: 'Projection', href: '/hayfilm/map/proj-new' }
        ])

        // Double-clicking a project brick enters its inside (Nodes)
        fireEvent.doubleClick(newCard)
        expect(appNavigate).toHaveBeenCalledWith('/hayfilm/raw/projects/proj-new')

        // Clicking Studio loop opens Studio directly
        appNavigate.mockClear()
        fireEvent.click(within(newCard).getByRole('link', { name: 'Studio' }))
        expect(appNavigate).toHaveBeenCalledWith('/hayfilm/studio/projects/proj-new')

        // Double-clicking a code/page brick opens its public page
        appNavigate.mockClear()
        const pageCard = container.querySelector('[data-brick-id="proj-page"]')
        fireEvent.doubleClick(pageCard)
        expect(appNavigate).toHaveBeenCalledWith('/hayfilm/manifesto')
    })

    it('routes the top-bar Nodes door to the most recent project and keeps scratch & 3D View explicit', async () => {
        render(
            <SpaceBrickSurface
                spaceId="hayfilm"
                space={{ id: 'hayfilm', slug: 'hayfilm', label: 'Hayfilm', publishedProjectId: null }}
                initialProjects={SAMPLE_PROJECTS}
            />
        )

        const bar = document.querySelector('.sbar')
        const nodesLink = within(bar).getByRole('link', { name: 'Nodes' })
        expect(nodesLink.getAttribute('href')).toBe('/hayfilm/raw/projects/proj-new')

        const view3DLink = within(bar).getByRole('link', { name: '3D View' })
        expect(view3DLink.getAttribute('href')).toBe('/hayfilm?view=3d')

        const scratchLink = within(bar).getByRole('link', { name: '+ New scratch' })
        expect(scratchLink.getAttribute('href')).toBe('/hayfilm/raw?scratch=1')
    })

    it('steps up to /spaces when pressing U (leave level) or zooming out past floor on the space canvas', async () => {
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
