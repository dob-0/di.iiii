import React from 'react'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import axe from 'axe-core'

// records the onPick every 2D/3D map was given, to prove its identity survives a poll (the 3D map is memoised on it)
const pickSeen = []
vi.mock('./MonitorMap.jsx', async (orig) => {
    const m = await orig()
    const R = await import('react')
    return { ...m, default: (props) => { pickSeen.push(props.onPick); return R.createElement(m.default, props) } }
})

vi.mock('../../services/serverSpaces.js', () => ({
    listServerSpaces: vi.fn(),
    createServerSpace: vi.fn(),
    updateServerSpace: vi.fn(),
    deleteServerSpace: vi.fn(),
    getSpaceFootprint: vi.fn(),
    restoreServerSpace: vi.fn(),
    purgeServerSpace: vi.fn(),
    getServerConfig: vi.fn(),
    getSweepReport: vi.fn(() => Promise.resolve({ due: [], log: [], horizonMs: 0 })),
    patchServerConfig: vi.fn(),
    getSpaceGithubLink: vi.fn(() => Promise.resolve(null)),
    connectSpaceGithub: vi.fn(() => Promise.resolve({ link: null, initialSync: null })),
    disconnectSpaceGithub: vi.fn(() => Promise.resolve()),
    getGithubAppInfo: vi.fn(() => Promise.resolve({ configured: false })),
    listGithubRepos: vi.fn(() => Promise.resolve({ configured: false, repos: [] }))
}))
vi.mock('../../project/services/projectsApi.js', () => ({
    listProjects: vi.fn(),
    createProject: vi.fn(),
    updateProject: vi.fn(),
    deleteProject: vi.fn()
}))
vi.mock('../../services/usersApi.js', () => ({
    listUsers: vi.fn(),
    updateUser: vi.fn()
}))
vi.mock('../../studio/utils/studioRouting.js', () => ({
    buildStudioHubPath: (s) => `/${s}/studio`,
    buildStudioProjectPath: (p, s) => `/${s}/studio/projects/${p}`,
    navigateToStudioPath: vi.fn()
}))
vi.mock('../../utils/spaceRouting.js', () => ({
    buildAppSpacePath: (s) => `/${s}`,
    buildVanityProjectPath: (s, p) => `/${s}/${p}`,
    buildPublicProjectPath: (s, p) => `/${s}/p/${p}`
}))

import AdminManageSection, { SweepSection } from './AdminManageSection.jsx'
import {
    getSweepReport,
    listServerSpaces,
    getServerConfig,
    updateServerSpace,
    getGithubAppInfo,
    listGithubRepos,
    connectSpaceGithub,
    deleteServerSpace,
    getSpaceFootprint
} from '../../services/serverSpaces.js'
import { listProjects, updateProject, deleteProject } from '../../project/services/projectsApi.js'
import { listUsers } from '../../services/usersApi.js'
import { navigateToStudioPath } from '../../studio/utils/studioRouting.js'

