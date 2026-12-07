import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import SyncLight from './SyncLight.jsx'
import SurfaceBar from '../components/SurfaceBar.jsx'

const hook = vi.hoisted(() => ({ value: { status: null, now: 0, refresh: () => {} } }))
vi.mock('./useSyncStatus.js', () => ({ default: () => hook.value }))
const api = vi.hoisted(() => ({
    issueJoinCode: vi.fn(),
    revokeJoinCode: vi.fn(),
    stopFollowing: vi.fn()
}))
vi.mock('./syncApi.js', () => api)
vi.mock('../utils/appNavigate.js', () => ({ appNavigate: vi.fn(), setAppNavigate: () => {} }))

const NOW = 1_800_000_000_000
const status = (over = {}, files = {}) => ({
    spaceId: 'moxir',
    now: NOW,
    follows: {
        host: { name: 'show-laptop' }, status: 'following', hostAnswering: true, hostRefused: false, lastAnswerAt: NOW - 500, latencyMs: 120,
        lastEditAt: NOW - 4000, clashes: 0, clashTimes: [], lastError: null,
        files: { pending: 0, failed: 0, carried: 3, bytesPending: 0, ...files }, ...over
    },
    followers: [],
    code: null
})
const show = (value) => { hook.value = { status: value, now: NOW, refresh: vi.fn() } }

beforeEach(() => {
    api.issueJoinCode.mockReset()
    api.revokeJoinCode.mockReset()
    api.stopFollowing.mockReset()
    show(null)
})

