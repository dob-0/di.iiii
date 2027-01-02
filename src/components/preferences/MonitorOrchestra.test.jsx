import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import MonitorOrchestra, { answerLine, asksOf, asksWords, leadOf, picksFor, questionOf, rowFor, terminalRows } from './MonitorOrchestra.jsx'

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
        expect(questionOf({ ask: { question: '?? Is it A?', picks: [] } }).picks).toEqual(['Yes', 'No'])
        expect(questionOf({ says: 'x' })).toBeNull()
        // 12-16, seen on his di: an open question gets no Yes / No
        expect(questionOf({ asks: ['?? Which part of a card feels most wrong to you: the colours, the frame?'] }).picks).toEqual([])
        expect(questionOf({ asks: ['?? Should the memory chat start steps 5 to 8 now?'] }).picks).toEqual(['Yes', 'No'])
        expect(questionOf({ asks: ['?? ASK Do you want it?'] }).picks).toEqual(['Yes', 'No'])
        expect(questionOf({ asks: ['?? A new week started: shall I go on with this job in the new week?'] }).picks).toEqual(['Yes', 'No'])
        // review 12-16 (99 real "??" lines of 4 days): an either/or question is answered in words, never with Yes / No
        for (const q of ['Should I download and test the 9B, the 35B, or both?', 'Should the lead job start now, or after your weekly reset in about 39 hours?',
            'Shall I open your merge window now, or after the jam?', 'Is the Chats tab the page you mean, or do you want the old sketch back?', 'Ok which screen?']) expect(picksFor(`?? ${q}`), q).toEqual([])
        for (const q of ['The sketch is open beside this chat. Shall I build it like this?', '1. Your week is past its pace. Should the fix chat go on anyway?',
            'Is this the direction to build: the jam as nodes on one canvas, like this?', 'Do you want the room lights to follow your tapped tempo, yes or no?', 'Want me to go on?']) expect(picksFor(`?? ${q}`), q).toEqual(['Yes', 'No'])
        expect(picksFor('?? The one question left: should the lights take your tapped tempo now or later?')).toEqual(['Now', 'Later'])
        expect(questionOf({ ask: { question: '?? Which one, A or B?', picks: [] } }).picks).toEqual([]) // a reported ask without picks too
        expect(questionOf({ asks: ['?? shots/tap-1280x720.png'] })).toBeNull() // a git status line is no question
    })
})

