import { useMemo, useState } from 'react'
// sketchData.json holds private calendar data: built locally, never committed (public repo)
const found = import.meta.glob('./sketchData.json', { eager: true, import: 'default' })
const sketchData = Object.values(found)[0] || null
import './plan.css'

// Plan — one place for time: the calendars, the tasks and di.bo beside them.
// Sketch (owner 2026-12-16 N9819/N9822/N9838: "custom UI that where will also
// connect the calendar and so the task and the full organizing also there can
// be the di bo which will help in workflow"). Layers are the proposal: personal,
// di, di team, nights. With `?sketch` the page shows sketchData.json, real data
// read 16 Dec (his calendar, info@ calendar, Google Tasks, today's asks), built by
// agent-reports-2026-12-16/plan-sketch/build.py. Nothing here writes yet.

const DAY_MS = 86400000
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const parseDay = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) }
const isoDay = (t) => new Date(t).toISOString().slice(0, 10)
const mondayOf = (t) => t - ((new Date(t).getUTCDay() + 6) % 7) * DAY_MS
const shortDay = (s) => { const d = new Date(parseDay(s)); return `${WEEKDAYS[(d.getUTCDay() + 6) % 7]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` }

function Item({ item }) {
    return (
        <li className={`pl-item pl-layer--${item.layer}${item.kind === 'deadline' ? ' pl-item--deadline' : ''}`} title={`${item.title} · ${item.source}`}>
            <span className="pl-item-time">{item.kind === 'deadline' ? 'last day' : item.start || 'all day'}</span>
            <span className="pl-item-title">{item.title.replace(/, last day.*$/, '').replace(/ last day.*$/, '')}</span>
            {item.unanswered ? <span className="pl-item-flag">no reply yet</span> : null}
        </li>
    )
}

const EMPTY = { today: new Date().toISOString().slice(0, 10), where: '', read: 'no data yet', layers: [], sources: [], items: [], nights: [], tasks: [], asks: [], dibo: [], tries: [] }

