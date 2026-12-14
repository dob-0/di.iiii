import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import MonitorChatTerm from './MonitorChatTerm.jsx'
import { apiBaseUrl } from '../../services/apiClient.js'
import { idleLabel } from './MonitorChats.jsx'
import '../../styles/orchestra.css'
import MonitorChatsDesk from './MonitorChatsDesk.jsx'

// The Monitor's Chats tab (owner 12-11 N9179 "to easy orchestra the agents"; 12-12 N9201 "i need to lead chat
// there ... the same chat but there", N9209 the others headless in the background "to see what is what",
// N9213 "still cant see where to type", N9217 "buttons not work"): the LEAD chat's own screen inside the
// page, where you read it and type to it; the background chats beside it, each one a tap away.
// Look = sketch 2 (his yes, 12-12). Every button here does what it says, or says why it cannot.
//
// Two sources: the chats' own terminals through the local door (GET /api/monitor/term: tmux sessions on
// the di-chat socket, only on your own di on this computer), and the chats block of the Monitor (state,
// steps, last line, open question, page), matched by the chat's session id (its title only when no id is known).
// 12-14 (N9502 "there are some bags"): only a chat NAMED lead is the lead; without one the page says so. Chats of
// yours that run in a terminal window outside tmux are listed from the report: they cannot be watched or typed to here.

export const GROUP_TONE = { ask: 'warning', working: 'success', idle: 'muted', done: 'accent' }
export const GROUP_LABEL = { ask: 'asks you', working: 'working', idle: 'idle', done: 'finished' }
const LEAD_NAME = 'lead'
const POLL_MS = 4000
export const plain = (t) => String(t || '').replace(/^\s*(?:!!|\?\?|\+\+|\.\.|->|==|--)\s*(?:[A-Z]{3,6}\s)?/, '').trim()
export const answerLine = (pick, question) => `${pick} — to your question: ${plain(question)}`
// the chat's open question: the reported ask with its picks, else its first "??" line with Yes / No
export const questionOf = (row) => {
    if (row?.ask?.question) return { question: row.ask.question, picks: row.ask.picks?.length >= 2 ? row.ask.picks : ['Yes', 'No'] }
    const q = (row?.asks || []).find((a) => /^\s*\?\?/.test(a))
    return q ? { question: q, picks: /,\s*or wait\b/i.test(q) ? ['Go on now', 'Wait'] : ['Yes', 'No'] } : null
}
export const treeOf = (url) => {
    try { return new URL(url).hostname.match(/^([a-z0-9][a-z0-9-]*)\.diiii\.localhost$/)?.[1] || null } catch { return null }
}
export const folderLabel = (path) => String(path || '').split('/').filter(Boolean).slice(-1)[0] || path

export async function call(path, { method = 'GET', body } = {}) {
    try {
        const res = await fetch(`${apiBaseUrl}${path}`, { method, credentials: 'include', headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined })
        const json = await res.json().catch(() => ({}))
        return { status: res.status, ok: res.ok, ...json }
    } catch {
        return { status: 0, ok: false, error: 'di did not answer' }
    }
}

// why the door is shut, in words: hidden (not this computer's di) or refused (a proxy, another device)
export const doorWords = (out) => {
    if (out.status === 404) return 'The chats’ screens open only in your own di on the computer they run on: http://diiii.localhost/ there.'
    if (out.status === 403) return `${out.detail || out.error || 'Refused'} Open http://diiii.localhost/ on this computer to type into the chats.`
    if (out.status === 401) return 'Sign in to your di to see the chats.'
    return `The chats’ screens did not answer (${out.error || `status ${out.status}`}).`
}

function LeadAsks({ ask, sent, busy, onPick }) {
    if (!ask) return null
    const done = sent[ask.question]
    return (
        <div className="orch2-asks" data-orch2-asks="">
            <div className="orch2-ask tone-warning">
                <p className="orch2-ask-text">{plain(ask.question)}</p>
                {done ? <q className="orch2-sent" data-orch2-sent="">typed into the lead: {done}</q> : (
                    <span className="orch-picks" role="group" aria-label="Answer the lead">
                        {ask.picks.map((p, i) => (
                            <button key={p} type="button" className={`orch-pick${i === 0 ? ' is-first' : ''}`} data-orch-pick={p} disabled={busy}
                                title={`Types “${answerLine(p, ask.question)}” into the lead`} onClick={() => onPick(ask.question, p)}>{p}</button>
                        ))}
                    </span>
                )}
            </div>
        </div>
    )
}

