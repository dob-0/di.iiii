import { ago } from './monitorFormat.js'

// The brain on the Machines card (owner N9812, N9896, N9899): where memory, rules, tools, his words, the HANDOVER files, the open threads list, the backup and the chats on the main server
// live and how fresh each is, measured on the main server by di-brain-status (di-atlas tools/brain-status), never a
// mirror's file times. A portable machine that is off is "off", not an error (rules B16). Reading only: no row opens anything.
const TONE = { ok: 'success', off: 'muted', late: 'warning', bad: 'danger' }

export default function MonitorBrain({ brain }) {
    // no di-brain-status on this machine: the card shows nothing of it
    if (!brain || (brain.ok && !brain.configured)) return null
    const rows = Array.isArray(brain.rows) ? brain.rows : []
    return (
        <div className="monitor-group monitor-brain" data-brain={!brain.ok ? 'down' : brain.checking ? 'checking' : 'ok'}>
            <div className="monitor-group-title">
                Brain · where your work lives and how fresh{brain.ok && brain.hub ? ` · measured on ${brain.hub}${brain.measuredAt ? ` ${ago(brain.measuredAt, brain.at)}` : ''}` : ''}
            </div>
            {!brain.ok ? <div className="monitor-note is-down">The brain was not read: {brain.error}</div> : null}
            {brain.checking ? <div className="monitor-note">Checking the brain now: it appears in a moment.</div> : null}
            {brain.ok && brain.refreshError ? <div className="monitor-note is-down">Shown from the last good check; the latest one failed: {brain.refreshError}</div> : null}
            {/* one grid, machines first, then the parts: two grids left two half-empty rows at most widths (fit walk 12-16) */}
            <div className="monitor-grid">
                {[...rows.filter((r) => r.group === 'machine'), ...rows.filter((r) => r.group !== 'machine')].map((r) => (
                    <div key={r.id} className={`monitor-row is-static tone-${TONE[r.state] || 'danger'}`} data-brain-row={r.id} data-brain-group={r.group} data-brain-state={r.state} title={r.text}>
                        <span className="monitor-name">{r.name}</span>
                        <span className="monitor-meta">{r.text}</span>
                    </div>
                ))}
            </div>
        </div>
    )
}