export default function PlanSurface() {
    const data = sketchData || EMPTY
    const today = parseDay(data.today)
    const [shift, setShift] = useState(0)
    const [shown, setShown] = useState(() => Object.fromEntries(data.layers.map((l) => [l.key, true])))

    const start = mondayOf(today) + shift * 7 * DAY_MS
    const days = useMemo(() => Array.from({ length: 14 }, (_, i) => isoDay(start + i * DAY_MS)), [start])
    const visible = data.items.filter((i) => shown[i.layer])
    const byDay = (d) => visible.filter((i) => i.day === d)
    const count = (key) => data.items.filter((i) => i.layer === key && parseDay(i.day) >= today).length
    const range = `${shortDay(days[0])} – ${shortDay(days[13])}`

    const groups = [
        ['late', 'Late'],
        ['week', 'This week'],
        ['next', 'Next'],
    ]

    return (
        <main className="pl" aria-label="Plan">
            <header className="pl-head">
                <div className="pl-head-words">
                    <p className="pl-eyebrow">Plan</p>
                    <h1 className="pl-title">Your time</h1>
                    <p className="pl-fact">{shortDay(data.today)} · {data.where} · {data.read}</p>
                </div>
                <p className="pl-sketchline"><span className="pl-eyebrow">Sketch</span> real data · buttons not wired yet · layers are the proposal</p>
            </header>

            <nav className="pl-layers" aria-label="Layers">
                {data.layers.map((l) => (
                    <button
                        key={l.key}
                        type="button"
                        className={`pl-layer pl-layer--${l.key}`}
                        aria-pressed={shown[l.key]}
                        onClick={() => setShown((s) => ({ ...s, [l.key]: !s[l.key] }))}
                    >
                        <span className="pl-layer-swatch" aria-hidden="true" />
                        <span className="pl-layer-name">{l.name}</span>
                        <span className="pl-layer-count">{count(l.key)}</span>
                        <span className="pl-layer-who">{l.who}</span>
                    </button>
                ))}
                <p className="pl-sources"><span className="pl-eyebrow">From</span> {data.sources.join(' · ')}</p>
            </nav>

            <section className="pl-dibo" aria-label="di.bo">
                <div className="pl-dibo-head">
                    <h2 className="pl-h2">di.bo <span className="pl-dim">helps you plan · noticed {data.dibo.length} things</span></h2>
                    <label className="pl-ask">
                        <span className="pl-eyebrow">Ask di.bo</span>
                        <input type="text" className="pl-ask-input" placeholder="Plan, move or ask about anything here" />
                    </label>
                    <div className="pl-tries">
                        {data.tries.map((t) => <button key={t} type="button" className="pl-try">{t}</button>)}
                    </div>
                </div>
                <ul className="pl-notes">
                    {data.dibo.map((n) => (
                        <li key={n.say} className="pl-note">
                            <p className="pl-note-say">{n.say}</p>
                            <p className="pl-note-src">{n.source}</p>
                            <div className="pl-note-acts">
                                <button type="button" className="pl-btn pl-btn--yes">{n.yes}</button>
                                <button type="button" className="pl-btn">{n.later}</button>
                            </div>
                        </li>
                    ))}
                </ul>
            </section>

            <div className="pl-body">
                <section className="pl-cal" aria-label="Calendar">
                    <div className="pl-cal-head">
                        <h2 className="pl-h2">{range}</h2>
                        <div className="pl-cal-nav">
                            <button type="button" className="pl-btn" onClick={() => setShift((s) => s - 1)}>Earlier</button>
                            <button type="button" className="pl-btn" aria-pressed={shift === 0} onClick={() => setShift(0)}>This week</button>
                            <button type="button" className="pl-btn" onClick={() => setShift((s) => s + 1)}>Later</button>
                        </div>
                    </div>

                    <div className="pl-grid" role="grid" aria-label={range}>
                        {WEEKDAYS.map((w) => <div key={w} className="pl-wd" role="columnheader">{w}</div>)}
                        {days.map((d) => {
                            const t = parseDay(d)
                            const its = byDay(d)
                            return (
                                <div key={d} role="gridcell" className={`pl-day${t === today ? ' is-today' : ''}${t < today ? ' is-past' : ''}`} aria-selected={t === today}>
                                    <span className="pl-day-num">{new Date(t).getUTCDate()}{new Date(t).getUTCDate() === 1 || d === days[0] ? ` ${MONTHS[new Date(t).getUTCMonth()]}` : ''}</span>
                                    {its.length ? <ul className="pl-items">{its.map((i) => <Item key={i.day + i.title + i.start} item={i} />)}</ul> : null}
                                </div>
                            )
                        })}
                    </div>

                    <ol className="pl-agenda" aria-label={`${range}, as a list`}>
                        {days.filter((d) => byDay(d).length || parseDay(d) === today).map((d) => (
                            <li key={d} className={`pl-agenda-day${parseDay(d) === today ? ' is-today' : ''}`}>
                                <span className="pl-agenda-date">{parseDay(d) === today ? 'Today · ' : ''}{shortDay(d)}</span>
                                {byDay(d).length ? <ul className="pl-items">{byDay(d).map((i) => <Item key={i.day + i.title + i.start} item={i} />)}</ul> : <span className="pl-dim">nothing planned</span>}
                            </li>
                        ))}
                    </ol>

                    <section className="pl-nights" aria-label="Nights, worked back">
                        <h2 className="pl-h2">Nights, worked back</h2>
                        {data.nights.map((n) => (
                            <div key={n.title} className="pl-night">
                                <p className="pl-night-name"><span className="pl-layer-swatch pl-layer--nights" aria-hidden="true" />{n.title} <span className="pl-dim">{shortDay(n.day)}</span></p>
                                <ol className="pl-steps">
                                    {n.steps.map((s) => (
                                        <li key={s.day + s.title} className={`pl-step${s.proposed ? ' pl-step--proposed' : ''}`}>
                                            <span className="pl-step-when">{shortDay(s.day)}{s.time ? ` · ${s.time}` : ''}</span>
                                            <span className="pl-step-title">{s.title}</span>
                                            <span className="pl-step-src">{s.proposed ? 'proposed' : s.source}</span>
                                        </li>
                                    ))}
                                </ol>
                            </div>
                        ))}
                    </section>
                </section>

                <aside className="pl-side">
                    <section className="pl-todo" aria-label="To do">
                        <h2 className="pl-h2">To do</h2>
                        {groups.map(([g, name]) => {
                            const ts = data.tasks.filter((t) => t.group === g)
                            return ts.length ? (
                                <div key={g} className="pl-todo-group">
                                    <p className={`pl-eyebrow${g === 'late' ? ' pl-late' : ''}`}>{name}</p>
                                    <ul className="pl-tasks">
                                        {ts.map((t) => (
                                            <li key={t.title} className="pl-task">
                                                <span className="pl-check" aria-hidden="true" />
                                                <span className="pl-task-title">{t.title}</span>
                                                <span className="pl-task-due">{shortDay(t.due)}</span>
                                                <span className="pl-task-src">{t.source}</span>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            ) : null
                        })}
                        <div className="pl-todo-group">
                            <p className="pl-eyebrow">In work today · your asks</p>
                            <ul className="pl-tasks">
                                {data.asks.map((a) => (
                                    <li key={a.title} className="pl-task pl-task--ask">
                                        <span className="pl-check pl-check--work" aria-hidden="true" />
                                        <span className="pl-task-title">{a.title}</span>
                                        <span className="pl-task-due">today</span>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    </section>

                </aside>
            </div>
        </main>
    )
}
