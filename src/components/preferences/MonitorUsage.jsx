import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { apiBaseUrl } from '../../services/apiClient.js'
import '../../styles/usage.css'

// The Usage tab (owner 12-16 N9814 "charts of usage but extended ... in which point and how its going like advanced usage tracking";
// his picks N9815: a page in the di app; every login, chat and helper, API keys, Colab and credits; week line with forecast,
// day by day, weeks compared, warning when over pace; N9820 yes to the sketch, N9828 build). Data: GET /api/monitor/usage
// (serverXR monitorUsage.js -> di-usage page on the main server: every machine's chats, each login's meter readings, di-credits).
const POLL_MS = 60000

const DAY = 86400
const WEEK = 7 * DAY
const OVER_BY = 5 // points over the pace line before the week counts as over pace
const OVER_MIN = 10 // and at least this much used: the first hours of a week are not a warning (review 12-16)
const weekId = (w) => w.id ?? String(w.reset)
const fmtDay = (t) => new Date(t * 1000).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
const fmtWhen = (t) => new Date(t * 1000).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })
const fmtClock = (t) => new Date(t * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
const pct = (n) => `${Math.round(n)}%`
const isoDay = (t) => {
    const d = new Date(t * 1000)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const left = (s) => {
    if (s <= 0) return 'now'
    const d = Math.floor(s / DAY)
    const h = Math.floor((s % DAY) / 3600)
    const m = Math.floor((s % 3600) / 60)
    return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`
}
const ago = (s) => (s < 60 ? 'just now' : `${left(s)} ago`)
const loginName = (nick) => `Plan login ${nick}`
const chatTitle = (c) => (c.jobs ? `${c.jobs} small jobs with no title${c.folder ? ` · in ${c.folder}` : ''}` : c.title || (c.folder ? `No title · in ${c.folder}` : 'No title'))
const CREDIT_NAME = { 'plan:dob': 'Claude plan · dob', 'plan:di': 'Claude plan · di', 'api:studio': 'API key · studio', 'api:lab': 'API key · lab', colab: 'Colab', ollama: 'Ollama' }

// value of a week's line at time t (last reading at or before t)
function valueAt(points, t) {
    let v = 0
    for (const p of points) {
        if (p[0] > t) break
        v = p[2]
    }
    return v
}

// everything the page says about one week of one login, at time `now`
export function readWeek(week, prev, now) {
    const pts = week.points.filter((p) => p[0] <= now)
    const end = week.end ?? week.reset // an early reset ends a week at the next week's first reading
    const live = week.start <= now && now < end
    const at = live ? now : end
    const last = pts.length ? pts[pts.length - 1] : null
    const used = last ? last[2] : 0
    const five = last && live ? last[1] : null
    const pace = Math.min(100, ((at - week.start) / WEEK) * 100)
    // rate over the last 24 h of the week (or since it began)
    const from = Math.max(week.start, at - DAY)
    const rate = at > from ? (used - valueAt(pts, from)) / (at - from) : 0
    const atReset = Math.min(100, used + rate * Math.max(0, week.reset - at))
    const hits = rate > 0 && used < 100 ? at + (100 - used) / rate : null
    const likePrev = prev ? Math.min(100, used + (prev.points[prev.points.length - 1][2] - valueAt(prev.points, prev.start + (at - week.start)))) : null
    // the first reading over the pace line, and when the week reached its top
    let overFrom = null
    for (const p of pts) {
        if (p[2] >= OVER_MIN && p[2] > ((p[0] - week.start) / WEEK) * 100 + OVER_BY) { overFrom = p[0]; break }
    }
    const top = pts.find((p) => p[2] >= 99)
    return { live, used, five, pace, rate, atReset, hits: hits && hits < week.reset ? hits : null, likePrev, overFrom, topAt: top ? top[0] : null, lastRead: last ? last[0] : null, over: used >= OVER_MIN && used > pace + OVER_BY }
}

function WeekChart({ login, weekIdx, now }) {
    const box = useRef(null)
    const [W, setW] = useState(720)
    useEffect(() => {
        const el = box.current
        if (!el || typeof ResizeObserver === 'undefined') return undefined
        const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))))
        ro.observe(el)
        return () => ro.disconnect()
    }, [])
    const H = Math.round(Math.min(300, Math.max(190, W * 0.36)))
    const narrow = W < 520
    const PAD = { l: 34, r: 10, t: 12, b: 26 }
    const iw = W - PAD.l - PAD.r
    const ih = H - PAD.t - PAD.b
    const week = login.weeks[weekIdx]
    const prev = login.weeks[weekIdx - 1]
    const info = readWeek(week, prev, now)
    const x = (t, start = week.start) => PAD.l + ((t - start) / WEEK) * iw
    const y = (v) => PAD.t + ih - (v / 100) * ih
    const line = (w) => w.points.filter((p) => p[0] <= now).map((p) => `${x(p[0], w.start).toFixed(1)},${y(p[2]).toFixed(1)}`).join(' ')
    const at = info.live ? now : (week.end ?? week.reset)
    const older = login.weeks.slice(Math.max(0, weekIdx - 3), weekIdx)
    const days = Array.from({ length: 8 }, (_, i) => week.start + i * DAY)
    const endF = info.hits ?? week.reset
    const endV = info.hits ? 100 : info.atReset
    return (
        <figure className="usage-chart" data-usage-chart="" ref={box}>
            <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${loginName(login.nick)}: ${pct(info.used)} of the week used, pace ${pct(info.pace)}`}>
                {[0, 25, 50, 75, 100].map((v) => (
                    <g key={v}>
                        <line className="usage-grid" x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} />
                        <text className="usage-axis" x={PAD.l - 6} y={y(v) + 4} textAnchor="end">{v}</text>
                    </g>
                ))}
                {days.map((t, i) => (
                    <g key={t}>
                        <line className="usage-grid usage-grid-day" x1={x(t)} x2={x(t)} y1={PAD.t} y2={PAD.t + ih} />
                        {i < 7 ? <text className="usage-axis" x={x(t + DAY / 2)} y={H - 8} textAnchor="middle">{new Date(t * 1000).toLocaleDateString('en-GB', narrow ? { weekday: 'narrow' } : { weekday: 'short', day: 'numeric' })}</text> : null}
                    </g>
                ))}
                {older.map((w) => <polyline key={weekId(w)} className="usage-line-old" points={line(w)} />)}
                <line className="usage-pace" x1={x(week.start)} y1={y(0)} x2={x(week.reset)} y2={y(100)} />
                <polyline className={`usage-line${info.over ? ' is-over' : ''}`} points={line(week)} />
                {info.live ? (
                    <>
                        <line className="usage-forecast" x1={x(at)} y1={y(info.used)} x2={x(endF)} y2={y(endV)} />
                        <line className="usage-now" x1={x(at)} x2={x(at)} y1={PAD.t} y2={PAD.t + ih} />
                        <rect className="usage-now-dot" x={x(at) - 4} y={y(info.used) - 4} width="8" height="8" />
                    </>
                ) : null}
            </svg>
            <figcaption className="usage-key">
                <span><b className="k-line" />This week{info.live ? '' : ` (${fmtDay(week.start)})`}</span>
                <span><b className="k-pace" />Safe pace: even use until the reset</span>
                {info.live ? <span><b className="k-forecast" />Where it goes at today’s speed</span> : null}
                {older.length ? <span><b className="k-old" />{older.length === 1 ? 'The week before' : `${older.length} weeks before`}</span> : null}
            </figcaption>
        </figure>
    )
}

