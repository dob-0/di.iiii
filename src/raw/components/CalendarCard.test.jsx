import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import CalendarCard from './CalendarCard.jsx'
import RawGraphSurface from './RawGraphSurface.jsx'
import { createNode } from '../../project/nodeRegistry.js'

// The Calendar is edited on its card (owner N10090: "they are just the looks
// not the editable nodes"). These guard the four things a calendar has to do —
// add, edit, move, delete — each as ONE patch (one document op, one undo
// step), and that a read-only canvas (no onChange) answers nothing.
const nodeWith = (events, extra = {}) => ({ id: 'cal', typeId: 'view.calendar', label: 'Calendar', values: { layers: [], events, ...extra } })
const events = [
    { id: 'moct', day: '2026-12-18', start: '15:30', end: '', title: 'MOCT studio', layer: '', note: '' },
    { id: 'hosq', day: '2026-12-25', start: '14:00', end: '', title: 'HOSQ setup', layer: '', note: '' },
]
const lastPatch = (fn) => fn.mock.calls[fn.mock.calls.length - 1][0]

describe('CalendarCard', () => {
    beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 17, 10, 0)) })
    afterEach(() => vi.useRealTimers())

    it('opens on this month with every event on its day', () => {
        render(<CalendarCard node={nodeWith(events)} onChange={() => {}} />)
        expect(screen.getByText('December 2026')).toBeTruthy()
        const cell = document.querySelector('[data-cal-day="2026-12-18"]')
        expect(cell.textContent).toContain('MOCT studio')
        expect(document.querySelector('[data-cal-day="2026-12-17"]').className).toContain('is-today')
    })

    it('adds an event on the picked day, in one patch', () => {
        const onChange = vi.fn()
        render(<CalendarCard node={nodeWith(events)} onChange={onChange} />)
        fireEvent.click(document.querySelector('[data-cal-day="2026-12-20"]'))
        fireEvent.click(document.querySelector('[data-cal-day="2026-12-20"] .cal-add'))
        expect(onChange).toHaveBeenCalledTimes(1)
        const added = lastPatch(onChange).events.at(-1)
        expect(added.day).toBe('2026-12-20')
        expect(added.id).toBeTruthy()
        expect(lastPatch(onChange).events.length).toBe(3)
    })

    it('a double-click on a day adds there too', () => {
        const onChange = vi.fn()
        render(<CalendarCard node={nodeWith([])} onChange={onChange} />)
        fireEvent.doubleClick(document.querySelector('[data-cal-day="2026-12-22"]'))
        expect(lastPatch(onChange).events[0].day).toBe('2026-12-22')
    })

    it('edits an event: title, time and day', () => {
        const onChange = vi.fn()
        render(<CalendarCard node={nodeWith(events)} onChange={onChange} />)
        const chip = document.querySelector('[data-cal-event="moct"]')
        fireEvent.pointerDown(chip, { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
        fireEvent.pointerUp(chip, { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
        fireEvent.change(screen.getByLabelText('Event title'), { target: { value: 'MOCT studio/main' } })
        expect(lastPatch(onChange).events.find((e) => e.id === 'moct').title).toBe('MOCT studio/main')
        fireEvent.change(screen.getByLabelText('Starts'), { target: { value: '16:00' } })
        expect(lastPatch(onChange).events.find((e) => e.id === 'moct').start).toBe('16:00')
        fireEvent.change(screen.getByLabelText('Event day'), { target: { value: '2026-12-19' } })
        expect(lastPatch(onChange).events.find((e) => e.id === 'moct').day).toBe('2026-12-19')
        // every gesture was its own patch: three edits, three ops; typing in
        // the title names its stream (one undo step), the time and day do not
        expect(onChange).toHaveBeenCalledTimes(3)
        expect(onChange.mock.calls.map((c) => c[1]?.gesture ?? null)).toEqual(['moct:title', 'moct:start', null])
    })

    it('moves an event by dragging it to another day, in one patch', () => {
        const onChange = vi.fn()
        render(<CalendarCard node={nodeWith(events)} onChange={onChange} />)
        const chip = document.querySelector('[data-cal-event="hosq"]')
        const target = document.querySelector('[data-cal-day="2026-12-24"]')
        const original = document.elementFromPoint
        document.elementFromPoint = () => target
        try {
            fireEvent.pointerDown(chip, { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
            fireEvent.pointerMove(chip, { clientX: 60, clientY: 10, pointerId: 1 })
            fireEvent.pointerUp(chip, { button: 0, clientX: 60, clientY: 10, pointerId: 1 })
        } finally {
            document.elementFromPoint = original
        }
        expect(onChange).toHaveBeenCalledTimes(1)
        expect(lastPatch(onChange).events.find((e) => e.id === 'hosq').day).toBe('2026-12-24')
        expect(lastPatch(onChange).events.find((e) => e.id === 'moct').day).toBe('2026-12-18')
    })

    it('deletes an event and leaves the others alone', () => {
        const onChange = vi.fn()
        render(<CalendarCard node={nodeWith(events)} onChange={onChange} />)
        const chip = document.querySelector('[data-cal-event="moct"]')
        fireEvent.pointerDown(chip, { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
        fireEvent.pointerUp(chip, { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
        fireEvent.click(screen.getByText('Delete'))
        expect(lastPatch(onChange).events.map((e) => e.id)).toEqual(['hosq'])
    })

    it('steps to other months and back to today', () => {
        render(<CalendarCard node={nodeWith(events)} onChange={() => {}} />)
        fireEvent.click(screen.getByLabelText('Later month'))
        expect(screen.getByText('January 2027')).toBeTruthy()
        fireEvent.click(screen.getByText('Today'))
        expect(screen.getByText('December 2026')).toBeTruthy()
    })

    it('a press inside never reaches the card under it (no drag, no open, no Delete)', () => {
        const outer = { pointer: vi.fn(), dbl: vi.fn(), key: vi.fn() }
        render(
            // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- stands in for the card under the calendar
            <div onPointerDown={outer.pointer} onDoubleClick={outer.dbl} onKeyDown={outer.key}>
                <CalendarCard node={nodeWith(events)} onChange={() => {}} />
            </div>
        )
        const cell = document.querySelector('[data-cal-day="2026-12-20"]')
        fireEvent.pointerDown(cell, { button: 0 })
        fireEvent.doubleClick(cell)
        fireEvent.keyDown(cell, { key: 'Delete' })
        expect(outer.pointer).not.toHaveBeenCalled()
        expect(outer.dbl).not.toHaveBeenCalled()
        expect(outer.key).not.toHaveBeenCalled()
    })

    // Review 12-17, against the REAL window listeners (a React parent was not
    // enough: the card's Delete handler is a window capture listener, the
    // editor's undo a window bubble listener).
    it('Delete on an event removes that event, never the Calendar card itself', () => {
        const cal = createNode('view.calendar', { id: 'cal-1', label: 'Calendar', values: { events } })
        const onDeleteNode = vi.fn()
        const onPatchNodeValues = vi.fn()
        render(<RawGraphSurface nodes={[cal]} edges={[]} initialZoom={1} selectedNodeId="cal-1" onDeleteNode={onDeleteNode} onPatchNodeValues={onPatchNodeValues} />)
        const chip = document.querySelector('[data-cal-event="moct"]')
        chip.focus()
        fireEvent.keyDown(chip, { key: 'Delete' })
        expect(screen.queryByRole('dialog')).toBeNull()
        expect(onDeleteNode).not.toHaveBeenCalled()
        expect(onPatchNodeValues).toHaveBeenCalledTimes(1)
        expect(onPatchNodeValues.mock.calls[0][1].events.map((e) => e.id)).toEqual(['hosq'])
        // a day cell or a button in the calendar: Delete asks nothing either
        fireEvent.keyDown(document.querySelector('[data-cal-day="2026-12-20"]'), { key: 'Backspace' })
        expect(screen.queryByRole('dialog')).toBeNull()
    })

    it('Ctrl+Z inside the calendar reaches the editor; other keys stay inside', () => {
        const onWindowKey = vi.fn()
        window.addEventListener('keydown', onWindowKey)
        try {
            render(<CalendarCard node={nodeWith(events)} onChange={() => {}} />)
            const cell = document.querySelector('[data-cal-day="2026-12-20"]')
            fireEvent.keyDown(cell, { key: 'z', ctrlKey: true })
            fireEvent.keyDown(cell, { key: 'y', metaKey: true })
            expect(onWindowKey).toHaveBeenCalledTimes(2)
            fireEvent.keyDown(cell, { key: 'ArrowLeft' })
            expect(onWindowKey).toHaveBeenCalledTimes(2)
        } finally {
            window.removeEventListener('keydown', onWindowKey)
        }
    })

    it('a double-click on an event or on + adds nothing', () => {
        const onChange = vi.fn()
        render(<CalendarCard node={nodeWith(events)} onChange={onChange} />)
        fireEvent.doubleClick(document.querySelector('[data-cal-event="moct"]'))
        expect(onChange).not.toHaveBeenCalled()
        fireEvent.click(document.querySelector('[data-cal-day="2026-12-18"]'))
        fireEvent.doubleClick(document.querySelector('[data-cal-day="2026-12-18"] .cal-add'))
        expect(onChange).not.toHaveBeenCalled()
    })

    it('read-only without onChange: drawn, nothing answers', () => {
        render(<CalendarCard node={nodeWith(events)} />)
        expect(screen.queryByLabelText('Later month')).toBeNull()
        fireEvent.doubleClick(document.querySelector('[data-cal-day="2026-12-22"]'))
        expect(document.querySelector('.cal-form')).toBeNull()
        expect(document.querySelector('[data-cal-day="2026-12-18"]').textContent).toContain('MOCT studio')
    })
})