export function TypeBox({ name, title, onSent }) {
    const [text, setText] = useState('')
    const [note, setNote] = useState(null)
    const [busy, setBusy] = useState(false)
    const send = async () => {
        const line = text.trim()
        if (!line || busy) return
        setBusy(true)
        const out = await call(`/api/monitor/term/${encodeURIComponent(name)}/type`, { method: 'POST', body: { text: line } })
        setBusy(false)
        if (out.ok) { setText(''); setNote({ ok: true, text: `typed into ${title}` }); onSent?.() } else setNote({ ok: false, text: out.status === 403 || out.status === 404 ? doorWords(out) : `not sent: ${out.error || 'no answer'}` })
    }
    return (
        <form className="orch2-type" data-orch2-type="" onSubmit={(e) => { e.preventDefault(); send() }}>
            <label className="orch2-type-label" htmlFor="orch2-type-input">Type to {title}</label>
            <div className="orch2-type-row">
                <span className="orch2-prompt" aria-hidden="true">❯</span>
                <textarea id="orch2-type-input" className="orch2-input" rows={2} value={text} onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }}
                    placeholder="Enter sends one line" />
                <button type="submit" className="orch-pick is-first orch2-send" disabled={busy || !text.trim()}>{busy ? 'Sending' : 'Send'}</button>
            </div>
            {note ? <p className={`monitor-meta orch2-type-note${note.ok ? '' : ' is-down'}`} data-orch2-type-note={note.ok ? 'ok' : 'down'} role="status">{note.text}</p> : null}
        </form>
    )
}

// the report row of a tmux chat: the same session id, else (an older report or no session file) the same title
export const rowFor = (rows, chat) => (chat?.sessionId && rows.find((r) => r.id === chat.sessionId)) || rows.find((r) => r.title === chat?.title) || null
// the leader: only a chat named "lead" (di-chat's convention); a chat that merely has a watcher is no lead (12-14)
export const leadOf = (chats) => chats.find((c) => c.name === LEAD_NAME) || null
// the chats of this computer the report knows that run in no tmux pane: his own terminal windows
export const terminalRows = (rows, chats, host) => rows.filter((r) => (!host || !r.host || r.host === host) && !chats.some((c) => (c.sessionId && c.sessionId === r.id) || c.title === r.title))

function TerminalCard({ row }) {
    const group = row.group || 'idle'
    const ask = questionOf(row)
    return (
        <article className={`monitor-chat orch-card orch2-bg orch2-own tone-${GROUP_TONE[group] || 'muted'}`} data-orch2-own={row.id}>
            <header className="monitor-chat-head">
                <i className={`monitor-live-square${group === 'working' ? '' : ' is-off'}`} aria-hidden="true" />
                <span className="monitor-chat-title">{row.title}</span>
                <span className="monitor-chat-tag">{GROUP_LABEL[group]}</span>
            </header>
            {ask || row.says ? <p className="monitor-chat-says">{plain(ask?.question || row.says)}</p> : null}
            <footer className="orch-foot">
                <span className="monitor-meta">{group === 'working' ? 'working now' : idleLabel(row.idleMinutes)} · in its own terminal window: read here, type to it there</span>
            </footer>
        </article>
    )
}

