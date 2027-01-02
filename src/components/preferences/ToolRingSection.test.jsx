import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import ToolRingSection, { ringDoorWords } from './ToolRingSection.jsx'

const NAMES = { ask: 'Asking chat', note: 'Note to chat', shot: 'Shot to chat', app: 'di app', lock: 'Lock', set: 'Ring settings' }
const starting = () => ({ version: 1, top: 'smart', tools: Object.entries(NAMES).map(([id, name]) => ({ id, do: id, name, on: id !== 'set' })), open: { mouse: 'front', keys: true, hold_ms: 200 } })
const answer = (settings, over = {}) => ({
    ok: true, status: 200, settings, defaults: starting(), problem: '', back: false, running: true, applied: true,
    programs: [{ id: 'gimp.desktop', name: 'GNU Image Manipulation Program', tile: 'GIMP' }, { id: 'org.telegram.desktop.desktop', name: 'Telegram' }],
    limits: { on: 8, all: 24, name: 24, desk: 50, holdMin: 120, holdMax: 800 }, ...over
})

// a small ring that behaves like di-tool-ring: it keeps what was saved, and draws the tools that are on
function ring({ saved = starting(), over = {}, refuse = () => null } = {}) {
    const state = { saved, before: null, calls: [] }
    const load = async (path = '', { method = 'GET', body } = {}) => {
        state.calls.push({ path, method, body })
        const why = body?.settings && refuse(body.settings)
        if (why) return { ok: false, status: 200, said: why }
        if (path === '/draw') return { ok: true, status: 200, png: 'AA==', w: 616, h: 344, problems: [], tiles: body.settings.tools.filter((t) => t.on).map((t, i) => ({ id: t.id, x: i * 70, y: 10, w: 64, h: 60 })) }
        if (method === 'PUT') { state.before = state.saved; state.saved = body.settings }
        if (path === '/back') [state.saved, state.before] = [state.before, state.saved]
        return answer(state.saved, { back: Boolean(state.before), ...over })
    }
    return { load, state }
}
const row = (id) => document.querySelector(`[data-ring-tool="${id}"]`)
const order = () => [...document.querySelectorAll('[data-ring-tool]')].map((x) => x.dataset.ringTool)
const said = () => document.querySelector('[data-ring-said]').textContent
const open = async (r) => { render(<ToolRingSection load={r.load} />); await screen.findByText('5 of 8 on'); await screen.findByRole('img') }

