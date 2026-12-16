import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import MonitorChatTerm from './MonitorChatTerm.jsx'
import { apiBaseUrl } from '../../services/apiClient.js'
import { idleLabel } from './MonitorChats.jsx'
import '../../styles/orchestra.css'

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

const GROUP_TONE = { ask: 'warning', working: 'success', idle: 'muted', done: 'accent' }
const GROUP_LABEL = { ask: 'asks you', working: 'working', idle: 'idle', done: 'finished' }
const LEAD_NAME = 'lead'
const SENT_KEY = 'di.monitor.chats.sent'
const readSent = () => { try { const got = JSON.parse(window.sessionStorage.getItem(SENT_KEY) || '{}'); return got && typeof got === 'object' && !Array.isArray(got) ? got : {} } catch { return {} } }
const POLL_MS = 4000
export const plain = (t) => String(t || '').replace(/^\s*(?:!!|\?\?|\+\+|\.\.|->|==|--)\s*(?:[A-Z]{3,6}\s)?/, '').trim()
export const answerLine = (pick, question) => `${pick} — to your question: ${plain(question)}`
// the chat's open question: the reported ask with its picks, else its first "??" line with Yes / No
// the taps a question gets (12-16, seen on his di and in 99 real "??" lines of 4 days): Yes / No only for a yes-no question;
// "…, or wait?" -> Go on now / Wait; "now or later?" -> Now / Later; any other either/or question and any open question (which,
// what, where …) gets none: it is answered in words (Watch the chat and type). A wrong tap is worse than none.
const YES_NO = /^(?:go|shall|should|do|does|did|is|are|was|were|can|could|will|would|may|might|must|have|has|had|am|want|ready)\b/i
// the question itself: its last sentence without a list number ("1. … Should the fix chat go on?"); a yes-no question may stand
// before a colon ("Is this the direction to build: the jam as nodes …?") or after a lead-in ("A new week started: shall I go on?")
const sentenceOf = (text) => text.split(/(?<=[.!])\s+(?=[A-Z0-9])/).pop().replace(/^\d+[.)]\s*/, '').trim()
export const picksFor = (q) => {
    const text = plain(q)
    if (/,\s*or wait\b/i.test(text)) return ['Go on now', 'Wait']
    if (/\bnow,?\s+or\s+later\b/i.test(text)) return ['Now', 'Later']
    const sentence = sentenceOf(text)
    if (/\bor\b/i.test(sentence) && !/\byes or no\b|\bor not\b/i.test(sentence)) return []
    const parts = sentence.split(/:\s+/)
    return YES_NO.test(parts[0]) || YES_NO.test(parts[parts.length - 1]) ? ['Yes', 'No'] : []
}
// a "??" line that is a question in words (a git status line "?? shots/x.png" is not)
const isAsk = (a) => /^\s*\?\?/.test(a) && /\s/.test(plain(a))
export const questionOf = (row) => {
    if (row?.ask?.question) return { question: row.ask.question, picks: row.ask.picks?.length >= 2 ? row.ask.picks : picksFor(row.ask.question) }
    const q = (row?.asks || []).find(isAsk)
    return q ? { question: q, picks: picksFor(q) } : null
}
const treeOf = (url) => {
    try { return new URL(url).hostname.match(/^([a-z0-9][a-z0-9-]*)\.diiii\.localhost$/)?.[1] || null } catch { return null }
}
const folderLabel = (path) => String(path || '').split('/').filter(Boolean).slice(-1)[0] || path

async function call(path, { method = 'GET', body } = {}) {
    try {
        const res = await fetch(`${apiBaseUrl}${path}`, { method, credentials: 'include', headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined })
        const json = await res.json().catch(() => ({}))
        return { status: res.status, ok: res.ok, ...json }
    } catch {
        return { status: 0, ok: false, error: 'di did not answer' }
    }
}

// why the door is shut, in words: hidden (not this computer's di) or refused (a proxy, another device)
const doorWords = (out) => {
    if (out.status === 404) return 'The chats’ screens open only in your own di on the computer they run on: http://diiii.localhost/ there.'
    if (out.status === 403) return `${out.detail || out.error || 'Refused'} Open http://diiii.localhost/ on this computer to type into the chats.`
    if (out.status === 401) return 'Sign in to your di to see the chats.'
    return `The chats’ screens did not answer (${out.error || `status ${out.status}`}).`
}