function BgCard({ chat, row, watching, onWatch, onPage, pageOpen, pageReady, onClosed, hasLead }) {
    const [confirm, setConfirm] = useState(false)
    const [note, setNote] = useState(null)
    const group = row?.group || 'idle'
    const tone = GROUP_TONE[group] || 'muted'
    const steps = row?.steps
    const ask = questionOf(row)
    const close = async () => {
        setNote('closing…')
        const out = await call(`/api/monitor/term/${encodeURIComponent(chat.name)}/close`, { method: 'POST' })
        setConfirm(false)
        if (out.ok && out.closed) { setNote('closed'); onClosed() } else setNote(out.ok ? out.note : `not closed: ${out.error || 'no answer'}`)
    }
    return (
        <article className={`monitor-chat orch-card orch2-bg tone-${tone}${watching ? ' is-selected' : ''}`} data-orch2-bg={chat.name}>
            <header className="monitor-chat-head">
                <i className={`monitor-live-square${group === 'working' ? '' : ' is-off'}`} aria-hidden="true" />
                <span className="monitor-chat-title">{chat.title}</span>
                <span className="monitor-chat-tag">{row ? GROUP_LABEL[group] : 'no report yet'}</span>
            </header>
            {steps?.total ? (
                <span className="orch-steps">
                    <span className="monitor-chat-bar" role="img" aria-label={`${steps.done} of ${steps.total} steps done`}><i style={{ width: `${Math.round((steps.done * 100) / steps.total)}%` }} /></span>
                    <span className="orch-step-now">{steps.done}/{steps.total} · {steps.open?.[0] || 'all done'}</span>
                </span>
            ) : null}
            {ask || row?.says ? <p className="monitor-chat-says">{plain(ask?.question || row.says)}</p> : null}
            <footer className="orch-foot">
                <span className="monitor-meta">{group === 'working' ? 'working now' : idleLabel(row?.idleMinutes)}{ask ? (hasLead ? ' · its question goes through the lead' : ' · it asks you: Watch it to answer') : ''}{note ? ` · ${note}` : ''}</span>
                <span className="orch-actions">
                    {row?.page && pageReady ? <button type="button" className={`preferences-inline-action orch-act${pageOpen ? ' is-on' : ''}`} data-orch-page={chat.name} onClick={onPage}>{pageOpen ? 'Page shown' : 'Its page'}</button> : null}
                    {group !== 'working' && !confirm ? <button type="button" className="preferences-inline-action orch-act" data-orch-close={chat.name} onClick={() => setConfirm(true)}>Close chat</button> : null}
                    {confirm ? <>
                        <button type="button" className="preferences-inline-action orch-act is-danger" data-orch-close-yes={chat.name} onClick={close}>Yes, close it</button>
                        <button type="button" className="preferences-inline-action orch-act" onClick={() => setConfirm(false)}>Keep</button>
                    </> : null}
                    <button type="button" className={`preferences-inline-action orch-act${watching ? ' is-on' : ''}`} data-orch-watch={chat.name} onClick={onWatch}>{watching ? 'Watching' : 'Watch'}</button>
                </span>
            </footer>
        </article>
    )
}

export function PagePane({ page, onClose }) {
    const [key, setKey] = useState(0)
    return (
        <section className="orch-pane orch2-pane" data-orch-pane={page.url}>
            <header className="orch-pane-head">
                <span className="orch-pane-title"><span className="orch-label">page from {page.from}</span><strong>{page.url}</strong></span>
                <span className="orch-actions">
                    <button type="button" className="preferences-inline-action orch-act" data-orch-reload="" onClick={() => setKey((k) => k + 1)}>Reload</button>
                    <button type="button" className="preferences-inline-action orch-act" data-orch-window="" onClick={() => window.open(page.url, '_blank', 'noopener')}>Own window</button>
                    <button type="button" className="preferences-inline-action orch-act" data-orch-pane-close="" onClick={onClose}>Close</button>
                </span>
            </header>
            <iframe key={key} className="orch-frame" title={`Page from ${page.from}`} src={page.url} />
        </section>
    )
}

