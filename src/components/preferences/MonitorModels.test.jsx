import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import MonitorModels, { doorWords } from './MonitorModels.jsx'

// the shape di-models status gives (tools/colab-models in di-atlas), cut to what the tab reads
const group = (id, card, extra = {}) => ({ id, card, memory: '16 GB', rate: 1.32, startMins: 2, try: 'chat', canStart: true, idleStop: true, said: '', state: 'stopped', rows: [{ kind: id === 'text' ? 'Text' : 'Code', name: `${id} model`, does: 'answers', speed: '32.5 tokens/s' }], ...extra })
const status = (over = {}) => ({
    ok: true, read: '2026-12-14T15:47:34+0400', server: 'main-server', idleStopMins: 20, unitsLeft: 1803.8, burning: 0,
    groups: [
        group('text', 'T4', over.text),
        group('code', 'G4', { rate: 15.08, startMins: 21, ...over.code }),
        { id: 'create', card: 'L4', memory: '24 GB', rate: null, startMins: 7, try: null, canStart: false, state: 'stopped', why: 'the make-server is the next job', shared: 'one card runs all four', rows: [{ kind: 'Picture', name: 'FLUX.2 klein 4B', does: 'make', speed: '6.3 s' }] },
        { id: '3d', card: 'A100', memory: '40 GB', rate: null, startMins: null, try: null, canStart: false, state: 'next', rows: [{ kind: '3D', name: 'TRELLIS.2 4B', does: 'a 3D object', speed: 'not set up yet' }] }
    ]
})

// a fake door: a script of answers per path, every call recorded
function door(script) {
    const calls = []
    const load = async (path, { method = 'GET', body } = {}) => {
        calls.push({ path, method, body })
        const key = `${method} ${path.replace(/\?fresh=1$/, '')}`
        const next = script[key]
        const out = typeof next === 'function' ? next(calls) : next
        return out ? { status: 200, ...out } : { status: 404, ok: false }
    }
    return { load, calls }
}

describe('MonitorModels', () => {
    it('shows units left, each card with its state and cost, and hours left at its rate', async () => {
        render(<MonitorModels load={door({ 'GET /api/monitor/models': status() }).load} />)
        expect(await screen.findByText('1,803.8')).toBeTruthy()
        const text = document.querySelector('[data-models-group="text"]')
        expect(text.getAttribute('data-state')).toBe('stopped')
        expect(text.textContent).toContain('1.32 units/h')
        expect(text.textContent).toContain('1,366 h left')
        expect(document.querySelector('[data-models-group="3d"]').textContent).toContain('Not set up')
        expect(document.querySelector('[data-models-group="create"] .models-go').disabled).toBe(true)
        expect(document.querySelector('[data-models-group="create"]').textContent).toContain('the make-server is the next job')
    })

    it('Make it on a stopped model starts it, waits, and sends the words when it runs', async () => {
        let phase = 'stopped'
        const d = door({
            'GET /api/monitor/models': () => status({ text: { state: phase, said: phase === 'running' ? 'up: the text model answers' : '' } }),
            'POST /api/monitor/models/text/start': () => { phase = 'starting'; return { ok: true, state: 'starting' } },
            'POST /api/monitor/models/text/try': { ok: true, text: 'Ready.', seconds: 1.2, tokens: 3, perSecond: 31.9, card: 'T4' }
        })
        const view = render(<MonitorModels load={d.load} />)
        await screen.findByText('1,803.8')
        fireEvent.change(screen.getByLabelText('Your words for the model'), { target: { value: 'Say Ready.' } })
        fireEvent.click(screen.getByText('Make it'))
        await waitFor(() => expect(d.calls.some((c) => c.path === '/api/monitor/models/text/start')).toBe(true))
        expect(await screen.findByText(/Your words wait on this page for the T4/)).toBeTruthy()
        expect(d.calls.some((c) => c.path.endsWith('/try'))).toBe(false)
        phase = 'running'
        view.rerender(<MonitorModels load={d.load} />)
        // the next read sees it running: the words go by themselves
        fireEvent.click(document.querySelector('[data-models-row="Code"] .models-try')) // any action; the poll is what matters
        await waitFor(() => expect(d.calls.find((c) => c.path === '/api/monitor/models/text/try')?.body).toEqual({ prompt: 'Say Ready.' }), { timeout: 12000 })
        expect(await screen.findByText('Ready.')).toBeTruthy()
        expect(screen.getByText('Answered in 1.2 s on the T4')).toBeTruthy()
    }, 20000)

    it('Stop on a running model, and a refusal is said in words', async () => {
        const d = door({
            'GET /api/monitor/models': status({ code: { state: 'running', canStop: true, said: 'up: the code model answers' } }),
            'POST /api/monitor/models/code/stop': { ok: false, said: 'the stop did not take: di-code is still booked (exit 1)' }
        })
        render(<MonitorModels load={d.load} />)
        await screen.findByText('1,803.8')
        fireEvent.click(document.querySelector('[data-models-group="code"] .models-go'))
        expect(await screen.findByText(/the stop did not take/)).toBeTruthy()
    })

    it('while a card starts it says why there is no Stop yet; another card shows the live rate', async () => {
        render(<MonitorModels load={door({ 'GET /api/monitor/models': { ...status({ code: { state: 'starting', onCard: 'A100', said: 'starting on Colab' } }), burning: 4.2 } }).load} />)
        await screen.findByText('1,803.8')
        const code = document.querySelector('[data-models-group="code"]')
        expect(code.querySelector('.models-go').disabled).toBe(true)
        expect(code.textContent).toContain('Stop comes once it runs')
        expect(code.textContent).toContain('A100: its rate shows once it runs')
        expect(code.textContent).not.toContain('15.08')
        // the A100 is not the usual G4: the G4's memory is not shown as the A100's
        expect(code.querySelector('.models-card-name').textContent).toBe('A100')
    })

    it('a start the idle stop does not cover is greyed with its reason', async () => {
        render(<MonitorModels load={door({ 'GET /api/monitor/models': status({ text: { canStart: false, idleStop: false, why: 'Start waits for the idle stop to cover it.' } }) }).load} />)
        await screen.findByText('1,803.8')
        expect(document.querySelector('[data-models-group="text"] .models-go').disabled).toBe(true)
        expect(document.querySelector('[data-models-group="text"]').textContent).toContain('Start waits for the idle stop')
    })

    it('the door shut says where the models open', async () => {
        render(<MonitorModels load={door({}).load} />)
        expect(await screen.findByText(/only in your own di on this computer/)).toBeTruthy()
        expect(doorWords({ status: 403, said: 'Same machine only.' })).toMatch(/^Same machine only\. Open http:\/\/diiii\.localhost/)
        expect(doorWords({ status: 200 })).toBeNull()
    })

    it('on the Desk card (N9473) the same parts say card, not tab', async () => {
        render(<MonitorModels place="card" load={door({ 'GET /api/monitor/models': status() }).load} />)
        await screen.findByText('1,803.8')
        expect(document.querySelector('[data-models-place]').dataset.modelsPlace).toBe('card')
        expect(document.querySelector('.models-only').textContent).toMatch(/^Only you see this card\./)
        expect(document.querySelectorAll('[data-models-group] .models-go')).toHaveLength(4)
    })
})
