import React from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import SpaceHub, { resetSpaceCardPosters } from './SpaceHub.jsx'
import { PHONE_QUERY } from '../../hooks/usePhone.js'
import { SPACE_CARD_PREVIEWS_KEY } from '../utils/spaceCardMode.js'
import { navigateToStudioPath } from '../utils/studioRouting.js'
import { WORKS } from '../../works/works.js'

// Several tests here render the thirteen-card hub, which mounts thirteen preview
// iframes and waits for them to report; two of them already ask waitFor for 8s.
// vitest's own per-test budget is 5s, so on a loaded CI runner the test died
// before its waits could spend theirs and reported as a broken behaviour — red
// three times in one day, on three unrelated branches, passing alone every time.
// The budget belongs to the file, not to one test that happened to lose the race.
vi.setConfig({ testTimeout: 20000 })


const issueJoinCode = vi.fn()
const listServerSpaces = vi.fn()
const getServerConfig = vi.fn()
const updateServerSpace = vi.fn()
const deleteServerSpace = vi.fn()
const getApiAuthProviders = vi.fn()
const uploadServerAsset = vi.fn()
const purgeStaleSandboxes = vi.fn()
const listTrashedSpaces = vi.fn()
const getSpaceFootprint = vi.fn()
const restoreServerSpace = vi.fn()
const purgeServerSpace = vi.fn()

let authState
// Admin-only summary the hub's collapsed sandbox row renders from.
let sandboxSummary = null

vi.mock('../../sync/syncApi.js', async (importOriginal) => ({
    ...(await importOriginal()),
    issueJoinCode: (...args) => issueJoinCode(...args),
    revokeJoinCode: vi.fn()
}))

vi.mock('../../hooks/useAuthSession.js', () => ({
    default: () => authState,
    announceSessionChanged: () => {}
}))

vi.mock('../../services/serverSpaces.js', () => ({
    listServerSpaces: (...args) => listServerSpaces(...args),
    fetchServerSpacesIndex: async (...args) => ({
        spaces: await listServerSpaces(...args),
        sandboxSummary
    }),
    purgeStaleSandboxes: (...args) => purgeStaleSandboxes(...args),
    getServerConfig: (...args) => getServerConfig(...args),
    createServerSpace: vi.fn(),
    updateServerSpace: (...args) => updateServerSpace(...args),
    deleteServerSpace: (...args) => deleteServerSpace(...args),
    listTrashedSpaces: (...args) => listTrashedSpaces(...args),
    getSpaceFootprint: (...args) => getSpaceFootprint(...args),
    restoreServerSpace: (...args) => restoreServerSpace(...args),
    purgeServerSpace: (...args) => purgeServerSpace(...args),
    patchServerConfig: vi.fn(),
    uploadServerAsset: (...args) => uploadServerAsset(...args),
    getServerSpaceAssetUrl: (spaceId, assetId) => `/serverXR/api/spaces/${spaceId}/assets/${assetId}`,
    // GithubSyncSection (rendered on demand from a card) uses these.
    getSpaceGithubLink: () => Promise.resolve(null),
    connectSpaceGithub: vi.fn(),
    disconnectSpaceGithub: vi.fn(),
    getGithubAppInfo: () => Promise.resolve({ configured: false }),
    listGithubRepos: () => Promise.resolve({ repos: [] }),
    listSpaceInvites: (...args) => listSpaceInvites(...args),
    revokeSpaceInvite: (...args) => revokeSpaceInvite(...args),
    listSpaceSnapshots: (...args) => listSpaceSnapshots(...args),
    listSpaceChanges: (...args) => listSpaceChanges(...args),
    restoreSpaceSnapshot: vi.fn()
}))
const listSpaceSnapshots = vi.fn()
const listSpaceChanges = vi.fn()
const listSpaceInvites = vi.fn()
const revokeSpaceInvite = vi.fn()

const probeLightingDesk = vi.fn()

// The lighting desk only exists on an install running on the artist's own
// machine, so the row that leads to it is drawn from an answer, not a flag.
vi.mock('../../map/lightingLink.js', () => ({
    lightingDeskPath: () => '/light/',
    probeLightingDesk: (...args) => probeLightingDesk(...args)
}))

// Door project titles, by id. Empty unless a test sets them.
let projectTitlesById = {}

vi.mock('../../project/services/projectsApi.js', () => ({
    listProjects: () => Promise.resolve([]),
    getProject: (id) => Promise.resolve(projectTitlesById[id] ? { project: { id, title: projectTitlesById[id] } } : null),
    updateProject: vi.fn()
}))

// The home doors are the one thing on this page that calls the client by itself.
const apiFetch = vi.fn()
vi.mock('../../services/apiClient.js', () => ({
    hasServerApi: false,
    apiFetch: (...args) => apiFetch(...args),
    getApiAuthProviders: (...args) => getApiAuthProviders(...args),
    getOAuthUrl: (provider) => `/serverXR/api/auth/${provider}`
}))

vi.mock('../utils/studioRouting.js', () => ({
    buildStudioHubPath: (spaceId) => `/${spaceId || ''}/studio`,
    buildStudioOrdersPath: (spaceId) => `/${spaceId}/studio/orders`,
    navigateToStudioPath: vi.fn()
}))

const mockAppNavigate = vi.fn()
// A card goes through the entry transition (components/entryTransition), which
// navigates once the cover is up. What these tests hold is WHERE a card goes —
// the editor or the live view — so the transition is reduced to its href.
const mockEnter = vi.fn()
vi.mock('../../components/entryTransition/entryTransition.js', () => ({
    enterFromElement: (event, href) => mockEnter(href)
}))

vi.mock('../../utils/appNavigate.js', () => ({
    appNavigate: (...args) => mockAppNavigate(...args)
}))

// SpaceConstellation is a react-three-fiber Canvas -- irrelevant to what
// SpaceHub hands it. Stubbed to a plain list of the space ids it received, so
// a test can check Map's input without paying for a WebGL render.
vi.mock('./SpaceConstellation.jsx', () => ({
    default: ({ spaces }) => (
        <div data-testid="mock-constellation">
            {spaces.map(s => <span key={s.id}>{s.id}</span>)}
        </div>
    )
}))

// A card is found by the space it belongs to, not by printed text: since the
// one-name rule (utils/spaceNames.js) a card no longer prints its id at all.
const cardOf = (spaceId) => document.querySelector(`.ssh-space-card[data-space-id="${spaceId}"]`)
const rowOf = (spaceId) => document.querySelector(`.ssh-list-row[data-space-id="${spaceId}"]`)
const findCard = (spaceId) => waitFor(() => {
    const card = cardOf(spaceId)
    if (!card) throw new Error(`no card for ${spaceId}`)
    return card
})

const cardActionsFor = (spaceId) => {
    const card = cardOf(spaceId)
    return [...card.querySelectorAll('.ssh-card-btn')].map((btn) => btn.textContent)
}

// A resting card shows one button ("Manage"); the management row is behind it.
// Open it first, the way a person does, then read the actions.
const openManageFor = (spaceId) => {
    const card = cardOf(spaceId)
    const toggle = [...card.querySelectorAll('.ssh-card-btn')].find((b) => b.textContent === 'Manage')
    if (toggle) fireEvent.click(toggle)
    return card
}

