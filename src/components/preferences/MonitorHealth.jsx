import { ago } from './monitorFormat.js'

// Workflow health: the weekly check of how the owner's chats work (eight numbers, this week against the week
// before; lower is better for each). The server reads the file the weekly check writes (serverXR/src/monitorWorkflowHealth.js)
// or lends the newest one another machine of the account reported (`from`). The worse numbers are named on top in
// plain words and their rows carry the danger edge; no file anywhere = "no data yet".

const changeText = (row) => {
    if (!row.last) return row.this ? 'new' : '0 %'
    const pct = Math.round(((row.this - row.last) / Math.abs(row.last)) * 100)
    return `${pct > 0 ? '+' : ''}${pct} %`
}
const fmt = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1))
const lower = (label) => label.replace(/\s*\(.*\)$/, '').replace(/^(\W*)(\w)/, (m, q, c) => q + c.toLowerCase())

export function healthHeadline(panel) {
    const rows = panel?.rows || []
    const worse = rows.filter((r) => r.verdict === 'RED')
    if (!rows.length) return ''
    if (!worse.length) return `All ${rows.length} numbers are the same or better than last week.`
    return `Worse this week (${worse.length} of ${rows.length}): ${worse.map((r) => lower(r.label)).join(', ')}.`
}

export default function MonitorHealth({ panel }) {
    if (!panel) return <div className="monitor-note" data-health="none">No data yet: no machine has reported the weekly workflow health check.</div>
    if (!panel.ok) return <div className="monitor-note is-down" data-health="error">Unavailable here: {panel.error}</div>
    if (!panel.configured || !panel.rows?.length) {
        return <div className="monitor-note" data-health="none">No data yet: the weekly workflow health check has not written its numbers on any machine of this account.</div>
    }
    const worse = panel.rows.some((r) => r.verdict === 'RED')
    const when = [
        panel.generated ? `checked ${ago(panel.generated, panel.at)}` : null,
        `last ${panel.days || 7} days against the ${panel.days || 7} before`,
        panel.from ? `from ${panel.from}` : null,
        panel.calls ? `${panel.calls.this} calls (${panel.calls.last} the week before)` : null,
        panel.realChats ? `${panel.realChats.this} chats started (${panel.realChats.last})` : null
    ].filter(Boolean).join(' · ')
    return (
        <div className="monitor-health" data-health={worse ? 'red' : 'ok'}>
            <div className={`monitor-health-headline${worse ? ' is-red' : ''}`} data-health-headline="">{healthHeadline(panel)}</div>
            <table className="monitor-health-table">
                <thead>
                    <tr><th scope="col">Number</th><th scope="col">This week</th><th scope="col">Last week</th><th scope="col">Change</th><th scope="col">Verdict</th></tr>
                </thead>
                <tbody>
                    {panel.rows.map((r) => (
                        <tr key={r.id} className={r.verdict === 'RED' ? 'is-red' : r.verdict === 'better' ? 'is-ok' : 'is-same'} data-health-row={r.name} data-verdict={r.verdict}>
                            <th scope="row" title={r.name}>{r.label}</th>
                            <td>{fmt(r.this)}</td>
                            <td>{fmt(r.last)}</td>
                            <td>{changeText(r)}</td>
                            <td className="monitor-health-verdict">{r.verdict}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
            <div className="monitor-meta" data-health-when="">{when}. Lower is better; RED = more than 5 % worse.</div>
        </div>
    )
}
