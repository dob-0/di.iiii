import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import MonitorOrchestra, { answerLine, leadOf, questionOf, rowFor, terminalRows } from './MonitorOrchestra.jsx'

// the live screen needs a real browser (xterm.js); here it is a stand-in that names the chat it shows
vi.mock('./MonitorChatTerm.jsx', () => ({ default: ({ name }) => <div data-fake-term={name} /> }))

const CHATS = [
    { name: 'lead', pane: '%1', title: 'Lead chat', folder: '/work/a', cols: 80, rows: 30, watchers: 1, activity: 1, ended: false },
    { name: 'job-a', pane: '%2', title: 'Job A', folder: '/work/a', cols: 200, rows: 50, watchers: 0, activity: 1, ended: false },
    { name: 'job-b', pane: '%3', title: 'Job B', folder: '/work/b', cols: 200, rows: 50, watchers: 0, activity: 1, ended: false }
]
const PANEL = { rows: [
    { id: 's1', title: 'Lead chat', group: 'ask', ask: { question: '?? Merge it now?', picks: ['Yes', 'No'] }, steps: { done: 1, total: 3 } },
    { id: 's2', title: 'Job A', group: 'working', says: '.. Building', page: 'http://tree-a.diiii.localhost/x' },
    { id: 's3', title: 'Job B', group: 'idle', idleMinutes: 5, page: 'http://tree-b.diiii.localhost/y' }
] }

let calls
function mockDoor({ term = { status: 200, body: { ok: true, chats: CHATS } } } = {}) {
    calls = []
    globalThis.fetch = vi.fn(async (url, opts = {}) => {
        url = String(url).replace(/^.*?(\/api\/)/, '/api/')
        calls.push({ url, method: opts.method || 'GET', body: opts.body ? JSON.parse(opts.body) : null })
        const json = (status, body) => ({ ok: status < 400, status, json: async () => body })
        if (url === '/api/monitor/term') return json(term.status, term.body)
        if (url === '/api/monitor/term/stacks') return json(200, { ok: true, trees: { 'tree-a': { tree: 'tree-a', up: true }, 'tree-b': { tree: 'tree-b', up: false } } })
        if (url.endsWith('/type')) return json(200, { ok: true, typed: JSON.parse(opts.body).text })
        if (url.endsWith('/close')) return json(200, { ok: true, closed: true })
        if (url.endsWith('/up')) return json(200, { ok: true, up: true })
        return json(404, { error: 'not found' })
    })
}

describe('MonitorOrchestra parts', () => {
    it('answers in the words the chat reads', () => {
        expect(answerLine('Yes', '?? Merge it now?')).toBe('Yes — to your question: Merge it now?')
        expect(questionOf({ asks: ['!! plug it', '?? Go on now, or wait?'] })).toEqual({ question: '?? Go on now, or wait?', picks: ['Go on now', 'Wait'] })
        expect(questionOf({ ask: { question: '?? A?', picks: [] } }).picks).toEqual(['Yes', 'No'])
        expect(questionOf({ says: 'x' })).toBeNull()
    })
})

