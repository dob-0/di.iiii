import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import MonitorOrchestra, { answerLine, questionOf } from './MonitorOrchestra.jsx'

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
