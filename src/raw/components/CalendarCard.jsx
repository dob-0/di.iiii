import { useEffect, useRef, useState } from 'react'
import { generateId } from '../../shared/projectSchema.js'
import {
    addEvent, deleteEvent, isDay, monthWeeks, moveEvent, readEvents, shiftMonth, sortEvents, todayIso, updateEvent,
} from '../../project/nodes/view.calendar/calendarEvents.js'
import './calendarCard.css'

// The Calendar node's body: a month you work in, on the card itself (owner
// N10090: "they are just the looks not the editable nodes you can't do
// editings there"). Click a day to pick it; + or a double-click on the day
// adds an event; click an event to edit it below the month; drag it to
// another day to move it. Every gesture is ONE patch through onChange, which
// the editor turns into one document op — so undo works on each and a
// collaborator sees it. Without onChange (Studio's read-only canvas) the month
// is drawn and nothing answers.
//
// The same component fills the canvas when the card is opened (inside view),
// so there is one calendar editor, not two.

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
// How many events a day cell shows before it says "+N".
const CELL_CHIPS = 3
// A press that travels less than this is a click, not a drag (screen px).
const DRAG_SLOP = 4

const dayLabel = (iso) => {
    const d = new Date(`${iso}T12:00:00Z`)
    return `${WEEKDAYS[(d.getUTCDay() + 6) % 7]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()].slice(0, 3)}`
}

// Keep a press inside the calendar from reaching the card under it: the card
// would start dragging, select itself, open (double-click) or delete itself
// (the Delete key) instead.
const keep = (event) => event.stopPropagation()
// Keys: the same, except undo and redo, which must reach the editor's
// listener on the window (the calendar's own steps are undone there).
const keepKey = (event) => {
    const chord = event.ctrlKey || event.metaKey
    const k = String(event.key || '').toLowerCase()
    if (chord && (k === 'z' || k === 'y')) return
    event.stopPropagation()
}

function EventForm({ event, layers, onPatch, onDelete, onDone, focusTitle }) {
    const titleRef = useRef(null)
    useEffect(() => {
        if (focusTitle) titleRef.current?.focus({ preventScroll: true })
    }, [focusTitle, event.id])
    const field = (key) => ({
        value: event[key] || '',
        // Typing (and a time typed hour then minute) is one stream per field.
        onChange: (e) => onPatch({ [key]: e.target.value }, key === 'layer' ? null : `${event.id}:${key}`),
    })
    return (
        <div className="cal-form" data-cal-form={event.id}>
            <div className="cal-form-row">
                <input
                    ref={titleRef}
                    className="cal-input cal-title"
                    aria-label="Event title"
                    placeholder="What is it?"
                    {...field('title')}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); onDone() } }}
                />
                <input className="cal-input cal-note" aria-label="Note" placeholder="Note" {...field('note')} />
            </div>
            <div className="cal-form-row">
                <input
                    className="cal-input"
                    type="date"
                    aria-label="Event day"
                    value={event.day}
                    onChange={(e) => { if (isDay(e.target.value)) onPatch({ day: e.target.value }) }}
                />
                <input className="cal-input" type="time" aria-label="Starts" {...field('start')} />
                <input className="cal-input" type="time" aria-label="Ends" {...field('end')} />
                {layers.length ? (
                    <select className="cal-input" aria-label="Layer" {...field('layer')}>
                        <option value="">No layer</option>
                        {layers.map((l) => <option key={l.key} value={l.key}>{l.name}</option>)}
                    </select>
                ) : null}
                <button type="button" className="cal-btn is-danger" onClick={onDelete}>Delete</button>
                <button type="button" className="cal-btn" onClick={onDone}>Done</button>
            </div>
        </div>
    )
}