describe('SpaceHub', () => {
    beforeEach(() => {
        listServerSpaces.mockReset()
        getServerConfig.mockReset()
        getServerConfig.mockResolvedValue({})
        getApiAuthProviders.mockReset()
        apiFetch.mockReset()
        apiFetch.mockResolvedValue({ doors: [{ id: 'd1', name: 'Lamp', address: 'http://192.0.2.5:8080/' }] })
        mockAppNavigate.mockReset()
        mockEnter.mockReset()
        updateServerSpace.mockReset()
        uploadServerAsset.mockReset()
        purgeStaleSandboxes.mockReset()
        deleteServerSpace.mockReset()
        listTrashedSpaces.mockReset()
        listTrashedSpaces.mockResolvedValue({ spaces: [], ttlMs: 0 })
        getSpaceFootprint.mockReset()
        restoreServerSpace.mockReset()
        purgeServerSpace.mockReset()
        probeLightingDesk.mockReset()
        probeLightingDesk.mockResolvedValue(false)
        sandboxSummary = null
        projectTitlesById = {}
        localStorage.clear()
        // The tests below are about the 'live' card mode (a hidden app per card
        // takes the picture). The calm-still default has its own tests at the end.
        localStorage.setItem(SPACE_CARD_PREVIEWS_KEY, 'live')
        authState = {
            authenticated: true,
            type: 'session',
            role: 'editor',
            canCreateSpace: true,
            ownedSpaceCount: 1,
            spaceLimit: 3
        }
    })

    // /spaces used to carry the platform's own tab title, same as every
    // other route — docs/ai/vocabulary.md's naming rule names this address.
    it('names /spaces itself in the tab, not the platform', async () => {
        listServerSpaces.mockResolvedValue([])
        render(<SpaceHub />)
        await screen.findByRole('heading', { name: 'spaces' })
        expect(document.title).toBe('Spaces — di.iiii')
    })

    // "+" on a phone's bar and on the phone app's own strip leads here from any page, also from this one (phoneParts.js).
    it('opens the new space\'s line for the word in the address, each time it comes', async () => {
        listServerSpaces.mockResolvedValue([])
        window.history.replaceState(null, '', '#new')
        render(<SpaceHub />)
        expect(await screen.findByPlaceholderText('Space name')).toBeTruthy()
        expect(window.location.hash).toBe('')
        fireEvent.keyDown(screen.getByPlaceholderText('Space name'), { key: 'Escape' })
        await waitFor(() => expect(screen.queryByPlaceholderText('Space name')).toBeNull())
        act(() => { window.location.hash = '#new' })
        expect(await screen.findByPlaceholderText('Space name')).toBeTruthy()
        window.history.replaceState(null, '', '/')
    })

    // StudioApp used to wrap this view in a second main (axe
    // landmark-no-duplicate-main): the view owns the page's only main.
    it('renders exactly one main region', async () => {
        listServerSpaces.mockResolvedValue([])
        const { container } = render(<SpaceHub />)
        await screen.findByRole('heading', { name: 'spaces' })
        expect(container.querySelectorAll('main')).toHaveLength(1)
    })

    it('leads to the lighting desk only when a desk on this machine answers', async () => {
        listServerSpaces.mockResolvedValue([{ id: 'mine', label: 'Mine', isOwner: true }])
        probeLightingDesk.mockResolvedValue(true)

        render(<SpaceHub />)

        // Light, the desk's one name — the same word /tools and the surface
        // bar use. It said "Lights" here until 2026-09-23.
        const link = await screen.findByText('Light')
        expect(link.getAttribute('href')).toBe('/light/')
        expect(screen.getByText('On this machine')).toBeTruthy()
    })

    // P1 (2026-10-13): a work compiled into di.iiii's code has no project row,
    // and its space card said "No projects yet" beside a finished work.
    it('a space that holds a work compiled into di.iiii does not say "No projects yet"', async () => {
        const compiledId = WORKS.find((work) => work.codeSpace).id
        listServerSpaces.mockResolvedValue([
            { id: compiledId, label: compiledId, isOwner: true, projectCount: 0, publishedCount: 0 },
            { id: 'plain-space', label: 'Plain space', isOwner: true, projectCount: 0, publishedCount: 0 }
        ])

        render(<SpaceHub />)

        const compiled = await findCard(compiledId)
        expect(within(compiled).getByText("a work in di.iiii's code")).toBeTruthy()
        expect(within(compiled).queryByText('No projects yet')).toBeNull()
        expect(within(await findCard('plain-space')).getByText('No projects yet')).toBeTruthy()
    })

    it('says nothing about lights on a tier with no desk', async () => {
        listServerSpaces.mockResolvedValue([{ id: 'mine', label: 'Mine', isOwner: true }])

        render(<SpaceHub />)

        await findCard('mine')
        expect(screen.queryByText('Light')).toBeNull()
        expect(screen.queryByText('On this machine')).toBeNull()
    })

    // SPEC_space_own_domain.md: a second link line, under the platform one, for a space with a live own domain.
    it('shows the own-domain link under the platform link, each with its own Copy', async () => {
        listServerSpaces.mockResolvedValue([
            { id: 'taronx', label: 'Example Owner', isOwner: false, isPublic: true, domain: 'yokozo.xyz' },
            { id: 'plain', label: 'Plain', isOwner: false, isPublic: true, domain: null }
        ])
        const writeText = vi.fn().mockResolvedValue(undefined)
        Object.assign(navigator, { clipboard: { writeText } })

        render(<SpaceHub />)
        await findCard('taronx')

        const lines = [...cardOf('taronx').querySelectorAll('.ssh-live-link')]
        expect(lines).toHaveLength(2)
        expect(lines[0].querySelector('.ssh-live-url').textContent).toBe(`${window.location.origin}/taronx`)
        expect(lines[1].querySelector('.ssh-live-url').textContent).toBe('https://yokozo.xyz/')
        expect(cardOf('plain').querySelectorAll('.ssh-live-link')).toHaveLength(1)

        fireEvent.click(lines[0].querySelector('.ssh-card-btn'))
        await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(`${window.location.origin}/taronx`))
        fireEvent.click(lines[1].querySelector('.ssh-card-btn'))
        await waitFor(() => expect(writeText).toHaveBeenLastCalledWith('https://yokozo.xyz/'))
    })

    it('shows management actions only on spaces the account owns', async () => {
        listServerSpaces.mockResolvedValue([
            { id: 'mine', label: 'Mine', isOwner: true },
            { id: 'theirs', label: 'Theirs', isOwner: false, isPublic: true }
        ])

        render(<SpaceHub />)

        await findCard('mine')
        // Resting, an owned card offers Edit and Manage — the eight actions are behind it.
        expect(cardActionsFor('mine')).toEqual(['Edit', 'Manage'])
        openManageFor('mine')
        expect(cardActionsFor('mine')).toEqual(
            expect.arrayContaining(['Rename', 'Delete', 'GitHub sync'])
        )
        // Someone else's public space: no management at all, only the live-link Copy.
        expect(cardActionsFor('theirs')).toEqual(['Copy'])
        expect(screen.getByText('View live')).toBeTruthy()
    })

    // UX S10 (F012, F055): a card opens the SPACE; the Studio is its Edit button;
    // the card is not a button holding other buttons.
    it('a card is a link to the space, with Edit beside it for the Studio, and no role=button on the card', async () => {
        listServerSpaces.mockResolvedValue([{ id: 'mine', label: 'Mine', isOwner: true, isPublic: true }])
        render(<SpaceHub />)
        const card = await findCard('mine')
        expect(card.getAttribute('role')).not.toBe('button')
        expect(card.getAttribute('tabindex')).toBeNull()
        const link = screen.getByRole('link', { name: 'Mine' })
        expect(link.getAttribute('href')).toBe('/mine')
        mockEnter.mockClear()
        fireEvent.click(link)
        expect(mockEnter).toHaveBeenCalledWith('/mine')
        mockEnter.mockClear()
        fireEvent.click(within(card).getByRole('button', { name: 'Edit' }))
        expect(mockEnter).toHaveBeenCalledWith('/mine/studio')
    })

    // 2026-10-20: "Invite a machine" in the Manage row must open its panel with the four words
    // (a test on the agent screen saw nothing open).
    it('Invite a machine opens the panel and shows the four words', async () => {
        listServerSpaces.mockResolvedValue([{ id: 'mine', label: 'Mine', isOwner: true }])
        issueJoinCode.mockReset().mockResolvedValue({ id: 'jc1', code: 'amber-river-stone-lamp', expiresAt: Date.now() + 600000, now: Date.now(), addresses: ['http://192.168.1.5:5173'] })
        const scroll = vi.fn()
        Element.prototype.scrollIntoView = scroll
        render(<SpaceHub />)
        await findCard('mine')
        openManageFor('mine')
        fireEvent.click(within(cardOf('mine')).getByRole('button', { name: 'Invite a machine' }))
        // the panel opens below the fold; it must be scrolled to
        await waitFor(() => expect(scroll).toHaveBeenCalled())
        expect(scroll.mock.contexts.some(el => el.classList.contains('ssh-project-linker'))).toBe(true)
        await waitFor(() => expect(issueJoinCode).toHaveBeenCalledWith('mine'))
        await waitFor(() => expect(cardOf('mine').textContent).toContain('amber-river-stone-lamp'))
    })

    // 2026-09-28: the server could revoke an invite link; nothing in the app asked it
    // to, so a link handed out by mistake worked for its whole week.
    it('lists a space\'s invite links and revokes one', async () => {
        const HOUR = 3600 * 1000
        const now = Date.now()
        const live = { id: 'inv-live', label: 'invite', createdAt: now - HOUR, expiresAt: now + 6 * 24 * HOUR, useCount: 2, lastUsedAt: now }
        const old = { id: 'inv-old', label: 'invite', createdAt: now - 9 * 24 * HOUR, expiresAt: now - 2 * 24 * HOUR, useCount: 0, lastUsedAt: null }
        listServerSpaces.mockResolvedValue([{ id: 'mine', label: 'Mine', isOwner: true }])
        listSpaceInvites.mockReset().mockResolvedValueOnce([live, old]).mockResolvedValueOnce([old])
        revokeSpaceInvite.mockReset().mockResolvedValue({ ok: true })
        const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
        try {
            render(<SpaceHub />)
            await findCard('mine')
            openManageFor('mine')
            fireEvent.click(within(cardOf('mine')).getByRole('button', { name: 'Invite links' }))

            const rows = async () => {
                await waitFor(() => expect(cardOf('mine').querySelectorAll('.ssh-linker-item').length).toBeGreaterThan(0))
                return [...cardOf('mine').querySelectorAll('.ssh-linker-item')]
            }
            const [first, second] = await rows()
            expect(first.textContent).toContain('used 2 times')
            expect(first.textContent).toContain('works until')
            expect(second.textContent).toContain('expired')
            // an expired link has nothing to stop
            expect(within(second).queryByRole('button', { name: 'Revoke' })).toBeNull()

            fireEvent.click(within(first).getByRole('button', { name: 'Revoke' }))
            await waitFor(() => expect(revokeSpaceInvite).toHaveBeenCalledWith('mine', 'inv-live'))
            expect(confirmSpy.mock.calls[0][0]).toContain('People who already joined through it keep their access')
            await waitFor(() => expect(cardOf('mine').textContent).toContain('no longer works'))
            await waitFor(() => expect(cardOf('mine').querySelectorAll('.ssh-linker-item').length).toBe(1))
        } finally {
            confirmSpy.mockRestore()
        }
    })

    // 2026-09-28: the server kept who changed what in a space (GET /changes) and
    // nothing in the app ever asked for it; an owner saw restore points, never
    // what the change had been or whose it was.
    it('History says who changed what, newest first, above the restore points', async () => {
        const HOUR = 3600 * 1000
        const t = Date.now() - 5 * HOUR
        listServerSpaces.mockResolvedValue([{ id: 'mine', label: 'Mine', isOwner: true }])
        listSpaceSnapshots.mockReset().mockResolvedValue([{ id: 'p1', takenAt: new Date(t).toISOString(), reason: 'before-change', actor: { label: 'ann' } }])
        listSpaceChanges.mockReset().mockResolvedValue([
            { actor: { subject: 'u-ann', label: 'ann', type: 'session' }, from: t, to: t + 60000, scene: false, projects: [{ id: 'hall', title: 'Hall' }], text: 'ann · mine (Hall) · +3 images, 2 changed' },
            { actor: { subject: 'u-bob', label: 'bob', type: 'session' }, from: t + HOUR, to: t + HOUR, scene: true, projects: [], text: 'bob · mine (scene) · 1 object removed' }
        ])
        render(<SpaceHub />)
        await findCard('mine')
        openManageFor('mine')
        fireEvent.click(within(cardOf('mine')).getByRole('button', { name: 'History' }))

        await waitFor(() => expect(cardOf('mine').querySelectorAll('.ssh-change-item').length).toBe(2))
        const [newest, older] = [...cardOf('mine').querySelectorAll('.ssh-change-item')]
        expect(newest.textContent).toContain('bob — the scene: 1 object removed')
        expect(older.textContent).toContain('ann — Hall: +3 images, 2 changed')
        expect(listSpaceChanges).toHaveBeenCalledWith('mine')
        // the restore points are still there, under their own heading
        expect(cardOf('mine').textContent).toContain('Restore points')
        expect(cardOf('mine').textContent).toContain("before ann's change")
    })

    it('History still shows its restore points when the changes cannot load', async () => {
        listServerSpaces.mockResolvedValue([{ id: 'mine', label: 'Mine', isOwner: true }])
        listSpaceSnapshots.mockReset().mockResolvedValue([{ id: 'p1', takenAt: new Date().toISOString(), reason: 'daily', actor: null }])
        listSpaceChanges.mockReset().mockRejectedValue(new Error('403'))
        render(<SpaceHub />)
        await findCard('mine')
        openManageFor('mine')
        fireEvent.click(within(cardOf('mine')).getByRole('button', { name: 'History' }))
        await waitFor(() => expect(cardOf('mine').textContent).toContain('daily'))
        expect(cardOf('mine').querySelectorAll('.ssh-change-item').length).toBe(0)
    })

    it('clicking a public space you cannot enter goes to its live view, scoped spaces open the editor', async () => {
        authState = { ...authState, type: 'guest', canCreateSpace: false, spaces: ['main'] }
        listServerSpaces.mockResolvedValue([
            { id: 'main', label: 'Main Space', isOwner: false, isPublic: true },
            { id: 'beyond-form', label: 'Beyond Form', isOwner: false, isPublic: true }
        ])

        render(<SpaceHub />)

        // Guest is scoped into main (open jam) — the card opens the space; Edit opens the editor (UX S10).
        fireEvent.click(await screen.findByText('Main Space'))
        expect(mockEnter).toHaveBeenCalledWith('/main')
        expect(mockEnter).not.toHaveBeenCalledWith('/main/studio')

        // A public space outside the session scope goes straight to the live view.
        fireEvent.click(screen.getByText('Beyond Form'))
        expect(mockEnter).toHaveBeenCalledWith('/beyond-form')
    })

    // Audit 2026-10-21, G23: 10 of 11 public cards said nothing about what the
    // space holds. A space that wrote its line shows it; one that did not
    // shows nothing in its place (no placeholder pretending to be a line).
    it('a card shows the space\'s one line for visitors, only when it has one', async () => {
        listServerSpaces.mockResolvedValue([
            { id: 'told', label: 'Told', isPublic: true, blurb: 'Nineteen films made by children in one town.' },
            { id: 'silent', label: 'Silent', isPublic: true }
        ])

        render(<SpaceHub />)

        await findCard('told')
        expect(cardOf('told').querySelector('.ssh-space-blurb')?.textContent)
            .toBe('Nineteen films made by children in one town.')
        expect(cardOf('silent').querySelector('.ssh-space-blurb')).toBeNull()
    })

    it('the owner sets the line from Manage, and an empty answer clears it', async () => {
        listServerSpaces.mockResolvedValue([
            { id: 'mine', label: 'Mine', isOwner: true, isPublic: true, blurb: 'Old line.' }
        ])
        updateServerSpace.mockResolvedValue({})
        const prompt = vi.spyOn(window, 'prompt')

        render(<SpaceHub />)

        await findCard('mine')
        openManageFor('mine')
        prompt.mockReturnValueOnce('  A new\nline.  ')
        fireEvent.click(screen.getByRole('button', { name: 'One line for visitors' }))
        await waitFor(() => expect(updateServerSpace).toHaveBeenCalledWith('mine', { blurb: 'A new line.' }))
        expect(prompt.mock.calls[0][1]).toBe('Old line.')

        prompt.mockReturnValueOnce('')
        fireEvent.click(screen.getByRole('button', { name: 'One line for visitors' }))
        await waitFor(() => expect(updateServerSpace).toHaveBeenCalledWith('mine', { blurb: '' }))

        // Cancel writes nothing.
        updateServerSpace.mockClear()
        prompt.mockReturnValueOnce(null)
        fireEvent.click(screen.getByRole('button', { name: 'One line for visitors' }))
        expect(updateServerSpace).not.toHaveBeenCalled()
        prompt.mockRestore()
    })

    it('shows the live public link with a copy action on public spaces', async () => {
        listServerSpaces.mockResolvedValue([
            { id: 'showroom', label: 'Showroom', isOwner: true, isPublic: true },
            { id: 'drafts', label: 'Drafts', isOwner: true, isPublic: false }
        ])

        render(<SpaceHub />)

        await findCard('showroom')
        const liveLink = screen.getByRole('link', { name: /\/showroom$/ })
        expect(liveLink.getAttribute('target')).toBe('_blank')
        expect(screen.getByText('Live')).toBeTruthy()

        const draftsCard = cardOf('drafts')
        expect(draftsCard.querySelector('.ssh-live-link')).toBeNull()
    })

    it('embeds a non-interactive live preview on every public space, linked project or not', async () => {
        // preview iframes mount when the card becomes visible
        vi.stubGlobal('IntersectionObserver', class {
            constructor(callback) { this.callback = callback }
            observe(target) { this.callback([{ isIntersecting: true, target }]) }
            unobserve() {}
            disconnect() {}
        })
        try {
            listServerSpaces.mockResolvedValue([
                { id: 'showroom', label: 'Showroom', isOwner: true, isPublic: true, publishedProjectId: 'p1' },
                { id: 'drafts', label: 'Drafts', isOwner: true, isPublic: false, publishedProjectId: 'p2' },
                { id: 'bare', label: 'Bare', isOwner: true, isPublic: true }
            ])

            render(<SpaceHub />)

            await findCard('showroom')
            // The iframe is two settles behind the card: the IntersectionObserver
            // callback sets `visible`, and only the effect that runs after that
            // render asks requestPreviewBoot for a slot and sets `booted`. A
            // synchronous query here wins that race on an idle machine and loses
            // it under load -- which is exactly how this test flaked.
            const frameIn = (spaceId) => cardOf(spaceId)
                .querySelector('.ssh-card-preview iframe')
            await waitFor(() => expect(frameIn('showroom')).not.toBeNull())
            const previewFrame = frameIn('showroom')
            expect(previewFrame.getAttribute('src')).toBe('/showroom?preview=1')
            expect(previewFrame.getAttribute('tabindex')).toBe('-1')
            // desktop virtual viewport, scaled down to the card by transform
            expect(previewFrame.style.width).toBe('1024px')
            expect(previewFrame.style.height).toBe('576px')
            expect(previewFrame.style.transform).toMatch(/^scale\(/)

            // A public space with NO linked project still previews. The gate used to
            // be `isPublic && publishedProjectId`, which blanked exactly one card:
            // the Open Space — the first card a visitor sees and the room the whole
            // product points at. It has no published project because it IS the
            // communal scene, and /open renders it fine. The preview embeds the
            // SPACE route, so a project was never needed.
            await waitFor(() => expect(frameIn('bare')).not.toBeNull())
            expect(frameIn('bare').getAttribute('src')).toBe('/bare?preview=1')

            // private → still no preview, which is the condition that matters
            expect(cardOf('drafts').querySelector('.ssh-card-preview')).toBeNull()
        } finally {
            vi.unstubAllGlobals()
        }
    })

    // 13 public spaces: more than the card grid's boot ceiling (4), so the
    // one card is left waiting and it is unambiguous what freed its slot.
    const thirteenPublicSpaces = Array.from({ length: 13 }, (_, index) => ({
        id: `s${index}`,
        label: `S${index}`,
        isOwner: true,
        isPublic: true,
        publishedProjectId: `p${index}`
    }))

    const everyCardVisible = () => vi.stubGlobal('IntersectionObserver', class {
        constructor(callback) { this.callback = callback }
        observe(target) { this.callback([{ isIntersecting: true, target }]) }
        unobserve() {}
        disconnect() {}
    })

    const frameIn = (spaceId) => cardOf(spaceId)
        .querySelector('.ssh-card-preview iframe')

    // A card listens for its frame's message in a passive effect, which React
    // runs AFTER the iframe is already in the DOM. Seeing the frame is not
    // proof the listener is there: on a loaded runner a message posted in that
    // gap was lost, the slot never freed, and the wait timed out (CI, 3 times;
    // 2 in 24 under local load). A real frame posts after booting a whole
    // app, so only the test could hit the gap. Let the effects run first.
    const settleEffects = () => act(async () => {})

    it('frees a card’s boot slot when the preview says it has PAINTED, not when its html loads', async () => {
        everyCardVisible()
        try {
            listServerSpaces.mockResolvedValue(thirteenPublicSpaces)

            render(<SpaceHub />)

            await findCard('s0')
            await waitFor(() => expect(frameIn('s0')).not.toBeNull())
            expect(frameIn('s3')).not.toBeNull()
            expect(frameIn('s4')).toBeNull()

            // `load` fires when the iframe's HTML document arrives, which for
            // this app is ~100ms in -- before its chunks, its scene document or
            // one asset. Releasing there is what let twelve app instances boot
            // at once and starve each other on a black loading screen.
            fireEvent.load(frameIn('s0'))
            await Promise.resolve()
            expect(frameIn('s4')).toBeNull()

            // the embedded app reports pixels; only then does the queue move on
            await settleEffects()
            fireEvent(window, new MessageEvent('message', {
                data: { type: 'dii:preview-ready', spaceId: 's0' },
                origin: window.location.origin,
                source: frameIn('s0').contentWindow
            }))
            await waitFor(() => expect(frameIn('s4')).not.toBeNull())
            // the reporting iframe stays mounted — only its boot slot was freed
            expect(frameIn('s0')).not.toBeNull()
        } finally {
            vi.unstubAllGlobals()
        }
    })

    it('swaps a painted card for its still, drops the frame and frees the slot', async () => {
        everyCardVisible()
        try {
            resetSpaceCardPosters()
            listServerSpaces.mockResolvedValue(thirteenPublicSpaces)
            render(<SpaceHub />)
            await findCard('s0')
            await waitFor(() => expect(frameIn('s0')).not.toBeNull())
            expect(frameIn('s4')).toBeNull()
            await settleEffects()
            fireEvent(window, new MessageEvent('message', {
                data: { type: 'dii:preview-poster', spaceId: 's0', poster: 'data:image/jpeg;base64,AAAA' },
                origin: window.location.origin,
                source: frameIn('s0').contentWindow
            }))
            // the card now holds a picture and no WebGL context
            await waitFor(() => expect(frameIn('s0')).toBeNull())
            expect(cardOf('s0').querySelector('.ssh-card-poster').getAttribute('src')).toBe('data:image/jpeg;base64,AAAA')
            // and its slot went to the next card
            await waitFor(() => expect(frameIn('s4')).not.toBeNull())
            // never more than the ceiling of live frames at once
            expect(document.querySelectorAll('.ssh-card-preview iframe').length).toBeLessThanOrEqual(4)
        } finally {
            resetSpaceCardPosters()
            vi.unstubAllGlobals()
        }
    })

    it('ignores a ready message that did not come from the card’s own frame', async () => {
        everyCardVisible()
        try {
            listServerSpaces.mockResolvedValue(thirteenPublicSpaces)

            render(<SpaceHub />)

            await findCard('s0')
            await waitFor(() => expect(frameIn('s0')).not.toBeNull())
            // without this the listener may not exist yet and "ignored" proves nothing
            await settleEffects()

            fireEvent(window, new MessageEvent('message', {
                data: { type: 'dii:preview-ready', spaceId: 's0' },
                origin: 'https://somewhere-else.example',
                source: frameIn('s0').contentWindow
            }))
            fireEvent(window, new MessageEvent('message', {
                data: { type: 'dii:preview-ready', spaceId: 's0' },
                origin: window.location.origin,
                source: window
            }))
            await Promise.resolve()
            expect(frameIn('s4')).toBeNull()
        } finally {
            vi.unstubAllGlobals()
        }
    })

    it('a preview that never reports gives its slot back on the backstop', async () => {
        everyCardVisible()
        vi.useFakeTimers({ shouldAdvanceTime: true })
        try {
            listServerSpaces.mockResolvedValue(thirteenPublicSpaces)

            render(<SpaceHub />)

            await findCard('s0')
            await waitFor(() => expect(frameIn('s0')).not.toBeNull())
            expect(frameIn('s4')).toBeNull()

            await act(async () => { await vi.advanceTimersByTimeAsync(12000) })
            expect(frameIn('s4')).not.toBeNull()
        } finally {
            vi.useRealTimers()
            vi.unstubAllGlobals()
        }
    })

    it('draws "not in this copy" on a card whose preview says its route is a local-profile stub', async () => {
        everyCardVisible()
        try {
            listServerSpaces.mockResolvedValue(thirteenPublicSpaces)

            render(<SpaceHub />)

            await findCard('s0')
            // Wait for the state the case is ABOUT, not for a duration: the
            // queue is full (four card frames mounted) and s4 is the one
            // card left waiting. Checking only s0 and then asserting s4 is
            // absent was vacuous on a slow runner -- s4 is trivially absent
            // while the others are still mounting.
            await waitFor(() => {
                expect(document.querySelectorAll('.ssh-card-preview iframe')).toHaveLength(4)
            })
            expect(frameIn('s0')).not.toBeNull()
            expect(frameIn('s4')).toBeNull()

            // Under DI_PROFILE=local a work's route (wcc, algovrithm) is a
            // page of text with no canvas, so it never says preview-ready. It
            // says preview-stub instead, from the card's own frame.
            await settleEffects()
            fireEvent(window, new MessageEvent('message', {
                data: { type: 'dii:preview-stub', spaceId: 's0' },
                origin: window.location.origin,
                source: frameIn('s0').contentWindow
            }))

            // the slot is freed like a paint would free it
            await waitFor(() => expect(frameIn('s4')).not.toBeNull())
            // and the card draws its own line in place of the scaled-down frame
            const card = cardOf('s0')
            expect(card.querySelector('.ssh-card-preview iframe')).toBeNull()
            expect(card.querySelector('.ssh-card-preview-fill--stub')).not.toBeNull()
            expect(card.textContent).toContain('not in this copy')
            // and says where it lives by today's address, not the retired one
            expect(card.textContent).toContain('lives on diiii.xyz')
            // every other card paints exactly as before
            expect(frameIn('s1')).not.toBeNull()
            expect(cardOf('s1').textContent).not.toContain('not in this copy')
        } finally {
            vi.unstubAllGlobals()
        }
    })

    it('shows the custom preview image instead of the live embed when set', async () => {
        listServerSpaces.mockResolvedValue([
            { id: 'gallery', label: 'Gallery', isOwner: true, isPublic: true, publishedProjectId: 'p1', previewImageAssetId: 'cover123' }
        ])

        render(<SpaceHub />)

        await findCard('gallery')
        const card = cardOf('gallery')
        const image = card.querySelector('.ssh-card-preview img')
        expect(image).not.toBeNull()
        expect(image.getAttribute('src')).toBe('/serverXR/api/spaces/gallery/assets/cover123')
        expect(card.querySelector('.ssh-card-preview iframe')).toBeNull()
    })

    it('falls back to the live preview when a cover image is gone instead of a torn picture', async () => {
        listServerSpaces.mockResolvedValue([
            { id: 'gallery', label: 'Gallery', isOwner: true, isPublic: true, previewImageAssetId: 'missing' }
        ])

        render(<SpaceHub />)

        await findCard('gallery')
        const card = () => cardOf('gallery')
        fireEvent.error(card().querySelector('.ssh-card-preview img'))
        await waitFor(() => expect(card().querySelector('.ssh-card-preview img')).toBeNull())
        expect(card().querySelector('.ssh-card-preview')).not.toBeNull()
    })

    it('uploads a preview image from the card Preview manager and links it to the space', async () => {
        listServerSpaces.mockResolvedValue([
            { id: 'mine', label: 'Mine', isOwner: true, isPublic: true, publishedProjectId: 'p1' }
        ])
        uploadServerAsset.mockResolvedValue({ assetId: 'newcover' })
        updateServerSpace.mockResolvedValue({})

        render(<SpaceHub />)

        await findCard('mine')
        openManageFor('mine')
        fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
        const fileInput = screen.getByText('Upload image').querySelector('input[type="file"]')
        const file = new File(['img-bytes'], 'cover.png', { type: 'image/png' })
        fireEvent.change(fileInput, { target: { files: [file] } })

        await waitFor(() => expect(uploadServerAsset).toHaveBeenCalledWith('mine', file))
        await waitFor(() => expect(updateServerSpace).toHaveBeenCalledWith('mine', { previewImageAssetId: 'newcover' }))
    })

    it('an admin finds the home buttons first in the top row; nobody else, and not twice under the local home', async () => {
        listServerSpaces.mockResolvedValue([{ id: 'mine', label: 'Mine', isOwner: true }])
        const { unmount } = render(<SpaceHub />)
        await findCard('mine')
        expect(apiFetch).not.toHaveBeenCalled()
        expect(screen.queryByRole('button', { name: 'Add a button' })).toBeNull()
        unmount()

        authState = { ...authState, role: 'admin' }
        const page = render(<SpaceHub />)
        const link = await screen.findByRole('link', { name: 'Lamp' })
        expect(document.querySelector('.ssh-actions').firstElementChild).toBe(link)
        fireEvent.click(screen.getByRole('button', { name: 'Add a button' }))
        expect(screen.getByRole('region', { name: 'Add a button' })).toBeInTheDocument()
        page.unmount()

        apiFetch.mockClear()
        render(<SpaceHub homeDoors={{ doors: [{ id: 'd1', name: 'Lamp', address: 'http://192.0.2.5:8080/' }], open: false }} />)
        await findCard('mine')
        expect(apiFetch).not.toHaveBeenCalled()
        expect(screen.queryByRole('link', { name: 'Lamp' })).toBeNull()
    })

    it('on a phone the home buttons are the first rows behind More, and the top stays one line', async () => {
        window.matchMedia = (query) => ({ matches: query === PHONE_QUERY, addEventListener() {}, removeEventListener() {} })
        listServerSpaces.mockResolvedValue([{ id: 'mine', label: 'Mine', isOwner: true }])
        const toggle = vi.fn()
        render(<SpaceHub homeDoors={{ doors: [{ id: 'd1', name: 'Lamp', address: 'http://192.0.2.5:8080/' }], open: false, toggle }} />)
        await screen.findByRole('navigation', { name: 'Phone bar' })
        expect(screen.queryByRole('link', { name: 'Lamp' })).toBeNull()
        fireEvent.click(screen.getByRole('button', { name: 'More' }))
        const rows = [...screen.getByRole('navigation', { name: 'More' }).children]
        expect(rows.slice(0, 2).map((row) => row.textContent)).toEqual(['Lamp', 'Add a button'])
        expect(rows[0]).toHaveAttribute('href', 'http://192.0.2.5:8080/')
        fireEvent.click(rows[1])
        expect(toggle).toHaveBeenCalledTimes(1)
        delete window.matchMedia
    })

    it('gives admins management everywhere, but not Set main -- that only lives in /admin now', async () => {
        authState = { ...authState, role: 'admin' }
        listServerSpaces.mockResolvedValue([
            { id: 'anyones', label: 'Anyones', isOwner: false }
        ])

        render(<SpaceHub />)

        await findCard('anyones')
        openManageFor('anyones')
        expect(cardActionsFor('anyones')).toEqual(
            expect.arrayContaining(['Rename', 'Delete'])
        )
        expect(cardActionsFor('anyones')).not.toContain('Set main')
    })

    it('shows guests a one-line banner and no management or create controls', async () => {
        authState = { ...authState, type: 'guest', canCreateSpace: false, ownedSpaceCount: 0 }
        listServerSpaces.mockResolvedValue([
            { id: 'sandbox-abc', label: 'Guest Sandbox', kind: 'sandbox', isOwner: false },
            { id: 'wcc', label: 'WCC Exhibition', isOwner: false, isPublic: true, publishedProjectId: 'p1' }
        ])

        render(<SpaceHub />)

        await findCard('wcc')
        expect(screen.getByText(/step into any space here/i)).toBeTruthy()
        expect(cardActionsFor('wcc')).toEqual(['Copy'])
        expect(screen.getByRole('button', { name: 'Sign in to create' })).toBeTruthy()
        expect(screen.queryByText(/Space limit reached/)).toBeNull()
    })

    it('draws an empty frame on the sandbox card instead of leaving it picture-less', async () => {
        listServerSpaces.mockResolvedValue([
            { id: 'sandbox-abc', label: 'Guest Sandbox', kind: 'sandbox', isOwner: false }
        ])

        render(<SpaceHub />)

        await screen.findByText('Guest Sandbox')
        const card = screen.getByText('Guest Sandbox').closest('.ssh-space-card')
        const frame = card.querySelector('.ssh-card-preview')
        expect(frame).not.toBeNull()
        expect(frame.querySelector('img')).toBeNull()
        expect(frame.querySelector('iframe')).toBeNull()
        expect(frame.textContent).toMatch(/nothing in it yet/i)
    })

    it('groups the directory into Open Space / sandbox / spaces shelves and opens the open space in the editor', async () => {
        authState = { ...authState, openSpaceId: 'open', sandboxSpaceId: 'sandbox-me' }
        listServerSpaces.mockResolvedValue([
            { id: 'open', label: 'Open Space', kind: 'global', isPublic: true, isOwner: false },
            { id: 'sandbox-me', label: 'Sandbox', kind: 'sandbox', isOwner: false },
            { id: 'mine', label: 'Mine', isOwner: true }
        ])

        render(<SpaceHub />)

        await findCard('mine')
        const shelfLabels = [...document.querySelectorAll('.ssh-shelf-label')].map((el) => el.textContent)
        expect(shelfLabels[0]).toMatch(/^Open Space/)
        expect(shelfLabels[1]).toMatch(/^Your sandbox/)
        expect(shelfLabels[2]).toMatch(/^Your spaces/)

        // The open space is public and everyone can enter it — the card opens
        // the space (UX S10); its Edit button opens the editor.
        fireEvent.click(cardOf('open'))
        expect(mockEnter).toHaveBeenCalledWith('/open')
        expect(mockEnter).toHaveBeenCalledTimes(1)
    })

    const visitorSpaces = () => [
        { id: 'open', label: 'Open Space', kind: 'global', isPublic: true, isOwner: false, publishedProjectId: 'open-jam' },
        { id: 'sandbox-me', label: 'Sandbox', kind: 'sandbox', isOwner: false },
        { id: 'bare', label: 'Bare', isOwner: false, isPublic: true },
        { id: 'net', label: 'Network', isOwner: false, isPublic: true, publishedProjectId: 'network' },
        { id: 'azd', label: 'AZD', isOwner: false, isPublic: true, publishedProjectId: 'azd' }
    ]

    const asGuest = () => {
        authState = {
            ...authState,
            type: 'guest',
            canCreateSpace: false,
            openSpaceId: 'open',
            sandboxSpaceId: 'sandbox-me'
        }
    }

    it('shows a visitor every public space at once, with no collapse to click through', async () => {
        asGuest()
        listServerSpaces.mockResolvedValue(visitorSpaces())

        render(<SpaceHub />)

        // Every listed space is on the page, Open Space among them — the page
        // is the spaces, not one card plus a folded shelf.
        await findCard('open')
        for (const id of ['bare', 'net', 'azd']) {
            expect(cardOf(id)).toBeTruthy()
        }
        expect(screen.queryByRole('button', { name: /other space/ })).toBeNull()
        expect(screen.queryByRole('button', { name: 'Hide' })).toBeNull()
        // One grid, one title — no shelf headings above a visitor's cards.
        expect(document.querySelectorAll('.ssh-shelf-label').length).toBe(0)
        // The Open Space still says what it is, and keeps its Live badge.
        expect(screen.getByText('everyone builds here, together')).toBeTruthy()
        expect(screen.getAllByText('Live').length).toBe(4)
        // ...but not a second badge on every card saying the same thing.
        expect(screen.queryByText('View live')).toBeNull()
    })

    it('leads a visitor with the spaces that have something to show', async () => {
        asGuest()
        listServerSpaces.mockResolvedValue(visitorSpaces())

        render(<SpaceHub />)

        await findCard('open')
        const ids = [...document.querySelectorAll('.ssh-space-card')].map((el) => el.dataset.spaceId)
        expect(ids).toEqual(['open', 'net', 'azd', 'bare'])
    })

    it('gives a visitor the sandbox as one secondary line, not a hero card', async () => {
        asGuest()
        listServerSpaces.mockResolvedValue(visitorSpaces())

        render(<SpaceHub />)

        await findCard('open')
        // Not a card in the grid, and no "nothing in it yet" empty frame.
        expect(screen.queryByText('Sandbox')).toBeNull()
        expect(screen.queryByText(/nothing in it yet/i)).toBeNull()
        // Still reachable in one click.
        const link = screen.getByRole('button', { name: 'Your private sandbox' })
        fireEvent.click(link)
        expect(mockEnter).toHaveBeenCalledWith('/sandbox-me/studio')
    })

    it('never collapses a signed-in account\'s own spaces', async () => {
        listServerSpaces.mockResolvedValue([
            { id: 'mine', label: 'Mine', isOwner: true },
            { id: 'mine-2', label: 'Mine Two', isOwner: true }
        ])

        render(<SpaceHub />)

        await findCard('mine')
        expect(cardOf('mine-2')).toBeTruthy()
        expect(screen.queryByRole('button', { name: /other space/ })).toBeNull()
    })

    it('makes at most one card live at a time, releasing the previous one', async () => {
        listServerSpaces.mockResolvedValue([
            { id: 'one', label: 'One', isOwner: true, isPublic: true },
            { id: 'two', label: 'Two', isOwner: true, isPublic: true }
        ])

        render(<SpaceHub />)

        await findCard('one')
        const previewFor = (id) => cardOf(id).querySelector('.ssh-card-preview')
        const liveFrameFor = (id) => previewFor(id).querySelector('.ssh-card-live-frame')

        expect(liveFrameFor('one')).toBeNull()
        fireEvent.click(previewFor('one'))
        expect(liveFrameFor('one')).not.toBeNull()
        expect(liveFrameFor('two')).toBeNull()

        // Clicking a second picture releases the first — never two live rooms.
        fireEvent.click(previewFor('two'))
        expect(liveFrameFor('one')).toBeNull()
        expect(liveFrameFor('two')).not.toBeNull()
    })

    // A space whose bare segment a WORK has taken. `/{work}` is compiled code
    // (src/wccSite, src/algoVrithm) and RootApp resolves it before the space
    // router ever sees it, so a card built on the bare path could not open the
    // rows the space holds — on an offline install, where the works are
    // replaced by HostedPieceStub, it could only reach "not in this copy".
    // The id comes from the registry: nothing here names a work.
    const shadowedSpace = {
        id: WORKS[0].id,
        label: 'Shadowed by a work',
        isOwner: true,
        isPublic: true,
        publishedProjectId: 'linked-project'
    }

    it('shows the work’s own front page on a card whose work is in this build', async () => {
        everyCardVisible()
        try {
            listServerSpaces.mockResolvedValue([shadowedSpace])

            render(<SpaceHub />)

            await findCard(shadowedSpace.id)
            await waitFor(() => expect(frameIn(shadowedSpace.id)).not.toBeNull())
            // The card prints /{work}; its picture is what that address shows.
            expect(frameIn(shadowedSpace.id).getAttribute('src')).toBe(`${WORKS[0].path}?preview=1`)
        } finally {
            vi.unstubAllGlobals()
        }
    })

    it('opens the SPACE from a card whose work was left out of this copy, not the stub', async () => {
        everyCardVisible()
        // A copy built without the works: the build writes an empty list.
        vi.stubGlobal('__DI_WORKS__', [])
        try {
            listServerSpaces.mockResolvedValue([
                shadowedSpace,
                { id: 'plain', label: 'Plain', isOwner: true, isPublic: true, publishedProjectId: 'p9' }
            ])

            render(<SpaceHub />)

            await findCard(shadowedSpace.id)
            const door = `/${shadowedSpace.id}/p/linked-project`

            // the thumbnail
            await waitFor(() => expect(frameIn(shadowedSpace.id)).not.toBeNull())
            expect(frameIn(shadowedSpace.id).getAttribute('src')).toBe(`${door}?preview=1`)

            // the picture made live, and its Open link
            const preview = cardOf(shadowedSpace.id).querySelector('.ssh-card-preview')
            fireEvent.click(preview)
            const liveFrame = preview.querySelector('.ssh-card-live-frame iframe')
            expect(liveFrame.getAttribute('src')).toBe(door)
            expect(preview.querySelector('.ssh-card-live-open').getAttribute('href')).toBe(door)

            // A space no work shadows is untouched.
            await waitFor(() => expect(frameIn('plain')).not.toBeNull())
            expect(frameIn('plain').getAttribute('src')).toBe('/plain?preview=1')
        } finally {
            vi.unstubAllGlobals()
        }
    })

    it('gives the list row’s Live link the same door', async () => {
        listServerSpaces.mockResolvedValue([
            shadowedSpace,
            { id: 'plain', label: 'Plain', isOwner: true, isPublic: true, publishedProjectId: 'p9' }
        ])

        render(<SpaceHub />)

        await findCard(shadowedSpace.id)
        fireEvent.click(screen.getByRole('button', { name: /list/i }))

        const rowLive = (id) => rowOf(id).querySelector('a.ssh-card-btn')
        await waitFor(() => expect(rowLive(shadowedSpace.id)).not.toBeNull())
        expect(rowLive(shadowedSpace.id).getAttribute('href')).toBe(`/${shadowedSpace.id}/p/linked-project`)
        expect(rowLive('plain').getAttribute('href')).toBe('/plain')
    })

    it('shows admins a collapsed sandbox row with an expired sweep instead of sandbox cards', async () => {
        authState = { ...authState, role: 'admin' }
        sandboxSummary = { total: 14, stale: 3 }
        purgeStaleSandboxes.mockResolvedValue({ ok: true, removed: 3 })
        listServerSpaces.mockResolvedValue([
            { id: 'main', label: 'Main Space', isOwner: false }
        ])

        render(<SpaceHub />)

        await screen.findByText(/Guest sandboxes — 14 active, 3 expired/)
        fireEvent.click(screen.getByRole('button', { name: 'Sweep expired' }))
        await waitFor(() => expect(purgeStaleSandboxes).toHaveBeenCalledTimes(1))
    })

    it('sign-in button reveals working OAuth provider links instead of a broken token login', async () => {
        authState = { ...authState, authenticated: false, type: null }
        listServerSpaces.mockResolvedValue([])
        getApiAuthProviders.mockResolvedValue({ github: true, google: false })

        render(<SpaceHub />)

        fireEvent.click(await screen.findByRole('button', { name: 'Sign in to create' }))

        await waitFor(() => {
            const link = screen.getByRole('link', { name: 'Continue with GitHub' })
            expect(link.getAttribute('href')).toBe('/serverXR/api/auth/github')
        })
    })

    it('hub root owns its own scroll — the document never scrolls (html/body/#root are position:fixed)', async () => {
        const fs = await import('node:fs')
        const path = await import('node:path')
        const { cwd } = await import('node:process')
        const cssPath = ['src/studio/styles/studio-space-hub.css', 'studio/styles/studio-space-hub.css']
            .map(p => path.join(cwd(), p))
            .find(p => fs.existsSync(p))
        const css = fs.readFileSync(cssPath, 'utf8')
        const rootBlock = css.match(/\.ssh-root\s*\{[^}]*\}/)?.[0] ?? ''
        expect(rootBlock).toMatch(/overflow-y:\s*auto/)
        expect(rootBlock).not.toMatch(/min-height:\s*100vh/)
    })

    it('the "(opens in a new tab)" hint keeps a visible gap inside the inline-flex tools link', async () => {
        const fs = await import('node:fs')
        const path = await import('node:path')
        const { cwd } = await import('node:process')
        const cssPath = ['src/studio/styles/studio-space-hub.css', 'studio/styles/studio-space-hub.css']
            .map(p => path.join(cwd(), p))
            .find(p => fs.existsSync(p))
        const css = fs.readFileSync(cssPath, 'utf8')
        // A flex container drops the leading space of its child, so the gap must be a margin.
        expect(css.match(/\.ssh-tools-link\s*\{[^}]*\}/)?.[0]).toMatch(/display:\s*inline-flex/)
        expect(css.match(/\.ssh-tools-newtab\s*\{[^}]*\}/)?.[0]).toMatch(/margin-left:\s*0?\.25em/)
    })

    it('puts Open Space and the sandbox side by side from ~1024px up, stacked below it', async () => {
        const fs = await import('node:fs')
        const path = await import('node:path')
        const { cwd } = await import('node:process')
        const cssPath = ['src/studio/styles/studio-space-hub.css', 'studio/styles/studio-space-hub.css']
            .map(p => path.join(cwd(), p))
            .find(p => fs.existsSync(p))
        const css = fs.readFileSync(cssPath, 'utf8')
        // Single column below the breakpoint -- everything just stacks.
        const baseBlock = css.match(/\.ssh-shelves-grid\s*\{[^}]*\}/)?.[0] ?? ''
        expect(baseBlock).toMatch(/grid-template-columns:\s*1fr\s*;/)
        // Two columns from the breakpoint, with Open Space and the sandbox
        // pinned to column 1 / column 2 of the same row, and the rest/collapsed
        // shelf spanning both underneath.
        const mediaBlock = css.match(/@media[^{]*min-width:\s*1024px[^{]*\{[\s\S]*?\n\}/)?.[0] ?? ''
        expect(mediaBlock).toMatch(/grid-template-columns:\s*1fr 1fr\s*;/)
        expect(mediaBlock).toMatch(/\.ssh-shelf--open\s*\{\s*grid-column:\s*1;\s*grid-row:\s*1;\s*\}/)
        expect(mediaBlock).toMatch(/\.ssh-shelf--sandbox\s*\{\s*grid-column:\s*2;\s*grid-row:\s*1;\s*\}/)
        expect(mediaBlock).toMatch(/\.ssh-shelf--spaces\s*\{\s*grid-column:\s*1\s*\/\s*-1;\s*grid-row:\s*2;\s*\}/)
    })

    // One name per space (owner, 2026-09-14). Dev printed the same words three
    // times on six of thirteen cards — "drum-rhythms" / "Drum Rhythms" /
    // "Project: Drum Rhythms" — and a mismatched door on the rest ("WCC
    // Exhibition" / "Project: Main").
    const namedSpaces = () => ([
        { id: 'drum-rhythms', label: 'Drum Rhythms', isOwner: true, isPublic: true, publishedProjectId: 'rhythms' },
        { id: 'wcc-space', label: 'WCC Exhibition', isOwner: true, isPublic: true, publishedProjectId: 'main' },
        { id: 'algo', label: 'algo', isOwner: true, isPublic: true }
    ])

    it('shows a visitor each space by its name once, with no project line', async () => {
        asGuest()
        projectTitlesById = { rhythms: 'Drum Rhythms', main: 'Main' }
        listServerSpaces.mockResolvedValue(namedSpaces().map(s => ({ ...s, isOwner: false })))

        render(<SpaceHub />)
        const drums = await findCard('drum-rhythms')
        await waitFor(() => expect(cardOf('wcc-space')).toBeTruthy())

        for (const id of ['drum-rhythms', 'wcc-space', 'algo']) {
            const card = cardOf(id)
            // No project line of any wording, and the id is not printed as a
            // second name in the header (the live-link row still carries the
            // address, as an address).
            expect(card.querySelector('.ssh-space-project')).toBeNull()
            expect(card.querySelector('.ssh-space-id')).toBeNull()
            expect(card.textContent).not.toMatch(/Project:|Opens on/)
            expect(card.querySelectorAll('.ssh-space-label').length).toBe(1)
        }
        expect(drums.querySelector('.ssh-space-label').textContent).toBe('Drum Rhythms')
        expect(drums.querySelector('.ssh-card-header').textContent).toBe('Live')
    })

    it('tells an owner the door only where its title is not the space’s name', async () => {
        projectTitlesById = { rhythms: 'Drum Rhythms', main: 'Main' }
        listServerSpaces.mockResolvedValue(namedSpaces())

        render(<SpaceHub />)
        await findCard('drum-rhythms')

        await waitFor(() => expect(cardOf('wcc-space').querySelector('.ssh-space-project')?.textContent).toBe('Opens on: Main'))
        expect(cardOf('drum-rhythms').querySelector('.ssh-space-project')).toBeNull()
        expect(cardOf('algo').querySelector('.ssh-space-project')).toBeNull()
    })

    it('names each list row once and says what opens by the same rule', async () => {
        projectTitlesById = { rhythms: 'Drum Rhythms', main: 'Main' }
        listServerSpaces.mockResolvedValue(namedSpaces())

        render(<SpaceHub />)
        await findCard('drum-rhythms')
        fireEvent.click(screen.getByRole('button', { name: /list/i }))

        await waitFor(() => expect(rowOf('wcc-space').querySelector('.ssh-list-project').textContent).toBe('Main'))
        expect(rowOf('drum-rhythms').querySelector('.ssh-list-name').textContent).toBe('Drum Rhythms')
        expect(rowOf('drum-rhythms').querySelector('.ssh-list-project').textContent).toBe('the space itself')
        expect(rowOf('algo').querySelector('.ssh-list-project').textContent).toBe('nothing published')
    })

    it('the Grid/Map toggle still works — Map counts the same set the grid does, sandbox excluded for a visitor', async () => {
        asGuest()
        listServerSpaces.mockResolvedValue(visitorSpaces())

        render(<SpaceHub />)
        await findCard('open')

        // Facade audit wave 3 (2026-09-14): the map used to be handed the raw
        // `spaces` list while the grid counted `arrangeable` (sandbox left out
        // for a visitor — "not one of the spaces to visit"), so the same page
        // reported two different totals for what should be one set (14 on the
        // map, 13 in the grid, on the real audit). Map now gets `arrangeable`
        // too: same four cards the grid shows, sandbox not among them.
        fireEvent.click(screen.getByRole('button', { name: 'Map' }))
        const constellation = await screen.findByTestId('mock-constellation')
        expect(constellation.textContent).toContain('open')
        expect(constellation.textContent).toContain('net')
        expect(constellation.textContent).toContain('azd')
        expect(constellation.textContent).toContain('bare')
        expect(constellation.textContent).not.toContain('sandbox-me')
    })

    it('never shows a visitor the "Only you" filter — the server lists only public spaces to them, so the count is always a dead 0', async () => {
        asGuest()
        // Five spaces (more than the 3-space threshold that shows the bar) so
        // the arrange/filter bar renders at all.
        listServerSpaces.mockResolvedValue(visitorSpaces())

        render(<SpaceHub />)
        await findCard('open')

        expect(screen.getByRole('button', { name: /^Open to anyone/ })).toBeTruthy()
        expect(screen.getByRole('button', { name: /^Needs a door/ })).toBeTruthy()
        expect(screen.queryByRole('button', { name: /^Only you/ })).toBeNull()
    })

    it('an account (not a visitor) still gets the "Only you" filter — it is a real, usable state for an owner', async () => {
        listServerSpaces.mockResolvedValue([
            { id: 'mine', label: 'Mine', isOwner: true },
            { id: 'secret', label: 'Secret', isOwner: true, isPublic: false },
            { id: 'pub', label: 'Pub', isOwner: true, isPublic: true, publishedProjectId: 'p' },
            { id: 'empty-door', label: 'Empty Door', isOwner: true, isPublic: true }
        ])

        render(<SpaceHub />)
        await findCard('mine')

        expect(screen.getByRole('button', { name: /^Only you/ })).toBeTruthy()
    })

    // 2026-10-28 (UX S04, F015/F014): "Public"/"Private" was a one-click button
    // that named the state, not the action, and published at once. It is a
    // labelled switch with a line on who sees the space, and going public asks.
    describe('who can see the space', () => {
        const switchFor = (spaceId) => openManageFor(spaceId).querySelector('[role="switch"]')

        it('one click on the switch does not make the space public until the question is answered yes', async () => {
            listServerSpaces.mockResolvedValue([{ id: 'drafts', label: 'Drafts', isOwner: true, isPublic: false }])
            updateServerSpace.mockResolvedValue({})
            render(<SpaceHub />)
            await findCard('drafts')

            const toggle = switchFor('drafts')
            expect(toggle).toBeTruthy()
            expect(toggle.getAttribute('aria-checked')).toBe('false')
            expect(toggle.textContent).toContain('Anyone with the link can see it')
            expect(cardOf('drafts').textContent).toContain('Off: only you and the people you invite can open this space.')

            fireEvent.click(toggle)
            const question = await screen.findByRole('alertdialog')
            expect(question.textContent).toContain('Make “Drafts” public?')
            expect(updateServerSpace).not.toHaveBeenCalled()

            fireEvent.click(screen.getByRole('button', { name: 'Keep it private' }))
            await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
            expect(updateServerSpace).not.toHaveBeenCalled()

            fireEvent.click(switchFor('drafts'))
            fireEvent.click(await screen.findByRole('button', { name: 'Make it public' }))
            await waitFor(() => expect(updateServerSpace).toHaveBeenCalledWith('drafts', { isPublic: true }))
        })

        it('going private needs no question, and the line says who sees it now', async () => {
            listServerSpaces.mockResolvedValue([{ id: 'show', label: 'Show', isOwner: true, isPublic: true }])
            updateServerSpace.mockResolvedValue({})
            render(<SpaceHub />)
            await findCard('show')
            const toggle = switchFor('show')
            expect(toggle.getAttribute('aria-checked')).toBe('true')
            expect(cardOf('show').textContent).toContain('On: anyone with the link can open this space, without signing in.')
            fireEvent.click(toggle)
            await waitFor(() => expect(updateServerSpace).toHaveBeenCalledWith('show', { isPublic: false }))
            expect(screen.queryByRole('alertdialog')).toBeNull()
        })

        it('a failure is said in the page notice, not in a browser alert', async () => {
            listServerSpaces.mockResolvedValue([{ id: 'show', label: 'Show', isOwner: true, isPublic: true }])
            updateServerSpace.mockRejectedValue(new Error('The server said no'))
            const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {})
            try {
                render(<SpaceHub />)
                await findCard('show')
                fireEvent.click(switchFor('show'))
                const notice = await screen.findByText(/Could not change who can see “Show”: The server said no/)
                expect(notice.getAttribute('role')).toBe('status')
                expect(alertSpy).not.toHaveBeenCalled()
            } finally {
                alertSpy.mockRestore()
            }
        })

        it('Manage is grouped, and Delete sits in its own group, apart from Archive', async () => {
            listServerSpaces.mockResolvedValue([{ id: 'mine', label: 'Mine', isOwner: true }])
            render(<SpaceHub />)
            await findCard('mine')
            const card = openManageFor('mine')
            const groups = [...card.querySelectorAll('.ssh-manage [role="group"]')].map((g) => g.getAttribute('aria-label'))
            expect(groups).toEqual(['Name', 'Who can see it', 'Invite people', 'History and backup', 'Put away', 'Delete'])
            const buttonIn = (label) => [...card.querySelectorAll('.ssh-card-btn')].find((b) => b.textContent === label)
            expect(buttonIn('Delete').closest('[role="group"]')).not.toBe(buttonIn('Archive').closest('[role="group"]'))
            // the developer things are folded under More
            expect(buttonIn('GitHub sync').closest('details')).toBeTruthy()
            fireEvent.click(buttonIn('Orders from visitors'))
            expect(navigateToStudioPath).toHaveBeenCalledWith('/mine/studio/orders')
        })
    })

    // 2026-10-05: Delete was a window.confirm that said "cannot be undone" and
    // removed the directory. It is a dialog that names what goes now, and the
    // space waits in the Trash.
    describe('delete and the trash', () => {
        const clickDelete = (spaceId) => {
            const card = openManageFor(spaceId)
            fireEvent.click([...card.querySelectorAll('.ssh-card-btn')].find((b) => b.textContent === 'Delete'))
        }

        it('names the projects and the size, says 30 days in the Trash, and moves the space there', async () => {
            listServerSpaces.mockResolvedValue([{ id: 'mine', label: 'Mine', isOwner: true }])
            getSpaceFootprint.mockResolvedValue({ projects: 3, orders: 0, bytes: 2 * 1024 * 1024, protected: null, holdMs: 30 * 24 * 3600 * 1000 })
            deleteServerSpace.mockResolvedValue({ ok: true, trashed: true, projects: 3 })
            const confirmSpy = vi.spyOn(window, 'confirm')

            render(<SpaceHub />)
            await findCard('mine')
            clickDelete('mine')

            const dialog = await screen.findByRole('dialog')
            expect(dialog.textContent).toContain('Delete the space “Mine”?')
            await waitFor(() => expect(dialog.textContent).toContain('3 projects go with it, 2.0 MB in all.'))
            expect(dialog.textContent).toContain('Trash for 30 days')
            expect(dialog.textContent).not.toContain('order')
            // not the old browser confirm
            expect(confirmSpy).not.toHaveBeenCalled()
            expect(deleteServerSpace).not.toHaveBeenCalled()

            fireEvent.click(screen.getByRole('button', { name: 'Move to Trash' }))
            await waitFor(() => expect(deleteServerSpace).toHaveBeenCalledWith('mine'))
            await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
            confirmSpy.mockRestore()
        })

        it.each([
            [{ projects: 2, orders: 12, bytes: 1024 }, '2 projects go with it, 1 KB in all. It takes 12 orders from visitors along.'],
            [{ projects: 0, orders: 1, bytes: 0 }, 'It has no projects. It takes 1 order from visitors along.']
        ])('says how many orders go with the space, when it has some (%o)', async (held, words) => {
            listServerSpaces.mockResolvedValue([{ id: 'mine', label: 'Mine', isOwner: true }])
            getSpaceFootprint.mockResolvedValue({ ...held, protected: null })
            render(<SpaceHub />)
            await findCard('mine')
            clickDelete('mine')
            const dialog = await screen.findByRole('dialog')
            await waitFor(() => expect(dialog.textContent).toContain(words))
            expect(dialog.textContent).toContain('you can bring it back, with its projects and orders.')
        })

        it('after a delete, the notice offers Undo, which brings the space back from the Trash', async () => {
            listServerSpaces.mockResolvedValue([{ id: 'mine', label: 'Mine', isOwner: true }])
            getSpaceFootprint.mockResolvedValue({ projects: 0, bytes: 0, protected: null })
            deleteServerSpace.mockResolvedValue({ ok: true, trashed: true, projects: 0 })
            restoreServerSpace.mockResolvedValue({ ok: true })
            render(<SpaceHub />)
            await findCard('mine')
            clickDelete('mine')
            await screen.findByText(/It is empty: no projects/)
            fireEvent.click(screen.getByRole('button', { name: 'Move to Trash' }))
            expect(await screen.findByText('“Mine” is in the Trash for 30 days.')).toBeTruthy()
            fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
            await waitFor(() => expect(restoreServerSpace).toHaveBeenCalledWith('mine'))
        })

        it('Cancel deletes nothing', async () => {
            listServerSpaces.mockResolvedValue([{ id: 'mine', label: 'Mine', isOwner: true }])
            getSpaceFootprint.mockResolvedValue({ projects: 0, bytes: 0, protected: null })
            render(<SpaceHub />)
            await findCard('mine')
            clickDelete('mine')
            await screen.findByText(/It is empty: no projects/)
            fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
            expect(screen.queryByRole('dialog')).toBeNull()
            expect(deleteServerSpace).not.toHaveBeenCalled()
        })

        it('a permanent space is refused up front; an admin can unmark it first', async () => {
            authState = { ...authState, role: 'admin' }
            listServerSpaces.mockResolvedValue([{ id: 'kept', label: 'Kept', isOwner: true, permanent: true }])
            getSpaceFootprint.mockResolvedValue({ projects: 1, bytes: 10, protected: 'permanent' })
            updateServerSpace.mockResolvedValue({})
            render(<SpaceHub />)
            await findCard('kept')
            clickDelete('kept')
            const dialog = await screen.findByRole('dialog')
            await waitFor(() => expect(dialog.textContent).toContain('marked permanent'))
            expect(screen.queryByRole('button', { name: 'Move to Trash' })).toBeNull()
            fireEvent.click(screen.getByRole('button', { name: 'Unmark permanent' }))
            await waitFor(() => expect(updateServerSpace).toHaveBeenCalledWith('kept', { permanent: false }))
            expect(await screen.findByRole('button', { name: 'Move to Trash' })).toBeTruthy()
        })

        it('the Trash lists what was deleted with days left, and Restore brings it back', async () => {
            listServerSpaces.mockResolvedValue([{ id: 'mine', label: 'Mine', isOwner: true }])
            listTrashedSpaces.mockResolvedValue({
                spaces: [{ id: 'old-one', label: 'Old One', projectCount: 2, restorableUntil: Date.now() + 5 * 24 * 3600 * 1000 }],
                ttlMs: 30 * 24 * 3600 * 1000
            })
            restoreServerSpace.mockResolvedValue({ ok: true })
            render(<SpaceHub />)
            await findCard('mine')
            fireEvent.click(await screen.findByRole('button', { name: /^Trash · 1/ }))
            const row = await waitFor(() => {
                const el = document.querySelector('[data-trashed-space="old-one"]')
                if (!el) throw new Error('no trash row')
                return el
            })
            expect(row.textContent).toContain('Old One')
            expect(row.textContent).toContain('2 projects · 5 days left')
            fireEvent.click([...row.querySelectorAll('button')].find((b) => b.textContent === 'Restore'))
            await waitFor(() => expect(restoreServerSpace).toHaveBeenCalledWith('old-one'))
        })

        it('Delete forever asks a second time before it purges', async () => {
            listServerSpaces.mockResolvedValue([{ id: 'mine', label: 'Mine', isOwner: true }])
            listTrashedSpaces.mockResolvedValue({
                spaces: [{ id: 'old-one', label: 'Old One', projectCount: 0, restorableUntil: Date.now() + 3 * 24 * 3600 * 1000 }],
                ttlMs: 0
            })
            purgeServerSpace.mockResolvedValue({ ok: true })
            render(<SpaceHub />)
            await findCard('mine')
            fireEvent.click(await screen.findByRole('button', { name: /^Trash · 1/ }))
            fireEvent.click(await screen.findByRole('button', { name: 'Delete forever…' }))
            expect(purgeServerSpace).not.toHaveBeenCalled()
            fireEvent.click(await screen.findByRole('button', { name: 'Remove for good' }))
            await waitFor(() => expect(purgeServerSpace).toHaveBeenCalledWith('old-one'))
        })

        it('the Trash and the last question name the orders that would be gone, when there are some', async () => {
            listServerSpaces.mockResolvedValue([{ id: 'mine', label: 'Mine', isOwner: true }])
            const restorableUntil = Date.now() + 5 * 24 * 3600 * 1000
            listTrashedSpaces.mockResolvedValue({
                spaces: [
                    { id: 'old-shop', label: 'Old Shop', projectCount: 1, orderCount: 12, restorableUntil },
                    { id: 'old-one', label: 'Old One', projectCount: 2, orderCount: 0, restorableUntil }
                ],
                ttlMs: 0
            })
            render(<SpaceHub />)
            await findCard('mine')
            fireEvent.click(await screen.findByRole('button', { name: /^Trash · 2/ }))
            for (const [id, holds, last] of [
                ['old-shop', '1 project · 12 orders · 5 days left', 'Remove for good with 12 orders'],
                ['old-one', '2 projects · 5 days left', 'Remove for good']
            ]) {
                const row = await waitFor(() => {
                    const el = document.querySelector(`[data-trashed-space="${id}"]`)
                    if (!el) throw new Error('no trash row')
                    return el
                })
                expect(row.textContent).toContain(holds)
                fireEvent.click(within(row).getByRole('button', { name: 'Delete forever…' }))
                expect(within(row).getByRole('button', { name: last })).toBeTruthy()
            }
            expect(purgeServerSpace).not.toHaveBeenCalled()
        })

        it('shows no Trash button when nothing is in it', async () => {
            listServerSpaces.mockResolvedValue([{ id: 'mine', label: 'Mine', isOwner: true }])
            render(<SpaceHub />)
            await findCard('mine')
            expect(screen.queryByRole('button', { name: /^Trash/ })).toBeNull()
        })
    })

    // 2026-10-07: the list view had no Manage and nobody could archive a space.
    // Archive keeps the space whole (PATCH archived), takes it out of the default
    // list and shows it under "Archived", where Unarchive is the same one action.
    describe('list view Manage and archive', () => {
        const spacesNow = () => ([
            { id: 'mine', label: 'Mine', isOwner: true, isPublic: true, publishedProjectId: 'p1' },
            { id: 'old', label: 'Old Show', isOwner: true, archivedAt: 1760000000000 },
        ])
        const manageBtn = (spaceId) => [...rowOf(spaceId).querySelectorAll('.ssh-card-btn')].find((b) => b.textContent === 'Manage')
        const listPanelBtn = (label) => [...document.querySelectorAll('.ssh-list-manage .ssh-card-btn')].find((b) => b.textContent === label)

        it('shows Manage on a list row, and it opens the same actions the card has', async () => {
            localStorage.setItem('di_spaces_view', 'list')
            listServerSpaces.mockResolvedValue(spacesNow())
            render(<SpaceHub />)
            await waitFor(() => expect(rowOf('mine')).toBeTruthy())
            fireEvent.click(manageBtn('mine'))
            expect(['Rename', 'Archive', 'Delete'].every((l) => listPanelBtn(l))).toBe(true)
        })

        it('keeps an archived space out of the default list and out of All', async () => {
            localStorage.setItem('di_spaces_view', 'list')
            listServerSpaces.mockResolvedValue(spacesNow())
            render(<SpaceHub />)
            await waitFor(() => expect(rowOf('mine')).toBeTruthy())
            expect(rowOf('old')).toBeNull()
            expect(screen.getByRole('button', { name: /^Archived/ }).textContent).toContain('1')
        })

        it('Archive sends archived: true and reloads', async () => {
            localStorage.setItem('di_spaces_view', 'list')
            listServerSpaces.mockResolvedValue(spacesNow())
            updateServerSpace.mockResolvedValue({})
            render(<SpaceHub />)
            await waitFor(() => expect(rowOf('mine')).toBeTruthy())
            fireEvent.click(manageBtn('mine'))
            fireEvent.click(listPanelBtn('Archive'))
            await waitFor(() => expect(updateServerSpace).toHaveBeenCalledWith('mine', { archived: true }))
        })

        it('the Archived filter lists it, and Unarchive sends archived: false', async () => {
            localStorage.setItem('di_spaces_view', 'list')
            listServerSpaces.mockResolvedValue(spacesNow())
            updateServerSpace.mockResolvedValue({})
            render(<SpaceHub />)
            await waitFor(() => expect(rowOf('mine')).toBeTruthy())
            fireEvent.click(screen.getByRole('button', { name: /^Archived/ }))
            await waitFor(() => expect(rowOf('old')).toBeTruthy())
            expect(rowOf('mine')).toBeNull()
            expect(rowOf('old').textContent).toContain('archived')
            fireEvent.click(manageBtn('old'))
            fireEvent.click(listPanelBtn('Unarchive'))
            await waitFor(() => expect(updateServerSpace).toHaveBeenCalledWith('old', { archived: false }))
        })

        it('offers no Archive to someone who does not manage the space', async () => {
            localStorage.setItem('di_spaces_view', 'list')
            listServerSpaces.mockResolvedValue([{ id: 'theirs', label: 'Theirs', isOwner: false, isPublic: true }])
            render(<SpaceHub />)
            await waitFor(() => expect(rowOf('theirs')).toBeTruthy())
            expect(manageBtn('theirs')).toBeUndefined()
        })
    })

    describe('calm still (the default for a card with no picture)', () => {
        const stubVisible = () => vi.stubGlobal('IntersectionObserver', class {
            constructor(callback) { this.callback = callback }
            observe(target) { this.callback([{ isIntersecting: true, target }]) }
            unobserve() {}
            disconnect() {}
        })

        it('draws a still with the name and starts no hidden app; pressing it opens the 3D in one step', async () => {
            localStorage.removeItem(SPACE_CARD_PREVIEWS_KEY)
            stubVisible()
            try {
                listServerSpaces.mockResolvedValue([
                    { id: 'showroom', label: 'Showroom', isOwner: true, isPublic: true, publishedProjectId: 'p1', blurb: 'A hall for light.' },
                ])
                render(<SpaceHub />)
                const card = await findCard('showroom')
                await waitFor(() => expect(card.querySelector('[data-card-still]')).not.toBeNull())
                // give the boot effect every chance to start a frame
                await new Promise(resolve => setTimeout(resolve, 50))
                expect(card.querySelector('.ssh-card-preview iframe')).toBeNull()
                expect(card.querySelector('[data-card-still]').textContent).toContain('Showroom')
                expect(card.querySelector('[data-card-still]').textContent).toContain('A hall for light.')
                fireEvent.click(card.querySelector('.ssh-card-preview'))
                await waitFor(() => expect(card.querySelector('.ssh-card-live-frame iframe')).not.toBeNull())
            } finally {
                vi.unstubAllGlobals()
            }
        })

        it('keeps the earlier behaviour as a mode: previews=live boots the card frame again', async () => {
            stubVisible()
            try {
                listServerSpaces.mockResolvedValue([
                    { id: 'showroom', label: 'Showroom', isOwner: true, isPublic: true, publishedProjectId: 'p1' },
                ])
                render(<SpaceHub />)
                const card = await findCard('showroom')
                await waitFor(() => expect(card.querySelector('.ssh-card-preview iframe')).not.toBeNull())
                expect(card.querySelector('[data-card-still]')).toBeNull()
            } finally {
                vi.unstubAllGlobals()
            }
        })
    })
})
