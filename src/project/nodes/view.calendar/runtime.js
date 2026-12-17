import { eventLine, namedEvents, nextEvent, todayIso } from './calendarEvents.js'

// A Calendar's events as wire values: Events = every event with a title, one
// per line in date order ("2026-12-18 15:30-18:00 MOCT studio"); Next = the
// first one from today on, by this machine's clock.
export const computeOutput = (node, portId) => {
    if (portId === 'events') return namedEvents(node.values).map(eventLine).join('\n')
    if (portId === 'next') {
        const next = nextEvent(node.values, todayIso())
        return next ? eventLine(next) : ''
    }
    return undefined
}