// every open question of every chat, the lead's first (owner 12-16 N9867 "so its waiting but where", N9869): one row
// each at the top of the tab, answered with a tap typed into THAT chat. A chat in a terminal window outside tmux is
// listed too, but it can be answered only in its own window (no door types into it).
export const asksOf = ({ chats, rows, own = [], lead = null, host = null }) => {
    const out = []
    for (const c of lead ? [lead, ...chats.filter((x) => x !== lead)] : chats) {
        const ask = questionOf(rowFor(rows, c, host))
        if (ask) out.push({ key: `${c.name}\n${ask.question}`, name: c.name, title: c.title, isLead: c === lead, ask })
    }
    for (const r of own) {
        const ask = questionOf(r)
        if (ask) out.push({ key: `own:${r.id}\n${ask.question}`, name: null, title: r.title, isLead: false, ask })
    }
    return out
}
export const asksWords = (n) => `${n} chat${n === 1 ? ' asks' : 's ask'} you`

function TopAsk({ item, done, busy, stale, watching, onPick, onWatch }) {
    return (
        <li className="orch2-ask orch2-top-ask" data-orch2-top-ask={item.name || 'own'}>
            <span className="orch2-ask-from">
                <span className="orch-label">{item.isLead ? 'lead' : item.name ? 'background' : 'in your terminal'}</span>
                <strong>{item.title}</strong>
            </span>
            <p className="orch2-ask-text">{plain(item.ask.question)}</p>
            {done ? <span className="orch2-sent" data-orch2-sent="" title={`typed into ${item.title}: “${done.line}”`}>typed into {item.title}: <b>{done.pick}</b></span> : stale && item.name ? (
                <span className="monitor-meta" data-orch2-ask-stale="">the chat report is old: Watch it to see whether it still asks</span>
            ) : item.name && !item.ask.picks.length ? (
                <span className="monitor-meta" data-orch2-ask-words="">asked in words: Watch it and type your answer</span>
            ) : item.name ? (
                <span className="orch-picks" role="group" aria-label={`Answer ${item.title}`}>
                    {item.ask.picks.map((p, i) => (
                        <button key={p} type="button" className={`orch-pick${i === 0 ? ' is-first' : ''}`} data-orch-pick={p} disabled={busy}
                            title={`Types “${answerLine(p, item.ask.question)}” into ${item.title}`} onClick={() => onPick(item, p)}>{p}</button>
                    ))}
                </span>
            ) : <span className="monitor-meta">answer it in its own terminal window</span>}
            {item.name ? <button type="button" className={`preferences-inline-action orch-act${watching ? ' is-on' : ''}`} data-orch2-ask-watch={item.name}
                onClick={() => onWatch(item)}>{watching ? 'Watching' : 'Watch'}</button> : null}
        </li>
    )
}