describe('MonitorOrchestra', () => {
    beforeEach(() => mockDoor())
    afterEach(() => { vi.restoreAllMocks() })

    it('shows the lead live, its question as taps, and the others in the background', async () => {
        render(<MonitorOrchestra chatsPanel={PANEL} />)
        await screen.findByText('The lead asks you 1 thing')
        expect(document.querySelector('[data-fake-term="lead"]')).not.toBeNull()
        expect(document.querySelectorAll('[data-orch2-bg]').length).toBe(2)
        // a working chat has no Close; an idle one does
        expect(document.querySelector('[data-orch-close="job-a"]')).toBeNull()
        expect(document.querySelector('[data-orch-close="job-b"]')).not.toBeNull()
    })

    it('a tap types the answer into the lead, and says so', async () => {
        render(<MonitorOrchestra chatsPanel={PANEL} />)
        fireEvent.click(await screen.findByRole('button', { name: 'Yes' }))
        await screen.findByText(/typed into the lead/)
        expect(calls.find((c) => c.url === '/api/monitor/term/lead/type').body).toEqual({ text: 'Yes — to your question: Merge it now?' })
    })

    it('Watch shows a background chat, typing goes to it, Back returns to the lead', async () => {
        render(<MonitorOrchestra chatsPanel={PANEL} />)
        await waitFor(() => expect(document.querySelector('[data-orch-watch="job-a"]')).not.toBeNull())
        fireEvent.click(document.querySelector('[data-orch-watch="job-a"]'))
        expect(document.querySelector('[data-fake-term="job-a"]')).not.toBeNull()
        // ONE screen: the screen and the typing box once shared a key, and the lead's old screen stayed drawn
        expect(document.querySelectorAll('[data-fake-term]').length).toBe(1)
        const box = screen.getByLabelText('Type to Job A')
        fireEvent.change(box, { target: { value: 'hello' } })
        fireEvent.keyDown(box, { key: 'Enter' })
        await waitFor(() => expect(calls.some((c) => c.url === '/api/monitor/term/job-a/type')).toBe(true))
        fireEvent.click(document.querySelector('[data-orch2-back]'))
        expect(document.querySelector('[data-fake-term="lead"]')).not.toBeNull()
    })

    it('a stopped page says so with Start it, never a dead frame; a running one opens with Reload and Close', async () => {
        render(<MonitorOrchestra chatsPanel={PANEL} />)
        await waitFor(() => expect(document.querySelector('[data-orch2-stack-up="tree-b"]')).not.toBeNull())
        expect(document.querySelector('[data-orch-page="job-b"]')).toBeNull() // the card offers no dead page
        fireEvent.click(document.querySelector('[data-orch2-stack-up="tree-b"]'))
        await waitFor(() => expect(calls.some((c) => c.url === '/api/monitor/term/stacks/tree-b/up' && c.method === 'POST')).toBe(true))
        fireEvent.click(document.querySelector('[data-orch-page="job-a"]'))
        expect(document.querySelector('iframe').getAttribute('src')).toBe('http://tree-a.diiii.localhost/x')
        fireEvent.click(document.querySelector('[data-orch-pane-close]'))
        expect(document.querySelector('iframe')).toBeNull()
    })

    it('Close chat asks once more, then closes it', async () => {
        render(<MonitorOrchestra chatsPanel={PANEL} />)
        await waitFor(() => expect(document.querySelector('[data-orch-close="job-b"]')).not.toBeNull())
        fireEvent.click(document.querySelector('[data-orch-close="job-b"]'))
        await act(async () => { fireEvent.click(document.querySelector('[data-orch-close-yes="job-b"]')) })
        await waitFor(() => expect(calls.some((c) => c.url === '/api/monitor/term/job-b/close')).toBe(true))
    })

    it('says in words why the screens are shut, never an empty tab', async () => {
        mockDoor({ term: { status: 404, body: {} } })
        render(<MonitorOrchestra chatsPanel={PANEL} />)
        await screen.findByText(/open only in your own di on the computer they run on/)
        mockDoor({ term: { status: 403, body: { error: 'same machine only', detail: 'Refused here.' } } })
        render(<MonitorOrchestra chatsPanel={PANEL} />)
        await screen.findByText(/Refused here\. Open http:\/\/diiii\.localhost\//)
    })
})

// 12-14 (N9502): six chats carried a window marker as their pane title, none was named lead, and the page
// took the first one as "the lead"; its report row was never found (matched by title)
const NO_LEAD = [
    { name: '3d-model', pane: '%4', title: 'HANDOVER-3d-model job continuation', sessionId: 'aaaa1111', folder: '/work', cols: 80, rows: 30, watchers: 0, watches: 6, activity: 1, ended: false },
    { name: 'ps5-pad', pane: '%5', title: 'PS5 pad', sessionId: 'bbbb2222', folder: '/work', cols: 80, rows: 30, watchers: 0, watches: 0, activity: 1, ended: false }
]
const NO_LEAD_PANEL = { rows: [
    { id: 'aaaa1111', title: 'old name', group: 'idle', idleMinutes: 4, host: 'host-a' },
    { id: 'bbbb2222', title: 'PS5 pad', group: 'ask', asks: ['?? Map it now?'], idleMinutes: 9, host: 'host-a' },
    { id: 'cccc3333', title: 'Admin chat', group: 'working', says: '.. Checking the page', idleMinutes: 0, host: 'host-a' },
    { id: 'dddd4444', title: 'On the server', group: 'idle', idleMinutes: 2, host: 'host-b' }
] }

describe('MonitorOrchestra with no lead (12-14)', () => {
    afterEach(() => { vi.restoreAllMocks() })

    it('rows match by session id, only a chat named lead leads, terminal chats are this computer\'s unmatched rows', () => {
        expect(rowFor(NO_LEAD_PANEL.rows, NO_LEAD[0]).id).toBe('aaaa1111') // its title differs: the id still finds it
        expect(rowFor(NO_LEAD_PANEL.rows, { title: 'PS5 pad' }).id).toBe('bbbb2222') // no id: the title
        expect(leadOf(NO_LEAD)).toBeNull() // a chat with watches is no lead
        expect(leadOf(CHATS).name).toBe('lead')
        expect(terminalRows(NO_LEAD_PANEL.rows, NO_LEAD, 'host-a').map((r) => r.id)).toEqual(['cccc3333'])
    })

    it('says no lead runs, shows the chat that asks, its report, and the terminal chats as such', async () => {
        mockDoor({ term: { status: 200, body: { ok: true, host: 'host-a', chats: NO_LEAD } } })
        render(<MonitorOrchestra chatsPanel={NO_LEAD_PANEL} />)
        await screen.findByText('No lead chat runs in the background')
        expect(screen.queryByText('The lead waits for your word')).toBeNull()
        expect(document.querySelector('[data-fake-term="ps5-pad"]')).not.toBeNull() // the one that asks you
        expect(document.querySelector('[data-orch2-back]')).toBeNull() // no lead to go back to
        expect(document.querySelector('[data-orch-watch="ps5-pad"]').textContent).toBe('Watching') // its card says it is the one shown
        expect(document.querySelector('[data-orch2-side]').textContent).not.toContain('the lead steers them')
        const card = document.querySelector('[data-orch2-bg="3d-model"]')
        expect(card.textContent).toContain('idle')
        expect(card.textContent).not.toContain('no report yet')
        expect(card.textContent).not.toContain('idle time unknown')
        const own = document.querySelector('[data-orch2-own="cccc3333"]')
        expect(own.textContent).toContain('Admin chat')
        expect(own.textContent).toContain('in its own terminal window')
        expect(document.querySelector('[data-orch2-own="dddd4444"]')).toBeNull() // another machine's chat is not "yours here"
        expect(document.querySelector('[data-orch2-own-list]').textContent).toContain('1 chat outside tmux')
    })

    it('the chat shown keeps its place when another one starts asking (no swap under his hands)', async () => {
        mockDoor({ term: { status: 200, body: { ok: true, host: 'host-a', chats: NO_LEAD } } })
        const { rerender } = render(<MonitorOrchestra chatsPanel={NO_LEAD_PANEL} />)
        await waitFor(() => expect(document.querySelector('[data-fake-term="ps5-pad"]')).not.toBeNull())
        const box = screen.getByLabelText('Type to PS5 pad')
        fireEvent.change(box, { target: { value: 'half a line' } })
        // next poll: ps5-pad was answered, the 3d chat asks now
        const next = { rows: NO_LEAD_PANEL.rows.map((r) => (r.id === 'bbbb2222' ? { ...r, group: 'idle', asks: [] } : r.id === 'aaaa1111' ? { ...r, group: 'ask', asks: ['?? Look now?'] } : r)) }
        rerender(<MonitorOrchestra chatsPanel={next} />)
        await act(async () => { await new Promise((r) => setTimeout(r, 50)) })
        expect(document.querySelector('[data-fake-term="ps5-pad"]')).not.toBeNull()
        expect(screen.getByLabelText('Type to PS5 pad').value).toBe('half a line')
    })
})
