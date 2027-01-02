import React from 'react'
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../services/apiClient.js', () => ({
    getMonitor: vi.fn(),
    getMonitorPrs: vi.fn().mockResolvedValue({ ok: true, prs: [{ number: 9, title: 'a waiting change', branch: 'feat/x', base: 'dev', author: 'dob-0', draft: false, updatedAt: null, url: 'https://github.com/dob-0/di.iiii/pull/9' }] }),
    monitorStreamUrl: () => '/api/monitor/stream',
    postMonitorAsk: vi.fn()
}))

import { getMonitor, postMonitorAsk } from '../../services/apiClient.js'
import MonitorSection, { feedsSubtitle, hashFor, machinesSubtitle, formatBytes, nextBackoff, tabFromHash, timeAgo } from './MonitorSection.jsx'
import { tierState, heroState } from './MonitorOverview.jsx'

const snapshot = (over = {}) => ({
    generatedAt: new Date().toISOString(),
    host: 'main-desk',
    configured: true,
    panels: {
        machines: { ok: true, online: 2, total: 3, rows: [
            { id: '100.1.1.1', name: 'main-desk', os: 'linux', ip: '100.1.1.1', online: true, self: true, lastSeen: null, tx: 2048, rx: 1024 },
            { id: '100.1.1.2', name: 'test-pi', os: 'linux', ip: '100.1.1.2', online: true, lastSeen: null, tx: 0, rx: 0 },
            { id: '100.1.1.3', name: 'team-laptop', os: 'linux', ip: '100.1.1.3', online: false, lastSeen: '2026-10-01T00:00:00Z', tx: 0, rx: 0 }
        ] },
        network: { ok: true, up: 1, total: 2, rows: [
            { id: 'https://dev.example', name: 'dev tier', url: 'https://dev.example', status: 200, ms: 120, ok: true },
            { id: 'https://prod.example', name: 'prod tier', url: 'https://prod.example', status: 0, ms: 3000, ok: false, error: 'timeout' }
        ] },
        agents: { ok: true, live: 2, busy: 1, total: 9, accounts: ['.claude', '.claude-di'], rows: [
            { account: '.claude', sessionId: 'aaaaaaaa-1', title: 'Build the monitor', status: 'busy', kind: 'interactive', branch: 'feat/monitor', cwd: '/w', model: 'm', lastActivity: new Date().toISOString() },
            { account: '.claude-di', sessionId: 'bbbbbbbb-2', title: 'Venue B lights', status: 'idle', kind: 'interactive', branch: null, cwd: '/w2', model: 'm', lastActivity: new Date().toISOString() }
        ] },
        services: { ok: true, running: 3, failed: 1, rows: [
            { unit: 'di-server.service', active: 'active', sub: 'running', description: 'di server' },
            { unit: 'broken.service', active: 'failed', sub: 'failed', description: 'broken thing' }
        ] },
        connected: { ok: true, live: 1, total: 2, rows: [
            { id: 'laser', title: 'Lasers', state: 'idle', detail: '0/6 cubes connected · safe' },
            { id: 'osc', title: 'OSC', state: 'ok', detail: '1 listener' }
        ] },
        presence: { ok: true, people: 3, places: 1, rows: [
            { id: 'space:venue-b', kind: 'space', target: 'venue-b', people: [
                { name: 'Sample User B', since: new Date().toISOString() }, { name: 'Sample User K', since: null }, { name: 'guest', since: null }
            ] }
        ] },
        pullRequests: { ok: false, error: 'gh not installed', rows: [] },
        tasks: { ok: true, configured: 1, rows: [{ id: 't', title: 'Open asks', ok: true, lines: ['N1 fix lights', 'N2 deploy'] }] },
        shows: { ok: true, configured: 0, rows: [] },
        ...over
    }
})

// the contract's new fields (tiers, spaces, asks, reports, map)
const contract = (over = {}) => ({
    ...snapshot(),
    reports: [
        { host: 'test-pi', reportedAt: new Date().toISOString(), stale: false, panels: { agents: { live: 2 } } },
        { host: 'team-laptop', reportedAt: '2026-11-15T00:00:00Z', stale: true, panels: {} }
    ],
    tiers: { ok: true, rows: [
        { id: 'prod', url: 'https://diiii.xyz', status: 'ok', ms: 90, commit: 'aaaaaaa1111', builtAt: '2026-11-10T00:00:00Z', behindDev: 12 },
        { id: 'dev', source: 'self', url: 'https://dev.diiii.xyz', status: 'ok', ms: 120, commit: 'bbbbbbb2222', builtAt: new Date().toISOString(), behindDev: 0 },
        { id: 'local:main-desk', url: 'http://diiii.localhost', status: 'ok', ms: 8, commit: 'ccccccc3333', builtAt: new Date().toISOString(), behindDev: 0 },
        { id: 'local:test-pi', url: 'http://test-pi', status: 'ok', ms: 30, commit: 'bbbbbbb2222', builtAt: new Date().toISOString(), behindDev: 0 }
    ] },
    spaces: { ok: true, rows: [
        { tier: 'dev', slug: 'venue-b', visibility: 'private' }, { tier: 'dev', slug: 'docs', visibility: 'public' }, { tier: 'prod', slug: 'docs', visibility: 'public' }
    ] },
    asks: { ok: true, rows: [
        { id: 'N1', state: 'open', touched: '2026-11-15T10:00:00Z', text: 'older ask', source: 'ledger' },
        { id: 'N2', state: 'open', touched: '2026-11-16T10:00:00Z', text: 'newest ask', source: 'page' }
    ] },
    map: {
        nodes: [
            { id: 'machine:main-desk', kind: 'machine', label: 'main-desk', state: 'ok' },
            { id: 'machine:team-laptop', kind: 'machine', label: 'team-laptop', state: 'off' },
            { id: 'tier:dev', kind: 'tier', label: 'dev', state: 'ok' },
            { id: 'space:venue-b', kind: 'space', label: 'venue-b', state: 'warn' },
            { id: 'show:muth', kind: 'show', label: 'MUTH', state: 'ok' },
            { id: 'agent:a1', kind: 'agent', label: 'Build the monitor', state: 'ok' }
        ],
        edges: [
            { from: 'machine:main-desk', to: 'tier:dev', kind: 'runs' },
            { from: 'tier:dev', to: 'space:venue-b', kind: 'holds' },
            { from: 'space:venue-b', to: 'show:muth', kind: 'holds' },
            { from: 'agent:a1', to: 'machine:main-desk', kind: 'works-on' }
        ]
    },
    ...over
})

class FakeEventSource {
    static instances = []
    static CLOSED = 2
    constructor(url) { this.url = url; this.listeners = {}; this.closed = false; this.readyState = 1; FakeEventSource.instances.push(this) }
    addEventListener(t, f) { this.listeners[t] = f }
    removeEventListener(t) { delete this.listeners[t] }
    close() { this.closed = true }
    emit(data) { this.listeners.snapshot?.({ data: JSON.stringify(data) }) }
    beat() { this.listeners.heartbeat?.({ data: JSON.stringify({ at: new Date().toISOString() }) }) }
}