export function StartChat({ folders, onStarted }) {
    const [open, setOpen] = useState(false)
    const [name, setName] = useState('')
    const [folder, setFolder] = useState('')
    const [first, setFirst] = useState('')
    const [note, setNote] = useState(null)
    const [busy, setBusy] = useState(false)
    const start = async () => {
        setBusy(true)
        setNote({ ok: true, text: 'starting… (up to a minute)' })
        const out = await call('/api/monitor/term/start', { method: 'POST', body: { name: name.trim(), folder: folder || folders[0], first } })
        setBusy(false)
        if (out.ok) { setNote({ ok: true, text: out.note || `started “${out.chat}” in the background` }); setName(''); setFirst(''); onStarted(out.chat) } else setNote({ ok: false, text: `not started: ${out.error}` })
    }
    return (
        <div className="orch-ready-row orch2-start" data-orch2-start="">
            <span className="orch-ready-text"><strong>New chat</strong><span className="monitor-meta">starts in the background, no window; it shows up here</span></span>
            {!open ? <button type="button" className="preferences-inline-action orch-act" data-orch2-start-open="" onClick={() => setOpen(true)} disabled={!folders.length}
                title={folders.length ? undefined : 'A new chat starts in a folder a chat already uses; none runs now'}>Start</button> : null}
            {open ? (
                <form className="orch2-start-form" onSubmit={(e) => { e.preventDefault(); start() }}>
                    <label>Short name<input className="orch2-field" value={name} onChange={(e) => setName(e.target.value)} placeholder="job-name" pattern="[A-Za-z0-9][A-Za-z0-9_.\-]{0,63}" required /></label>
                    <label>Folder<select className="orch2-field" value={folder || folders[0]} onChange={(e) => setFolder(e.target.value)}>
                        {folders.map((f) => <option key={f} value={f}>{folderLabel(f)}</option>)}
                    </select></label>
                    <label className="is-wide">First message<input className="orch2-field" value={first} onChange={(e) => setFirst(e.target.value)} placeholder="Read the handover … and do it" /></label>
                    <span className="orch-actions">
                        <button type="submit" className="orch-pick is-first" disabled={busy || !name.trim()} data-orch2-start-go="">Start it</button>
                        <button type="button" className="preferences-inline-action orch-act" onClick={() => { setOpen(false); setNote(null) }}>Cancel</button>
                    </span>
                </form>
            ) : null}
            {note ? <p className={`monitor-meta orch2-type-note${note.ok ? '' : ' is-down'}`} role="status">{note.text}</p> : null}
        </div>
    )
}