describe('ToolRingSection', () => {
    beforeEach(() => sessionStorage.clear())

    it('shows the ring drawn by the ring itself, each tool with its number, and what the ring has', async () => {
        await open(ring())
        expect(screen.getByRole('img').getAttribute('alt')).toBe('The ring with 5 tools')
        expect(order()).toEqual(['ask', 'note', 'shot', 'app', 'lock', 'set'])
        expect(row('lock').querySelector('.tool-ring-place').textContent).toBe('5')
        expect(row('set').querySelector('.tool-ring-place').textContent).toBe('–')
        expect(said()).toBe('This is what your ring has now.')
        expect(screen.getByText('Save').disabled).toBe(true)
        expect(screen.getByText('Back to the save before').disabled).toBe(true)
    })

    it('Press and Merge are the ring\'s own tools: words, no program to pick, and once in the starting set', async () => {
        const two = [{ id: 'press', do: 'press', name: 'Press', on: true }, { id: 'merge', do: 'merge', name: 'Merge', on: true }]
        const seven = starting()
        seven.tools.splice(1, 0, ...two)
        render(<ToolRingSection load={ring({ saved: seven, over: { defaults: seven } }).load} />)
        await screen.findByText('7 of 8 on')
        expect(row('press').textContent).toContain('Shows what waits for your Enter, you click Yes')
        expect(row('merge').textContent).toContain('Shows what is ready to merge, you click Yes')
        expect(screen.queryByLabelText('Program of Press')).toBe(null)
        fireEvent.click(screen.getByText('Starting set'))
        expect(order()).toEqual(['ask', 'press', 'merge', 'note', 'shot', 'app', 'lock', 'set'])
    })

    it('off, a new name, another order, the back button and a hold time: saved as they stand on the page', async () => {
        const r = ring()
        await open(r)
        fireEvent.click(screen.getByLabelText('Lock on the ring'))
        fireEvent.change(screen.getByLabelText('Name of Note to chat'), { target: { value: 'Note' } })
        fireEvent.click(screen.getByLabelText('Move di app up'))
        fireEvent.click(screen.getByText('Back thumb button'))
        fireEvent.change(screen.getByLabelText('How long to hold Shift and Super'), { target: { value: '400' } })
        fireEvent.click(screen.getByText('Always number 1'))
        expect(said()).toBe('Not saved yet.')
        expect(r.state.calls.some((c) => c.method === 'PUT')).toBe(false)
        await act(async () => { fireEvent.click(screen.getByText('Save')) })
        expect(r.state.saved.tools.map((t) => [t.id, t.name, t.on])).toEqual([['ask', 'Asking chat', true], ['note', 'Note', true], ['app', 'di app', true], ['shot', 'Shot to chat', true], ['lock', 'Lock', false], ['set', 'Ring settings', false]])
        expect(r.state.saved.open).toEqual({ mouse: 'back', keys: true, hold_ms: 400 })
        expect(r.state.saved.top).toBe('fixed')
        expect(said()).toBe('Saved. Your ring has it now.')
        await act(async () => { fireEvent.click(screen.getByText('Back to the save before')) })
        expect(order()).toEqual(['ask', 'note', 'shot', 'app', 'lock', 'set'])
        expect(screen.getByText('Front thumb button').getAttribute('aria-checked')).toBe('true')
    })

    it('adds a web page, a program (it brings its name) and a desktop after the last tool that is on', async () => {
        const r = ring()
        await open(r)
        const add = document.querySelector('.tool-ring-add')
        const press = (words) => fireEvent.click([...add.querySelectorAll('button')].find((b) => b.textContent === words))
        press('Web page')
        fireEvent.change(screen.getByLabelText('Web address of Web page'), { target: { value: 'di.studio' } })
        press('Program')
        fireEvent.change(screen.getByLabelText('Program of Program'), { target: { value: 'gimp.desktop' } })
        fireEvent.change(screen.getByLabelText('Program of GIMP'), { target: { value: 'org.telegram.desktop.desktop' } })
        press('Desktop')
        fireEvent.change(screen.getByLabelText('Desktop number of Desktop'), { target: { value: '3' } })
        expect(screen.getByText('8 of 8 on')).toBeTruthy()
        await act(async () => { fireEvent.click(screen.getByText('Save')) })
        const own = r.state.saved.tools.slice(5, 8)
        expect(own.map((t) => [t.do, t.name, t.to, t.on])).toEqual([['web', 'Web page', 'di.studio', true], ['program', 'Telegram', 'org.telegram.desktop.desktop', true], ['desk', 'Desktop', 3, true]])
        expect(new Set(own.map((t) => t.id)).size).toBe(3)
        for (const t of own) expect(t.id).toMatch(/^own[0-9a-z]{1,12}$/)
        press('Web page') // the ring is full: the next one waits in the list, off
        expect(screen.getByText('8 of 8 on')).toBeTruthy()
        fireEvent.click(screen.getByLabelText('Remove Telegram'))
        expect(screen.getByText('7 of 8 on')).toBeTruthy()
    })

    it('settings the ring refuses are said while you edit, and cannot be saved; Drop changes brings the saved ones back', async () => {
        const r = ring({ refuse: (s) => (s.tools.some((t) => t.on) ? null : 'Turn at least one tool on.') })
        await open(r)
        for (const name of Object.values(NAMES).slice(0, 5)) fireEvent.click(screen.getByLabelText(`${name} on the ring`))
        await waitFor(() => expect(said()).toBe('Turn at least one tool on.'))
        expect(screen.getByText('Save').disabled).toBe(true)
        fireEvent.click(screen.getByText('Drop changes'))
        expect(screen.getByText('5 of 8 on')).toBeTruthy()
        expect(said()).toBe('This is what your ring has now.')
    })

    it('a save the ring has not taken yet, or a ring that does not run, is said so', async () => {
        const r = ring({ over: { applied: false } })
        await open(r)
        fireEvent.click(screen.getByLabelText('Lock on the ring'))
        await act(async () => { fireEvent.click(screen.getByText('Save')) })
        expect(said()).toBe('Saved. The ring takes it when it is off the screen.')
    })

    it('Starting set brings the five back and keeps your own tools, off', async () => {
        const saved = starting()
        saved.tools = [{ id: 'own1', do: 'desk', name: 'Stage', on: true, to: 3 }, ...saved.tools.map((t) => ({ ...t, on: t.id === 'ask' || t.id === 'note' || t.id === 'shot' || t.id === 'app' }))]
        await open(ring({ saved }))
        fireEvent.click(screen.getByText('Starting set'))
        expect(order()).toEqual(['ask', 'note', 'shot', 'app', 'lock', 'set', 'own1'])
        expect(screen.getByText('5 of 8 on')).toBeTruthy()
        expect(said()).toBe('Not saved yet.')
    })

    it('what you type while it saves stays, as a change not saved yet', async () => {
        const r = ring()
        let go
        const slow = (path, options) => (options?.method === 'PUT' ? new Promise((done) => { go = async () => done(await r.load(path, options)) }) : r.load(path, options))
        await open({ load: slow })
        fireEvent.click(screen.getByLabelText('Lock on the ring'))
        await act(async () => { fireEvent.click(screen.getByText('Save')) })
        fireEvent.change(screen.getByLabelText('Name of Note to chat'), { target: { value: 'Typed later' } })
        await act(async () => { await go() })
        expect(row('note').querySelector('.tool-ring-name').value).toBe('Typed later')
        expect(r.state.saved.tools[1].name).toBe('Note to chat')
        expect(screen.getByText('Save').disabled).toBe(false)
    })

    it('changes not saved come back after another part of Admin, but never over other settings', async () => {
        const r = ring()
        render(<ToolRingSection load={r.load} />)
        fireEvent.change(await screen.findByLabelText('Name of Lock'), { target: { value: 'Shut' } })
        cleanup()
        render(<ToolRingSection load={r.load} />)
        expect(await screen.findByLabelText('Name of Shut')).toBeTruthy()
        expect(said()).toBe('Not saved yet.')
        cleanup()
        r.state.saved = { ...starting(), top: 'fixed' }
        render(<ToolRingSection load={r.load} />)
        expect(await screen.findByLabelText('Name of Lock')).toBeTruthy()
    })

    it('a damaged leftover draft is not used', async () => {
        const r = ring()
        sessionStorage.setItem('di.toolRing.draft', JSON.stringify({ from: starting(), draft: { tools: [{}] } }))
        render(<ToolRingSection load={r.load} />)
        expect(await screen.findByLabelText('Name of Lock')).toBeTruthy()
    })

    it('the middle button, the swipe, the one key and the places are set here too, each on its own', async () => {
        const saved = { ...starting(), place: true, open: { mouse: 'front', middle: true, swipe: true, key: 'tick', keys: true, hold_ms: 200 } }
        const r = ring({ saved })
        await open(r)
        const pick = (group, words) => fireEvent.click(within(screen.getByRole('radiogroup', { name: group })).getByText(words))
        const lit = (group) => within(screen.getByRole('radiogroup', { name: group })).getByRole('radio', { checked: true }).textContent
        expect(lit('The one key that opens the ring when it is held')).toBe('` held')
        pick('The middle button held opens the ring', 'Off')
        pick('The one key that opens the ring when it is held', 'Caps Lock')
        pick('What the ring shows over a chat, the clock or a di window', 'Always this ring')
        await act(async () => { fireEvent.click(screen.getByText('Save')) })
        expect(r.state.saved).toEqual({ ...saved, place: false, open: { ...saved.open, middle: false, key: 'caps' } })
        expect(lit('A three-finger swipe opens the ring')).toBe('Three fingers')
    })

    it('a ring that does not know a setting shows no row for it', async () => {
        const r = ring()
        await open(r)
        expect(screen.queryByText('One key')).toBeNull()
        expect(screen.queryByText('Over a chat, the clock, di')).toBeNull()
        fireEvent.click(screen.getByText('Always number 1'))
        await act(async () => { fireEvent.click(screen.getByText('Save')) })
        expect(r.state.saved).toEqual({ ...starting(), top: 'fixed' })
    })

    it('a refused settings file: the starting set on the page can be saved at once', async () => {
        const r = ring({ over: { problem: 'the settings file cannot be read' } })
        await open(r)
        expect(said()).toMatch(/Save keeps it/)
        await act(async () => { fireEvent.click(screen.getByText('Save')) })
        expect(r.state.calls.some((c) => c.method === 'PUT')).toBe(true)
    })

    it('a tile in the picture picks its tool: the picture then shows its card', async () => {
        const r = ring()
        await open(r)
        fireEvent.click(screen.getByLabelText('Show Lock'))
        await waitFor(() => expect(r.state.calls.at(-1).body?.sel).toBe('lock'))
        expect(row('lock').className).toContain('is-picked')
    })

    it('Ring settings says what the ring does with it: it opens the Tool ring window, not this page', async () => {
        await open(ring())
        expect(row('set').textContent).toContain('Opens the Tool ring window')
        expect(screen.queryByText('Opens this page')).toBeNull()
    })

    it('a shut door says where the ring is set', async () => {
        render(<ToolRingSection load={async () => ({ ok: false, status: 200, missing: true, said: 'The tool ring is not installed on this computer.' })} />)
        expect(await screen.findByText('The tool ring is not installed on this computer.')).toBeTruthy()
        expect(ringDoorWords({ status: 404 })).toMatch(/diiii\.localhost/)
        expect(ringDoorWords({ status: 404 })).toMatch(/open Tool ring from its launcher/)   // the ring's own window sets it too (12-24)
        expect(ringDoorWords({ status: 404 })).not.toMatch(/only in your own di/)
        expect(ringDoorWords({ status: 403, said: 'This address cannot set the ring.' })).toMatch(/^This address cannot set the ring\. On the computer that has the ring, open Tool ring/)
        expect(ringDoorWords({ status: 502 })).toMatch(/502/)
    })
})