describe('MonitorSection', () => {
    beforeEach(() => {
        getMonitor.mockReset()
        try { window.localStorage.removeItem('di.monitor.layer'); window.localStorage.removeItem('di.monitor.tab') } catch { /* none */ }
        window.history.replaceState(null, '', '/') // the tab lives in the link now: each test starts on Board
    })
    afterEach(() => { vi.useRealTimers() })

    it('shows its data under StrictMode (mount, unmount, mount again)', async () => {
        getMonitor.mockResolvedValue(snapshot())
        render(<React.StrictMode><MonitorSection /></React.StrictMode>)
        await waitFor(() => expect(screen.getByText('2/3')).toBeTruthy())
        expect(screen.queryByText(/loading…/)).toBeNull()
    })

    describe('info layers', () => {
        const layered = () => {
            const base = snapshot()
            return { ...base, panels: { ...base.panels,
                machines: { ...base.panels.machines, rows: [...base.panels.machines.rows.map((r) => ({ ...r, layer: 'private' })), { id: '100.1.1.9', name: 'handset', os: 'android', ip: '100.1.1.9', online: true, lastSeen: null, tx: 0, rx: 0, layer: 'personal' }] } } }
        }
        // a studio machine's name, read from the test data (no real name in a new line)
        const studioName = () => snapshot().panels.machines.rows.find((r) => !r.self && r.os === 'linux' && r.online).name
        const panelNames = () => [...document.querySelectorAll('[data-panel]')].map((n) => n.getAttribute('data-panel'))
        it('each panel header shows its layer and the pick is All at first', async () => {
            getMonitor.mockResolvedValue(layered())
            render(<MonitorSection />)
            await waitFor(() => expect(screen.getByText('Build the monitor')).toBeTruthy())
            expect(document.querySelector('[data-panel="agents"] .monitor-layer-tag').getAttribute('data-layer')).toBe('private')
            expect(document.querySelector('[data-panel="credits"] .monitor-layer-tag').getAttribute('data-layer')).toBe('personal')
            expect(document.querySelector('[data-layer-pick]').getAttribute('data-layer-pick')).toBe('all')
            expect(screen.getByText('handset')).toBeTruthy()
        })

        it('Personal hides the private panels and rows and is remembered; Private hides the credits and the phone', async () => {
            getMonitor.mockResolvedValue(layered())
            const first = render(<MonitorSection />)
            await waitFor(() => expect(screen.getByText('Build the monitor')).toBeTruthy())
            fireEvent.click(document.querySelector('[data-layer-filter="personal"]'))
            expect(panelNames().sort()).toEqual(['credits', 'machines', 'workflowHealth'])
            expect(screen.getByText('handset')).toBeTruthy()
            expect(screen.queryByText(studioName())).toBeNull()
            expect(window.localStorage.getItem('di.monitor.layer')).toBe('personal')
            first.unmount()
            render(<MonitorSection />)
            await waitFor(() => expect(document.querySelector('[data-layer-pick]').getAttribute('data-layer-pick')).toBe('personal'))
            fireEvent.click(document.querySelector('[data-layer-filter="private"]'))
            expect(panelNames()).not.toContain('credits')
            expect(screen.queryByText('handset')).toBeNull()
            expect(screen.getByText(studioName())).toBeTruthy()
        })
    })

    it('shows every panel and greys only the broken one', async () => {
        getMonitor.mockResolvedValue(snapshot())
        render(<MonitorSection />)
        await waitFor(() => expect(screen.getByText('2/3')).toBeTruthy())
        expect(screen.getByText('Build the monitor')).toBeTruthy()
        expect(screen.getByText('Venue B lights')).toBeTruthy()
        expect(screen.getByText(/gh not installed/)).toBeTruthy()
        expect(screen.getByText(/N1 fix lights/)).toBeTruthy()
        // failed services sort first
        const ids = [...document.querySelectorAll('[data-monitor-id^="s:"]')].map((n) => n.getAttribute('data-monitor-id'))
        expect(ids[0]).toBe('s:broken.service')
    })

    it('the Shared tab shows the dev picture; the other tabs say they are this machine', async () => {
        const data = contract({ host: 'studio-laptop', shared: { state: 'ok', at: new Date().toISOString(), data: {
            machines: [{ host: 'main-desk', reportedAt: new Date().toISOString(), stale: false, commit: 'abcdef1234' }],
            pullRequests: { ok: true, from: 'main-desk', rows: [{ number: 5, title: 'Shared PR', draft: false }] },
            spaces: { ok: true, rows: [] }, asks: { ok: true, rows: [] }, shows: [], tasks: []
        } } })
        getMonitor.mockResolvedValue(data)
        render(<MonitorSection />)
        await waitFor(() => screen.getByLabelText('Tiers overview'))
        expect(document.querySelector('[data-this-machine]').textContent).toContain('This machine: studio-laptop')
        fireEvent.click(document.querySelector('[data-monitor-tab="shared"]'))
        expect(document.querySelector('[data-shared-pr="5"]').textContent).toContain('Shared PR')
        expect(document.querySelector('[data-shared-machine="main-desk"]')).toBeTruthy()
        expect(document.querySelector('[data-this-machine]')).toBeNull()
    })

    it('a chat opens the one drawer with every field, a link to its machine, the raw record, and the link keeps it', async () => {
        const data = contract({ chats: { ok: true, state: 'live', counts: { ask: 1, working: 0, idle: 0, total: 1 }, heardSecondsAgo: 3, rows: [
            { id: 'chat-1', title: 'Cinema job', group: 'ask', status: 'idle', says: 'waiting', asks: ['plug it in', 'and this'], idleMinutes: 4, failed: false, host: 'main-desk' }
        ] } })
        getMonitor.mockResolvedValue(data)
        render(<MonitorSection />)
        await waitFor(() => screen.getByLabelText('Tiers overview'))
        fireEvent.click(document.querySelector('[data-monitor-tab="workspace"]'))
        fireEvent.click(document.querySelector('[data-chat-id="chat-1"]'))
        const drawer = document.querySelector('.monitor-drawer')
        expect(drawer.getAttribute('data-drawer-kind')).toBe('chat')
        const labels = [...drawer.querySelectorAll('.monitor-field dt')].map((n) => n.textContent)
        expect(labels).toEqual(['Id', 'Title', 'Group', 'Status', 'Says', 'Asks', 'Idle minutes', 'Failed', 'Host'])
        expect(within(drawer).getByText('plug it in, and this')).toBeTruthy()
        expect(drawer.querySelector('[data-detail-raw]').textContent).toContain('"idleMinutes": 4')
        expect(window.location.hash).toBe('#monitor/chat/chat-1')
        // the link to its machine opens that machine in the same drawer
        fireEvent.click(drawer.querySelector('[data-related^="machine:"]'))
        expect(document.querySelector('.monitor-drawer').getAttribute('data-drawer-kind')).toBe('machine')
        expect(window.location.hash).toBe('#monitor/machine/100.1.1.1')
        fireEvent.keyDown(window, { key: 'Escape' })
        expect(document.querySelector('.monitor-drawer')).toBeNull()
        expect(window.location.hash).toBe('#monitor/tab/workspace') // the drawer closed: the link keeps the tab it is on
    })

    // 12-15 N9650 / 12-16 N9867: a link opens the Chats tab (di-open lands there), a picked tab is in the link and remembered
    it('#monitor-full/tab/chats opens the Chats tab; a picked tab goes into the link and is the next visit\'s tab', async () => {
        getMonitor.mockResolvedValue(contract())
        window.history.replaceState(null, '', '/#monitor-full/tab/chats')
        const first = render(<MonitorSection />)
        await waitFor(() => expect(document.querySelector('[data-monitor-tab="chats"]').className).toContain('is-active'))
        expect(window.location.hash).toBe('#monitor-full/tab/chats')
        fireEvent.click(document.querySelector('[data-monitor-tab="models"]'))
        expect(window.location.hash).toBe('#monitor-full/tab/models')
        fireEvent.click(document.querySelector('[data-monitor-tab="board"]'))
        expect(window.location.hash).toBe('#monitor-full') // Board is the plain link
        fireEvent.click(document.querySelector('[data-monitor-tab="usage"]'))
        first.unmount()
        window.history.replaceState(null, '', '/#monitor')
        render(<MonitorSection />)
        await waitFor(() => expect(document.querySelector('[data-monitor-tab="usage"]').className).toContain('is-active'))
        // a link to an unknown tab is no tab and no open item
        expect(tabFromHash('#monitor/tab/nope')).toBeNull()
        expect(tabFromHash('#monitor-full/tab/chats')).toBe('chats')
        expect(hashFor(false, { kind: 'chat', id: 'c1' }, 'chats')).toBe('#monitor/chat/c1') // the open item's link wins
    })

    it('the filter reaches chats and counts what matches', async () => {
        getMonitor.mockResolvedValue(contract({ chats: { ok: true, state: 'live', counts: { ask: 0, working: 0, idle: 2, total: 2 }, heardSecondsAgo: 3, rows: [
            { id: 'a', title: 'Alpha', group: 'idle', status: 'idle', says: '', asks: [], idleMinutes: 4, failed: false, host: 'main-desk' },
            { id: 'b', title: 'Beta', group: 'idle', status: 'idle', says: '', asks: [], idleMinutes: 9, failed: false, host: 'studio' }
        ] } }))
        render(<MonitorSection />)
        await waitFor(() => screen.getByLabelText('Tiers overview'))
        fireEvent.click(document.querySelector('[data-monitor-tab="workspace"]'))
        expect(document.querySelectorAll('[data-chat-id]').length).toBe(2)
        fireEvent.change(screen.getByLabelText('Filter every panel'), { target: { value: 'studio' } })
        expect([...document.querySelectorAll('[data-chat-id]')].map((n) => n.getAttribute('data-chat-id'))).toEqual(['b'])
        expect(document.querySelector('[data-filter-count]').textContent).toMatch(/^\d+ of \d+ match$/)
    })

    it('every panel says live, turns late at twice its interval and old far past it', async () => {
        vi.useFakeTimers()
        try {
            // the server goes quiet after the first answer: nothing refreshes the panels
            getMonitor.mockResolvedValueOnce(contract()).mockRejectedValue(new Error('quiet'))
            render(<MonitorSection />)
            await act(async () => { await Promise.resolve() })
            const state = (name) => document.querySelector(`[data-live-panel="${name}"]`)?.getAttribute('data-live-state')
            expect(state('machines')).toBe('live')
            await act(async () => { vi.advanceTimersByTime(11000) })
            expect(state('machines')).toBe('late')
            await act(async () => { vi.advanceTimersByTime(25000) })
            expect(state('machines')).toBe('old')
        } finally { vi.useRealTimers() }
    })

    it('filters every panel and opens the inspector', async () => {
        getMonitor.mockResolvedValue(snapshot())
        render(<MonitorSection />)
        await waitFor(() => screen.getByText('Build the monitor'))
        fireEvent.change(screen.getByLabelText('Filter every panel'), { target: { value: 'venue' } })
        expect(screen.queryByText('Build the monitor')).toBeNull()
        fireEvent.click(screen.getByText('Venue B lights'))
        expect(screen.getByText('Account')).toBeTruthy()
        expect(screen.getByText('/w2')).toBeTruthy()
    })

    it('shows the Credits tile and box, and a credit row opens the drawer', async () => {
        const snap = snapshot()
        snap.panels.credits = { ok: true, configured: 1, ready: 1, total: 2, rows: [
            { id: '0:plan:dob', name: 'plan:dob', available: true, meter: '7d 62%', have: 'login', why: '' },
            { id: '1:api:studio', name: 'api:studio', available: false, meter: 'n/a', have: 'key SPENT', why: 'SPENT: credit balance is too low' }
        ] }
        getMonitor.mockResolvedValue(snap)
        render(<MonitorSection />)
        await waitFor(() => screen.getByText('Build the monitor'))
        expect(screen.getByText('Credits ready')).toBeTruthy()
        expect(screen.getByText('Credits ready').parentElement.textContent).toMatch(/1\/2/)
        const row = document.querySelector('[data-monitor-id="cr:1:api:studio"]')
        expect(row.textContent).toMatch(/not ready/)
        fireEvent.click(row)
        expect(row.getAttribute('aria-pressed')).toBe('true')
        expect(within(document.querySelector('.monitor-drawer')).getAllByText('Credit route').length).toBeGreaterThan(0)
    })

    // The credits command is slow once an hour (12 s measured 2026-11-20); the server then answers "checking" or shows the last list as old.
    it('credits while the first list is still being read: says so, no 0/0, no "No credits reported"', async () => {
        const snap = snapshot()
        snap.panels.credits = { ok: true, configured: 1, ready: 0, total: 0, rows: [], checking: true }
        getMonitor.mockResolvedValue(snap)
        render(<MonitorSection />)
        await waitFor(() => screen.getByText('Build the monitor'))
        expect(document.querySelector('[data-credits="checking"]').textContent).toMatch(/Checking now/)
        expect(screen.getByText('Credits ready').parentElement.textContent).not.toMatch(/0\/0/)
        expect(screen.getByText('Credits ready').parentElement.textContent).toMatch(/—/)
        expect(screen.queryByText('No credits reported.')).toBeNull()
    })

    it('credits that were read a while ago: the list stays, the note says how old (on the server clock) and why', async () => {
        const rows = [{ id: '0:plan:dob', name: 'plan:dob', available: true, meter: '7d 62%', have: 'login', why: '' }]
        // the server's clock, a long way from this page's: the age is the server's `at` minus `checkedAt`, never this page's own now
        const at = Date.parse('2026-01-01T12:00:00Z')
        const readAt = new Date(at - 12 * 60 * 1000).toISOString()
        const failed = snapshot()
        failed.panels.credits = { ok: true, configured: 1, ready: 1, total: 1, rows, at, stale: true, checkedAt: readAt, refreshError: 'Command failed: di-credits' }
        getMonitor.mockResolvedValue(failed)
        const first = render(<MonitorSection />)
        await waitFor(() => screen.getByText('Build the monitor'))
        const note = document.querySelector('[data-credits="stale"]')
        expect(note.textContent).toBe('This list was read 12m ago; the latest check failed: Command failed: di-credits.')
        expect(note.className).toBe('monitor-note is-down')
        expect(document.querySelector('[data-monitor-id="cr:0:plan:dob"]').textContent).toMatch(/ready/)
        expect(screen.getByText('Credits ready').parentElement.textContent).toMatch(/1\/1/)
        first.unmount()

        const slow = snapshot()
        slow.panels.credits = { ok: true, configured: 1, ready: 1, total: 1, rows, at, stale: true, checkedAt: readAt }
        getMonitor.mockResolvedValue(slow)
        render(<MonitorSection />)
        await waitFor(() => screen.getByText('Build the monitor'))
        const waiting = document.querySelector('[data-credits="stale"]')
        expect(waiting.textContent).toBe('This list was read 12m ago; a new check is running.')
        expect(waiting.className).toBe('monitor-note is-down')
    })

    it('a fresh credits list carries no note', async () => {
        const snap = snapshot()
        snap.panels.credits = { ok: true, configured: 1, ready: 1, total: 1,
            rows: [{ id: '0:plan:dob', name: 'plan:dob', available: true, meter: '7d 62%', have: 'login', why: '' }] }
        getMonitor.mockResolvedValue(snap)
        render(<MonitorSection />)
        await waitFor(() => screen.getByText('Build the monitor'))
        expect(document.querySelector('[data-credits]')).toBeNull()
    })

    // Credits are the account's: a machine with no feed shows the list another machine reported, and says whose and how old (on the server's clock).
    it('a credits list lent by another machine says whose it is and how old; the tile and rows read as an own list', async () => {
        const at = Date.parse('2026-01-01T12:00:00Z')
        const snap = snapshot()
        snap.panels.credits = { ok: true, configured: 1, ready: 1, total: 2, at, from: 'main-desk', reportedAt: new Date(at - 20 * 1000).toISOString(), rows: [
            { id: '0:plan:dob', name: 'plan:dob', available: true, meter: '7d 62%', have: 'login', why: '' },
            { id: '1:api:studio', name: 'api:studio', available: false, meter: 'n/a', have: 'key', why: 'SPENT: credit balance is too low' }
        ] }
        getMonitor.mockResolvedValue(snap)
        const first = render(<MonitorSection />)
        await waitFor(() => screen.getByText('Build the monitor'))
        const note = document.querySelector('[data-credits="from"]')
        expect(note.textContent).toBe('From main-desk, reported 20s ago: this machine has no credits list of its own.')
        expect(note.className).toBe('monitor-note')
        expect(screen.getByText('Credits ready').parentElement.textContent).toMatch(/1\/2/)
        expect(document.querySelector('[data-monitor-id="cr:1:api:studio"]').textContent).toMatch(/not ready/)
        expect(screen.queryByText(/does not report credits/)).toBeNull()
        first.unmount()

        const undated = snapshot()
        undated.panels.credits = { ok: true, configured: 1, ready: 1, total: 1, from: 'main-desk', reportedAt: null, rows: [{ id: '0:plan:dob', name: 'plan:dob', available: true, meter: '', have: '', why: '' }] }
        getMonitor.mockResolvedValue(undated)
        render(<MonitorSection />)
        await waitFor(() => screen.getByText('Build the monitor'))
        expect(document.querySelector('[data-credits="from"]').textContent).toBe('From main-desk: this machine has no credits list of its own.')
    })

    // Agents are the owner's: the list holds every machine's agents, each group says where it runs, and a machine whose agents are not in it says why (on the server's clock).
    it('agents of every machine: groups name their machine, the subtitle counts machines, a machine that is not in the list says why', async () => {
        const at = Date.parse('2026-01-01T12:00:00Z')
        const row = (id, title, machine, status = 'idle') => ({ account: '.claude', machine, sessionId: id, title, status, kind: 'interactive', branch: null, cwd: '/w', model: 'm', lastActivity: new Date(at - 60 * 1000).toISOString() })
        const snap = contract()
        snap.panels.agents = { ok: true, at, live: 3, busy: 2, total: 20, accounts: ['.claude'], rows: [
            row('aaaaaaaa-1', 'Build the monitor', 'main-desk', 'busy'), row('bbbbbbbb-2', 'Venue B lights', 'main-desk'), row('cccccccc-3', 'Studio chat', 'studio-laptop', 'busy')
        ], machines: [
            { host: 'main-desk', state: 'ok', live: 2, self: true },
            { host: 'bad-pc', state: 'failed', error: 'no Claude homes found' },
            { host: 'studio-server', state: 'stale', reportedAt: new Date(at - 5 * 60 * 1000).toISOString() },
            { host: 'new-pc', state: 'stale', reportedAt: null },
            { host: 'old-pc', state: 'none' },
            { host: 'test-pi', state: 'ok', live: 0, shown: 0 },
            { host: 'studio-laptop', state: 'ok', live: 60, shown: 50, capped: true }
        ] }
        getMonitor.mockResolvedValue(snap)
        render(<MonitorSection />)
        await waitFor(() => screen.getByLabelText('Tiers overview'))
        const panel = document.querySelector('[data-panel="agents"]')
        // 7 machines in the account, 3 of them (main-desk, test-pi and the cut studio-laptop) have their agents in the list
        expect(panel.textContent).toMatch(/3 live of 20 sessions · 3 of 7 machines · accounts: \.claude/)
        expect([...panel.querySelectorAll('.monitor-group-title')].map((n) => n.firstChild.textContent.trim())).toEqual(['main-desk / .claude', 'studio-laptop / .claude'])
        const notes = (kind) => [...panel.querySelectorAll(`[data-agents="${kind}"]`)]
        expect(notes('stale').map((n) => n.textContent)).toEqual([
            'studio-server: last report 5m ago, so its agents are not in this list.',
            'new-pc: no recent report, so its agents are not in this list.'
        ])
        expect(notes('none').map((n) => n.textContent)).toEqual(['old-pc: its report has no agents list.'])
        expect(notes('failed').map((n) => n.textContent)).toEqual(['bad-pc: its agents list could not be read (no Claude homes found).'])
        expect(notes('cut').map((n) => n.textContent)).toEqual(['studio-laptop: 50 of 60 agents shown.'])
        // only a machine that could not be read is red; a stale or cut one is a plain note
        expect(notes('failed')[0].className).toBe('monitor-note is-down')
        expect([...notes('stale'), ...notes('none'), ...notes('cut')].map((n) => n.className)).toEqual(['monitor-note', 'monitor-note', 'monitor-note', 'monitor-note'])
        // this machine and a machine that answered with nothing to cut have no note
        expect(panel.querySelectorAll('[data-agents]').length).toBe(5)
        // the tile dots and the lanes name the machine too
        expect([...document.querySelectorAll('[data-count-id="agents"] .monitor-dot')].map((d) => d.getAttribute('title'))).toEqual([
            'Build the monitor · main-desk: busy', 'Venue B lights · main-desk: idle', 'Studio chat · studio-laptop: busy'
        ])
        expect(document.querySelector('[data-count-id="agents"]').textContent).toMatch(/Agents live · 2 busy/)
        fireEvent.click(document.querySelector('[data-monitor-tab="workspace"]'))
        expect(document.querySelector('[data-lane-id="cccccccc-3"]').textContent).toMatch(/busy · studio-laptop/)
        expect(document.querySelector('[data-lane-id="aaaaaaaa-1"]').textContent).toMatch(/busy · main-desk/)
    })

    it('the subtitle counts every machine when all are in the list, "K of N" when some are not', async () => {
        const snap = contract()
        snap.panels.agents = { ...snap.panels.agents, machines: [
            { host: 'main-desk', state: 'ok', live: 2, self: true }, { host: 'test-pi', state: 'ok', live: 0, shown: 0 }, { host: 'studio-laptop', state: 'ok', live: 60, shown: 50, capped: true }
        ] }
        getMonitor.mockResolvedValue(snap)
        const { unmount } = render(<MonitorSection />)
        await waitFor(() => screen.getByLabelText('Tiers overview'))
        // all three answered (one of them cut): "3 machines", never "3 of 3"
        expect(document.querySelector('[data-panel="agents"]').textContent).toMatch(/2 live of 9 sessions · 3 machines · accounts: /)
        unmount()
        const part = contract()
        part.panels.agents = { ...part.panels.agents, machines: [{ host: 'main-desk', state: 'ok', live: 2, self: true }, { host: 'studio-server', state: 'stale', reportedAt: null }] }
        getMonitor.mockResolvedValue(part)
        render(<MonitorSection />)
        await waitFor(() => screen.getByLabelText('Tiers overview'))
        expect(document.querySelector('[data-panel="agents"]').textContent).toMatch(/2 live of 9 sessions · 1 of 2 machines · accounts: /)
    })

    // the row's flash looks the agent up by its row id (`a:<session id>`): a signature that names the machine would never match it
    it('flashes an agent row that names its machine', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true })
        const named = () => { const s = snapshot(); s.panels.agents.rows.forEach((r) => { r.machine = 'studio-laptop' }); return s }
        getMonitor.mockResolvedValueOnce(named())
        render(<MonitorSection />)
        await waitFor(() => screen.getByText('Build the monitor'))
        const next = named()
        next.panels.agents.rows[0].status = 'idle'
        getMonitor.mockResolvedValue(next)
        await act(async () => { await vi.advanceTimersByTimeAsync(5100) })
        await waitFor(() => expect(document.querySelector('[data-monitor-id="a:aaaaaaaa-1"]').className).toMatch(/is-changed/))
        // an agent that did not change does not flash
        expect(document.querySelector('[data-monitor-id="a:bbbbbbbb-2"]').className).not.toMatch(/is-changed/)
    })

    it('this machine\'s own agents list that cannot be read is named like any other machine\'s, and the other machines\' agents are still listed', async () => {
        const snap = contract()
        snap.panels.agents = { ok: true, at: 1, live: 1, busy: 1, total: 12, accounts: ['.claude-di'], remotes: [], rows: [
            { account: '.claude-di', machine: 'studio-laptop', sessionId: 'cccccccc-3', title: 'Studio chat', status: 'busy', kind: 'interactive', branch: null, cwd: '/w', model: 'm', lastActivity: null }
        ], machines: [
            { host: 'main-desk', state: 'failed', error: 'timed out after 9000 ms', self: true },
            { host: 'studio-laptop', state: 'ok', live: 1, shown: 1 }
        ] }
        getMonitor.mockResolvedValue(snap)
        render(<MonitorSection />)
        await waitFor(() => screen.getByLabelText('Tiers overview'))
        const panel = document.querySelector('[data-panel="agents"]')
        expect(panel.textContent).toMatch(/1 live of 12 sessions · 1 of 2 machines · accounts: \.claude-di/)
        expect([...panel.querySelectorAll('[data-agents]')].map((n) => [n.getAttribute('data-agents'), n.textContent, n.className])).toEqual([
            ['failed', 'main-desk: its agents list could not be read (timed out after 9000 ms).', 'monitor-note is-down']
        ])
        expect([...panel.querySelectorAll('.monitor-group-title')].map((n) => n.firstChild.textContent.trim())).toEqual(['studio-laptop / .claude-di'])
    })

    it('with one machine only there is no machines count and no note', async () => {
        const snap = contract()
        snap.panels.agents = { ...snap.panels.agents, machines: [{ host: 'main-desk', state: 'ok', live: 2, self: true }] }
        getMonitor.mockResolvedValue(snap)
        render(<MonitorSection />)
        await waitFor(() => screen.getByLabelText('Tiers overview'))
        const panel = document.querySelector('[data-panel="agents"]')
        expect(panel.textContent).toMatch(/2 live of 9 sessions · accounts: \.claude, \.claude-di/)
        expect(panel.textContent).not.toMatch(/machines ·/)
        expect(panel.querySelector('[data-agents]')).toBeNull()
    })

    it('the credits tile is grey while the first list is read, amber when the list is old, green when it is fresh', async () => {
        const rows = [{ id: '0:plan:dob', name: 'plan:dob', available: true, meter: '7d 62%', have: 'login', why: '' }]
        const at = Date.parse('2026-01-01T12:00:00Z')
        const tileClass = async (credits) => {
            const snap = snapshot()
            snap.panels.credits = credits
            getMonitor.mockResolvedValue(snap)
            const view = render(<MonitorSection />)
            await waitFor(() => screen.getByText('Build the monitor'))
            const cls = document.querySelector('[data-count-id="credits"]').className
            view.unmount()
            return cls
        }
        expect(await tileClass({ ok: true, configured: 1, ready: 0, total: 0, rows: [], checking: true })).toMatch(/\btone-muted\b/)
        expect(await tileClass({ ok: true, configured: 1, ready: 1, total: 1, rows, at, stale: true, checkedAt: new Date(at - 12 * 60 * 1000).toISOString() })).toMatch(/\btone-warning\b/)
        expect(await tileClass({ ok: true, configured: 1, ready: 1, total: 1, rows })).toMatch(/\btone-success\b/)
    })

    it('says whose machines are listed: signed in, signed out, expired, offline', async () => {
        const cases = [
            [{ state: 'ok', name: 'Ada', machines: 2 }, /Signed in as Ada: this machine and 2 more/],
            [{ state: 'signed-out', name: null, machines: 0 }, /Not signed in: this machine only\. Run di login/],
            [{ state: 'expired', name: null, machines: 0 }, /sign-in ended/],
            [{ state: 'offline', name: null, machines: 0 }, /could not be reached/]
        ]
        for (const [account, pattern] of cases) {
            const snap = snapshot()
            snap.account = account
            getMonitor.mockResolvedValue(snap)
            const { unmount } = render(<MonitorSection />)
            await waitFor(() => screen.getByText('Build the monitor'))
            expect(document.querySelector('[data-account]').textContent).toMatch(pattern)
            unmount()
        }
    })

    it('two machines with the same host name both show and select on their own', async () => {
        const snap = snapshot()
        snap.panels.machines.rows.push({ id: '100.1.1.9', name: 'test-pi', os: 'windows', ip: '100.1.1.9', online: false, lastSeen: null, tx: 0, rx: 0 })
        getMonitor.mockResolvedValue(snap)
        const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
        render(<MonitorSection />)
        await waitFor(() => screen.getByText('Build the monitor'))
        const twins = document.querySelectorAll('[data-monitor-id="m:100.1.1.2"],[data-monitor-id="m:100.1.1.9"]')
        expect(twins.length).toBe(2)
        fireEvent.click(twins[1])
        expect(twins[1].getAttribute('aria-pressed')).toBe('true')
        expect(twins[0].getAttribute('aria-pressed')).toBe('false')
        expect(within(document.querySelector('.monitor-drawer')).getAllByText('100.1.1.9').length).toBeGreaterThan(0)
        expect(spy.mock.calls.some((c) => String(c[0]).includes('same key'))).toBe(false)
        spy.mockRestore()
    })

    it('lists connected things and the people in each space, with names in the inspector', async () => {
        getMonitor.mockResolvedValue(snapshot())
        render(<MonitorSection />)
        await waitFor(() => screen.getByText('Lasers'))
        expect(screen.getByText('People now · 1 place')).toBeTruthy()
        expect(screen.getByText('3')).toBeTruthy()
        expect(screen.getByText(/0\/6 cubes connected/)).toBeTruthy()
        fireEvent.click(screen.getByText('space venue-b'))
        expect(screen.getByText('Sample User B')).toBeTruthy()
        expect(screen.getByText('Sample User K')).toBeTruthy()
    })

    it('says plainly when the server refuses (not local, not admin)', async () => {
        getMonitor.mockRejectedValue(Object.assign(new Error('not found'), { status: 404 }))
        render(<MonitorSection />)
        await waitFor(() => expect(screen.getByText(/runs on a local di/)).toBeTruthy())
    })

    it('flashes a row whose state changed between two polls', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true })
        getMonitor.mockResolvedValueOnce(snapshot())
        render(<MonitorSection />)
        await waitFor(() => screen.getByText('Build the monitor'))
        const next = snapshot()
        next.panels.agents.rows[0].status = 'idle'
        getMonitor.mockResolvedValue(next)
        await act(async () => { await vi.advanceTimersByTimeAsync(5100) })
        await waitFor(() => expect(document.querySelector('[data-monitor-id="a:aaaaaaaa-1"]').className).toMatch(/is-changed/))
    })

    it('pause stops polling', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true })
        getMonitor.mockResolvedValue(snapshot())
        render(<MonitorSection />)
        await waitFor(() => screen.getByText('Build the monitor'))
        fireEvent.click(screen.getByText('Pause'))
        const calls = getMonitor.mock.calls.length
        await act(async () => { await vi.advanceTimersByTimeAsync(16000) })
        expect(getMonitor.mock.calls.length).toBe(calls)
    })

    it('formats time and bytes', () => {
        expect(timeAgo(null)).toBe('never')
        expect(timeAgo(new Date(Date.now() - 125000).toISOString())).toBe('2m')
        expect(formatBytes(0)).toBe('—')
        expect(formatBytes(1536)).toBe('2 KB')
        expect(formatBytes(5 * 1024 ** 3)).toBe('5.0 GB')
    })
})