describe('AdminManageSection', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        // the tree tests run in the List tab; the default tab (Mixed) is covered by SpacesMixed.test.jsx
        window.localStorage.setItem('di.admin.spaces.view', 'list')
        listServerSpaces.mockResolvedValue([
            { id: 'main', label: 'Main Space', isPublic: true, isPermanent: true },
            { id: 'demo', label: 'Demo', isPublic: false, isPermanent: false }
        ])
        getServerConfig.mockResolvedValue({ defaultSpaceId: 'main', globalSpaceId: 'main' })
        listUsers.mockResolvedValue([])
        listProjects.mockResolvedValue([{ id: 'p1', title: 'First Project', spaceId: 'demo' }])
    })

    it('tabs read Mixed | List | 2D | 3D and Mixed is the default when nothing is stored', async () => {
        window.localStorage.removeItem('di.admin.spaces.view')
        const { container } = render(<AdminManageSection />)
        await screen.findByText('Spaces world')
        const tabs = [...container.querySelectorAll('[data-world-view]')].map((b) => b.getAttribute('data-world-view'))
        expect(tabs).toEqual(['mixed', 'list', '2d', '3d'])
        expect(container.querySelector('[data-world-view="mixed"]').getAttribute('aria-pressed')).toBe('true')
        expect(container.querySelector('[data-spaces-mixed]')).toBeTruthy()
    })

    it('renders the spaces tree and root overview', async () => {
        render(<AdminManageSection />)
        expect(await screen.findByText('Main Space')).toBeTruthy()
        expect(screen.getByText('Demo')).toBeTruthy()
        // root overview is shown by default with the create-space affordance
        expect(screen.getByRole('button', { name: 'Create space' })).toBeTruthy()
    })

    // Regression guard: the no-code GitHub flow is one pick — selecting a repo
    // from the dropdown connects immediately (project pre-selected), no extra
    // Connect click.
    it('connects a repo on dropdown pick with no separate Connect click', async () => {
        getGithubAppInfo.mockResolvedValue({ configured: true, name: 'di.iiii', installUrl: 'https://github.com/apps/dii/installations/new' })
        listGithubRepos.mockResolvedValue({ configured: true, repos: [{ owner: 'dob-0', repo: 'br_id_ge', fullName: 'dob-0/br_id_ge', private: false }] })
        connectSpaceGithub.mockResolvedValue({ link: { owner: 'dob-0', repo: 'br_id_ge', projectId: 'p1' }, initialSync: { bytes: 42, ref: 'main' } })

        render(<AdminManageSection />)
        fireEvent.click(await screen.findByText('Demo'))

        // the repo picker is the combobox whose first option invites a pick
        await screen.findAllByRole('combobox')
        const repoPicker = (await screen.findAllByRole('combobox')).find((el) =>
            el.querySelector('option')?.textContent.includes('Pick a repository'))
        expect(repoPicker).toBeTruthy()
        fireEvent.change(repoPicker, { target: { value: 'dob-0/br_id_ge' } })

        await waitFor(() => expect(connectSpaceGithub).toHaveBeenCalledWith('demo', expect.objectContaining({
            owner: 'dob-0', repo: 'br_id_ge', projectId: 'p1'
        })))
        expect(await screen.findByText('dob-0/br_id_ge')).toBeTruthy()
    })

    // Regression guard: ownership used to be write-once, set only from the
    // session that created the space. Every repo-synced space is provisioned
    // over an API token, so they all arrived ownerless with no way to adopt
    // them — and each owner-gated action fell back to a platform admin.
    it('names the missing owner and hands a space over in one click', async () => {
        listUsers.mockResolvedValue([
            { id: 'u-sample-user-b', displayName: 'Sample User B', role: 'editor', spaces: [] }
        ])
        render(<AdminManageSection />)
        fireEvent.click(await screen.findByText('Demo'))

        expect(await screen.findByText('No owner — only an admin can manage this space')).toBeTruthy()

        fireEvent.click(await screen.findByRole('button', { name: 'Make owner' }))
        await waitFor(() => expect(updateServerSpace).toHaveBeenCalledWith('demo', { ownerUserId: 'u-sample-user-b' }))
    })

    it('lazy-loads a space\'s projects when selected', async () => {
        render(<AdminManageSection />)
        const spaceRow = await screen.findByText('Demo')
        expect(listProjects).not.toHaveBeenCalled()
        fireEvent.click(spaceRow)
        await waitFor(() => expect(listProjects).toHaveBeenCalledWith('demo'))
        // appears in both the tree leaf and the space detail's project list
        expect((await screen.findAllByText('First Project')).length).toBeGreaterThan(0)
    })

    // Regression guard: "Open in Studio" must build the link from the
    // project's own spaceId, not the async-loaded `spaces` list lookup —
    // using the latter could resolve to null/stale mid-load and silently
    // drop the space segment, sending the direct link to the wrong space.
    it('opens a project in Studio using the project\'s own spaceId', async () => {
        render(<AdminManageSection />)
        fireEvent.click(await screen.findByText('Demo'))
        const projectLinks = await screen.findAllByText('First Project')
        fireEvent.click(projectLinks[0])

        const openButton = await screen.findByRole('button', { name: 'Open in Studio' })
        fireEvent.click(openButton)

        expect(navigateToStudioPath).toHaveBeenCalledWith('/demo/studio/projects/p1')
    })

    // docs/architecture/SPEC_space_urls_and_portability.md — vanity slugs.
    it('sets a project\'s public link (slug) independently from renaming its title', async () => {
        updateProject.mockResolvedValue({ id: 'p1', title: 'First Project', spaceId: 'demo', slug: 'artistplace' })
        render(<AdminManageSection />)
        fireEvent.click(await screen.findByText('Demo'))
        const projectLinks = await screen.findAllByText('First Project')
        fireEvent.click(projectLinks[0])

        fireEvent.click(await screen.findByRole('button', { name: 'Edit public link' }))
        const input = screen.getByRole('textbox')
        fireEvent.change(input, { target: { value: 'artistplace' } })
        fireEvent.click(screen.getByRole('button', { name: 'Save' }))

        await waitFor(() => expect(updateProject).toHaveBeenCalledWith('p1', { slug: 'artistplace' }))
        // Title must not have been touched by the slug-only edit.
        expect(updateProject).not.toHaveBeenCalledWith('p1', expect.objectContaining({ title: expect.anything() }))
    })

    // Regression test for audit batch 2: project ids are minted from the title
    // with no reserved-word check, so a project titled "Studio" gets id
    // "studio" — and putting a raw id in the vanity slot produced
    // /demo/studio, which the router sends to the Studio hub, not the project.
    // Only a real slug is safe there; ProjectSwitcher already did this.
    it('uses the stable /p/{id} public link when a project has no slug', async () => {
        listProjects.mockResolvedValue([{ id: 'studio', title: 'Studio', spaceId: 'demo' }])
        render(<AdminManageSection />)
        fireEvent.click(await screen.findByText('Demo'))
        fireEvent.click((await screen.findAllByText('Studio'))[0])

        expect(await screen.findByText('/demo/p/studio')).toBeTruthy()
        expect(screen.queryByText('/demo/studio')).toBeNull()
    })

    it('uses the vanity link once a slug is set', async () => {
        listProjects.mockResolvedValue([{ id: 'studio', title: 'Studio', spaceId: 'demo', slug: 'artistplace' }])
        render(<AdminManageSection />)
        fireEvent.click(await screen.findByText('Demo'))
        fireEvent.click((await screen.findAllByText('Studio'))[0])

        expect(await screen.findByText('/demo/artistplace')).toBeTruthy()
    })

    // Audit 2026-10-21 A1 (axe `label`, critical, measured in Chromium on /admin):
    // the rename and public-link fields had no name — no label, no placeholder for
    // a rename — so a screen reader announced "edit text" and nothing else.
    it('names every field it opens, for space and project alike (axe label rule)', async () => {
        const run = async (container) => (await axe.run(container, { runOnly: ['label'] })).violations
        const { container } = render(<AdminManageSection />)
        fireEvent.click(await screen.findByText('Demo'))
        for (const edit of ['Rename', 'Edit public link']) {
            fireEvent.click(await screen.findByRole('button', { name: edit }))
            expect(await run(container)).toEqual([])
            fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
        }
        expect(screen.getByRole('button', { name: 'Rename' })).toBeTruthy()
        fireEvent.click((await screen.findAllByText('First Project'))[0])
        for (const edit of ['Rename', 'Edit public link']) {
            fireEvent.click(await screen.findByRole('button', { name: edit }))
            expect(await run(container)).toEqual([])
            fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
        }
    })

    // Audit 2026-10-21 A2 (axe `nested-interactive`, serious ×4 in Chromium): the
    // caret was a role=button inside the row's button, and it was the only way to
    // close a space — a keyboard could open one and never close it again.
    it('opens and closes a space from the row itself, with no button inside a button', async () => {
        const { container } = render(<AdminManageSection />)
        const row = (await screen.findByText('Demo')).closest('button')
        expect(row.getAttribute('aria-expanded')).toBe('false')
        fireEvent.click(row)
        await waitFor(() => expect(row.getAttribute('aria-expanded')).toBe('true'))
        fireEvent.click(row)
        expect(row.getAttribute('aria-expanded')).toBe('false')
        expect((await axe.run(container, { runOnly: ['nested-interactive'] })).violations).toEqual([])
    })

    // Regression guards (PR #1309 review, 2026-11-19): the live poll.
    const poll = () => act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    it('a failed people poll keeps the last list and says it is old; only a 403 clears it', async () => {
        listUsers.mockResolvedValue([{ id: 'u1', displayName: 'Ana', role: 'editor', spaces: ['demo'] }])
        render(<AdminManageSection />)
        await screen.findByText('Demo')
        await waitFor(() => expect(listUsers).toHaveBeenCalledTimes(1))
        listUsers.mockRejectedValueOnce(Object.assign(new Error('offline'), { status: 0 }))
        await poll()
        await screen.findByText(/people list old/)
        listUsers.mockRejectedValueOnce(Object.assign(new Error('no'), { status: 403 }))
        await poll()
        await waitFor(() => expect(screen.queryByText(/people list old/)).toBeNull())
    })

    it('a slow older poll never overwrites a newer one', async () => {
        render(<AdminManageSection />)
        await screen.findByText('Demo')
        let late
        listServerSpaces.mockReturnValueOnce(new Promise((r) => { late = r }))
        await poll() // slow, older
        listServerSpaces.mockResolvedValueOnce([{ id: 'main', label: 'Main Space', isPublic: true, isPermanent: true }])
        await poll() // newer, answers first
        await waitFor(() => expect(screen.queryByText('Demo')).toBeNull())
        await act(async () => { late([{ id: 'main', label: 'Main Space' }, { id: 'demo', label: 'Demo' }]) })
        expect(screen.queryByText('Demo')).toBeNull()
    })

    it('an answer that arrives after unmount is dropped quietly', async () => {
        const err = vi.spyOn(console, 'error').mockImplementation(() => {})
        const { unmount } = render(<AdminManageSection />)
        await screen.findByText('Demo')
        let late
        listServerSpaces.mockReturnValueOnce(new Promise((r) => { late = r }))
        await poll()
        unmount()
        await act(async () => { late([]) })
        expect(err).not.toHaveBeenCalled()
        err.mockRestore()
    })

    it('a selected space that vanishes resets to the overview with a one-line note', async () => {
        render(<AdminManageSection />)
        fireEvent.click(await screen.findByText('Demo'))
        await waitFor(() => expect(screen.getAllByText('Demo').length).toBeGreaterThan(0))
        listServerSpaces.mockResolvedValue([{ id: 'main', label: 'Main Space', isPublic: true, isPermanent: true }])
        await poll()
        await waitFor(() => expect(document.querySelector('[data-gone-note]').textContent).toMatch(/That space is gone/))
    })

    it('pickNode keeps one identity across polls so the memoised map is not redrawn', async () => {
        window.localStorage.setItem('di.admin.spaces.view', '2d')
        render(<AdminManageSection />)
        await screen.findByText('Spaces world')
        await waitFor(() => expect(pickSeen.length).toBeGreaterThan(0))
        const first = pickSeen[pickSeen.length - 1]
        listServerSpaces.mockResolvedValue([{ id: 'main', label: 'Main Space', isPublic: true, isPermanent: true }, { id: 'demo', label: 'Demo renamed', isPublic: false }])
        await poll()
        await waitFor(() => expect(document.body.textContent).toContain('Demo renamed'))
        expect(pickSeen[pickSeen.length - 1]).toBe(first)
        expect(new Set(pickSeen).size).toBe(1)
    })

    // Regression guard (admin MdiD, 2026-11-18): Spaces and users has List | 2D | 3D; the map and the list share one selection.
    it('shows the spaces world in 2D, and a node click selects the same space the list shows', async () => {
        listUsers.mockResolvedValue([{ id: 'u1', displayName: 'Ana', role: 'editor', spaces: ['demo'] }])
        const { container } = render(<AdminManageSection />)
        await screen.findByText('Demo')
        expect(screen.getByRole('group', { name: 'Spaces view' })).toBeTruthy(); fireEvent.click(container.querySelector('[data-world-view="2d"]'))
        expect(container.querySelector('[data-map-node="space:demo"]')).toBeTruthy()
        expect(container.querySelector('[data-map-node="person:u1"]')).toBeTruthy()
        expect(screen.getByText(/Live · updated/)).toBeTruthy()
        fireEvent.click(container.querySelector('[data-map-node="space:demo"]'))
        await waitFor(() => expect(container.querySelector('[data-map-node="space:demo"]').getAttribute('aria-pressed')).toBe('true'))
        fireEvent.click(container.querySelector('[data-world-view="list"]'))
        await waitFor(() => expect(container.querySelector('.preferences-tree-row.is-child.is-selected')).toBeTruthy())
        expect(container.querySelector('.preferences-tree-row.is-selected').textContent).toContain('Demo')
    })
})

