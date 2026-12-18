import { render, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import ClipFeed, { findSetting, settingValueOf } from './ClipFeed.jsx'

const SPEC = [
    { key: 'pat', label: 'Pattern', type: 'choice', options: [['bands', 'Bands'], ['tubes', 'Tubes'], ['dots', 'Dots']], default: 'bands' },
    { key: 'lit', label: 'Lit', type: 'number', min: 0, max: 1, step: 0.01, default: 0.5 },
    { key: 'on', label: 'On', type: 'toggle', default: false },
]
const MAP = {
    playing: '',
    visuals: [
        { id: 'v1', name: 'Flat · Bands', paramSpec: SPEC, params: { pat: 'bands', lit: 0.5 } },
        { id: 'v2', name: 'Flat · Tubes', paramSpec: SPEC, params: { pat: 'tubes', lit: 0.4 } },
    ],
}
const node = (values = {}) => ({ id: 'mc-1', typeId: 'device.map.clip', values: { settings: 'Pattern, Lit', ...values } })

describe('ClipFeed', () => {
    it('plays nothing when it starts, then the Nth clip on a new number', async () => {
        const applyOps = vi.fn()
        const props = { node: node(), mappingState: MAP, applyOps }
        const view = render(<ClipFeed {...props} inputs={{ clip: 1 }} />)
        expect(applyOps).not.toHaveBeenCalled()
        view.rerender(<ClipFeed {...props} inputs={{ clip: 2 }} />)
        expect(applyOps).toHaveBeenCalledWith([{ type: 'setMappingState', payload: { patch: { playing: 'v2' } } }])
    })

    it('plays black on 0, and plays again on Go after someone played another', async () => {
        const applyOps = vi.fn()
        const view = render(<ClipFeed node={node()} mappingState={{ ...MAP, playing: 'v2' }} applyOps={applyOps} inputs={{ clip: 2 }} />)
        view.rerender(<ClipFeed node={node()} mappingState={{ ...MAP, playing: 'v2' }} applyOps={applyOps} inputs={{ clip: 0 }} />)
        expect(applyOps).toHaveBeenLastCalledWith([{ type: 'setMappingState', payload: { patch: { playing: '' } } }])
        view.rerender(<ClipFeed node={node()} mappingState={{ ...MAP, playing: 'v1' }} applyOps={applyOps} inputs={{ clip: 2, go: 1 }} />)
        // the second change inside 340 ms waits its turn (no screen flicker), then goes
        await waitFor(() => expect(applyOps).toHaveBeenLastCalledWith([{ type: 'setMappingState', payload: { patch: { playing: 'v2' } } }]))
    })

    it('drives a named setting of the clip, keeping its other settings', async () => {
        const applyOps = vi.fn()
        const props = { node: node(), mappingState: MAP, applyOps }
        const view = render(<ClipFeed {...props} inputs={{ clip: 1, settingA: 0, settingB: 0 }} />)
        view.rerender(<ClipFeed {...props} inputs={{ clip: 1, settingA: 0, settingB: 0.9 }} />)
        await waitFor(() => expect(applyOps).toHaveBeenCalledWith([
            { type: 'setMappingVisual', payload: { visualId: 'v1', patch: { params: { pat: 'bands', lit: 0.9 } } } },
        ]))
    })

    it('says so for a setting the clip does not have', async () => {
        const applyOps = vi.fn()
        const onLiveOutput = vi.fn()
        const props = { node: node({ settings: 'Speed' }), mappingState: MAP, applyOps, onLiveOutput }
        const view = render(<ClipFeed {...props} inputs={{ clip: 1, settingA: 0 }} />)
        view.rerender(<ClipFeed {...props} inputs={{ clip: 1, settingA: 1 }} />)
        await waitFor(() => expect(onLiveOutput).toHaveBeenCalledWith('mc-1', 'status', 'Flat · Bands has no setting "Speed"'))
        expect(applyOps).not.toHaveBeenCalled()
    })
})

it('cuts through clips at most three times a second when the number races', async () => {
    vi.useFakeTimers()
    try {
        const applyOps = vi.fn()
        const props = { node: node(), mappingState: MAP, applyOps }
        const view = render(<ClipFeed {...props} inputs={{ clip: 0 }} />)
        // a slider dragged 1 → 2 → 1 → 2 … every 30 ms for one second
        for (let i = 1; i <= 33; i++) {
            view.rerender(<ClipFeed {...props} inputs={{ clip: 1 + (i % 2) }} />)
            vi.advanceTimersByTime(30)
        }
        expect(applyOps.mock.calls.length).toBeLessThanOrEqual(4)
    } finally {
        vi.useRealTimers()
    }
})

describe('the Clip helpers', () => {
    it('finds a setting by key or label', () => {
        expect(findSetting(SPEC, 'pattern').key).toBe('pat')
        expect(findSetting(SPEC, 'LIT').key).toBe('lit')
        expect(findSetting(SPEC, 'nope')).toBeNull()
    })

    it('maps 0..1 onto a range on its step, a choice, a toggle', () => {
        expect(settingValueOf(SPEC[1], 0.333)).toBe(0.33)
        expect(settingValueOf(SPEC[0], 0)).toBe('bands')
        expect(settingValueOf(SPEC[0], 0.5)).toBe('tubes')
        expect(settingValueOf(SPEC[0], 1)).toBe('dots')
        expect(settingValueOf(SPEC[2], 0.7)).toBe(true)
        expect(settingValueOf({ type: 'colour' }, 0.5)).toBeUndefined()
    })
})

describe('Clip with a Sound and a Blackout', () => {
    const SOUND = { band: 'bass', lowest: 0.4 }
    const soundOp = (id, lfo = {}) => ({ type: 'setMappingVisual', payload: { visualId: id, patch: { lfo: { ...lfo, opacity: { on: true, wave: 'sound', beats: 1, depth: 0.6 } } } } })

    it('makes every clip follow the bass once, and takes it off again when unwired', () => {
        const applyOps = vi.fn()
        const props = { node: node(), applyOps }
        const view = render(<ClipFeed {...props} mappingState={MAP} inputs={{ clip: 1, sound: SOUND }} />)
        expect(applyOps).toHaveBeenCalledTimes(1)
        expect(applyOps).toHaveBeenCalledWith([soundOp('v1'), soundOp('v2')])
        // the document has it now: nothing more is written, frame after frame
        const following = { ...MAP, visuals: MAP.visuals.map((v) => ({ ...v, lfo: { opacity: { on: true, wave: 'sound', beats: 1, depth: 0.6 } } })) }
        view.rerender(<ClipFeed {...props} mappingState={following} inputs={{ clip: 1, sound: { ...SOUND } }} />)
        expect(applyOps).toHaveBeenCalledTimes(1)
        view.rerender(<ClipFeed {...props} mappingState={following} inputs={{ clip: 1 }} />)
        expect(applyOps).toHaveBeenLastCalledWith([
            { type: 'setMappingVisual', payload: { visualId: 'v1', patch: { lfo: {} } } },
            { type: 'setMappingVisual', payload: { visualId: 'v2', patch: { lfo: {} } } },
        ])
    })

    it('keeps a clip\'s other LFOs when it adds the sound', () => {
        const applyOps = vi.fn()
        const lit = { on: true, wave: 'sine', beats: 4, depth: 0.5 }
        const map = { ...MAP, visuals: [{ ...MAP.visuals[0], lfo: { lit } }] }
        render(<ClipFeed node={node()} applyOps={applyOps} mappingState={map} inputs={{ sound: SOUND }} />)
        expect(applyOps).toHaveBeenCalledWith([soundOp('v1', { lit })])
    })

    it('goes black while Blackout is held and brings the clip back on let-go', async () => {
        const applyOps = vi.fn()
        const props = { node: node(), applyOps }
        const view = render(<ClipFeed {...props} mappingState={{ ...MAP, playing: 'v2' }} inputs={{ clip: 2, blackout: false }} />)
        view.rerender(<ClipFeed {...props} mappingState={{ ...MAP, playing: 'v2' }} inputs={{ clip: 2, blackout: true }} />)
        expect(applyOps).toHaveBeenLastCalledWith([{ type: 'setMappingState', payload: { patch: { playing: '' } } }])
        // a drop while black: the new clip waits for the let-go
        view.rerender(<ClipFeed {...props} mappingState={{ ...MAP, playing: '' }} inputs={{ clip: 1, blackout: true }} />)
        await new Promise((resolve) => setTimeout(resolve, 400))
        expect(applyOps).toHaveBeenCalledTimes(1)
        view.rerender(<ClipFeed {...props} mappingState={{ ...MAP, playing: '' }} inputs={{ clip: 1, blackout: false }} />)
        await waitFor(() => expect(applyOps).toHaveBeenLastCalledWith([{ type: 'setMappingState', payload: { patch: { playing: 'v1' } } }]))
    })

    it('brings back what was playing when no Clip number is wired', async () => {
        const applyOps = vi.fn()
        const props = { node: node(), applyOps }
        const view = render(<ClipFeed {...props} mappingState={{ ...MAP, playing: 'v2' }} inputs={{ blackout: false }} />)
        view.rerender(<ClipFeed {...props} mappingState={{ ...MAP, playing: 'v2' }} inputs={{ blackout: true }} />)
        view.rerender(<ClipFeed {...props} mappingState={{ ...MAP, playing: '' }} inputs={{ blackout: false }} />)
        await waitFor(() => expect(applyOps).toHaveBeenLastCalledWith([{ type: 'setMappingState', payload: { patch: { playing: 'v2' } } }]))
    })
})