describe('MonitorSection overview, map, workspace and live', () => {
    beforeEach(() => {
        getMonitor.mockReset(); postMonitorAsk.mockReset(); FakeEventSource.instances = []
        try { window.localStorage.removeItem('di.monitor.tab') } catch { /* none */ }
        window.history.replaceState(null, '', '/')
    })
    afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); delete window.matchMedia })

    it('overview shows each tier and paints drift in the warning colour', async () => {
        getMonitor.mockResolvedValue(contract())
        render(<MonitorSection />)
        await waitFor(() => screen.getByLabelText('Tiers overview'))
        const tone = (id) => document.querySelector(`[data-tier-id="${id}"]`).getAttribute('data-tier-tone')
        expect(tone('prod')).toBe('warning') // 12 behind dev
        expect(tone('dev')).toBe('success')
        expect(tone('local:main-desk')).toBe('warning') // not on dev's commit
        expect(tone('local:test-pi')).toBe('success')
        expect(screen.getByText('12 behind dev')).toBeTruthy()
        expect(screen.getByText('bbbbbbb', { selector: '[data-tier-id="dev"] *' })).toBeTruthy()
        expect(document.querySelector('[data-tier-id="dev"]').textContent).toMatch(/2 spaces/)
    })

    it('overview marks an unanswering tier as down', async () => {
        const c = contract()
        c.tiers.rows[0].status = 502
        getMonitor.mockResolvedValue(c)
        render(<MonitorSection />)
        await waitFor(() => screen.getByLabelText('Tiers overview'))
        expect(document.querySelector('[data-tier-id="prod"]').getAttribute('data-tier-tone')).toBe('danger')
    })

    it('map draws the nodes and a click opens the inspector', async () => {
        getMonitor.mockResolvedValue(contract())
        render(<MonitorSection />)
        await waitFor(() => screen.getByLabelText('Tiers overview'))
        fireEvent.click(document.querySelector('[data-monitor-tab="map"]'))
        expect(document.querySelector('.monitor-page').classList.contains('is-map')).toBe(true) // tiles shrink to one strip
        expect(document.querySelector('.monitor-area-strip [data-tier-id]')).toBeTruthy()
        expect(document.querySelector('.monitor-area-strip [data-count-id]')).toBeTruthy()
        expect(document.querySelector('[data-monitor-map="graph"]')).toBeTruthy()
        expect(document.querySelectorAll('[data-map-node]').length).toBe(6)
        expect(document.querySelectorAll('.monitor-edge').length).toBe(4)
        fireEvent.click(document.querySelector('[data-map-node="space:venue-b"]'))
        expect(document.querySelector('.monitor-drawer-title').textContent).toBe('venue-b')
        expect(within(document.querySelector('.monitor-drawer')).getAllByText('warn').length).toBeGreaterThan(0)
        expect(within(document.querySelector('.monitor-inspector')).getByText('MUTH')).toBeTruthy() // its neighbour, from the edges
    })

    it('map falls back to a grouped list at phone width', async () => {
        window.matchMedia = vi.fn().mockReturnValue({ matches: true, addEventListener: () => {}, removeEventListener: () => {} })
        getMonitor.mockResolvedValue(contract())
        render(<MonitorSection />)
        await waitFor(() => screen.getByLabelText('Tiers overview'))
        fireEvent.click(document.querySelector('[data-monitor-tab="map"]'))
        expect(document.querySelector('[data-monitor-map="list"]')).toBeTruthy()
        expect(document.querySelector('svg')).toBeNull()
        fireEvent.click(document.querySelector('[data-map-node="machine:team-laptop"]'))
        expect(document.querySelector('.monitor-drawer-title').textContent).toBe('team-laptop')
    })

    it('workspace lists asks newest first, lanes and reports', async () => {
        getMonitor.mockResolvedValue(contract())
        render(<MonitorSection />)
        await waitFor(() => screen.getByLabelText('Tiers overview'))
        fireEvent.click(document.querySelector('[data-monitor-tab="workspace"]'))
        const ids = [...document.querySelectorAll('[data-ask-id]')].map((n) => n.getAttribute('data-ask-id'))
        expect(ids).toEqual(['N2', 'N1'])
        const lanes = [...document.querySelectorAll('[data-lane-id]')].map((n) => n.getAttribute('data-lane-id'))
        expect(lanes[0]).toBe('aaaaaaaa-1') // busy first
        expect(document.querySelector('[data-report-host="team-laptop"]').textContent).toMatch(/stale/)
    })

    it('the Work tab lists the open pull requests, read-only', async () => {
        getMonitor.mockResolvedValue(contract())
        render(<MonitorSection />)
        await waitFor(() => screen.getByLabelText('Tiers overview'))
        fireEvent.click(document.querySelector('[data-monitor-tab="workspace"]'))
        await waitFor(() => expect(document.querySelector('[data-pr="9"]')).not.toBeNull())
        expect(document.querySelector('[data-pr="9"]').textContent).toMatch(/a waiting change/)
    })

    it('sending an ask shows it at once, then the stream carries it', async () => {
        vi.stubGlobal('EventSource', FakeEventSource)
        let resolveAsk
        postMonitorAsk.mockReturnValue(new Promise((r) => { resolveAsk = r }))
        getMonitor.mockResolvedValue(contract())
        render(<MonitorSection />)
        await waitFor(() => screen.getByLabelText('Tiers overview'))
        fireEvent.click(document.querySelector('[data-monitor-tab="workspace"]'))
        fireEvent.change(screen.getByLabelText('Send an ask'), { target: { value: 'light the hall' } })
        fireEvent.click(screen.getByText('Send ask'))
        expect(screen.getByText('light the hall')).toBeTruthy() // before the server answered
        expect(postMonitorAsk).toHaveBeenCalledWith('light the hall')
        await act(async () => { resolveAsk({ id: 'N3' }) })
        const next = contract()
        next.asks.rows.push({ id: 'N3', state: 'open', touched: new Date().toISOString(), text: 'light the hall', source: 'page' })
        await act(async () => { FakeEventSource.instances[0].emit(next) })
        expect(screen.getAllByText('light the hall').length).toBe(1) // no duplicate
        expect(document.querySelector('[data-ask-id="N3"]')).toBeTruthy()
    })

    it('a refused ask is marked and says why', async () => {
        postMonitorAsk.mockRejectedValue(new Error('403 forbidden'))
        getMonitor.mockResolvedValue(contract())
        render(<MonitorSection />)
        await waitFor(() => screen.getByLabelText('Tiers overview'))
        fireEvent.click(document.querySelector('[data-monitor-tab="workspace"]'))
        fireEvent.change(screen.getByLabelText('Send an ask'), { target: { value: 'x' } })
        fireEvent.click(screen.getByText('Send ask'))
        await waitFor(() => expect(screen.getByText(/Not sent: 403 forbidden/)).toBeTruthy())
    })

    it('subscribes to the stream, shows its snapshots and stops polling', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true })
        vi.stubGlobal('EventSource', FakeEventSource)
        getMonitor.mockResolvedValue(snapshot())
        render(<MonitorSection />)
        await waitFor(() => screen.getByText('Build the monitor'))
        const es = FakeEventSource.instances[0]
        expect(es.url).toBe('/api/monitor/stream')
        const next = snapshot()
        next.panels.agents.rows[0].title = 'Streamed title'
        await act(async () => { es.emit(next) })
        expect(screen.getByText('Streamed title')).toBeTruthy()
        expect(screen.getByText(/· live ·/)).toBeTruthy()
        const calls = getMonitor.mock.calls.length
        await act(async () => { await vi.advanceTimersByTimeAsync(16000) })
        expect(getMonitor.mock.calls.length).toBe(calls)
    })

    it('falls back to polling when the stream fails', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true })
        vi.stubGlobal('EventSource', FakeEventSource)
        getMonitor.mockResolvedValue(snapshot())
        render(<MonitorSection />)
        await waitFor(() => screen.getByText('Build the monitor'))
        const es = FakeEventSource.instances[0]
        await act(async () => { es.emit(snapshot()) })
        es.readyState = 2 // CLOSED: the browser gave up (an HTTP refusal)
        await act(async () => { es.onerror() })
        expect(es.closed).toBe(true)
        const calls = getMonitor.mock.calls.length
        await act(async () => { await vi.advanceTimersByTimeAsync(5100) })
        expect(getMonitor.mock.calls.length).toBeGreaterThan(calls)
        expect(screen.getByText(/· polling ·/)).toBeTruthy()
    })

    it('a CLOSED stream is reopened with a backoff (3 s doubling, cap 30 s, reset on open); polling meanwhile', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true })
        vi.stubGlobal('EventSource', FakeEventSource)
        getMonitor.mockResolvedValue(snapshot())
        render(<MonitorSection />)
        await waitFor(() => screen.getByText('Build the monitor'))
        const closeLatest = async () => { const es = FakeEventSource.instances.at(-1); es.readyState = 2; await act(async () => { es.onerror() }); return es }
        const first = await closeLatest()
        expect(first.closed).toBe(true)
        expect(screen.getByText(/· polling ·/)).toBeTruthy()
        await act(async () => { await vi.advanceTimersByTimeAsync(2900) })
        expect(FakeEventSource.instances.length).toBe(1)
        await act(async () => { await vi.advanceTimersByTimeAsync(200) })
        expect(FakeEventSource.instances.length).toBe(2) // after 3 s
        await closeLatest()
        await act(async () => { await vi.advanceTimersByTimeAsync(5900) })
        expect(FakeEventSource.instances.length).toBe(2)
        await act(async () => { await vi.advanceTimersByTimeAsync(200) })
        expect(FakeEventSource.instances.length).toBe(3) // after 6 s
        const third = FakeEventSource.instances[2]
        await act(async () => { third.onopen() })
        await act(async () => { third.emit(snapshot()) })
        expect(screen.getByText(/· live ·/)).toBeTruthy()
        await closeLatest() // delay was reset by the open: 3 s again
        await act(async () => { await vi.advanceTimersByTimeAsync(3100) })
        expect(FakeEventSource.instances.length).toBe(4)
        expect(nextBackoff(3000)).toBe(6000)
        expect(nextBackoff(20000)).toBe(30000)
        expect(nextBackoff(30000)).toBe(30000)
    })

    it('a pending reconnect is cleaned up on Pause and on unmount', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true })
        vi.stubGlobal('EventSource', FakeEventSource)
        getMonitor.mockResolvedValue(snapshot())
        const { unmount } = render(<MonitorSection />)
        await waitFor(() => screen.getByText('Build the monitor'))
        const es = FakeEventSource.instances[0]
        es.readyState = 2
        await act(async () => { es.onerror() })
        fireEvent.click(screen.getByRole('button', { name: 'Pause' }))
        await act(async () => { await vi.advanceTimersByTimeAsync(40000) })
        expect(FakeEventSource.instances.length).toBe(1)
        fireEvent.click(screen.getByRole('button', { name: 'Resume' }))
        expect(FakeEventSource.instances.length).toBe(2)
        const e2 = FakeEventSource.instances[1]
        e2.readyState = 2
        await act(async () => { e2.onerror() })
        unmount()
        await act(async () => { await vi.advanceTimersByTimeAsync(40000) })
        expect(FakeEventSource.instances.length).toBe(2)
    })

    it('a dropped stream is left to reconnect: polling meanwhile, live again on the next snapshot', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true })
        vi.stubGlobal('EventSource', FakeEventSource)
        getMonitor.mockResolvedValue(snapshot())
        render(<MonitorSection />)
        await waitFor(() => screen.getByText('Build the monitor'))
        const es = FakeEventSource.instances[0]
        await act(async () => { es.emit(snapshot()) })
        expect(screen.getByText(/· live ·/)).toBeTruthy()
        es.readyState = 0 // CONNECTING: the server ended it on purpose, retry 3000 is running
        await act(async () => { es.onerror() })
        expect(es.closed).toBe(false)
        expect(FakeEventSource.instances.length).toBe(1)
        expect(screen.getByText(/· polling ·/)).toBeTruthy()
        const calls = getMonitor.mock.calls.length
        await act(async () => { await vi.advanceTimersByTimeAsync(5100) })
        expect(getMonitor.mock.calls.length).toBeGreaterThan(calls)
        es.readyState = 1
        await act(async () => { es.emit(snapshot()) })
        expect(screen.getByText(/· live ·/)).toBeTruthy()
    })

    it('"updated" is when the page last heard from the server, snapshot or heartbeat, not the snapshot\'s own time', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true })
        vi.stubGlobal('EventSource', FakeEventSource)
        // built two hours ago, but just delivered
        getMonitor.mockResolvedValue(snapshot({ generatedAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString() }))
        render(<MonitorSection />)
        await waitFor(() => screen.getByText('Build the monitor'))
        expect(screen.getByText(/updated now/)).toBeTruthy()
        const es = FakeEventSource.instances[0]
        await act(async () => { es.emit(snapshot({ generatedAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString() })) })
        await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60 * 1000) })
        expect(screen.getByText(/updated 5m/)).toBeTruthy()
        await act(async () => { es.beat() })
        expect(screen.getByText(/updated now/)).toBeTruthy()
    })

    it('renders the new views under StrictMode', async () => {
        vi.stubGlobal('EventSource', FakeEventSource)
        getMonitor.mockResolvedValue(contract())
        render(<React.StrictMode><MonitorSection /></React.StrictMode>)
        await waitFor(() => screen.getByLabelText('Tiers overview'))
        fireEvent.click(document.querySelector('[data-monitor-tab="workspace"]'))
        expect(screen.getByText('newest ask')).toBeTruthy()
        expect(FakeEventSource.instances.filter((e) => !e.closed).length).toBe(1)
    })
})

