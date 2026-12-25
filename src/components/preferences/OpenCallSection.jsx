import { useCallback, useEffect, useState } from 'react'
import { deleteOpenCallApplication, listOpenCallApplications, listOpenCalls, updateOpenCallApplication } from '../../services/openCallApi.js'
import { MetricCard, ModuleSection } from './PreferencesShared.jsx'

const OPEN_CALLS = [
    { id: 'beyond_form', label: 'Beyond Form — Gyumri Art Week' }
]

const STATUSES = ['new', 'shortlist', 'accepted', 'declined']
const BADGE_TONES = { new: '', shortlist: ' warning', accepted: ' success', declined: ' muted' }

// payload keys the beyond_form form submits, in review-friendly order
const PAYLOAD_LABELS = [
    ['dob', 'Date of birth'],
    ['about', 'About'],
    ['why', 'Why participate'],
    ['theme', 'On the theme'],
    ['idea', 'Idea'],
    ['experience', 'Experience'],
    ['portfolio', 'Portfolio'],
    ['expect', 'Expectations'],
    ['days', 'All three days'],
    ['laptop', 'Laptop']
]

const KNOWN_KEYS = new Set(PAYLOAD_LABELS.map(([key]) => key))

// A submission can carry small pictures. Only an inline raster image is ever
// drawn; any other text stays text.
const PICTURE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/
const isPicture = (value) => typeof value === 'string' && PICTURE.test(value)
export const picturesOf = (value) => (Array.isArray(value) ? value : [value]).filter(isPicture)

export const readable = (value) => {
    if (value === null || value === undefined || value === '') return ''
    if (isPicture(value)) return ''
    if (Array.isArray(value)) return value.map(readable).filter(Boolean).join('; ')
    if (typeof value === 'object') {
        return Object.entries(value).map(([key, inner]) => [key, readable(inner)])
            .filter(([, text]) => text).map(([key, text]) => `${key}: ${text}`).join(', ')
    }
    return String(value)
}

// The labelled fields first, in review order, then whatever else this call asks.
export const fieldsOf = (payload = {}) => [
    ...PAYLOAD_LABELS,
    ...Object.keys(payload).filter((key) => !KNOWN_KEYS.has(key)).map((key) => [key, key])
]

// CSV formula injection: a spreadsheet app treats a cell starting with
// =/+/-/@ (or tab/CR, which can smuggle a leading one past casual review)
// as a formula, not text — a public submission field opened straight into
// Excel/Sheets could run attacker-controlled logic. Prefixing with a
// leading apostrophe is the standard mitigation; spreadsheet apps render
// it as plain text and drop the mark, csvEscape's own quoting handles the
// rest for text apps.
const FORMULA_INJECTION_PREFIX = /^(?:[\t\r\n]|\s*[=+\-@＝＋－＠])/
const csvEscape = (value) => {
    let text = String(value ?? '')
    if (FORMULA_INJECTION_PREFIX.test(text)) text = `'${text}`
    return `"${text.replace(/"/g, '""')}"`
}

export const buildCsv = (applications) => {
    const payloadKeys = [...new Set(applications.flatMap((app) => fieldsOf(app.payload).map(([key]) => key)))]
    const header = ['id', 'created', 'status', 'name', 'email', 'phone', 'city', ...payloadKeys, 'notes']
    const rows = applications.map((app) => [
        app.id,
        new Date(app.createdAt).toISOString(),
        app.status,
        app.name,
        app.email,
        app.phone,
        app.city,
        ...payloadKeys.map((key) => (Object.hasOwn(app.payload || {}, key) ? readable(app.payload[key]) : '')),
        app.notes
    ].map(csvEscape).join(','))
    return [header.map(csvEscape).join(','), ...rows].join('\n')
}

function ApplicationRow({ app, busy, onSetStatus, onSaveNotes, onDelete }) {
    const [open, setOpen] = useState(false)
    const [notesDraft, setNotesDraft] = useState(app.notes)

    return (
        <div className="preferences-space-row">
            <div className="preferences-space-top">
                <button
                    type="button"
                    className="preferences-inline-action"
                    onClick={() => setOpen((v) => !v)}
                >
                    {open ? '▾' : '▸'} {app.name}
                </button>
                <div className="preferences-space-flags">
                    <span className={`preferences-badge${BADGE_TONES[app.status] || ''}`}>{app.status}</span>
                    {STATUSES.filter((s) => s !== app.status).map((s) => (
                        <button
                            key={s}
                            type="button"
                            className="preferences-inline-action"
                            disabled={busy}
                            onClick={() => onSetStatus(app, s)}
                        >
                            → {s}
                        </button>
                    ))}
                    <button
                        type="button"
                        className="preferences-inline-action warning"
                        disabled={busy}
                        onClick={() => onDelete(app)}
                    >
                        Delete
                    </button>
                </div>
            </div>
            <div className="preferences-space-meta mono">
                {[app.email, app.phone, app.city, new Date(app.createdAt).toLocaleString()].filter(Boolean).join(' · ')}
            </div>
            {open && (
                <div className="preferences-space-meta">
                    {fieldsOf(app.payload).map(([key, label]) => {
                        const value = app.payload?.[key]
                        const text = readable(value)
                        const pictures = picturesOf(value)
                        if (!text && !pictures.length) return null
                        return (
                            <div key={key} style={{ marginBottom: '0.4rem' }}>
                                <strong>{label}:</strong> {text}
                                {pictures.length > 0 && (
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginTop: '0.4rem' }}>
                                        {pictures.map((src, i) => <img key={i} src={src} alt={`${label} ${i + 1}`} style={{ maxWidth: '100%' }} />)}
                                    </div>
                                )}
                            </div>
                        )
                    })}
                    <div className="preferences-inline-form">
                        <input
                            className="preferences-input"
                            placeholder="Review notes"
                            value={notesDraft}
                            onChange={(e) => setNotesDraft(e.target.value)}
                        />
                        <button
                            type="button"
                            className="toggle-button"
                            disabled={busy || notesDraft === app.notes}
                            onClick={() => onSaveNotes(app, notesDraft)}
                        >
                            Save notes
                        </button>
                    </div>
                </div>
            )}
        </div>
    )
}