describe('SweepSection', () => {
    it('shows each space coming due, the day, and what the sweep will do to it', async () => {
        const day = Date.UTC(2026, 10, 6)
        getSweepReport.mockResolvedValueOnce({
            horizonMs: 14 * 24 * 60 * 60 * 1000,
            due: [
                { spaceId: 'old-room', owner: 'none', dueAt: day, action: 'trash', reason: 'idle 31 days' },
                { spaceId: 'gallery', owner: 'user-2', dueAt: day, action: 'skip', reason: 'published' }
            ],
            log: [{ at: day, spaceId: 'sandbox-x', action: 'trashed', reason: 'idle 8 days', owner: 'guest' }]
        })
        render(<SweepSection />)
        expect(await screen.findByText('old-room · none')).toBeInTheDocument()
        expect(screen.getByText('2026-11-06 · trash (idle 31 days)')).toBeInTheDocument()
        expect(screen.getByText('2026-11-06 · keep (published)')).toBeInTheDocument()
        expect(screen.getByText('2026-11-06 trashed sandbox-x')).toBeInTheDocument()
        expect(screen.getByText('Idle spaces the sweep reaches in the next 14 days')).toBeInTheDocument()
    })

    it('says so when nothing comes due', async () => {
        render(<SweepSection />)
        expect(await screen.findByText('Nothing comes due in the next 14 days.')).toBeInTheDocument()
    })
})