function Strip({ logins, credits, now }) {
    return (
        <div className="usage-strip" data-usage-strip="">
            {logins.map((l) => {
                const idx = l.weeks.findIndex((w) => w.start <= now && now < (w.end ?? w.reset))
                const week = idx >= 0 ? l.weeks[idx] : null
                const info = week ? readWeek(week, l.weeks[idx - 1], now) : null
                const tone = !info || info.lastRead == null ? 'muted' : info.over ? 'warning' : 'success'
                const word = !info || info.lastRead == null ? 'Not read' : info.over ? 'Over pace' : 'On pace'
                return (
                    <div key={l.nick} className={`usage-login tone-${tone}`} data-usage-login={l.nick}>
                        <div className="usage-big">{info && info.lastRead != null ? pct(info.used) : '—'}<i>{loginName(l.nick)} · week used</i></div>
                        <div className="usage-facts">
                            <span className={`usage-state tone-${tone}`}><b />{word}</span>
                            {info && info.lastRead != null ? (
                                <>
                                    <span>Pace now {pct(info.pace)}</span>
                                    <span>5-hour window {info.five == null ? '—' : pct(info.five)}</span>
                                    <span>Resets {fmtWhen(week.reset)} · in {left(week.reset - now)}</span>
                                </>
                            ) : (
                                <span>No reading this week: {l.weeks.length ? `last one ${fmtWhen(l.weeks[l.weeks.length - 1].points.at(-1)[0])}` : 'never read'}. {credits.some((c) => c.name === `plan:${l.nick}` && !c.ok) ? 'Its sign-in check fails.' : 'No chat on it has replied since the reset.'}</span>
                            )}
                        </div>
                    </div>
                )
            })}
        </div>
    )
}