function TypeBox({ name, title, onSent }) {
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
// (review 12-16: a tap now types into the chat, so a title never matches another computer's chat)
export const rowFor = (rows, chat, host = null) => (chat?.sessionId && rows.find((r) => r.id === chat.sessionId))
    || rows.find((r) => r.title === chat?.title && (!host || !r.host || r.host === host)) || null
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

function BgCard({ chat, row, watching, onWatch, onPage, pageOpen, pageReady, onClosed }) {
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
                <span className="monitor-meta">{group === 'working' ? 'working now' : idleLabel(row?.idleMinutes)}{ask ? ' · it asks you: answer at the top' : ''}{note ? ` · ${note}` : ''}</span>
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

function PagePane({ page, onClose }) {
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

function StartChat({ folders, onStarted }) {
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

export default function MonitorOrchestra({ chatsPanel }) {
    const [door, setDoor] = useState({ phase: 'loading', chats: [] })
    const [stacks, setStacks] = useState(null)
    const [watch, setWatch] = useState(null)
    const [page, setPage] = useState(null)
    const [sent, setSent] = useState(readSent)
    const [busy, setBusy] = useState(false)
    const [pickNote, setPickNote] = useState(null)
    const [stackNote, setStackNote] = useState({})
    const [tick, setTick] = useState(0)
    const refresh = useCallback(() => setTick((t) => t + 1), [])
    const leadRef = useRef(null)
    const topRef = useRef(null)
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
    const rowOf = useCallback((chat) => rowFor(rows, chat, door.host), [rows, door.host])
    const lead = leadOf(door.chats)
    // without a lead the big screen shows the chat you picked, else the first that asks you, else the first
    const firstAsking = door.chats.find((c) => rowFor(rows, c, door.host)?.group === 'ask') || door.chats[0] || null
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
    const asks = useMemo(() => asksOf({ chats: door.chats, rows, own, lead, host: door.host }), [door.chats, rows, own, lead, door.host])
    // an answer is remembered only while its question is still in the report (review 12-16): the report drops a question once it
    // was answered, so the same words asked again later get their taps back; kept for the visit, so leaving the tab and coming
    // back before the next report never offers the taps a second time
    const askKeys = asks.map((a) => a.key).join('\u0000')
    useEffect(() => {
        if (door.phase !== 'ok' || chatsPanel?.state === 'stale') return
        const live = new Set(askKeys ? askKeys.split('\u0000') : [])
        setSent((s) => {
            const kept = Object.fromEntries(Object.entries(s).filter(([k]) => live.has(k)))
            return Object.keys(kept).length === Object.keys(s).length ? s : kept
        })
    }, [askKeys, door.phase, chatsPanel?.state])
    useEffect(() => { try { window.sessionStorage.setItem(SENT_KEY, JSON.stringify(sent)) } catch { /* storage blocked: kept in the page */ } }, [sent])
    const stale = chatsPanel?.state === 'stale'
    const openAsks = asks.filter((a) => !sent[a.key])
    const pages = useMemo(() => rows.filter((r) => r.page).map((r) => ({ url: r.page, from: r.title, tree: treeOf(r.page) })), [rows])
    const pagesKey = pages.map((p) => p.url).join('\n')
    const folders = useMemo(() => [...new Set(door.chats.map((c) => c.folder).filter(Boolean))], [door.chats])

    useEffect(() => {
        if (door.phase !== 'ok' || !pages.some((p) => p.tree)) return
        let alive = true
        call('/api/monitor/term/stacks').then((out) => { if (alive) setStacks(out.ok ? out.trees : {}) })
        return () => { alive = false }
    }, [door.phase, pagesKey, tick]) // eslint-disable-line react-hooks/exhaustive-deps -- pagesKey stands for pages

    // the open questions, the lead's screen and the typing box are the one thing this tab is for: on opening,
    // they take the first screen, the questions on top (the Monitor's tiles above stay one scroll up)
    useEffect(() => {
        if (placed.current || door.phase !== 'ok' || !topRef.current) return
        placed.current = true
        topRef.current.scrollIntoView?.({ block: 'start' })
    }, [door.phase])

    const pick = async (item, choice) => {
        if (!item.name) return
        setBusy(true)
        const line = answerLine(choice, item.ask.question)
        const out = await call(`/api/monitor/term/${encodeURIComponent(item.name)}/type`, { method: 'POST', body: { text: line } })
        setBusy(false)
        if (out.ok) { setSent((s) => ({ ...s, [item.key]: { pick: choice, line: out.typed } })); setPickNote(null) } else setPickNote(`not typed into ${item.title}: ${out.error || 'no answer'}`)
    }
    // Watch on an ask: its chat takes the big screen (the lead's own row goes back to the lead), and the screen comes into view
    const watchAsk = (item) => {
        setWatch(item.isLead ? null : item.name)
        leadRef.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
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
        <div className="orch orch2" data-orch="" style={{ '--orch-asks': Math.min(asks.length, 4) }}>
            <div ref={topRef} className={`monitor-hero orch2-hero tone-${openAsks.length ? 'warning' : !lead ? 'muted' : 'success'}`} data-orch-hero={openAsks.length ? 'asks' : lead ? 'lead' : 'no-lead'}>
                <span className="monitor-hero-text">{openAsks.length ? asksWords(openAsks.length) : !lead ? 'No lead chat runs in the background' : 'The lead waits for your word'}</span>
                <span className="monitor-meta">{background.length} chat{background.length === 1 ? '' : 's'} in the background, no windows{own.length ? ` · ${own.length} in your terminal, listed below` : ''}{!lead ? ' · a chat named “lead” would be steered from here' : ''}</span>
                {asks.length ? (
                    <ul className="orch2-top-asks" data-orch2-top-asks="" aria-label="Questions from the chats">
                        {asks.map((a) => <TopAsk key={a.key} item={a} done={sent[a.key]} busy={busy} stale={stale} watching={a.isLead ? shown === lead : shown?.name === a.name}
                            onPick={pick} onWatch={watchAsk} />)}
                    </ul>
                ) : null}
                {pickNote ? <p className="monitor-meta is-down orch2-type-note" role="status">{pickNote}</p> : null}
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
                    <TypeBox key={`type-${shown.name}`} name={shown.name} title={shown === lead ? 'the lead' : shown.title} />
                    {shown === lead && leadRow ? <p className="monitor-meta orch2-status">{[GROUP_LABEL[leadRow.group], leadRow.steps?.total ? `${leadRow.steps.done}/${leadRow.steps.total} steps` : null, leadRow.context ? `${Math.round(leadRow.context / 1000)} k context` : null].filter(Boolean).join(' · ')}</p> : null}
                </section>
                <aside className="orch2-side" data-orch2-side="">
                    <h3 className="orch-lead-head"><span className="orch-label">background</span> {lead ? 'no window, the lead steers them' : 'no window; Watch one to read it and type to it'}</h3>
                    <div className="orch2-bg-list">
                        {background.length ? background.map((c) => {
                            const row = rowOf(c)
                            return (
                                <BgCard key={c.name} chat={c} row={row} watching={shown?.name === c.name} onWatch={() => setWatch(watch === c.name && lead ? null : c.name)}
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
