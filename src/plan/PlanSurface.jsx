import { useEffect, useRef, useState } from 'react'
import './plan.css'

// Plan — one week as a board: an Inbox column and the seven days, every card on
// the day it belongs to (events, last days, tasks, the steps before a night, and
// what di.bo noticed). Sketch v2 (owner 2026-12-16 N9847: "extened here only the
// week so make the board style"; v1 N9838 = two-week grid + side column, kept in
// git history). With `?sketch` the page shows a LOCAL sketchData.json: private
// calendar data, built by agent-reports-2026-12-16/plan-sketch/build.py and never
// committed (public repo). Nothing here writes yet.

// sketchData.json holds private calendar data: built locally, never committed
const found = import.meta.glob('./sketchData.json', { eager: true, import: 'default' })
const sketchData = Object.values(found)[0] || null
const EMPTY = { today: new Date().toISOString().slice(0, 10), where: '', read: 'no data yet', layers: [], sources: [], items: [], nights: [], tasks: [], asks: [], dibo: [], tries: [] }

const DAY_MS = 86400000
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const parseDay = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) }
const isoDay = (t) => new Date(t).toISOString().slice(0, 10)
const mondayOf = (t) => t - ((new Date(t).getUTCDay() + 6) % 7) * DAY_MS
const dayNum = (s) => new Date(parseDay(s)).getUTCDate()
const shortDay = (s) => { const d = new Date(parseDay(s)); return `${WEEKDAYS[(d.getUTCDay() + 6) % 7]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` }

// every card of the board, from the four sources, each with the day it sits on (null = Inbox)
function cardsOf(data) {
    const cards = []
    for (const i of data.items) {
        cards.push({ id: `e:${i.day}:${i.start}:${i.title}`, day: i.day, layer: i.layer, sort: i.kind === 'deadline' ? '00:00' : i.start || '00:01',
            kind: i.kind, when: i.kind === 'deadline' ? 'Last day' : i.start ? `${i.start}${i.end ? `–${i.end}` : ''}` : 'All day',
            title: i.title.replace(/,? last day.*$/, ''), note: i.note, source: i.source, flag: i.unanswered ? 'no reply yet' : '' })
    }
    for (const n of data.nights) for (const s of n.steps) if (s.proposed) {
        cards.push({ id: `s:${n.title}:${s.day}`, day: s.day, layer: 'nights', sort: '23:59', kind: 'proposed', when: `before ${n.title}`, title: s.title, source: s.source })
    }
    for (const t of data.tasks) {
        const late = t.group === 'late'
        cards.push({ id: `t:${t.title}`, day: late ? null : t.due, layer: 'di', sort: '00:02', kind: 'task', when: late ? `was due ${shortDay(t.due)}` : 'to do', title: t.title, source: t.source, late })
    }
    for (const a of data.asks) {
        cards.push({ id: `a:${a.title}`, day: data.today, layer: 'di', sort: '00:03', kind: 'task', work: true, when: 'in work', title: a.title, source: a.source })
    }
    for (const n of data.dibo) {
        cards.push({ id: `d:${n.say}`, day: n.day || null, layer: null, sort: '99:99', kind: 'dibo', title: n.say, source: n.source, yes: n.yes, later: n.later })
    }
    return cards
}

function Card({ c }) {
    if (c.kind === 'dibo') {
        return (
            <li className="pl-card pl-card--dibo">
                <span className="pl-card-when">di.bo noticed</span>
                <p className="pl-card-say">{c.title}</p>
                <span className="pl-card-src">{c.source}</span>
                <span className="pl-card-acts">
                    <button type="button" className="pl-btn pl-btn--yes">{c.yes}</button>
                    <button type="button" className="pl-btn">{c.later}</button>
                </span>
            </li>
        )
    }
    return (
        <li className={`pl-card pl-card--${c.kind} pl-layer--${c.layer}${c.late ? ' is-late' : ''}`}>
            <span className="pl-card-when">
                {c.kind === 'task' ? <span className={`pl-check${c.work ? ' pl-check--work' : ''}`} aria-hidden="true" /> : null}
                {c.when}
            </span>
            <span className="pl-card-title">{c.title}</span>
            {c.note ? <span className="pl-card-note">{c.note}</span> : null}
            {c.flag ? <span className="pl-card-flag">{c.flag}</span> : null}
            <span className="pl-card-src">{c.kind === 'proposed' ? 'proposed · your show rule' : c.source}</span>
        </li>
    )
}

const VIEWS = [['day', 'Day'], ['week', 'Week'], ['month', 'Month']]
const startView = () => {
    const v = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('view') : null
    return VIEWS.some(([k]) => k === v) ? v : 'week'
}
const addMonths = (t, n) => { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1) }

