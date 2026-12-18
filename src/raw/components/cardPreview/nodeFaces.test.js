import { describe, expect, it } from 'vitest'
import { resolveCardPreview } from './resolvePreview.js'
import { nodeFaceKind } from './previewTypes.js'
import { hasCardPicture } from '../../utils/cardGeometry.js'

// Owner N10532 ("there no preview that i can see they as nodes"): every node of
// the mood board and the full map shows something of its own.
const node = (id, typeId, values = {}, parentId = null) => ({ id, typeId, label: id, values, parentId, graphX: 0, graphY: 0 })

describe('faces of the BCCO nodes', () => {
    it('a room shows the lamps it holds', () => {
        const room = node('room', 'world.room')
        const lamps = [1, 2, 3].map((i) => node(`l${i}`, 'light.lamp', { dimmer: 1, color: '#ff2200', universe: 4 }, 'room'))
        const out = resolveCardPreview(room, { nodes: [room, ...lamps] })
        expect(out.payload.mode).toBe('group')
        expect(out.payload.fixtures).toHaveLength(3)
        expect(out.payload.universes).toBe('U4')
    })

    it('a group of fixture decoders shows them as beams', () => {
        const group = node('g', 'geom.geo')
        const decs = [1, 2].map((i) => node(`d${i}`, 'light.decode', { universe: 5 }, 'g'))
        const out = resolveCardPreview(group, { nodes: [group, ...decs] })
        expect(out.payload.mode).toBe('group')
        expect(out.payload.fixtures).toHaveLength(2)
    })

    it('a group with no light shows its pictures and colours, only real ones', () => {
        const group = node('g', 'geom.geo')
        const inside = [
            node('img', 'view.image', { src: 'a1' }, 'g'),
            node('look', 'view.text', { content: 'C1', picture: 'a2' }, 'g'),
            node('note', 'view.text', { content: 'no picture' }, 'g'),
            node('col', 'value.color', { value: '#4df9ff' }, 'g'),
        ]
        const out = resolveCardPreview(group, { nodes: [group, ...inside] })
        expect(out.payload.mode).toBe('mosaic')
        expect(out.payload.pictures).toEqual(['a1', 'a2']) // image cards first, then look pictures
        expect(out.payload.swatches).toEqual(['#4df9ff'])
        expect(out.payload.counts).toEqual({ pictures: 2, colours: 1, inside: 4 })
    })

    it('a group holding only text gets no made-up face', () => {
        const group = node('g', 'geom.geo')
        const out = resolveCardPreview(group, { nodes: [group, node('t', 'view.text', { content: 'x' }, 'g')] })
        expect(out?.payload?.mode).not.toBe('mosaic')
    })

    it('a fader shows its level inside its own range', () => {
        const fader = node('f', 'view.slider', { min: 0, max: 255, value: 51 })
        const out = resolveCardPreview(fader, { nodes: [fader] })
        expect(out.payload.mode).toBe('fader')
        expect(out.payload.level).toBeCloseTo(0.2, 2)
    })

    it('a beat shows its tempo', () => {
        const beat = node('b', 'signal.beat', { bpm: 128 })
        const out = resolveCardPreview(beat, { nodes: [beat] })
        expect(out.payload.mode).toBe('beat')
        expect(out.payload.bpm).toBe(128)
    })

    it('only a text card that holds a picture grows one', () => {
        expect(nodeFaceKind(node('t', 'view.text', { picture: 'a2' }))).toBe('image')
        expect(nodeFaceKind(node('t', 'view.text', { content: 'x' }))).toBe(null)
        expect(hasCardPicture(node('t', 'view.text', { picture: 'a2' }))).toBe(true)
        expect(hasCardPicture(node('t', 'view.text', {}))).toBe(false)
        expect(hasCardPicture('view.text')).toBe(false)
    })
})