function Warnings({ logins, now }) {
    const rows = []
    for (const l of logins) {
        l.weeks.forEach((w, i) => {
            if (w.start > now) return
            const info = readWeek(w, l.weeks[i - 1], now)
            if (info.overFrom) rows.push({ key: `${l.nick}${weekId(w)}`, nick: l.nick, w, info })
        })
    }
    rows.sort((a, b) => b.w.reset - a.w.reset)
    return (
        <section className="usage-panel" data-usage-warnings="">
            <h4>Over pace</h4>
            {rows.length ? (
                <ul className="usage-warn-list">
                    {rows.slice(0, 5).map(({ key, nick, w, info }) => (
                        <li key={key} className={info.live ? 'is-live' : ''}>
                            <span className="usage-warn-when">{loginName(nick)} · week of {fmtDay(w.start)}</span>
                            <span>Over pace from {fmtWhen(info.overFrom)}{info.topAt ? `, full at ${fmtWhen(info.topAt)}` : ''}; {info.live ? 'still running' : `ended at ${pct(info.used)}`}.</span>
                        </li>
                    ))}
                </ul>
            ) : <p className="usage-quiet">No week went over pace.</p>}
            <p className="usage-quiet">A week is over pace when it is more than {OVER_BY} points above the safe line, from {OVER_MIN}% used. The status line under each chat says the same beside its week meter.</p>
        </section>
    )
}

