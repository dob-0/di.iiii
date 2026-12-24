import { describe, expect, it } from 'vitest'
import { cookChannels, cookLamp, cookMerge, darken, lampChannels, lampPorts, lampSeen, netAddress, nextFree } from './handDmx.js'

const at = (cooked, u, ...channels) => channels.map((c) => cooked.dmx.get(u)[c - 1])

describe('numbers to channels', () => {
    it('puts 0..1 on 0..255 from the start channel on', () => {
        const c = cookChannels({ universe: 3, start: 10, count: 3, v1: 0, v2: 0.5, v3: 1 })
        expect(at(c, 3, 9, 10, 11, 12, 13)).toEqual([0, 0, 128, 255, 0])
    })
    it('takes 0..255 when asked, and holds what is over', () => {
        expect(at(cookChannels({ count: 3, range: '255', v1: 128, v2: 999, v3: -4 }), 0, 1, 2, 3)).toEqual([128, 255, 0])
    })
    it('writes 16 bit as coarse then fine', () => {
        expect(at(cookChannels({ count: 1, bits: '16', v1: 0.5 }), 0, 1, 2)).toEqual([128, 0])
    })
    it('says when it runs past 512 and when two sit on one channel', () => {
        expect(cookChannels({ start: 511, count: 4 }).over).toBe(true)
        const first = cookChannels({ count: 2, v1: 1 })
        expect(cookChannels({ start: 2, count: 1, v1: 1 }, first).clash).toEqual({ u: 0, channel: 2 })
        expect(cookChannels({ start: 3, count: 1, v1: 1 }, first).clash).toBe(null)
    })
    it('does not change the line it adds to', () => {
        const first = cookChannels({ count: 1, v1: 1 })
        cookChannels({ start: 1, count: 1, v1: 0 }, first)
        expect(at(first, 0, 1)).toEqual([255])
    })
})

describe('a lamp by type and address', () => {
    it('has a dimmer channel, or dims by its colour', () => {
        expect(at(cookLamp({ type: 'dimmer-rgbw', address: 1, dimmer: 0.5, colour: '#ff0080', white: 1 }), 0, 1, 2, 3, 4, 5)).toEqual([128, 255, 0, 128, 255])
        expect(at(cookLamp({ type: 'rgb', address: 1, dimmer: 0.5, colour: '#ff0080' }), 0, 1, 2, 3)).toEqual([128, 0, 64])
    })
    it('reads a channel list out of a manual', () => {
        expect(lampChannels('custom', 'Dimmer, shutter=255, R, -, gobo=12').map((c) => [c.role, c.rest])).toEqual([['dimmer', null], ['strobe', 255], ['red', null], ['rest', null], ['rest', 12]])
        expect(lampPorts({ type: 'custom', channels: 'dimmer' }).map((p) => p.id)).toEqual(['dimmer'])
    })
    it('repeats down the line and stops at the end of the universe', () => {
        const c = cookLamp({ type: 'rgb', address: 505, copies: 5, colour: '#ffffff' })
        expect([c.copies, c.over, c.lamps.map((l) => l.address)]).toEqual([2, true, [505, 508]])
    })
    it('blackout turns the light off and leaves the head where it is', () => {
        const c = cookLamp({ type: 'head-rgbw', address: 1, pan: 1, tilt: 0.25, colour: '#ffffff' })
        const dark = darken(c)
        expect([...dark.get(0).slice(0, 10)]).toEqual([255, 255, 64, 0, 0, 0, 0, 0, 0, 0])
        expect(lampSeen(c.lamps[0], c.dmx).rgb).toEqual([255, 255, 255])
        expect(lampSeen(c.lamps[0], dark).rgb).toEqual([0, 0, 0])
    })
})

describe('two lines into one', () => {
    const a = cookChannels({ count: 3, v1: 0.2, v2: 1, v3: 0 }), b = cookChannels({ start: 1, count: 2, v1: 0.6, v2: 0.4 })
    it('highest wins, or the later on top', () => {
        expect(at(cookMerge([a, b], 'high').out, 0, 1, 2, 3)).toEqual([153, 255, 0])
        expect(at(cookMerge([a, b], 'top').out, 0, 1, 2, 3)).toEqual([153, 102, 0])
    })
    it('or the last to change', () => {
        const one = cookMerge([a, b], 'last')
        expect(at(one.out, 0, 1)).toEqual([51])
        const two = cookMerge([a, cookChannels({ count: 2, v1: 0.7, v2: 0.4 })], 'last', one.memory)
        expect(at(two.out, 0, 1, 2)).toEqual([179, 255])
    })
    it('nothing in is nothing out', () => expect(cookMerge([null, undefined]).out).toBe(null))
})

it('finds the next free address and writes the box numbers', () => {
    expect(nextFree([{ typeId: 'dmx.fixture', values: { type: 'rgbw', address: 1, copies: 3 } }, { typeId: 'dmx.channels', values: { start: 20, count: 4 } }, { typeId: 'dmx.channels', values: { universe: 1, start: 400 } }])).toBe(24)
    expect(netAddress(0x123)).toBe('1:2:3')
})