describe('overview when a tier is down', () => {
    it('prod down: the rows are still drawn, dev as a card and prod as a red one; only no rows at all shows the note', async () => {
        const c = contract()
        c.tiers.ok = false
        c.tiers.rows[0] = { ...c.tiers.rows[0], status: 0, ms: 3000, commit: null }
        getMonitor.mockResolvedValue(c)
        render(<MonitorSection />)
        await waitFor(() => screen.getByLabelText('Tiers overview'))
        expect(document.querySelector('[data-tier-id="dev"]').getAttribute('data-tier-tone')).toBe('success')
        const prod = document.querySelector('[data-tier-id="prod"]')
        expect(prod.getAttribute('data-tier-tone')).toBe('danger')
        expect(prod.textContent).toMatch(/not answering/)
        expect(screen.queryByText(/Tiers unavailable/)).toBeNull()
    })

    it('no rows and not ok: the unavailable note', async () => {
        const c = contract()
        c.tiers = { ok: false, rows: [], error: 'no probe' }
        getMonitor.mockResolvedValue(c)
        render(<MonitorSection />)
        await waitFor(() => screen.getByText(/Tiers unavailable here: no probe/))
    })

    it('other tiers count PUBLIC spaces only, said on the card; the tier itself counts all', async () => {
        getMonitor.mockResolvedValue(contract())
        render(<MonitorSection />)
        await waitFor(() => screen.getByLabelText('Tiers overview'))
        expect(document.querySelector('[data-tier-id="prod"]').textContent).toMatch(/1 public space(?!s)/)
        expect(document.querySelector('[data-tier-id="dev"]').textContent).toMatch(/2 spaces/)
    })

    it('a failed ask read says nothing invented', async () => {
        const c = contract()
        c.asks = { ok: false, rows: [] }
        getMonitor.mockResolvedValue(c)
        render(<MonitorSection />)
        await waitFor(() => screen.getByLabelText('Tiers overview'))
        fireEvent.click(document.querySelector('[data-monitor-tab="workspace"]'))
        expect(screen.getByText('Asks unavailable here')).toBeTruthy()
        expect(screen.queryByText(/undefined/)).toBeNull()
    })
})

