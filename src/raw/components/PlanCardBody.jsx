import './planCards.css'

// Sketch 2026-12-17 (owner N9880 "calendar is calendar task is tasks so like the
// nodes", N9881): the body of a Calendar, a Tasks and a di.bo card, drawn on the
// card itself under its ports, the way a List card shows its rows. Read-only in
// the sketch: what to edit where comes after his yes on the look.

export const PLAN_CARD_TYPES = new Set(['view.calendar', 'view.tasks', 'agent.dibo'])

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

const pad = (n) => String(n).padStart(2, '0')
const isoOf = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
const shortDay = (iso) => {
    if (!iso) return ''
    const [, m, d] = iso.split('-').map(Number)
    return `${d} ${MONTHS[m - 1].slice(0, 3)}`
}

// The weeks of a month, Monday first, as ISO days; days of the months around it fill the first and last week.
const monthWeeks = (month) => {
    const [y, m] = month.split('-').map(Number)
    const first = new Date(Date.UTC(y, m - 1, 1))
    const start = new Date(first)
    start.setUTCDate(1 - ((first.getUTCDay() + 6) % 7))
    const last = new Date(Date.UTC(y, m, 0))
    const weeks = []
    for (let d = new Date(start); d <= last || weeks.length === 0 || weeks[weeks.length - 1].length < 7;) {
        if (!weeks.length || weeks[weeks.length - 1].length === 7) weeks.push([])
        weeks[weeks.length - 1].push(isoOf(d))
        d.setUTCDate(d.getUTCDate() + 1)
        if (d > last && weeks[weeks.length - 1].length === 7) break
    }
    return weeks
}

function CalendarBody({ values }) {
    const month = values.month || (values.today || '').slice(0, 7)
    if (!month) return <p className="plan-card-empty">No month set.</p>
    const [y, m] = month.split('-').map(Number)
    const layers = Array.isArray(values.layers) ? values.layers : []
    const colourOf = Object.fromEntries(layers.map((l) => [l.key, l.colour]))
    const events = Array.isArray(values.events) ? values.events : []
    const byDay = {}
    for (const e of events) (byDay[e.day] ||= []).push(e)
    for (const list of Object.values(byDay)) list.sort((a, b) => (a.start || '').localeCompare(b.start || ''))
    const weeks = monthWeeks(month)
    return (
        <div className="plan-cal" data-plan-body="calendar">
            <div className="plan-cal-top">
                <strong className="plan-cal-month">{MONTHS[m - 1]} {y}</strong>
                <ul className="plan-cal-layers">
                    {layers.map((l) => (
                        <li key={l.key}><span className="plan-dot" style={{ background: l.colour }} />{l.name}</li>
                    ))}
                </ul>
            </div>
            <div className="plan-cal-grid" style={{ gridTemplateRows: `auto repeat(${weeks.length}, minmax(0, auto))` }}>
                {WEEKDAYS.map((w) => <span key={w} className="plan-cal-wd">{w}</span>)}
                {weeks.flat().map((day) => {
                    const inMonth = day.slice(0, 7) === month
                    const isToday = day === values.today
                    return (
                        <div key={day} className={`plan-cal-cell${inMonth ? '' : ' is-out'}${isToday ? ' is-today' : ''}`}>
                            <span className="plan-cal-num">{Number(day.slice(8))}</span>
                            {(byDay[day] || []).map((e, i) => (
                                <span
                                    key={i}
                                    className={`plan-cal-ev${e.kind === 'deadline' ? ' is-deadline' : ''}${e.proposed ? ' is-proposed' : ''}`}
                                    style={{ '--ev': colourOf[e.layer] || '#999' }}
                                    title={[e.start, e.title, e.note].filter(Boolean).join(' · ')}
                                >
                                    {e.start ? <span className="plan-cal-time">{e.start}</span> : null}
                                    {e.short || e.title}
                                </span>
                            ))}
                        </div>
                    )
                })}
            </div>
        </div>
    )
}

function TasksBody({ values }) {
    const groups = Array.isArray(values.groups) ? values.groups : []
    const items = Array.isArray(values.items) ? values.items : []
    const today = values.today || ''
    return (
        <div className="plan-tasks" data-plan-body="tasks">
            {groups.map((g) => {
                const rows = items.filter((t) => t.group === g)
                if (!rows.length) return null
                return (
                    <section key={g} className="plan-tasks-group">
                        <h4>{g}<span className="plan-count">{rows.length}</span></h4>
                        <ul>
                            {rows.map((t, i) => (
                                <li key={i} className={`plan-task${t.done ? ' is-done' : ''}`}>
                                    <span className="plan-box" aria-hidden="true" />
                                    <span className="plan-task-text">{t.text}</span>
                                    {t.due ? (
                                        <span className={`plan-task-due${today && t.due < today ? ' is-late' : ''}`}>{shortDay(t.due)}</span>
                                    ) : null}
                                </li>
                            ))}
                        </ul>
                    </section>
                )
            })}
        </div>
    )
}

function DiboBody({ values }) {
    const notices = (Array.isArray(values.notices) ? values.notices : []).filter((n) => !n.answered)
    return (
        <div className="plan-dibo" data-plan-body="dibo">
            <h4>Noticed<span className="plan-count">{notices.length}</span></h4>
            <ul className="plan-dibo-list">
                {notices.map((n, i) => (
                    <li key={i} className="plan-dibo-notice">
                        <p>{n.say}</p>
                        <div className="plan-dibo-actions">
                            <span className="plan-btn is-yes">{n.yes}</span>
                            <span className="plan-btn">{n.later}</span>
                            {n.day ? <span className="plan-dibo-day">{shortDay(n.day)}</span> : null}
                        </div>
                    </li>
                ))}
            </ul>
            <div className="plan-dibo-ask">
                <span className="plan-dibo-field">Ask di.bo…</span>
                {(Array.isArray(values.asks) ? values.asks : []).length ? (
                    <div className="plan-dibo-tries">
                        {values.asks.map((a, i) => <span key={i} className="plan-chip">{a}</span>)}
                    </div>
                ) : null}
            </div>
        </div>
    )
}

export default function PlanCardBody({ node, top }) {
    const values = node.values || {}
    let body = null
    if (node.typeId === 'view.calendar') body = <CalendarBody values={values} />
    else if (node.typeId === 'view.tasks') body = <TasksBody values={values} />
    else if (node.typeId === 'agent.dibo') body = <DiboBody values={values} />
    if (!body) return null
    return <div className="plan-card-body" style={{ top }}>{body}</div>
}