// 2026-10-28 (UX S04, F107): the admin Directory deleted a space through a
// browser confirm with its own wording, while the Spaces page had a box that
// names what goes. Both now open the same box (SpaceTrash.jsx useSpaceDelete).
describe('AdminManageSection delete', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        listServerSpaces.mockResolvedValue([
            { id: 'main', label: 'Main Space', isPublic: true, isPermanent: true },
            { id: 'demo', label: 'Demo', isPublic: false, isPermanent: false }
        ])
        getServerConfig.mockResolvedValue({ defaultSpaceId: 'main', globalSpaceId: 'main' })
        listUsers.mockResolvedValue([])
        listProjects.mockResolvedValue([{ id: 'p1', title: 'First Project', spaceId: 'demo' }])
    })

    it('a space opens the same delete box as the Spaces page, with the 30 days in the Trash', async () => {
        getSpaceFootprint.mockResolvedValue({ projects: 1, bytes: 1024, protected: null, holdMs: 30 * 24 * 3600 * 1000 })
        deleteServerSpace.mockResolvedValue({ ok: true, trashed: true, projects: 1 })
        const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
        try {
            render(<AdminManageSection />)
            fireEvent.click(await screen.findByText('Demo'))
            fireEvent.click(await screen.findByRole('button', { name: 'Delete' }))
            const dialog = await screen.findByRole('dialog')
            expect(dialog.textContent).toContain('Delete the space “Demo”?')
            await waitFor(() => expect(dialog.textContent).toContain('Trash for 30 days'))
            expect(confirmSpy).not.toHaveBeenCalled()
            expect(deleteServerSpace).not.toHaveBeenCalled()
            fireEvent.click(screen.getByRole('button', { name: 'Move to Trash' }))
            await waitFor(() => expect(deleteServerSpace).toHaveBeenCalledWith('demo'))
            expect(await screen.findByText('“Demo” is in the Trash for 30 days.')).toBeTruthy()
        } finally {
            confirmSpy.mockRestore()
        }
    })

    it('the delete box takes the keyboard: focus starts on Cancel, Escape closes it and gives focus back', async () => {
        getSpaceFootprint.mockResolvedValue({ projects: 1, bytes: 1024, protected: null, holdMs: 30 * 24 * 3600 * 1000 })
        render(<AdminManageSection />)
        fireEvent.click(await screen.findByText('Demo'))
        const opener = await screen.findByRole('button', { name: 'Delete' })
        opener.focus()
        fireEvent.click(opener)
        await screen.findByRole('dialog')
        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }))
        fireEvent.keyDown(window, { key: 'Escape' })
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
        expect(document.activeElement).toBe(opener)
        expect(deleteServerSpace).not.toHaveBeenCalled()
    })

    it('a project asks in the di.iiii question box, not a browser confirm', async () => {
        const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
        try {
            render(<AdminManageSection />)
            fireEvent.click(await screen.findByText('Demo'))
            fireEvent.click((await screen.findAllByText('First Project'))[0])
            fireEvent.click(await screen.findByRole('button', { name: 'Delete' }))
            const question = await screen.findByRole('alertdialog')
            expect(question.textContent).toContain('trash for 30 days')
            expect(confirmSpy).not.toHaveBeenCalled()
            fireEvent.click(screen.getByRole('button', { name: 'Move to trash' }))
            await waitFor(() => expect(deleteProject).toHaveBeenCalledWith('p1'))
        } finally {
            confirmSpy.mockRestore()
        }
    })
})