describe('tierState', () => {
    it('both commits known and different, with no git count: amber on any tier, prod included', () => {
        expect(tierState({ id: 'prod', status: 200, commit: 'aaa', behindDev: null }, 'bbb')).toEqual({ tone: 'warning', note: 'not on dev’s commit' })
        expect(tierState({ id: 'prod', status: 200, commit: 'bbb', behindDev: null }, 'bbb').note).toBe('with dev')
        expect(tierState({ id: 'prod', status: 200, commit: 'aaa', behindDev: 3 }, 'bbb').note).toBe('3 behind dev')
    })

    it('a machine that only reports is judged by its report, never "not answering"', () => {
        expect(tierState({ id: 'local:x', source: 'report', status: null, state: 'ok', commit: 'bbb' }, 'bbb').tone).toBe('success')
        expect(tierState({ id: 'local:x', source: 'report', status: null, state: 'warn', commit: 'bbb' }, 'bbb').tone).toBe('danger')
    })

    it('never says "with dev" for a tier whose commit is unknown', () => {
        expect(tierState({ id: 'local:studio-laptop', status: 200, commit: null, behindDev: null }, 'abc')).toEqual({ tone: 'warning', note: 'commit unknown', quiet: true })
        expect(tierState({ id: 'local:main-desk', status: 200, commit: 'abc', behindDev: 0 }, 'abc').note).toBe('with dev')
        expect(tierState({ id: 'dev', status: 200, commit: 'abc', behindDev: 0 }, 'abc').note).toBe('the reference')
    })
})