function Inbox({ inbox }) {
    return (
        <section className="pl-col pl-col--inbox" aria-label="Inbox">
            <header className="pl-col-head">
                <span className="pl-col-day">Inbox</span>
                <span className="pl-col-sub">no day yet</span>
            </header>
            <ul className="pl-cards">{inbox.map((c) => <Card key={c.id} c={c} />)}</ul>
        </section>
    )
}

export default function PlanSurface() {
    const data = sketchData || EMPTY
    const today = parseDay(data.today)
    const [view, setView] = useState(startView)
    const [anchor, setAnchor] = useState(today)
    const [shown, setShown] = useState(() => Object.fromEntries(data.layers.map((l) => [l.key, true])))
    const board = useRef(null)
    // a narrow window scrolls the board sideways: open it on today's column, not on the past
    useEffect(() => {
        const b = board.current, t = b?.querySelector('.pl-col.is-today')
        if (b && t && b.scrollWidth > b.clientWidth) b.scrollLeft = t.offsetLeft - b.offsetLeft
    }, [anchor, view])

    const all = cardsOf(data)
    const cards = all.filter((c) => c.layer === null || shown[c.layer])
    const on = (d) => cards.filter((c) => c.day === d).sort((a, b) => a.sort.localeCompare(b.sort))
    const inbox = cards.filter((c) => c.day === null)

    // what the chosen view covers
    let days, name, range, isNow
    if (view === 'day') {
        days = [isoDay(anchor)]
        const n = Math.round((anchor - today) / DAY_MS)
        name = n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n === -1 ? 'Yesterday' : WEEKDAYS[(new Date(anchor).getUTCDay() + 6) % 7]
        range = shortDay(days[0])
        isNow = n === 0
    } else if (view === 'month') {
        const first = addMonths(anchor, 0), next = addMonths(anchor, 1)
        const gridStart = mondayOf(first), gridEnd = mondayOf(next - DAY_MS) + 7 * DAY_MS
        days = Array.from({ length: Math.round((gridEnd - gridStart) / DAY_MS) }, (_, i) => isoDay(gridStart + i * DAY_MS))
        const d = new Date(first)
        name = `${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][d.getUTCMonth()]}`
        range = String(d.getUTCFullYear())
        isNow = addMonths(today, 0) === first
    } else {
        const start = mondayOf(anchor)
        days = Array.from({ length: 7 }, (_, i) => isoDay(start + i * DAY_MS))
        const n = Math.round((start - mondayOf(today)) / (7 * DAY_MS))
        name = n === 0 ? 'This week' : n === 1 ? 'Next week' : n === -1 ? 'Last week' : 'Week'
        range = `${shortDay(days[0])} – ${shortDay(days[6])}`
        isNow = n === 0
    }
    const inView = (c) => c.day && days.includes(c.day) && (view !== 'month' || c.day.slice(0, 7) === isoDay(addMonths(anchor, 0)).slice(0, 7))
    const count = (key) => all.filter((c) => c.layer === key && inView(c)).length
    const move = (n) => setAnchor((a) => (view === 'day' ? a + n * DAY_MS : view === 'week' ? a + n * 7 * DAY_MS : addMonths(a, n)))
    const nowLabel = view === 'day' ? 'Today' : view === 'week' ? 'This week' : 'This month'
    const openDay = (d) => { setAnchor(parseDay(d)); setView('day') }

    return (
        <main className={`pl pl--${view}`} aria-label="Plan">
            <header className="pl-bar">
                <div className="pl-bar-words">
                    <p className="pl-eyebrow">Plan · <span className="pl-sketch">sketch v3 · real data · buttons not wired</span></p>
                    <h1 className="pl-title">{name} <span className="pl-range">{range}</span></h1>
                </div>
                <div className="pl-nav">
                    <div className="pl-views" role="group" aria-label="View">
                        {VIEWS.map(([k, label]) => (
                            <button key={k} type="button" className="pl-btn" aria-pressed={view === k} onClick={() => setView(k)}>{label}</button>
                        ))}
                    </div>
                    <button type="button" className="pl-btn" onClick={() => move(-1)}>Earlier</button>
                    <button type="button" className="pl-btn" aria-pressed={isNow} onClick={() => setAnchor(today)}>{nowLabel}</button>
                    <button type="button" className="pl-btn" onClick={() => move(1)}>Later</button>
                </div>
            </header>

            <div className="pl-tools">
                <nav className="pl-layers" aria-label="Layers">
                    {data.layers.map((l) => (
                        <button key={l.key} type="button" className={`pl-layer pl-layer--${l.key}`} aria-pressed={shown[l.key]} title={l.who}
                            onClick={() => setShown((s) => ({ ...s, [l.key]: !s[l.key] }))}>
                            <span className="pl-layer-swatch" aria-hidden="true" />
                            <span className="pl-layer-name">{l.name}</span>
                            <span className="pl-layer-count">{count(l.key)}</span>
                        </button>
                    ))}
                </nav>
                <label className="pl-ask">
                    <span className="pl-eyebrow">Ask di.bo</span>
                    <input type="text" className="pl-ask-input" placeholder={data.tries.length ? data.tries.slice(0, 2).join(' · ') : 'Plan, move or ask'} />
                </label>
                <p className="pl-sources"><span className="pl-eyebrow">From</span> {data.sources.join(' · ')} · {data.read}</p>
            </div>

            {view === 'week' ? (
                <div className="pl-board" ref={board} aria-label={range}>
                    <Inbox inbox={inbox} />
                    {days.map((d) => {
                        const t = parseDay(d)
                        const list = on(d)
                        return (
                            <section key={d} aria-label={shortDay(d)}
                                className={`pl-col${t === today ? ' is-today' : ''}${t < today ? ' is-past' : ''}`} aria-current={t === today ? 'date' : undefined}>
                                <header className="pl-col-head">
                                    <button type="button" className="pl-col-day pl-col-open" onClick={() => openDay(d)} title={`Open ${shortDay(d)}`}>
                                        {WEEKDAYS[(new Date(t).getUTCDay() + 6) % 7]} <b>{dayNum(d)}</b>
                                    </button>
                                    <span className="pl-col-sub">{t === today ? 'today' : list.length ? `${list.length} card${list.length === 1 ? '' : 's'}` : 'free'}</span>
                                    <button type="button" className="pl-add" aria-label={`Add to ${shortDay(d)}`} title="Add">+</button>
                                </header>
                                <ul className="pl-cards">{list.map((c) => <Card key={c.id} c={c} />)}</ul>
                            </section>
                        )
                    })}
                </div>
            ) : null}

            {view === 'day' ? (
                // one day as a board: a column per layer, di.bo's notes in their own column
                <div className="pl-board pl-board--day" ref={board} aria-label={range}>
                    <Inbox inbox={inbox} />
                    {[...data.layers, { key: 'dibo', name: 'di.bo noticed', who: 'what di.bo wants you to decide' }].map((l) => {
                        const list = on(days[0]).filter((c) => (l.key === 'dibo' ? c.kind === 'dibo' : c.layer === l.key && c.kind !== 'dibo'))
                        const off = l.key !== 'dibo' && !shown[l.key]
                        return (
                            <section key={l.key} aria-label={l.name} className={`pl-col pl-layer--${l.key}${isNow ? ' is-now' : ''}`}>
                                <header className="pl-col-head">
                                    <span className="pl-col-day pl-col-layer">{l.key !== 'dibo' ? <span className="pl-layer-swatch" aria-hidden="true" /> : null}{l.name}</span>
                                    <span className="pl-col-sub">{off ? 'hidden' : list.length ? `${list.length} card${list.length === 1 ? '' : 's'}` : 'free'}</span>
                                    {l.key !== 'dibo' ? <button type="button" className="pl-add" aria-label={`Add to ${l.name}`} title="Add">+</button> : null}
                                </header>
                                <ul className="pl-cards">{list.map((c) => <Card key={c.id} c={c} />)}</ul>
                                <p className="pl-col-who">{l.who}</p>
                            </section>
                        )
                    })}
                </div>
            ) : null}

            {view === 'month' ? (
                <div className="pl-month" aria-label={`${name} ${range}`}>
                    {WEEKDAYS.map((w) => <div key={w} className="pl-month-wd">{w}</div>)}
                    {days.map((d) => {
                        const t = parseDay(d)
                        const list = on(d)
                        const out = d.slice(0, 7) !== isoDay(addMonths(anchor, 0)).slice(0, 7)
                        return (
                            <div key={d} role="button" tabIndex={0} onClick={() => openDay(d)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDay(d) } }}
                                aria-current={t === today ? 'date' : undefined}
                                aria-label={`${shortDay(d)}: ${list.length ? list.map((c) => (c.kind === 'dibo' ? 'a di.bo question' : c.title)).join(', ') : 'free'}`}
                                className={`pl-mday${t === today ? ' is-today' : ''}${t < today ? ' is-past' : ''}${out ? ' is-out' : ''}`}>
                                <span className="pl-mday-num">{dayNum(d)}</span>
                                {list.slice(0, list.length > 4 ? 3 : 4).map((c) => (
                                    <span key={c.id} className={`pl-chip pl-chip--${c.kind} pl-layer--${c.layer}`}>
                                        <span className="pl-chip-text">
                                            {c.kind === 'dibo' ? 'di.bo: ' : c.kind === 'deadline' ? 'Last day: ' : c.when && /^\d/.test(c.when) ? `${c.when.slice(0, 5)} ` : ''}
                                            {c.kind === 'dibo' ? 'a question' : c.title}
                                        </span>
                                    </span>
                                ))}
                                {list.length > 4 ? <span className="pl-chip pl-chip--more"><span className="pl-chip-text">+ {list.length - 3} more</span></span> : null}
                            </div>
                        )
                    })}
                </div>
            ) : null}
        </main>
    )
}
