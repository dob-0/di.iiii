// The Calendar card's events (owner N9880 "calendar is calendar", N10087 "make
// it real in node", N10090 editable in the node). The events live in the
// node's own values, saved in the project like a List's rows, so every change
// is one document op: undo works and a collaborator sees it. Google Calendar
// is not the home: a two-way copy to it is a later, separate step.
//
// One event: { id, day: 'YYYY-MM-DD', start: 'HH:MM' | '', end: 'HH:MM' | '',
// title, layer: key of values.layers | '', note }. Pure functions only, so the
// card, the inside view and the wires all read the same thing.

const DAY = /^\d{4}-\d{2}-\d{2}$/
const TIME = /^\d{2}:\d{2}$/

const pad = (n) => String(n).padStart(2, '0')

// Today on this machine's clock, as YYYY-MM-DD (local, never UTC: at 01:00 in
// Yerevan UTC is still yesterday).
export const todayIso = (now = Date.now()) => {
    const d = new Date(now)
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export const isDay = (value) => typeof value === 'string' && DAY.test(value)
export const isTime = (value) => typeof value === 'string' && TIME.test(value)

export const readEvents = (values = {}) => (Array.isArray(values?.events) ? values.events : [])
    .filter((e) => e && typeof e === 'object' && isDay(e.day))

// Date order, then start time; an all-day event (no start) first on its day.
export const sortEvents = (events) => events.slice().sort((a, b) => (
    `${a.day} ${a.start || ''}`.localeCompare(`${b.day} ${b.start || ''}`)
))

// What an event says on a wire: "2026-12-18 15:30-18:00 HALL studio".
export const eventLine = (e) => {
    const time = e.start ? (e.end ? `${e.start}-${e.end}` : e.start) : ''
    return [e.day, time, String(e.title || '').trim()].filter(Boolean).join(' ')
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// What a zoomed-out card says of an event: "18 Dec 15:30 HALL studio".
export const eventShortLine = (e) => {
    const [, m, d] = e.day.split('-').map(Number)
    return [`${d} ${MONTH_SHORT[m - 1]}`, e.start || '', String(e.title || '').trim()].filter(Boolean).join(' ')
}

// Events with a title, in date order: an empty title is a place to type, not
// something the calendar says (the List does the same with empty rows).
export const namedEvents = (values = {}) => sortEvents(readEvents(values).filter((e) => String(e.title || '').trim()))

export const nextEvent = (values = {}, today = todayIso()) => namedEvents(values).find((e) => e.day >= today) || null

// --- edits: each returns the new events array, never changes the old one ---

export const addEvent = (events, event) => [...events, event]

export const updateEvent = (events, id, patch) => events.map((e) => (e.id === id ? { ...e, ...patch } : e))

export const moveEvent = (events, id, day) => (isDay(day) ? updateEvent(events, id, { day }) : events)

export const deleteEvent = (events, id) => events.filter((e) => e.id !== id)

// --- the month grid ---

// The weeks of a month (YYYY-MM), Monday first, as ISO days; days of the
// months around it fill the first and the last week.
export const monthWeeks = (month) => {
    const [y, m] = month.split('-').map(Number)
    const first = new Date(Date.UTC(y, m - 1, 1))
    const cursor = new Date(first)
    cursor.setUTCDate(1 - ((first.getUTCDay() + 6) % 7))
    const last = new Date(Date.UTC(y, m, 0))
    const weeks = []
    while (cursor <= last || (weeks.length && weeks[weeks.length - 1].length < 7)) {
        if (!weeks.length || weeks[weeks.length - 1].length === 7) weeks.push([])
        weeks[weeks.length - 1].push(`${cursor.getUTCFullYear()}-${pad(cursor.getUTCMonth() + 1)}-${pad(cursor.getUTCDate())}`)
        cursor.setUTCDate(cursor.getUTCDate() + 1)
    }
    return weeks
}

export const shiftMonth = (month, by) => {
    const [y, m] = month.split('-').map(Number)
    const d = new Date(Date.UTC(y, m - 1 + by, 1))
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`
}