describe('MonitorOrchestra', () => {
    beforeEach(() => mockDoor())
    afterEach(() => { vi.restoreAllMocks() })

    it('shows the lead live, its question as taps, and the others in the background', async () => {
        render(<MonitorOrchestra chatsPanel={PANEL} />)
        await screen.findByText('1 chat asks you')
        expect(document.querySelector('[data-fake-term="lead"]')).not.toBeNull()
        expect(document.querySelectorAll('[data-orch2-bg]').length).toBe(2)
        // a working chat has no Close; an idle one does
        expect(document.querySelector('[data-orch-close="job-a"]')).toBeNull()
        expect(document.querySelector('[data-orch-close="job-b"]')).not.toBeNull()
    })

    it('a tap types the answer into the lead, and says so', async () => {
        render(<MonitorOrchestra chatsPanel={PANEL} />)
        fireEvent.click(await screen.findByRole('button', { name: 'Yes' }))
        await waitFor(() => expect(document.querySelector('[data-orch2-sent]')?.textContent).toBe('typed into Lead chat: Yes'))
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
        await screen.findByText('1 chat asks you') // the open question leads the hero, lead or not
        expect(document.querySelector('[data-orch-hero]').textContent).toContain('a chat named “lead” would be steered from here')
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

// 12-16 (N9867 "so its waiting but where", N9869): a background chat's question sat in a small card "through the lead",
// and no lead relayed it. Every chat's open question is a row at the top, answered with a tap typed into THAT chat.
describe('every chat\'s question at the top (12-16)', () => {
    beforeEach(() => { try { window.sessionStorage.clear() } catch { /* none */ } })
    afterEach(() => { vi.restoreAllMocks() })
    const ASKING = { rows: [
        { id: 's1', title: 'Lead chat', group: 'idle', idleMinutes: 1 },
        { id: 's2', title: 'Job A', group: 'idle', asks: ['?? Shall I go on and make the sketch now?'], idleMinutes: 48 },
        { id: 's3', title: 'Job B', group: 'ask', ask: { question: '?? Merge B?', picks: ['Yes', 'No'] } },
        { id: 'own1', title: 'My terminal chat', group: 'ask', asks: ['?? Start the build now?'], host: 'host-a' }
    ] }

    it('lists the lead first, then each background chat, then terminal chats (no door: no taps)', () => {
        const own = terminalRows(ASKING.rows, CHATS, 'host-a')
        const asks = asksOf({ chats: CHATS, rows: ASKING.rows, own, lead: leadOf(CHATS) })
        expect(asks.map((a) => [a.name, a.title])).toEqual([['job-a', 'Job A'], ['job-b', 'Job B'], [null, 'My terminal chat']])
        expect(asksWords(1)).toBe('1 chat asks you')
        expect(asksWords(3)).toBe('3 chats ask you')
    })

    it('a background chat\'s Yes is typed into that chat, the hero counts what is still open, Watch shows it', async () => {
        mockDoor({ term: { status: 200, body: { ok: true, host: 'host-a', chats: CHATS } } })
        render(<MonitorOrchestra chatsPanel={ASKING} />)
        await screen.findByText('3 chats ask you')
        const rows = document.querySelectorAll('[data-orch2-top-ask]')
        expect([...rows].map((r) => r.getAttribute('data-orch2-top-ask'))).toEqual(['job-a', 'job-b', 'own'])
        expect(rows[2].querySelector('[data-orch-pick]')).toBeNull()
        expect(rows[2].textContent).toContain('answer it in its own terminal window')
        // the card beside no longer says "through the lead"
        expect(document.querySelector('[data-orch2-bg="job-a"]').textContent).toContain('answer at the top')
        fireEvent.click(rows[0].querySelector('[data-orch-pick="Yes"]'))
        await screen.findByText('2 chats ask you')
        expect(calls.find((c) => c.url === '/api/monitor/term/job-a/type').body).toEqual({ text: 'Yes — to your question: Shall I go on and make the sketch now?' })
        expect(calls.some((c) => c.url === '/api/monitor/term/lead/type')).toBe(false)
        const sentNote = document.querySelector('[data-orch2-top-ask="job-a"] [data-orch2-sent]')
        expect(sentNote.textContent).toBe('typed into Job A: Yes') // short: the whole typed line is its title
        expect(sentNote.getAttribute('title')).toBe('typed into Job A: “Yes — to your question: Shall I go on and make the sketch now?”')
        fireEvent.click(document.querySelector('[data-orch2-ask-watch="job-b"]'))
        expect(document.querySelector('[data-fake-term="job-b"]')).not.toBeNull()
        expect(document.querySelector('[data-orch2-ask-watch="job-b"]').textContent).toBe('Watching')
    })

    it('with no question open the hero says the lead waits, and no row shows', async () => {
        mockDoor()
        render(<MonitorOrchestra chatsPanel={{ rows: [{ id: 's1', title: 'Lead chat', group: 'idle' }] }} />)
        await screen.findByText('The lead waits for your word')
        expect(document.querySelector('[data-orch2-top-asks]')).toBeNull()
    })

    // review 12-16: an answer is remembered only while its question is in the report; kept across leaving the tab
    it('the same words asked again later get their taps back; leaving and coming back never offers a second tap', async () => {
        mockDoor({ term: { status: 200, body: { ok: true, host: 'host-a', chats: CHATS } } })
        const one = { rows: [{ id: 's1', title: 'Lead chat', group: 'idle' }, { id: 's2', title: 'Job A', group: 'idle', asks: ['?? Go on now?'] }] }
        const first = render(<MonitorOrchestra chatsPanel={one} />)
        await screen.findByText('1 chat asks you')
        fireEvent.click(document.querySelector('[data-orch2-top-ask="job-a"] [data-orch-pick="Yes"]'))
        await waitFor(() => expect(document.querySelector('[data-orch2-top-ask="job-a"] [data-orch2-sent]')).not.toBeNull())
        first.unmount()
        // back on the tab before the next report: still answered, no taps
        const again = render(<MonitorOrchestra chatsPanel={one} />)
        await waitFor(() => expect(document.querySelector('[data-orch2-top-ask="job-a"] [data-orch2-sent]')).not.toBeNull())
        expect(document.querySelector('[data-orch2-top-ask="job-a"] [data-orch-pick]')).toBeNull()
        // the report drops the answered question, later the chat asks the same words again: taps again, counted again
        again.rerender(<MonitorOrchestra chatsPanel={{ rows: [one.rows[0], { ...one.rows[1], asks: [] }] }} />)
        await waitFor(() => expect(document.querySelector('[data-orch2-top-ask]')).toBeNull())
        again.rerender(<MonitorOrchestra chatsPanel={one} />)
        await waitFor(() => expect(document.querySelector('[data-orch2-top-ask="job-a"] [data-orch-pick="Yes"]')).not.toBeNull())
        expect(screen.getByText('1 chat asks you')).toBeTruthy()
    })

    it('an old chat report gives no taps, only the way to look', async () => {
        mockDoor({ term: { status: 200, body: { ok: true, host: 'host-a', chats: CHATS } } })
        render(<MonitorOrchestra chatsPanel={{ state: 'stale', rows: [{ id: 's2', title: 'Job A', group: 'ask', asks: ['?? Go on now?'] }] }} />)
        await waitFor(() => expect(document.querySelector('[data-orch2-ask-stale]')).not.toBeNull())
        expect(document.querySelector('[data-orch2-top-ask="job-a"] [data-orch-pick]')).toBeNull()
        expect(document.querySelector('[data-orch2-ask-watch="job-a"]')).not.toBeNull()
    })

    it('a title matches only a chat of this computer', () => {
        const rows = [{ id: 'x', title: 'Same', host: 'host-b', asks: ['?? Other machine?'] }]
        expect(rowFor(rows, { title: 'Same' }, 'host-a')).toBeNull()
        expect(rowFor(rows, { title: 'Same' }, 'host-b').id).toBe('x')
    })
})
