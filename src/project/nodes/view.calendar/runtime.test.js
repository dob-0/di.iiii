import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computeOutput } from './runtime.js'
import { addEvent, deleteEvent, monthWeeks, moveEvent, shiftMonth, todayIso, updateEvent } from './calendarEvents.js'

const node = (events) => ({ id: 'cal', typeId: 'view.calendar', values: { events } })
const events = [
    { id: 'b', day: '2026-12-18', start: '15:30', end: '18:00', title: 'MOCT studio' },
    { id: 'a', day: '2026-12-04', start: '', end: '', title: 'Night' },
    { id: 'c', day: '2026-12-25', start: '01:00', end: '', title: '' },
    { id: 'd', day: '2026-12-25', start: '14:00', end: '', title: 'HOSQ setup' },
]

describe('Calendar wires', () => {
    beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 17, 10, 0)) })
    afterEach(() => vi.useRealTimers())

    it('Events carries every named event in date order, one per line', () => {
        expect(computeOutput(node(events), 'events')).toBe(
            '2026-12-04 Night\n2026-12-18 15:30-18:00 MOCT studio\n2026-12-25 14:00 HOSQ setup'
        )
    })

    it('Next is the first named event from today, by the real clock', () => {
        expect(computeOutput(node(events), 'next')).toBe('2026-12-18 15:30-18:00 MOCT studio')
        vi.setSystemTime(new Date(2026, 11, 19, 9, 0))
        expect(computeOutput(node(events), 'next')).toBe('2026-12-25 14:00 HOSQ setup')
    })

    it('an empty calendar sends nothing, not a made-up line', () => {
        expect(computeOutput(node([]), 'events')).toBe('')
        expect(computeOutput(node([]), 'next')).toBe('')
        expect(computeOutput({ id: 'x', typeId: 'view.calendar' }, 'events')).toBe('')
    })

    it('an edit reaches the wire at once', () => {
        let list = addEvent(events, { id: 'e', day: '2026-12-20', start: '', end: '', title: 'Load in' })
        expect(computeOutput(node(list), 'next')).toBe('2026-12-18 15:30-18:00 MOCT studio')
        list = moveEvent(list, 'e', '2026-12-17')
        expect(computeOutput(node(list), 'next')).toBe('2026-12-17 Load in')
        list = updateEvent(list, 'e', { title: 'Load-in' })
        expect(computeOutput(node(list), 'next')).toBe('2026-12-17 Load-in')
        list = deleteEvent(list, 'e')
        expect(computeOutput(node(list), 'events')).not.toContain('Load')
    })
})

describe('Calendar days', () => {
    it('today is the local day, not UTC', () => {
        expect(todayIso(new Date(2026, 11, 18, 1, 0).getTime())).toBe('2026-12-18')
    })
    it('a move to a non-day is refused', () => {
        expect(moveEvent(events, 'a', 'soon')).toBe(events)
    })
    it('December 2026 is five weeks, Monday first, every week whole', () => {
        const weeks = monthWeeks('2026-12')
        expect(weeks.length).toBe(5)
        expect(weeks[0][0]).toBe('2026-11-30')
        expect(weeks.at(-1).at(-1)).toBe('2027-01-03')
        expect(weeks.every((w) => w.length === 7)).toBe(true)
        expect(monthWeeks('2027-02').flat()).toContain('2027-02-28')
    })
    it('months step across the year', () => {
        expect(shiftMonth('2026-12', 1)).toBe('2027-01')
        expect(shiftMonth('2027-01', -1)).toBe('2026-12')
    })
})