describe('the sync light in the bar', () => {
    it('shows nothing when this space is not shared', () => {
        const { container } = render(<SyncLight space="moxir" />)
        expect(container.querySelector('.slight')).toBeNull()
        expect(document.querySelector('.spanel')).toBeNull()
    })

    it('says SYNCED · SHOW-LAPTOP · 0.1 S with a green lamp, and tells the bar it is there', () => {
        show(status())
        const shown = vi.fn()
        render(<SyncLight space="moxir" onShown={shown} />)
        const chip = document.querySelector('.slight')
        expect(chip.querySelector('.slight-text--long').textContent).toBe('SYNCED · SHOW-LAPTOP · 0.1 S')
        expect(chip.className).toContain('slight--ok')
        expect(shown).toHaveBeenLastCalledWith(true)
    })

    it('never says synced while a file is still coming', () => {
        show(status({}, { pending: 2 }))
        render(<SyncLight space="moxir" />)
        const text = document.querySelector('.slight-text--long').textContent
        expect(text).toBe('SYNCING · SHOW-LAPTOP · 2 FILES COMING')
        expect(text).not.toMatch(/SYNCED/)
        expect(document.querySelector('.slight').className).toContain('slight--warn')
    })

    it('says SHOW-LAPTOP NOT ANSWERING · 2 MIN, and the panel says nothing is lost', () => {
        show(status({ hostAnswering: false, status: 'waiting', lastAnswerAt: NOW - 120_000 }))
        render(<SyncLight space="moxir" />)
        expect(document.querySelector('.slight-text--long').textContent).toBe('SHOW-LAPTOP NOT ANSWERING · 2 MIN')
        fireEvent.click(document.querySelector('.slight'))
        expect(document.querySelector('.spanel').textContent).toContain('Edits made here wait and cross when show-laptop is back. Nothing is lost; nothing needs doing.')
    })

    it('opens a panel with the sketch’s rows and its two buttons', () => {
        show(status({ clashTimes: [NOW - 1000] }))
        render(<SyncLight space="moxir" />)
        fireEvent.click(document.querySelector('.slight'))
        const panel = document.querySelector('.spanel')
        expect(panel.textContent).toContain('THIS SPACE IS ALSO ON')
        expect(panel.textContent).toContain('show-laptop — host')
        expect(panel.textContent).toContain('live · last edit 4 s ago')
        expect(panel.textContent).toContain('files still coming')
        expect(panel.textContent).toContain("1 — host's version kept")
        expect([...panel.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Invite a machine', 'Stop following'])
    })

    it('Stop following asks first, then stops, and Keep following changes nothing', async () => {
        show(status())
        api.stopFollowing.mockResolvedValue({ ok: true })
        render(<SyncLight space="moxir" />)
        fireEvent.click(document.querySelector('.slight'))
        fireEvent.click(screen.getByText('Stop following'))
        expect(api.stopFollowing).not.toHaveBeenCalled()
        expect(document.querySelector('.spanel').textContent).toContain('Nothing here is deleted')
        fireEvent.click(screen.getByText('Keep following'))
        expect(api.stopFollowing).not.toHaveBeenCalled()
        fireEvent.click(screen.getByText('Stop following'))
        fireEvent.click(screen.getAllByText('Stop following').pop())
        await waitFor(() => expect(api.stopFollowing).toHaveBeenCalledWith('moxir'))
    })

    it('Invite a machine shows the four words, how long they work, and the address to type', async () => {
        show(status())
        api.issueJoinCode.mockResolvedValue({
            id: 'c1', code: 'AMBER · DESK · NINE · RIVER', words: ['amber', 'desk', 'nine', 'river'],
            expiresAt: NOW + 600_000, now: NOW, ttlSeconds: 600, machine: 'main-desk', addresses: ['http://192.168.1.9:3000'], lan: true
        })
        render(<SyncLight space="moxir" />)
        fireEvent.click(document.querySelector('.slight'))
        fireEvent.click(screen.getByText('Invite a machine'))
        await waitFor(() => expect(document.querySelector('.scode')).not.toBeNull())
        const panel = document.querySelector('.spanel').textContent
        expect(document.querySelector('.scode').textContent).toBe('AMBER · DESK · NINE · RIVER')
        expect(panel).toContain('On the other machine, open di.iiii → Join, and type')
        expect(panel).toContain('Works for 10 minutes · this space only · you can revoke it')
        expect(panel).toContain('http://192.168.1.9:3000')
        expect(api.issueJoinCode).toHaveBeenCalledWith('moxir')

        api.revokeJoinCode.mockResolvedValue({ ok: true })
        fireEvent.click(screen.getByText('Revoke this code'))
        await waitFor(() => expect(api.revokeJoinCode).toHaveBeenCalledWith('moxir', 'c1'))
        await waitFor(() => expect(document.querySelector('.scode')).toBeNull())
    })

    it('says so when no other machine can reach this one, instead of showing an address that cannot work', async () => {
        show(status())
        api.issueJoinCode.mockResolvedValue({ id: 'c1', code: 'A · B · C · D', expiresAt: NOW + 600_000, now: NOW, addresses: [], lan: false })
        render(<SyncLight space="moxir" />)
        fireEvent.click(document.querySelector('.slight'))
        fireEvent.click(screen.getByText('Invite a machine'))
        await waitFor(() => expect(document.querySelector('.scode')).not.toBeNull())
        expect(document.querySelector('.spanel').textContent).toContain('answers only on this machine')
    })

    it('Escape closes the panel', () => {
        show(status())
        render(<SyncLight space="moxir" />)
        fireEvent.click(document.querySelector('.slight'))
        expect(document.querySelector('.spanel')).not.toBeNull()
        act(() => { fireEvent.keyDown(window, { key: 'Escape' }) })
        expect(document.querySelector('.spanel')).toBeNull()
    })

    it('is part of the space bar: the bar carries it when there is a space, and says it has a second row', () => {
        show(status())
        render(<SurfaceBar space="moxir" spaceLabel="MOXIR" />)
        expect(document.querySelector('.sbar .sbar-sync .slight')).not.toBeNull()
        expect(document.querySelector('.sbar').className).toContain('sbar--sync')
    })

    it('a bar with no space has no light, and an unshared space leaves the bar as it was', () => {
        show(status())
        render(<SurfaceBar />)
        expect(document.querySelector('.slight')).toBeNull()
        cleanup()
        show(null)
        render(<SurfaceBar space="moxir" />)
        expect(document.querySelector('.slight')).toBeNull()
        expect(document.querySelector('.sbar').className).not.toContain('sbar--sync')
    })
})

// The light gives way first (round 7g of #1430): jsdom has no layout, so the
// widths are set here as a full bar would have them. A place name is cut while
// the light shows its full words, and whole once it shows the short form.
describe('the light gives way before the place names', () => {
    const hosted = (followers) => ({ spaceId: 'demo-space', now: NOW, follows: null, followers, code: null })
    const silentD = () => hosted([{ machineId: 'd', name: 'Machine D', seenAt: NOW - 21_000 }, { machineId: 'b', name: 'Machine B', seenAt: NOW }])
    const widths = (full) => {
        const sw = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollWidth')
        const cw = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth')
        const compact = (el) => Boolean(el.closest('.sbar')?.querySelector('.slight--compact'))
        Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return 100 } })
        Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get() {
            if (this.classList.contains('sbar-where')) return full || compact(this) ? 100 : 160
            return 100
        } })
        return () => {
            if (sw) Object.defineProperty(HTMLElement.prototype, 'scrollWidth', sw); else delete HTMLElement.prototype.scrollWidth
            if (cw) Object.defineProperty(HTMLElement.prototype, 'clientWidth', cw); else delete HTMLElement.prototype.clientWidth
        }
    }
    const bar = () => render(
        <nav className="sbar"><a className="sbar-where" href="/x">Install Check</a><a className="sbar-where" href="/y">Installation</a><SyncLight space="demo-space" /></nav>
    )

    it('says 1 MACHINE NOT ANSWERING · 21 S when the full words would cut a place name; the full words stay its title and name', () => {
        show(silentD())
        const undo = widths(false)
        try {
            bar()
            const chip = document.querySelector('.slight')
            expect(chip.className).toContain('slight--compact')
            expect(chip.querySelector('.slight-text--short').textContent).toBe('1 MACHINE NOT ANSWERING · 21 S')
            expect(chip.getAttribute('title')).toBe('MACHINE D NOT ANSWERING · 21 S')
            expect(chip.getAttribute('aria-label')).toBe('MACHINE D NOT ANSWERING · 21 S')
            for (const el of document.querySelectorAll('.sbar-where')) expect(el.scrollWidth).toBeLessThanOrEqual(el.clientWidth)
        } finally { undo() }
    })

    it('drops to its lamp and count only when even the short form would cut (a very long name, a narrow bar)', () => {
        const long = 'Machine D in the far rehearsal room behind the stage'
        show(hosted([{ machineId: 'd', name: long, seenAt: NOW - 31_000 }, { machineId: 'b', name: 'Machine B', seenAt: NOW }]))
        const sw = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollWidth')
        const cw = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth')
        Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return 100 } })
        // A narrow bar: every place name and both word forms cut, until the light shows only its mark.
        Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get() {
            const marked = Boolean(this.closest('.sbar')?.querySelector('.slight--mark'))
            if (this.classList.contains('sbar-where')) return marked ? 100 : 160
            if (this.classList.contains('slight-text--long') || this.classList.contains('slight-text--short')) return 180
            return 100
        } })
        try {
            render(<nav className="sbar"><a className="sbar-where" href="/x">A very long space name for the rehearsal week</a><a className="sbar-where" href="/y">Installation of the whole house</a><SyncLight space="demo-space" /></nav>)
            const chip = document.querySelector('.slight')
            expect(chip.className).toContain('slight--mark')
            expect(chip.className).not.toContain('slight--compact')
            expect(chip.querySelector('.slight-lamp')).not.toBeNull()
            expect(chip.querySelector('.slight-text--mark').textContent).toBe('1')
            expect(chip.getAttribute('title')).toBe('MACHINE D IN THE FAR RE… NOT ANSWERING · 31 S')
            expect(chip.getAttribute('aria-label')).toBe(chip.getAttribute('title'))
            for (const el of document.querySelectorAll('.sbar-where')) expect(el.scrollWidth).toBeLessThanOrEqual(el.clientWidth)
        } finally {
            if (sw) Object.defineProperty(HTMLElement.prototype, 'scrollWidth', sw); else delete HTMLElement.prototype.scrollWidth
            if (cw) Object.defineProperty(HTMLElement.prototype, 'clientWidth', cw); else delete HTMLElement.prototype.clientWidth
        }
    })

    it('keeps the short form when the destinations row can give the room (links go behind More), not the lamp alone', () => {
        show(silentD())
        const sw = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollWidth')
        const cw = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth')
        Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return this.classList.contains('sbar-links') ? 300 : 100 } })
        Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get() {
            if (this.classList.contains('slight-text--long')) return 180
            if (this.classList.contains('slight-text--short')) return 140
            return this.classList.contains('sbar-links') ? 300 : 100
        } })
        try {
            render(<nav className="sbar"><a className="sbar-where" href="/x">Install Check</a><div className="sbar-links" style={{ minWidth: 120 }} /><SyncLight space="demo-space" /></nav>)
            const chip = document.querySelector('.slight')
            expect(chip.className).toContain('slight--compact')
            expect(chip.className).not.toContain('slight--mark')
            expect(chip.querySelector('.slight-text--short').textContent).toBe('1 MACHINE NOT ANSWERING · 21 S')
        } finally {
            if (sw) Object.defineProperty(HTMLElement.prototype, 'scrollWidth', sw); else delete HTMLElement.prototype.scrollWidth
            if (cw) Object.defineProperty(HTMLElement.prototype, 'clientWidth', cw); else delete HTMLElement.prototype.clientWidth
        }
    })

    it('keeps the full words while everything fits', () => {
        show(silentD())
        const undo = widths(true)
        try {
            bar()
            const chip = document.querySelector('.slight')
            expect(chip.className).not.toContain('slight--compact')
            expect(chip.querySelector('.slight-text--long').textContent).toBe('MACHINE D NOT ANSWERING · 21 S')
        } finally { undo() }
    })
})