describe('MonitorSection look: full screen, status line, tiles, feed, drawer, keys', () => {
    beforeEach(() => {
        getMonitor.mockReset(); postMonitorAsk.mockReset(); FakeEventSource.instances = []
        try { window.localStorage.clear() } catch { /* none */ }
        window.history.replaceState(null, '', '/')
    })
    afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); delete window.matchMedia })
    const open = async (data = contract()) => {
        getMonitor.mockResolvedValue(data)
        render(<MonitorSection />)
        await waitFor(() => screen.getByLabelText('Tiers overview'))
    }
    const page = () => document.querySelector('.monitor-page')

    it('Full screen button and Esc turn the page over the admin frame and back, remembered per browser', async () => {
        await open()
        expect(page().getAttribute('data-monitor-full')).toBe('off')
        fireEvent.click(screen.getByText('Full screen'))
        expect(page().getAttribute('data-monitor-full')).toBe('on')
        expect(page().classList.contains('is-full')).toBe(true)
        expect(window.localStorage.getItem('di.monitor.full')).toBe('1')
        expect(window.location.hash).toBe('#monitor-full')
        fireEvent.keyDown(window, { key: 'Escape' })
        expect(page().getAttribute('data-monitor-full')).toBe('off')
        expect(window.localStorage.getItem('di.monitor.full')).toBe('0')
    })

    it('starts in full screen from #monitor-full or from what the browser remembered', async () => {
        window.history.replaceState(null, '', '/#monitor-full')
        await open()
        expect(page().getAttribute('data-monitor-full')).toBe('on')
    })

    it('keys: 1 2 3 4 switch tabs (2 = Chats), f toggles full screen, ? shows the card, none while typing', async () => {
        await open()
        fireEvent.keyDown(window, { key: '2' })
        expect(document.querySelector('[data-monitor-tab="chats"]').getAttribute('aria-selected')).toBe('true')
        fireEvent.keyDown(window, { key: '3' })
        expect(document.querySelector('[data-monitor-tab="map"]').getAttribute('aria-selected')).toBe('true')
        fireEvent.keyDown(window, { key: '4' })
        expect(document.querySelector('[data-monitor-tab="workspace"]').getAttribute('aria-selected')).toBe('true')
        // Models sits beside Chats but takes the free key 9: 1-8 keep their tabs (N9350)
        fireEvent.keyDown(window, { key: '9' })
        expect(document.querySelector('[data-monitor-tab="models"]').getAttribute('aria-selected')).toBe('true')
        fireEvent.keyDown(window, { key: '4' })
        fireEvent.keyDown(window, { key: 'f' })
        expect(page().getAttribute('data-monitor-full')).toBe('on')
        fireEvent.keyDown(window, { key: '?' })
        expect(screen.getByRole('dialog', { name: 'Keys' })).toBeTruthy()
        fireEvent.keyDown(window, { key: 'Escape' })
        expect(screen.queryByRole('dialog', { name: 'Keys' })).toBeNull()
        // typing in the filter: the letters are text, not commands
        const filter = screen.getByLabelText('Filter every panel')
        filter.focus()
        fireEvent.keyDown(filter, { key: 'f' })
        fireEvent.keyDown(filter, { key: '1' })
        expect(page().getAttribute('data-monitor-full')).toBe('on')
        expect(document.querySelector('[data-monitor-tab="workspace"]').getAttribute('aria-selected')).toBe('true')
        fireEvent.keyDown(window, { key: '/' })
        expect(document.activeElement).toBe(filter)
    })

    it('the status line says what needs him, worst first, and "All well" when nothing does', async () => {
        await open()
        const hero = document.querySelector('.monitor-hero')
        expect(hero.textContent).toMatch(/3 things need you: /)
        expect(hero.textContent).toMatch(/prod is 12 behind dev/)
        expect(hero.getAttribute('data-hero-tone')).toBe('danger') // a failed service is the worst thing and leads
        expect(hero.textContent).toMatch(/heard just now|heard \d+ s ago/)
    })

    // 12-16 N9867 "so its waiting but where": a chat of this machine that asks opens the Chats tab, where its question has its taps
    it('a strip item of a chat that asks here opens the Chats tab; one of another machine opens its drawer', async () => {
        const data = contract({ chats: { ok: true, state: 'live', counts: { ask: 2, working: 0, idle: 0, total: 2 }, heardSecondsAgo: 3, rows: [
            { id: 'here-1', title: 'Here job', group: 'ask', status: 'idle', asks: ['?? Go on here?'], idleMinutes: 4, host: 'main-desk' },
            { id: 'far-1', title: 'Far job', group: 'ask', status: 'idle', asks: ['?? Go on there?'], idleMinutes: 4, host: 'other-box' }
        ] } })
        data.host = 'main-desk.tailnet'
        await open(data)
        fireEvent.click(document.querySelector('[data-issue="chat-here-1"]'))
        expect(document.querySelector('[data-monitor-tab="chats"]').getAttribute('aria-selected')).toBe('true')
        expect(document.querySelector('.monitor-drawer')).toBeNull()
        fireEvent.click(document.querySelector('[data-issue="chat-far-1"]'))
        expect(document.querySelector('.monitor-drawer').getAttribute('data-drawer-kind')).toBe('chat')
    })

    it('All well when tiers agree and nothing failed', async () => {
        const calm = contract()
        calm.tiers.rows = calm.tiers.rows.filter((r) => r.id !== 'prod' && r.id !== 'local:main-desk')
        calm.panels.services.failed = 0
        await open(calm)
        expect(document.querySelector('.monitor-hero-text').textContent).toBe('All well')
    })

    it('count tiles carry one square per thing and jump to their panel', async () => {
        await open()
        const dots = document.querySelectorAll('[data-count-id="machines"] .monitor-dot')
        expect(dots.length).toBe(3)
        expect(document.querySelectorAll('[data-count-id="machines"] .monitor-dot.tone-success').length).toBe(2)
        fireEvent.click(document.querySelector('[data-monitor-tab="workspace"]'))
        fireEvent.click(document.querySelector('[data-count-id="agents"]'))
        expect(document.querySelector('[data-monitor-tab="board"]').getAttribute('aria-selected')).toBe('true')
    })

    it('a tier tile opens the drawer; Esc and the cross close it; no empty inspector box', async () => {
        await open()
        expect(document.querySelector('.monitor-drawer')).toBeNull()
        fireEvent.click(document.querySelector('[data-tier-id="prod"]'))
        const drawer = document.querySelector('.monitor-drawer')
        expect(drawer).toBeTruthy()
        expect(within(drawer).getByText('prod', { selector: '.monitor-drawer-title' })).toBeTruthy()
        expect(within(drawer).getByText('12', { selector: '.monitor-field-value' })).toBeTruthy()
        fireEvent.keyDown(window, { key: 'Escape' })
        expect(document.querySelector('.monitor-drawer')).toBeNull()
        fireEvent.click(document.querySelector('[data-tier-id="dev"]'))
        fireEvent.click(screen.getByLabelText('Close details'))
        expect(document.querySelector('.monitor-drawer')).toBeNull()
    })

    it('What changed lists the difference between two snapshots, newest on top', async () => {
        vi.stubGlobal('EventSource', FakeEventSource)
        await open()
        expect(screen.getByText(/Nothing has changed since you opened/)).toBeTruthy()
        const next = contract()
        next.panels.agents.rows[0].status = 'idle'
        next.asks.rows.push({ id: 'N3', state: 'open', touched: new Date().toISOString(), text: 'light the hall', source: 'page' })
        await act(async () => { FakeEventSource.instances[0].emit(next) })
        const items = [...document.querySelectorAll('.monitor-event-text')].map((n) => n.textContent)
        expect(items).toContain("agent 'Build the monitor' busy → idle")
        expect(items).toContain('new ask: light the hall')
        expect(document.querySelectorAll('.monitor-event').length).toBe(2)
    })

    it('Enter sends the ask, Shift+Enter is a new line', async () => {
        postMonitorAsk.mockResolvedValue({ id: 'N9' })
        await open()
        fireEvent.click(document.querySelector('[data-monitor-tab="workspace"]'))
        const box = screen.getByLabelText('Send an ask')
        fireEvent.change(box, { target: { value: 'line one' } })
        fireEvent.keyDown(box, { key: 'Enter', shiftKey: true })
        expect(postMonitorAsk).not.toHaveBeenCalled()
        fireEvent.keyDown(box, { key: 'Enter' })
        expect(postMonitorAsk).toHaveBeenCalledWith('line one')
        expect(screen.getByText('line one')).toBeTruthy()
    })

    it('reports show a freshness bar', async () => {
        await open()
        fireEvent.click(document.querySelector('[data-monitor-tab="workspace"]'))
        expect(document.querySelector('[data-report-host="test-pi"] .monitor-fresh i').style.width).not.toBe('0%')
        expect(document.querySelector('[data-report-host="team-laptop"] .monitor-fresh i').style.width).toBe('0%')
    })
})

