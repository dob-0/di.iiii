import { describe, expect, it } from 'vitest'
import { deskOnAirLine, isOnAirCard, onAirLookIdOf } from './onAirMark.js'

const nodes = [
    { id: 'a', typeId: 'view.text', label: 'C1 Sleep', values: { lookId: 'reika-v9b-c1-sleep' } },
    { id: 'b', typeId: 'view.text', label: 'A note', values: {} },
]
const desk = (lookId, blackout = false) => ({ ok: true, onair: { lookId }, summary: { blackout } })

describe('on air marks', () => {
    it('marks only the look card whose look is on air', () => {
        const id = onAirLookIdOf(desk('reika-v9b-c1-sleep'))
        expect(isOnAirCard(nodes[0], id)).toBe(true)
        expect(isOnAirCard(nodes[1], id)).toBe(false)
    })
    it('marks nothing when the desk is unreachable or in blackout', () => {
        expect(onAirLookIdOf({ ok: false, onair: { lookId: 'x' } })).toBe('')
        expect(onAirLookIdOf(desk('reika-v9b-c1-sleep', true))).toBe('')
        expect(isOnAirCard(nodes[0], '')).toBe(false)
    })
    it('the Light Desk card reads the full look name, or BLACKOUT, or the id when no card has it', () => {
        expect(deskOnAirLine(desk('reika-v9b-c1-sleep'), nodes)).toBe('ON AIR · C1 Sleep')
        expect(deskOnAirLine(desk('x', true), nodes)).toBe('BLACKOUT')
        expect(deskOnAirLine(desk('hayfilm-m2'), nodes)).toBe('ON AIR · hayfilm-m2')
        expect(deskOnAirLine(null, nodes)).toBe('')
    })
})

import { isLiveDeskUrl } from '../RawEditor.jsx'
describe('a Browser card never loads the live desk', () => {
    it('refuses the live desk addresses and lets the desk copy through', () => {
        expect(isLiveDeskUrl('http://diiii.localhost/light/')).toBe(true)
        expect(isLiveDeskUrl('http://127.0.0.1:4791/')).toBe(true)
        expect(isLiveDeskUrl('/light/api/state')).toBe(true)
        expect(isLiveDeskUrl('http://desk-view.diiii.localhost/#control')).toBe(false)
        expect(isLiveDeskUrl('https://example.com')).toBe(false)
    })
})

describe('the real-desk card waits for its go', () => {
    it('the live desk url counts as live, whatever the card says; the card decides with liveDeskAllowed', () => {
        expect(isLiveDeskUrl('http://diiii.localhost/light/#touch')).toBe(true)
        expect(isLiveDeskUrl('about:blank')).toBe(false)
    })
})