export default function OpenCallSection() {
    const [calls, setCalls] = useState(OPEN_CALLS)
    const [callId, setCallId] = useState(OPEN_CALLS[0].id)
    const [applications, setApplications] = useState(null) // null = loading
    const [filter, setFilter] = useState('')
    const [error, setError] = useState('')
    const [busyId, setBusyId] = useState(null)

    const load = useCallback(async () => {
        try {
            setApplications(await listOpenCallApplications(callId))
            setError('')
        } catch (e) {
            setApplications([])
            setError(e.message || 'Failed to load applications (admin sign-in required).')
        }
    }, [callId])

    useEffect(() => { load() }, [load])

    useEffect(() => {
        listOpenCalls()
            .then((found) => setCalls([
                ...OPEN_CALLS.map((known) => ({ ...known, ...found.find((c) => c.callId === known.id) })),
                ...found.filter((c) => !OPEN_CALLS.some((known) => known.id === c.callId))
                    .map((c) => ({ ...c, id: c.callId, label: c.callId }))
            ]))
            .catch((e) => setError(e.message || 'Failed to load the list of calls.'))
    }, [])

    const choose = (id) => {
        if (id === callId) return
        setApplications(null)
        setFilter('')
        setCallId(id)
    }

    const patch = async (app, patchBody) => {
        setBusyId(app.id); setError('')
        try {
            const updated = await updateOpenCallApplication(callId, app.id, patchBody)
            setApplications((prev) => prev ? prev.map((a) => (a.id === app.id ? { ...a, ...updated } : a)) : prev)
        } catch (e) {
            setError(e.message || 'Update failed.')
        } finally {
            setBusyId(null)
        }
    }

    const remove = async (app) => {
        if (!window.confirm(`Delete application from "${app.name}" (${app.email})? This cannot be undone.`)) return
        setBusyId(app.id); setError('')
        try {
            await deleteOpenCallApplication(callId, app.id)
            setApplications((prev) => prev ? prev.filter((a) => a.id !== app.id) : prev)
        } catch (e) {
            setError(e.message || 'Delete failed.')
        } finally {
            setBusyId(null)
        }
    }

    const exportCsv = () => {
        const blob = new Blob([buildCsv(applications || [])], { type: 'text/csv;charset=utf-8' })
        const link = document.createElement('a')
        link.href = URL.createObjectURL(blob)
        link.download = `${callId}-applications.csv`
        link.click()
        URL.revokeObjectURL(link.href)
    }

    const visible = (applications || []).filter((a) => !filter || a.status === filter)
    const counts = STATUSES.reduce((acc, s) => ({ ...acc, [s]: (applications || []).filter((a) => a.status === s).length }), {})
    const call = calls.find((c) => c.id === callId)

    return (
        <ModuleSection
            title={call?.label || callId}
            subtitle={applications === null ? 'Loading…' : `${applications.length} application${applications.length === 1 ? '' : 's'}`}
            actions={
                <button type="button" className="toggle-button" onClick={exportCsv} disabled={!applications?.length}>
                    Export CSV
                </button>
            }
        >
            {calls.length > 1 && (
                <div className="preferences-command-grid" role="group" aria-label="Calls">
                    {calls.map((c) => (
                        <button
                            key={c.id}
                            type="button"
                            className={`toggle-button${c.id === callId ? ' active' : ''}`}
                            aria-pressed={c.id === callId}
                            onClick={() => choose(c.id)}
                        >
                            {c.label}{c.fresh ? ` (${c.fresh} new)` : ''}
                        </button>
                    ))}
                </div>
            )}
            <div className="preferences-status-grid">
                <MetricCard label="New" value={counts.new || 0} tone={counts.new ? 'accent' : 'default'} />
                <MetricCard label="Shortlist" value={counts.shortlist || 0} tone="warning" />
                <MetricCard label="Accepted" value={counts.accepted || 0} tone="success" />
                <MetricCard label="Declined" value={counts.declined || 0} />
            </div>
            <div className="preferences-filter-row" role="group" aria-label="Filter the list">
                <button type="button" className={`toggle-button${filter === '' ? ' active' : ''}`} onClick={() => setFilter('')}>
                    All
                </button>
                {STATUSES.map((s) => (
                    <button
                        key={s}
                        type="button"
                        className={`toggle-button${filter === s ? ' active' : ''}`}
                        onClick={() => setFilter(s)}
                    >
                        {s}
                    </button>
                ))}
            </div>
            <div className="preferences-space-list" style={{ overflowWrap: 'anywhere' }}>
                {visible.map((app) => (
                    <ApplicationRow
                        key={app.id}
                        app={app}
                        busy={busyId === app.id}
                        onSetStatus={(a, status) => patch(a, { status })}
                        onSaveNotes={(a, notes) => patch(a, { notes })}
                        onDelete={remove}
                    />
                ))}
                {applications !== null && visible.length === 0 && !error && (
                    <div className="preferences-space-row"><div className="preferences-empty">No applications yet.</div></div>
                )}
            </div>
            {error && <div className="preferences-empty">{error}</div>}
        </ModuleSection>
    )
}