describe('heroState', () => {
    it('dev not answering is one plain sentence, danger', () => {
        const state = heroState({ tiers: { rows: [{ id: 'dev', status: 502 }] }, panels: {} })
        expect(state).toMatchObject({ tone: 'danger', headline: 'dev is not answering (502)' })
    })
    it('one amber thing is counted: 1 thing needs you', () => {
        const state = heroState({ tiers: { rows: [
            { id: 'dev', status: 'ok', commit: 'b' }, { id: 'prod', status: 'ok', commit: 'a', behindDev: 1274 }
        ] }, panels: {} })
        expect(state.headline).toBe('1 thing needs you: prod is 1274 behind dev')
    })
    it('a local tree without a release manifest keeps its amber note but is not counted', () => {
        const snap = { tiers: { rows: [
            { id: 'dev', status: 'ok', commit: 'b' },
            { id: 'prod', status: 'ok', commit: 'a', behindDev: 12 },
            { id: 'local:studio-laptop', status: 200, commit: null, behindDev: null }
        ] }, panels: {} }
        const state = heroState(snap)
        expect(state.headline).toBe('1 thing needs you: prod is 12 behind dev')
        expect(state.issues.map((i) => i.tier)).toEqual(['prod'])
        expect(tierState(snap.tiers.rows[2], 'b')).toMatchObject({ tone: 'warning', note: 'commit unknown' })
        expect(heroState({ tiers: { rows: [snap.tiers.rows[0], snap.tiers.rows[2]] }, panels: {} }).headline).toBe('All well')
        // a hosted tier (prod) with no commit is still an action
        expect(heroState({ tiers: { rows: [snap.tiers.rows[0], { id: 'prod', status: 'ok', commit: null }] }, panels: {} }).issues.length).toBe(1)
    })
})

describe('feedsSubtitle: whose tasks and shows the box holds', () => {
    it('names the machines rows were lent from, else the local feed file', () => {
        expect(feedsSubtitle({ tasks: { lentFrom: ['main-desk'] }, shows: { lentFrom: ['main-desk', 'test-pi'] } })).toBe("This machine's feeds and your account's from main-desk, test-pi")
        expect(feedsSubtitle({ tasks: { rows: [] } })).toBe('Your feeds from ~/.di/monitor.json')
        expect(feedsSubtitle(undefined)).toBe('Your feeds from ~/.di/monitor.json')
    })
})

describe('machinesSubtitle', () => {
    it('names the other machines when the list holds theirs, else keeps the text', () => {
        expect(machinesSubtitle({ lentFrom: ['main-desk', 'test-pi'] }, 'Tiers')).toBe('Tiers · this machine and main-desk, test-pi')
        expect(machinesSubtitle({ rows: [] }, 'Tiers')).toBe('Tiers')
        expect(machinesSubtitle(undefined, 'Tiers')).toBe('Tiers')
    })
})
