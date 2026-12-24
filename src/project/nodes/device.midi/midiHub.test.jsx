import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { createMidiHub, controlName, isControl, readMidi } from './midiHub.js'
import { controlOutput, MidiControlFeed, MidiInFeed, toggleLearn } from './MidiFeeds.jsx'

const fake = (names = ['Fake Controller']) => {
    const port = (name, i) => Object.assign(new EventTarget(), { id: `in-${i}`, name, state: 'connected' })
    const inputs = new Map(names.map((name, i) => [`in-${i}`, port(name, i)]))
    const access = { inputs, onstatechange: null }
    const nav = { requestMIDIAccess: vi.fn(async () => access) }
    return { access, inputs, nav, hub: createMidiHub({ nav, now: () => 0 }), send: (id, ...data) => inputs.get(id)?.dispatchEvent(Object.assign(new Event('midimessage'), { data })) }
}
const settle = () => new Promise((r) => setTimeout(r, 0))

describe('the MIDI hub', () => {
    it('reads notes, knobs, bend and pressure', () => {
        expect(readMidi([0x92, 60, 127])).toMatchObject({ kind: 'note', channel: 3, number: 60, value: 1, on: true })
        expect(readMidi([0x90, 60, 0])).toMatchObject({ kind: 'note', on: false })
        expect(readMidi([0xb0, 7, 127])).toMatchObject({ kind: 'cc', number: 7, value: 1 })
        expect(readMidi([0xe0, 0, 64])).toMatchObject({ kind: 'bend', value: 0 })
        expect(readMidi([0xe0, 127, 127]).value).toBe(1)
        expect(readMidi([0xd0, 64])).toMatchObject({ kind: 'pressure' })
        expect(readMidi([0xf8])).toBeNull()
        expect(controlName({ kind: 'note', number: 60 })).toBe('Note C4')
    })

    it('says why there is no MIDI: no browser support, an insecure page, a refusal', async () => {
        const at = async (nav, secure) => { const hub = createMidiHub({ nav, secure: () => secure }); hub.use('a'); await settle(); return hub.state() }
        expect(await at({}, true)).toBe('unsupported')
        expect(await at({}, false)).toBe('insecure')
        expect(await at({ requestMIDIAccess: async () => { throw Object.assign(new Error('no'), { name: 'NotAllowedError' }) } }, true)).toBe('denied')
    })

    it('asks once for many nodes, hears a controller plugged in later, and lets go of a held note when it is pulled', async () => {
        const f = fake([])
        const stop = f.hub.use('a'); f.hub.use('b'); await settle()
        expect(f.nav.requestMIDIAccess).toHaveBeenCalledTimes(1)
        expect(f.hub.state()).toBe('empty')
        const heard = []; f.hub.onMessage((m) => heard.push(m.on))
        f.inputs.set('in-0', Object.assign(new EventTarget(), { id: 'in-0', name: 'Late', state: 'connected' })); f.access.onstatechange()
        expect(f.hub.state()).toBe('ready')
        f.send('in-0', 0x90, 60, 100)
        f.inputs.clear(); f.access.onstatechange()
        expect(heard).toEqual([true, false])
        stop()
        expect(f.hub.state()).toBe('empty')
    })
})

describe('MIDI In', () => {
    it('keeps its values when the board draws again (they used to clear one draw after every message)', async () => {
        const f = fake()
        const ports = {}
        const put = (id, port, value) => { ports[port] = value }
        const node = { id: 'm', values: {} }
        const { rerender, unmount } = render(<MidiInFeed node={node} hub={f.hub} onLiveOutput={put} />)
        await settle()
        f.send('in-0', 0x90, 60, 100); f.send('in-0', 0x90, 64, 90); f.send('in-0', 0x80, 60, 0); f.send('in-0', 0xb0, 7, 33)
        rerender(<MidiInFeed node={{ ...node, values: {} }} hub={f.hub} onLiveOutput={put} />)
        expect(ports).toMatchObject({ note: 60, velocity: 0, gate: 1, cc: 7, value: 33, trigger: 4 })
        unmount()
        expect(ports.gate).toBeNull()
    })

    it('hears only the controller it was given, by name when the id is another one', async () => {
        const f = fake(['A', 'B'])
        const ports = {}
        render(<MidiInFeed node={{ id: 'm', values: { deviceId: 'gone', deviceName: 'B' } }} hub={f.hub} onLiveOutput={(id, port, value) => { ports[port] = value }} />)
        await settle()
        f.send('in-0', 0xb0, 1, 5); expect(ports.value).toBeUndefined()
        f.send('in-1', 0xb0, 1, 9); expect(ports.value).toBe(9)
    })
})

describe('MIDI Control', () => {
    it('learns the control that is touched and drives its own range', async () => {
        const f = fake()
        const ports = {}
        const learned = vi.fn()
        const put = (id, port, value) => { ports[port] = value }
        const inputs = { min: 0, max: 2, start: 1 }
        const { rerender } = render(<MidiControlFeed node={{ id: 'k', values: {} }} inputs={inputs} hub={f.hub} onLiveOutput={put} onLearned={learned} />)
        await settle()
        expect(ports.value).toBe(1)
        toggleLearn('k', f.hub); expect(f.hub.isLearning('k')).toBe(true)
        f.send('in-0', 0x80, 10, 0); expect(learned).not.toHaveBeenCalled()
        f.send('in-0', 0xb1, 48, 64)
        const control = learned.mock.calls[0][1]
        expect(control).toEqual({ kind: 'cc', channel: 2, number: 48, deviceId: 'in-0', deviceName: 'Fake Controller' })
        rerender(<MidiControlFeed node={{ id: 'k', values: { control } }} inputs={inputs} hub={f.hub} onLiveOutput={put} onLearned={learned} />)
        expect(ports.value).toBeCloseTo(2 * 64 / 127) // the touch that taught it counts
        f.send('in-0', 0xb1, 48, 127); expect(ports.value).toBe(2)
        f.send('in-0', 0xb1, 49, 0); expect(ports.value).toBe(2)
        expect(isControl(f.hub.last(), control)).toBe(false)
        expect(controlOutput({ kind: 'bend', value: 0 }, { min: 0, max: 1 })).toBe(0.5)
    })
})
