// Sketch 2026-12-17: a Calendar card's events as wire values, one per line,
// in date order ("2026-12-18 15:30 MOCT studio/main"), and the next one from today.
const line = (e) => [e.day, e.start, e.title].filter(Boolean).join(' ')
export const sortedEvents = (values = {}) => (Array.isArray(values.events) ? values.events : [])
    .slice()
    .sort((a, b) => `${a.day} ${a.start || ''}`.localeCompare(`${b.day} ${b.start || ''}`))

export const computeOutput = (node, portId) => {
    const events = sortedEvents(node.values)
    if (portId === 'events') return events.map(line).join('\n')
    if (portId === 'next') {
        const today = node.values?.today || ''
        const next = events.find((e) => e.day >= today)
        return next ? line(next) : ''
    }
    return undefined
}