function ChatsCards({ chatsPanel, onLook }) {
    const [door, setDoor] = useState({ phase: 'loading', chats: [] })
    const [stacks, setStacks] = useState(null)
    const [watch, setWatch] = useState(null)
    const [page, setPage] = useState(null)
    const [sent, setSent] = useState({})
    const [busy, setBusy] = useState(false)
    const [pickNote, setPickNote] = useState(null)
    const [stackNote, setStackNote] = useState({})
    const [tick, setTick] = useState(0)
    const refresh = useCallback(() => setTick((t) => t + 1), [])
    const leadRef = useRef(null)
    const placed = useRef(false)

    useEffect(() => {
        let alive = true
        const load = async () => {
            const out = await call('/api/monitor/term')
            if (!alive) return
            setDoor(out.ok ? { phase: 'ok', chats: out.chats || [], host: out.host || null } : { phase: 'shut', chats: [], words: doorWords(out) })
        }
        load()
        const timer = setInterval(load, POLL_MS)
        return () => { alive = false; clearInterval(timer) }
    }, [tick])

    const rows = useMemo(() => chatsPanel?.rows || [], [chatsPanel])
    const rowOf = useCallback((chat) => rowFor(rows, chat), [rows])
    const lead = leadOf(door.chats)
    // without a lead the big screen shows the chat you picked, else the first that asks you, else the first
    const firstAsking = door.chats.find((c) => rowFor(rows, c)?.group === 'ask') || door.chats[0] || null
    const shown = (watch && door.chats.find((c) => c.name === watch)) || lead || firstAsking
    const background = door.chats.filter((c) => c !== lead)
    const own = useMemo(() => terminalRows(rows, door.chats, door.host), [rows, door.chats, door.host])
    // with no lead the automatic pick is pinned once (review 12-14): a poll where another chat starts asking must not swap the
    // screen and the typing box under his hands; it moves again only when the pinned chat is gone
    const autoName = !lead && firstAsking ? firstAsking.name : null
    const watchGone = Boolean(watch) && door.phase === 'ok' && !door.chats.some((c) => c.name === watch)
    useEffect(() => {
        if (door.phase !== 'ok') return
        if (watchGone) setWatch(null)
        else if (!watch && autoName) setWatch(autoName)
    }, [door.phase, watch, watchGone, autoName])
    const leadAsk = lead ? questionOf(rowOf(lead)) : null
    const openAsk = leadAsk && !sent[leadAsk.question] ? leadAsk : null
    const pages = useMemo(() => rows.filter((r) => r.page).map((r) => ({ url: r.page, from: r.title, tree: treeOf(r.page) })), [rows])
    const pagesKey = pages.map((p) => p.url).join('\n')
    const folders = useMemo(() => [...new Set(door.chats.map((c) => c.folder).filter(Boolean))], [door.chats])

    useEffect(() => {
        if (door.phase !== 'ok' || !pages.some((p) => p.tree)) return
        let alive = true
        call('/api/monitor/term/stacks').then((out) => { if (alive) setStacks(out.ok ? out.trees : {}) })
        return () => { alive = false }
    }, [door.phase, pagesKey, tick]) // eslint-disable-line react-hooks/exhaustive-deps -- pagesKey stands for pages

    // the lead's screen, its question and the typing box are the one thing this tab is for: on opening,
    // they take the first screen (the Monitor's tiles above stay one scroll up)
    useEffect(() => {
        if (placed.current || door.phase !== 'ok' || !leadRef.current) return
        placed.current = true
        leadRef.current.scrollIntoView?.({ block: 'start' })
    }, [door.phase])

    const pick = async (question, choice) => {
        if (!lead) return
        setBusy(true)
        const line = answerLine(choice, question)
        const out = await call(`/api/monitor/term/${encodeURIComponent(lead.name)}/type`, { method: 'POST', body: { text: line } })
        setBusy(false)
        if (out.ok) { setSent((s) => ({ ...s, [question]: `“${out.typed}”` })); setPickNote(null) } else setPickNote(`not typed: ${out.error || 'no answer'}`)
    }
    const startStack = async (tree) => {
        setStackNote((n) => ({ ...n, [tree]: 'starting…' }))
        const out = await call(`/api/monitor/term/stacks/${encodeURIComponent(tree)}/up`, { method: 'POST' })
        setStackNote((n) => ({ ...n, [tree]: out.ok ? 'running' : `not started: ${out.error}` }))
        refresh()
    }
    // a page shows only when its stack is known to be up (N9199: never a dead frame); unknown says so
    const stackState = (p) => {
        if (!p.tree || stackNote[p.tree] === 'running') return 'up'
        if (stacks === null) return 'checking'
        if (!stacks[p.tree]) return 'unknown'
        return stacks[p.tree].up ? 'up' : 'stopped'
    }
    const stackUp = (p) => stackState(p) === 'up'
    const STACK_WORDS = { checking: 'checking whether its dev stack runs…', unknown: 'di-dev does not list this stack, so nothing to show', stopped: 'its dev stack is stopped, so nothing to show' }
    const openPage = (p) => setPage(page?.url === p.url ? null : p)
    const leadRow = lead ? rowOf(lead) : null

    if (door.phase === 'loading') return <p className="monitor-note" data-orch="loading">Looking for the chats…</p>
    if (door.phase === 'shut') return <p className="monitor-note is-down" data-orch="shut">{door.words}</p>
    const ownList = own.length ? (
        <section className="orch2-own-list" data-orch2-own-list="">
            <h3 className="orch-lead-head"><span className="orch-label">in your terminal</span> {own.length} chat{own.length === 1 ? '' : 's'} outside tmux: listed from the report, not watched or typed to here</h3>
            <div className="orch2-bg-list">{own.map((r) => <TerminalCard key={r.id} row={r} />)}</div>
        </section>
    ) : null
    if (!shown) {
        return (
            <div className="orch orch2" data-orch="empty">
                <p className="monitor-note">No chat runs in the background on this computer. A chat started with di-chat shows up here.</p>
                {ownList}
            </div>
        )
    }
    return (
        <div className="orch orch2" data-orch="">
            <div className={`monitor-hero tone-${!lead ? 'muted' : openAsk ? 'warning' : 'success'}`} data-orch-hero={lead ? 'lead' : 'no-lead'}>
                <span className="monitor-hero-text">{!lead ? 'No lead chat runs in the background' : openAsk ? 'The lead asks you 1 thing' : 'The lead waits for your word'}</span>
                <span className="monitor-meta">{background.length} chat{background.length === 1 ? '' : 's'} in the background, no windows{own.length ? ` · ${own.length} in your terminal, listed below` : ''}{!lead ? ' · a chat named “lead” would be steered from here' : ''}</span>
                {onLook ? <button type="button" className="preferences-inline-action orch-act" data-orch-look="desk" onClick={() => onLook('desk')}>New look</button> : null}
            </div>
            <div className="orch2-body">
                <section ref={leadRef} className={`orch2-lead tone-${lead && shown === lead ? 'warning' : 'accent'}`} data-orch2-lead={shown.name}>
                    <header className="orch2-lead-head">
                        <i className="monitor-live-square" aria-hidden="true" />
                        <span className="orch-label">{shown === lead ? 'lead chat' : 'watching'}</span>
                        <strong className="orch2-lead-title">{shown.title}</strong>
                        <span className="monitor-meta">{shown === lead ? 'live · the same chat as in its terminal' : 'a background chat, live; what you type goes to it'}</span>
                        {lead && shown !== lead ? <button type="button" className="preferences-inline-action orch-act" data-orch2-back="" onClick={() => setWatch(null)}>Back to the lead</button> : null}
                    </header>
                    <MonitorChatTerm key={shown.name} name={shown.name} title={shown.title} onEnded={refresh} />
                    {shown === lead ? <LeadAsks ask={leadAsk} sent={sent} busy={busy} onPick={pick} /> : null}
                    {pickNote ? <p className="monitor-meta is-down orch2-type-note" role="status">{pickNote}</p> : null}
                    <TypeBox key={`type-${shown.name}`} name={shown.name} title={shown === lead ? 'the lead' : shown.title} />
                    {shown === lead && leadRow ? <p className="monitor-meta orch2-status">{[GROUP_LABEL[leadRow.group], leadRow.steps?.total ? `${leadRow.steps.done}/${leadRow.steps.total} steps` : null, leadRow.context ? `${Math.round(leadRow.context / 1000)} k context` : null].filter(Boolean).join(' · ')}</p> : null}
                </section>
                <aside className="orch2-side" data-orch2-side="">
                    <h3 className="orch-lead-head"><span className="orch-label">background</span> {lead ? 'no window, the lead steers them' : 'no window; Watch one to read it and type to it'}</h3>
                    <div className="orch2-bg-list">
                        {background.length ? background.map((c) => {
                            const row = rowOf(c)
                            return (
                                <BgCard key={c.name} chat={c} row={row} hasLead={Boolean(lead)} watching={shown?.name === c.name} onWatch={() => setWatch(watch === c.name && lead ? null : c.name)}
                                    pageOpen={Boolean(row?.page && page?.url === row.page)} pageReady={Boolean(row?.page) && stackUp({ tree: treeOf(row.page) })} onPage={() => openPage({ url: row.page, from: c.title, tree: treeOf(row.page) })}
                                    onClosed={() => { if (watch === c.name) setWatch(null); refresh() }} />
                            )
                        }) : <p className="monitor-meta">No other chat runs now.</p>}
                    </div>
                    {pages.length ? <>
                        <h3 className="orch-lead-head"><span className="orch-label">pages</span> from the chats</h3>
                        {pages.map((p) => (
                            <div key={p.url} className={`orch-ready-row orch2-page${stackUp(p) ? '' : ' is-stopped'}`} data-orch2-page={stackUp(p) ? 'up' : 'stopped'}>
                                <span className="orch-ready-text"><strong>{p.from}</strong>
                                    <span className="monitor-meta">{stackNote[p.tree] || (stackUp(p) ? p.url : STACK_WORDS[stackState(p)])}</span></span>
                                {stackUp(p)
                                    ? <button type="button" className={`preferences-inline-action orch-act${page?.url === p.url ? ' is-on' : ''}`} onClick={() => openPage(p)}>{page?.url === p.url ? 'Shown' : 'Show'}</button>
                                    : stackState(p) === 'stopped' ? <button type="button" className="preferences-inline-action orch-act" data-orch2-stack-up={p.tree} disabled={stackNote[p.tree] === 'starting…'} onClick={() => startStack(p.tree)}>Start it</button> : null}
                            </div>
                        ))}
                    </> : null}
                    {ownList}
                    <StartChat folders={folders} onStarted={refresh} />
                </aside>
            </div>
            {page && stackUp(page) ? <PagePane page={page} onClose={() => setPage(null)} /> : null}
        </div>
    )
}

// 12-14 (N9511 "rearrange and reorganize ... cool and minimalistic"): the new look is the chats desk; the card look
// above stays as a mode (rule A3), one tap away, remembered on this device
const LOOK_KEY = 'di.monitor.chats.look'
export default function MonitorOrchestra({ chatsPanel }) {
    const [look, setLook] = useState(() => { try { return localStorage.getItem(LOOK_KEY) || 'desk' } catch { return 'desk' } })
    const pick = (l) => { setLook(l); try { localStorage.setItem(LOOK_KEY, l) } catch { /* private window */ } }
    return look === 'cards' ? <ChatsCards chatsPanel={chatsPanel} onLook={pick} /> : <MonitorChatsDesk chatsPanel={chatsPanel} onLook={pick} />
}