function Credits({ credits }) {
    return (
        <section className="usage-panel" data-usage-credits="">
            <h4>Keys, Colab and credits</h4>
            <ul className="usage-credit-list">
                {credits.map((c) => (
                    <li key={c.name} className={`tone-${c.ok ? 'success' : 'danger'}`} data-credit={c.name}>
                        <span className="usage-credit-name">{CREDIT_NAME[c.name] || c.name}</span>
                        <span className={`usage-state tone-${c.ok ? 'success' : 'danger'}`}><b />{c.ok ? 'Works' : (c.note || '').startsWith('SPENT') ? 'Spent' : (c.note || '').startsWith('INVALID') ? 'Refused' : 'Fails'}</span>
                        <span className="usage-credit-what usage-credit-line">{c.note ? c.note.replace(/\s*\(real call.*$/, '') : c.what}</span>
                    </li>
                ))}
            </ul>
            <p className="usage-quiet">Keys and Colab show whether they work and what is left; their spending over time is not readable yet. A chat that ran on an API key shows “api key” as its login.</p>
        </section>
    )
}

function DayByDay({ hours, now }) {
    const days = Array.from({ length: 14 }, (_, i) => isoDay(now - (13 - i) * DAY))
    const grid = new Map()
    for (const [t, w] of hours) {
        const d = new Date(t * 1000)
        grid.set(`${isoDay(t)} ${d.getHours()}`, (grid.get(`${isoDay(t)} ${d.getHours()}`) || 0) + w)
    }
    const max = Math.max(1, ...grid.values())
    const totals = days.map((d) => Array.from({ length: 24 }, (_, h) => grid.get(`${d} ${h}`) || 0).reduce((a, b) => a + b, 0))
    const maxDay = Math.max(1, ...totals)
    return (
        <section className="usage-panel" data-usage-days="">
            <h4>Day by day</h4>
            <div className="usage-heat" role="table" aria-label="AI work per hour, last 14 days">
                <div className="usage-heat-row usage-heat-head" role="row">
                    <span role="columnheader">Day</span>
                    {[0, 6, 12, 18].map((h) => <span key={h} role="columnheader" className="usage-heat-h">{String(h).padStart(2, '0')}:00</span>)}
                    <span role="columnheader" className="usage-heat-whole">Whole day</span>
                </div>
                {days.map((d, i) => (
                    <div key={d} className="usage-heat-row" role="row" data-heat-day={d}>
                        <span role="rowheader" className="usage-heat-day">{new Date(`${d}T12:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' })}</span>
                        {Array.from({ length: 24 }, (_, h) => {
                            const v = grid.get(`${d} ${h}`) || 0
                            return <span key={h} role="cell" className="usage-heat-cell" style={{ '--a': v ? 0.12 + 0.88 * Math.sqrt(v / max) : 0 }} title={`${d} ${String(h).padStart(2, '0')}:00`} />
                        })}
                        <span role="cell" className="usage-heat-total"><b style={{ width: `${(totals[i] / maxDay) * 100}%` }} /><em>{totals[i] ? `${Math.round((totals[i] / maxDay) * 100)}` : '0'}</em></span>
                    </div>
                ))}
            </div>
            <p className="usage-quiet">Darker = more AI work in that hour (chats and helpers on every machine). Whole day: 100 = the busiest day.</p>
        </section>
    )
}

function WeeksCompared({ logins, now }) {
    return (
        <section className="usage-panel" data-usage-weeks="">
            <h4>Weeks compared</h4>
            <div className="usage-table-wrap"><table className="usage-weeks">
                <thead><tr><th scope="col">Week until</th><th scope="col">Login</th><th scope="col">Shape</th><th scope="col">Used</th><th scope="col">Over pace from</th></tr></thead>
                <tbody>
                    {logins.flatMap((l) => l.weeks.filter((w) => w.start <= now).map((w) => ({ l, w, i: l.weeks.indexOf(w) })))
                        .sort((a, b) => b.w.start - a.w.start)
                        .map(({ l, w, i }) => {
                            const info = readWeek(w, l.weeks[i - 1], now)
                            const pts = w.points.filter((p) => p[0] <= now).map((p) => `${(((p[0] - w.start) / WEEK) * 80).toFixed(1)},${(20 - p[2] / 5).toFixed(1)}`).join(' ')
                            return (
                                <tr key={`${l.nick}${weekId(w)}`} className={info.live ? 'is-live' : ''}>
                                    <td className="usage-nowrap">{info.live ? 'Now, to ' : ''}{fmtDay(w.moved ? w.end : w.reset)}{w.moved ? <i className="usage-moved">ended early</i> : null}</td>
                                    <td>{l.nick}</td>
                                    <td><svg className="usage-mini" viewBox="0 0 80 20" aria-hidden="true"><line x1="0" y1="20" x2="80" y2="0" /><polyline points={pts} /></svg></td>
                                    <td className="usage-num"><span className="usage-bar"><b className={info.over || info.used >= 99 ? 'is-over' : ''} style={{ width: `${info.used}%` }} /></span>{pct(info.used)}</td>
                                    <td>{info.overFrom ? fmtWhen(info.overFrom) : '—'}</td>
                                </tr>
                            )
                        })}
                </tbody>
            </table></div>
        </section>
    )
}

function Chats({ chats, week, now, machines, cut }) {
    const [all, setAll] = useState(false)
    const end = Math.min(now, week.end ?? week.reset)
    const rows = chats.map((c) => {
        const inWeek = (list) => (list || []).filter(([t]) => t >= week.start && t < end).reduce((a, [, v]) => a + v, 0)
        return { ...c, weekW: inWeek(c.hours), weekHelperW: inWeek(c.helperHours) }
    }).filter((c) => c.weekW > 0).sort((a, b) => b.weekW - a.weekW)
    const total = rows.reduce((a, c) => a + c.weekW, 0) || 1
    const shown = all ? rows : rows.slice(0, 10)
    return (
        <section className="usage-panel usage-chats" data-usage-chats="">
            <h4>Chats and helpers · week of {fmtDay(week.start)}</h4>
            {rows.length ? (
                <div className="usage-table-wrap"><table className="usage-chat-table">
                    <thead><tr><th scope="col">Chat</th><th scope="col">Login</th><th scope="col">Machine</th><th scope="col">Helpers</th><th scope="col">Share of the week</th><th scope="col">By helpers</th><th scope="col">Model</th><th scope="col">Last active</th></tr></thead>
                    <tbody>
                        {shown.map((c, i) => (
                            <tr key={`${c.machine}${c.id}${i}`}>
                                <td className="usage-chat-title">{chatTitle(c)}</td>
                                <td>{c.login === 'unknown' ? 'not recorded' : c.login}</td>
                                <td>{c.machine}</td>
                                <td className="usage-num">{c.helpers}</td>
                                <td className="usage-num"><span className="usage-bar"><b style={{ width: `${(c.weekW / rows[0].weekW) * 100}%` }} /></span>{((c.weekW / total) * 100).toFixed(1)}%</td>
                                <td className="usage-num">{c.weekW ? pct((c.weekHelperW / c.weekW) * 100) : '—'}</td>
                                <td>{c.model}</td>
                                <td>{fmtWhen(c.last)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table></div>
            ) : <p className="usage-quiet">No chat used AI this week yet.</p>}
            <div className="usage-chats-foot">
                <span className="usage-quiet">{rows.length} chats this week on {machines} machines. Share = their tokens weighted by list price (Opus 5× Sonnet; output 5×, cache reads 0.1×), an estimate of the plan’s cost.{cut ? ` The smallest ${cut} chats of the last four weeks are left out.` : ''}</span>
                {rows.length > 10 ? <button type="button" className="monitor-action" onClick={() => setAll(!all)}>{all ? 'Show the top 10' : `Show all ${rows.length}`}</button> : null}
            </div>
        </section>
    )
}

async function readUsage(fresh) {
    try {
        const res = await fetch(`${apiBaseUrl}/api/monitor/usage${fresh ? '?fresh=1' : ''}`, { credentials: 'include' })
        const out = await res.json().catch(() => ({ ok: false, said: `di answered ${res.status}` }))
        if (res.status === 403) return { ok: false, said: `${out.said || out.error || 'Refused.'} Open http://diiii.localhost/ on this computer.` }
        if (res.status === 404) return { ok: false, said: 'Usage is only on your own di at http://diiii.localhost/.' }
        return out
    } catch {
        return { ok: false, said: 'di did not answer' }
    }
}

// every chat's hours added up: the day-by-day grid
export function hoursOf(chats) {
    const m = new Map()
    for (const c of chats) for (const [t, w] of c.hours) m.set(t, (m.get(t) || 0) + w)
    return [...m.entries()].sort((a, b) => a[0] - b[0])
}

export default function MonitorUsage({ load = readUsage }) {
    const [data, setData] = useState(null)
    const [said, setSaid] = useState(null)
    const [pick, setPick] = useState({ nick: null, week: null }) // the week by its id, never by place: the list moves every minute
    const refresh = useCallback(async (fresh = false) => {
        const out = await load(fresh)
        if (out.ok) { setData(out); setSaid(null) } else setSaid(out.said || 'Usage did not answer.')
    }, [load])
    useEffect(() => {
        refresh()
        const id = setInterval(() => refresh(), POLL_MS)
        return () => clearInterval(id)
    }, [refresh])
    const now = data?.madeAt
    const login = useMemo(() => data?.logins.find((l) => l.nick === pick.nick) || data?.logins[0], [data, pick.nick])
    const hours = useMemo(() => hoursOf(data?.chats || []), [data])
    if (!data) return <p className="usage-quiet" data-usage-loading="">{said || 'Reading usage from every machine…'}</p>
    if (!login) return <p className="usage-quiet" data-usage-empty="">No plan meter has been read yet.</p>
    const liveIdx = login.weeks.findIndex((w) => w.start <= now && now < (w.end ?? w.reset))
    const picked = pick.week == null ? -1 : login.weeks.findIndex((w) => weekId(w) === pick.week)
    const idx = picked >= 0 ? picked : liveIdx >= 0 ? liveIdx : login.weeks.length - 1
    const week = login.weeks[idx]
    const info = readWeek(week, login.weeks[idx - 1], now)
    return (
        <div className="usage" data-usage-tab="">
            {said ? <p className="monitor-note" role="status" data-usage-said="">{said} Showing the reading of {fmtClock(now)}.</p> : null}
            <Strip logins={data.logins} credits={data.credits} now={now} />
            <div className="usage-body">
                <section className="usage-panel usage-main" data-usage-week="">
                    <div className="usage-main-head">
                        <h4>The week, and where it is going</h4>
                        <div className="usage-picks">
                            <div role="tablist" aria-label="Login">
                                {data.logins.map((l) => <button key={l.nick} type="button" role="tab" aria-selected={l.nick === login.nick} className={`monitor-tab${l.nick === login.nick ? ' is-active' : ''}`} onClick={() => setPick({ nick: l.nick, week: null })}>{l.nick}</button>)}
                            </div>
                            <div role="tablist" aria-label="Week">
                                {login.weeks.slice(-4).map((w) => {
                                    const i = login.weeks.indexOf(w)
                                    return <button key={weekId(w)} type="button" role="tab" aria-selected={i === idx} className={`monitor-tab${i === idx ? ' is-active' : ''}`} onClick={() => setPick({ nick: login.nick, week: weekId(w) })}>{i === liveIdx ? 'This week' : fmtDay(w.start)}</button>
                                })}
                            </div>
                        </div>
                    </div>
                    <WeekChart login={login} weekIdx={idx} now={now} />
                    <dl className="usage-read">
                        <div><dt>Used</dt><dd>{pct(info.used)}</dd></div>
                        <div><dt>Safe pace {info.live ? 'now' : 'at the end'}</dt><dd>{pct(info.pace)}</dd></div>
                        {info.live ? (
                            <>
                                <div className={info.hits ? 'is-over' : ''}><dt>At today’s speed</dt><dd>{info.hits ? `full ${fmtWhen(info.hits)}` : `${pct(info.atReset)} at the reset`}</dd></div>
                                <div><dt>If like last week</dt><dd>{info.likePrev == null ? '—' : `${pct(info.likePrev)} at the reset`}</dd></div>
                                <div><dt>Reset</dt><dd>{fmtWhen(week.reset)}</dd></div>
                            </>
                        ) : (
                            <>
                                <div className={info.overFrom ? 'is-over' : ''}><dt>Over pace from</dt><dd>{info.overFrom ? fmtWhen(info.overFrom) : 'never'}</dd></div>
                                <div><dt>Full at</dt><dd>{info.topAt ? fmtWhen(info.topAt) : 'never'}</dd></div>
                                <div><dt>Ended</dt><dd>{fmtWhen(week.moved ? week.end : week.reset)}{week.moved ? ' (ended early)' : ''}</dd></div>
                            </>
                        )}
                    </dl>
                </section>
                <div className="usage-side">
                    <Warnings logins={data.logins} now={now} />
                    <Credits credits={data.credits} />
                </div>
            </div>
            <div className="usage-pair">
                <DayByDay hours={hours} now={now} />
                <WeeksCompared logins={data.logins} now={now} />
            </div>
            <Chats chats={data.chats} week={week} now={now} machines={data.machines.length} cut={Math.max(0, (data.chatCount || 0) - data.chats.length)} />
            <p className="usage-quiet usage-source" data-usage-source="">
                Read {fmtClock(now)}, again every minute. Machines: {data.machines.map((m) => `${m.name} (${m.chats} chat${m.chats === 1 ? '' : 's'}, ${m.madeAt ? `read ${ago(now - m.madeAt)}` : 'unreadable'})`).join(', ')}.
                Keys and credits checked {fmtClock(data.creditsAt)}.{data.unknownShare > 0.001 ? ` ${(data.unknownShare * 100).toFixed(1)}% of the use has no recorded login.` : ''}
            </p>
        </div>
    )
}