export default function CalendarCard({ node, onChange = null, inside = false }) {
    const values = node.values || {}
    const today = todayIso()
    const [month, setMonth] = useState(() => today.slice(0, 7))
    const [pickedDay, setPickedDay] = useState(null)
    const [openId, setOpenId] = useState(null)
    const [justAdded, setJustAdded] = useState(null)
    const [dropDay, setDropDay] = useState(null)
    const dragRef = useRef(null)
    const live = Boolean(onChange)

    const events = readEvents(values)
    const layers = Array.isArray(values.layers) ? values.layers : []
    const colourOf = Object.fromEntries(layers.map((l) => [l.key, l.colour]))
    const byDay = {}
    for (const e of sortEvents(events)) (byDay[e.day] ||= []).push(e)
    const weeks = monthWeeks(month)
    const [y, m] = month.split('-').map(Number)
    const open = openId ? events.find((e) => e.id === openId) : null

    // The node's whole events list, rewritten once per gesture. `gesture`
    // names a typing stream so its keystrokes are one undo step; everything
    // else (add, move, a time, delete) is a step of its own.
    const write = (next, gesture = null) => onChange?.({ events: next }, { gesture })

    const add = (day) => {
        const event = { id: generateId('event'), day, start: '', end: '', title: '', layer: '', note: '' }
        write(addEvent(Array.isArray(values.events) ? values.events : [], event))
        setPickedDay(day)
        setOpenId(event.id)
        setJustAdded(event.id)
    }

    const startDrag = (e, event) => {
        if (!live || e.button !== 0) return
        keep(e)
        dragRef.current = { id: event.id, from: event.day, x: e.clientX, y: e.clientY, moved: false }
        e.currentTarget.setPointerCapture?.(e.pointerId)
    }
    const dayUnder = (e) => {
        const el = typeof document !== 'undefined' && document.elementFromPoint
            ? document.elementFromPoint(e.clientX, e.clientY)
            : null
        return el?.closest?.('[data-cal-day]')?.getAttribute('data-cal-day') || null
    }
    const moveDrag = (e) => {
        const drag = dragRef.current
        if (!drag) return
        if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < DRAG_SLOP) return
        drag.moved = true
        setDropDay(dayUnder(e))
    }
    const endDrag = (e, event) => {
        const drag = dragRef.current
        dragRef.current = null
        setDropDay(null)
        if (!drag) return
        keep(e)
        if (drag.moved) {
            const day = dayUnder(e)
            if (day && day !== drag.from) {
                write(moveEvent(Array.isArray(values.events) ? values.events : [], event.id, day))
                setPickedDay(day)
            }
            return
        }
        setPickedDay(event.day)
        setOpenId(event.id)
        setJustAdded(null)
    }

    const chip = (e) => (
        <button
            key={e.id}
            type="button"
            className={`cal-ev${e.id === openId ? ' is-open' : ''}${!String(e.title || '').trim() ? ' is-untitled' : ''}`}
            style={{ '--ev': colourOf[e.layer] || 'var(--di-cyan)' }}
            title={[e.start && (e.end ? `${e.start}-${e.end}` : e.start), e.title, e.note].filter(Boolean).join(' · ')}
            tabIndex={live ? 0 : -1}
            data-cal-event={e.id}
            onPointerDown={(ev) => startDrag(ev, e)}
            onPointerMove={moveDrag}
            onPointerUp={(ev) => endDrag(ev, e)}
            onPointerCancel={() => { dragRef.current = null; setDropDay(null) }}
            onClick={keep}
            // A double-click on an event is not a double-click on its day: it
            // must not add a new event there.
            onDoubleClick={keep}
            onKeyDown={(ev) => {
                if (!live) return
                keepKey(ev)
                if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); setPickedDay(e.day); setOpenId(e.id); setJustAdded(null) }
                if (ev.key === 'Delete' || ev.key === 'Backspace') {
                    ev.preventDefault()
                    write(deleteEvent(Array.isArray(values.events) ? values.events : [], e.id))
                    if (openId === e.id) setOpenId(null)
                }
            }}
        >
            {e.start ? <span className="cal-time">{e.start}</span> : null}
            <span className="cal-ev-text">{String(e.title || '').trim() || 'New event'}</span>
        </button>
    )

    const pickedEvents = pickedDay ? (byDay[pickedDay] || []) : []

    return (
        // role="application": inside it the calendar owns the keys and the
        // pointer (arrows and Delete belong to the fields, not the canvas).
        <div
            className={`cal${live ? ' is-live' : ''}${inside ? ' is-inside' : ''}`}
            // Read-only (Studio): a picture of the month, no role, no handlers.
            {...(live ? {
                role: 'application',
                'aria-label': `Calendar: ${node.label || 'Calendar'}`,
                onPointerDown: keep,
                onClick: keep,
                onDoubleClick: keep,
                onKeyDown: keepKey,
            } : {})}
            data-calendar-card={node.id}
        >
            <div className="cal-bar">
                {live ? <button type="button" className="cal-btn" aria-label="Earlier month" onClick={() => setMonth(shiftMonth(month, -1))}>‹</button> : null}
                <strong className="cal-month">{MONTHS[m - 1]} {y}</strong>
                {live ? <button type="button" className="cal-btn" aria-label="Later month" onClick={() => setMonth(shiftMonth(month, 1))}>›</button> : null}
                {live && month !== today.slice(0, 7) ? (
                    <button type="button" className="cal-btn" onClick={() => setMonth(today.slice(0, 7))}>Today</button>
                ) : null}
                {layers.length ? (
                    <ul className="cal-layers">
                        {layers.map((l) => <li key={l.key}><span className="cal-dot" style={{ background: l.colour }} />{l.name}</li>)}
                    </ul>
                ) : null}
            </div>
            <div className="cal-grid" style={{ gridTemplateRows: `auto repeat(${weeks.length}, minmax(0, 1fr))` }}>
                {WEEKDAYS.map((w) => <span key={w} className="cal-wd">{w}</span>)}
                {weeks.flat().map((day) => {
                    const list = byDay[day] || []
                    const shown = list.slice(0, CELL_CHIPS)
                    return (
                        <div
                            key={day}
                            className={`cal-cell${day.slice(0, 7) === month ? '' : ' is-out'}${day === today ? ' is-today' : ''}${day === pickedDay ? ' is-picked' : ''}${day === dropDay ? ' is-drop' : ''}`}
                            data-cal-day={day}
                            {...(live ? {
                                role: 'button',
                                tabIndex: 0,
                                'aria-label': dayLabel(day),
                                'aria-pressed': day === pickedDay,
                                onClick: () => { setPickedDay(day); setOpenId(null) },
                                onDoubleClick: (e) => { if (!e.target.closest?.('.cal-ev, .cal-add, button')) add(day) },
                                onKeyDown: (e) => {
                                    if (e.target !== e.currentTarget) return
                                    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPickedDay(day); setOpenId(null) }
                                    if (e.key === '+' || e.key === 'n') { e.preventDefault(); add(day) }
                                },
                            } : {})}
                        >
                            <span className="cal-num">
                                <span className="cal-n">{Number(day.slice(8))}</span>
                                {/* The + is always laid out and only SHOWN on the picked day, so
                                    picking a day never moves its events: a double-click on an event
                                    landed its second click on the cell once the + pushed it down. */}
                                {live ? (
                                    <button
                                        type="button"
                                        className={`cal-add${day === pickedDay ? '' : ' is-hidden'}`}
                                        aria-label={`Add an event on ${dayLabel(day)}`}
                                        aria-hidden={day === pickedDay ? undefined : true}
                                        tabIndex={day === pickedDay ? 0 : -1}
                                        onClick={(e) => { keep(e); add(day) }}
                                        onDoubleClick={keep}
                                    >+</button>
                                ) : null}
                            </span>
                            {shown.map(chip)}
                            {list.length > shown.length ? <span className="cal-more">+{list.length - shown.length}</span> : null}
                        </div>
                    )
                })}
            </div>
            {live ? (
                <div className="cal-strip" aria-live="polite">
                    {open ? (
                        <EventForm
                            event={open}
                            layers={layers}
                            focusTitle={justAdded === open.id}
                            onPatch={(patch, gesture) => write(updateEvent(Array.isArray(values.events) ? values.events : [], open.id, patch), gesture)}
                            onDelete={() => { write(deleteEvent(Array.isArray(values.events) ? values.events : [], open.id)); setOpenId(null) }}
                            onDone={() => { setOpenId(null); setJustAdded(null) }}
                        />
                    ) : pickedDay ? (
                        <div className="cal-day">
                            <strong>{dayLabel(pickedDay)}</strong>
                            {pickedEvents.map(chip)}
                            <button type="button" className="cal-btn is-add" onClick={() => add(pickedDay)}>+ Add event</button>
                        </div>
                    ) : (
                        <p className="cal-hint">Pick a day to add an event · drag an event to move it</p>
                    )}
                </div>
            ) : null}
        </div>
    )
}
