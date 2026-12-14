import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import MonitorChatTerm from './MonitorChatTerm.jsx'
import { idleLabel } from './MonitorChats.jsx'
import {
    GROUP_LABEL, GROUP_TONE, PagePane, StartChat, TypeBox, answerLine, call, doorWords, leadOf, plain, questionOf, rowFor, terminalRows, treeOf
} from './MonitorOrchestra.jsx'

// The Chats tab, new look (owner 12-14 N9511: "i dont understand what is what ... make it in our style cool and
// minimalistic that i can easy work"). One list of every chat on the left, grouped by what it needs from you;
// the chat you picked fills the rest: its name and state, its question as taps, its live screen, the box to type.
// Actions live once, on the picked chat, never repeated on every card. The card look stays a tap away (A3).

const POLL_MS = 4000
const GROUPS = [
    { key: 'ask', label: 'Asks you' },
    { key: 'working', label: 'Working' },
    { key: 'idle', label: 'Idle' },
    { key: 'done', label: 'Finished' }
]
const STACK_WORDS = { checking: 'checking its dev stack…', unknown: 'di-dev does not list it', stopped: 'its dev stack is stopped' }

// one short line under a chat's name: what it does now, or how long it has been quiet
const rowLine = (row) => {
    if (!row) return 'no report yet'
    const steps = row.steps?.total ? `${row.steps.done}/${row.steps.total} · ${row.steps.open?.[0] || 'all done'}` : null
    if (row.group === 'working') return steps || 'working now'
    return [steps, idleLabel(row.idleMinutes)].filter(Boolean).join(' · ')
}

function Row({ title, row, tag, selected, onPick, data }) {
    const group = row?.group || 'idle'
    return (
        <li>
            <button type="button" className={`orch3-row tone-${GROUP_TONE[group] || 'muted'}${selected ? ' is-selected' : ''}`} aria-pressed={selected} onClick={onPick} {...data}>
                <i className={`monitor-live-square${group === 'working' ? '' : ' is-off'}`} aria-hidden="true" />
                <span className="orch3-row-text">
                    <span className="orch3-row-title">{title}</span>
                    <span className="orch3-row-line">{rowLine(row)}</span>
                </span>
                {tag ? <span className="orch3-row-tag">{tag}</span> : null}
            </button>
        </li>
    )
}

function Taps({ ask, sent, busy, onPick, target, why = 'its question goes through the lead' }) {
    if (!ask) return null
    const done = sent[ask.question]
    return (
        <div className="orch3-ask tone-warning" data-orch2-asks="">
            <p className="orch3-ask-text">{plain(ask.question)}</p>
            {done ? <q className="orch2-sent" data-orch2-sent="">typed into {target}: {done}</q> : onPick ? (
                <span className="orch-picks" role="group" aria-label={`Answer ${target}`}>
                    {ask.picks.map((p, i) => (
                        <button key={p} type="button" className={`orch-pick${i === 0 ? ' is-first' : ''}`} data-orch-pick={p} disabled={busy}
                            title={`Types “${answerLine(p, ask.question)}” into ${target}`} onClick={() => onPick(ask.question, p)}>{p}</button>
                    ))}
                </span>
            ) : <span className="monitor-meta">{why}</span>}
        </div>
    )
}

function Head({ title, row, tag, children }) {
    const group = row?.group || 'idle'
    const steps = row?.steps
    return (
        <header className="orch3-head">
            <div className="orch3-head-top">
                <i className={`monitor-live-square${group === 'working' ? '' : ' is-off'}`} aria-hidden="true" />
                <h3 className="orch3-title">{title}</h3>
                <span className={`orch3-tag tone-${GROUP_TONE[group] || 'muted'}`}>{tag || (row ? GROUP_LABEL[group] : 'no report yet')}</span>
                <span className="orch-actions orch3-actions">{children}</span>
            </div>
            <div className="orch3-head-sub monitor-meta">
                {steps?.total ? <span className="monitor-chat-bar" role="img" aria-label={`${steps.done} of ${steps.total} steps done`}><i style={{ width: `${Math.round((steps.done * 100) / steps.total)}%` }} /></span> : null}
                <span>{[rowLine(row), row?.context ? `${Math.round(row.context / 1000)} k context` : null].filter(Boolean).join(' · ')}</span>
            </div>
        </header>
    )
}

export default function MonitorChatsDesk({ chatsPanel, onLook }) {
    const [door, setDoor] = useState({ phase: 'loading', chats: [] })
    const [stacks, setStacks] = useState(null)
    const [watch, setWatch] = useState(null)
    const [ownPick, setOwnPick] = useState(null)
    const [page, setPage] = useState(null)
    const [sent, setSent] = useState({})
    const [busy, setBusy] = useState(false)
    const [note, setNote] = useState(null)
    const [confirm, setConfirm] = useState(false)
    const [stackNote, setStackNote] = useState({})
    const [tick, setTick] = useState(0)
    const refresh = useCallback(() => setTick((t) => t + 1), [])
    const bodyRef = useRef(null)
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
    const firstAsking = door.chats.find((c) => rowFor(rows, c)?.group === 'ask') || door.chats[0] || null
    const shown = (watch && door.chats.find((c) => c.name === watch)) || lead || firstAsking
    const others = door.chats.filter((c) => c !== lead)
    const own = useMemo(() => terminalRows(rows, door.chats, door.host), [rows, door.chats, door.host])
    const ownShown = ownPick ? own.find((r) => r.id === ownPick) || null : null
    // the automatic pick is pinned once (review 12-14): a poll where another chat starts asking never swaps the screen
    const autoName = !lead && firstAsking ? firstAsking.name : null
    const watchGone = Boolean(watch) && door.phase === 'ok' && !door.chats.some((c) => c.name === watch)
    useEffect(() => {
        if (door.phase !== 'ok') return
        if (watchGone) setWatch(null)
        else if (!watch && autoName) setWatch(autoName)
    }, [door.phase, watch, watchGone, autoName])
    useEffect(() => { setConfirm(false); setNote(null) }, [shown?.name, ownPick])

    const pages = useMemo(() => rows.filter((r) => r.page).map((r) => ({ url: r.page, from: r.title, tree: treeOf(r.page) })), [rows])
    const pagesKey = pages.map((p) => p.url).join('\n')
    const folders = useMemo(() => [...new Set(door.chats.map((c) => c.folder).filter(Boolean))], [door.chats])
    useEffect(() => {
        if (door.phase !== 'ok' || !pages.some((p) => p.tree)) return
        let alive = true
        call('/api/monitor/term/stacks').then((out) => { if (alive) setStacks(out.ok ? out.trees : {}) })
        return () => { alive = false }
    }, [door.phase, pagesKey, tick]) // eslint-disable-line react-hooks/exhaustive-deps -- pagesKey stands for pages
    // on opening, the list and the picked chat take the first screen (the Monitor's tiles stay one scroll up)
    useEffect(() => {
        if (placed.current || door.phase !== 'ok' || !bodyRef.current) return
        placed.current = true
        bodyRef.current.scrollIntoView?.({ block: 'start' })
    }, [door.phase])

    const stackState = (p) => {
        if (!p.tree || stackNote[p.tree] === 'running') return 'up'
        if (stacks === null) return 'checking'
        if (!stacks[p.tree]) return 'unknown'
        return stacks[p.tree].up ? 'up' : 'stopped'
    }
    const stackUp = (p) => stackState(p) === 'up'
    const startStack = async (tree) => {
        setStackNote((n) => ({ ...n, [tree]: 'starting…' }))
        const out = await call(`/api/monitor/term/stacks/${encodeURIComponent(tree)}/up`, { method: 'POST' })
        setStackNote((n) => ({ ...n, [tree]: out.ok ? 'running' : `not started: ${out.error}` }))
        refresh()
    }
    const openPage = (p) => setPage(page?.url === p.url ? null : p)
    const pickChat = (name) => { setOwnPick(null); setWatch(name) }
    const answer = async (question, choice) => {
        if (!shown) return
        setBusy(true)
        const out = await call(`/api/monitor/term/${encodeURIComponent(shown.name)}/type`, { method: 'POST', body: { text: answerLine(choice, question) } })
        setBusy(false)
        if (out.ok) { setSent((s) => ({ ...s, [question]: `“${out.typed}”` })); setNote(null) } else setNote(`not typed: ${out.error || 'no answer'}`)
    }
    const close = async () => {
        const name = shown.name
        setNote('closing…')
        const out = await call(`/api/monitor/term/${encodeURIComponent(name)}/close`, { method: 'POST' })
        setConfirm(false)
        if (out.ok && out.closed) { setNote(null); setWatch(null); refresh() } else setNote(out.ok ? out.note : `not closed: ${out.error || 'no answer'}`)
    }

    if (door.phase === 'loading') return <p className="monitor-note" data-orch="loading">Looking for the chats…</p>
    if (door.phase === 'shut') return <p className="monitor-note is-down" data-orch="shut">{door.words}</p>

    const counts = GROUPS.map((g) => ({ ...g, n: others.filter((c) => (rowOf(c)?.group || 'idle') === g.key).length })).filter((g) => g.n)
    const shownRow = shown ? rowOf(shown) : null
    const shownAsk = shown ? questionOf(shownRow) : null
    const isLead = Boolean(lead) && shown === lead
    // a chat's own question: answered here, unless a lead runs and the chat is not the lead (the lead carries it)
    const canAnswer = isLead || !lead
    const shownPage = shownRow?.page ? { url: shownRow.page, from: shown.title, tree: treeOf(shownRow.page) } : null
    const showPagePane = page && stackUp(page)

    return (
        <div ref={bodyRef} className="orch orch3" data-orch="">
            <div className={`orch3-top tone-${lead ? 'success' : 'muted'}`} data-orch-hero={lead ? 'lead' : 'no-lead'}>
                <span className="orch3-top-lead">{lead ? `Lead: ${lead.title}` : 'No lead chat runs in the background'}</span>
                <span className="orch3-counts">
                    {counts.map((g) => <span key={g.key} className={`orch3-count tone-${GROUP_TONE[g.key]}`}><b>{g.n}</b> {g.label.toLowerCase()}</span>)}
                    {own.length ? <span className="orch3-count tone-muted"><b>{own.length}</b> in your terminal</span> : null}
                </span>
                {onLook ? <button type="button" className="preferences-inline-action orch-act orch3-look" data-orch-look="cards" onClick={() => onLook('cards')}>Old look</button> : null}
            </div>
            <div className="orch3-body">
                <nav className="orch3-rail" aria-label="Chats" data-orch2-side="">
                    {lead ? (
                        <section className="orch3-group">
                            <h4 className="orch3-group-head"><span className="orch-label">Lead</span></h4>
                            <ul className="orch3-list"><Row title={lead.title} row={rowOf(lead)} tag="lead" selected={!ownShown && shown === lead} onPick={() => pickChat(null)} data={{ 'data-orch2-bg': lead.name }} /></ul>
                        </section>
                    ) : null}
                    {GROUPS.map((g) => {
                        const list = others.filter((c) => (rowOf(c)?.group || 'idle') === g.key)
                        if (!list.length) return null
                        return (
                            <section key={g.key} className="orch3-group" data-orch3-group={g.key}>
                                <h4 className="orch3-group-head"><span className="orch-label">{g.label}</span><span className="orch3-n">{list.length}</span></h4>
                                <ul className="orch3-list">
                                    {list.map((c) => <Row key={c.name} title={c.title} row={rowOf(c)} selected={!ownShown && shown === c} onPick={() => pickChat(c.name)} data={{ 'data-orch2-bg': c.name, 'data-orch-watch': c.name }} />)}
                                </ul>
                            </section>
                        )
                    })}
                    {!others.length && !lead ? <p className="monitor-meta">No chat runs in the background on this computer.</p> : null}
                    {own.length ? (
                        <section className="orch3-group" data-orch2-own-list="">
                            <h4 className="orch3-group-head"><span className="orch-label">In your terminal</span><span className="orch3-n">{own.length}</span></h4>
                            <ul className="orch3-list">
                                {own.map((r) => <Row key={r.id} title={r.title} row={r} tag={r.group === 'ask' ? 'asks' : null} selected={ownShown === r} onPick={() => setOwnPick(r.id)} data={{ 'data-orch2-own': r.id }} />)}
                            </ul>
                        </section>
                    ) : null}
                    {pages.length ? (
                        <section className="orch3-group">
                            <h4 className="orch3-group-head"><span className="orch-label">Pages</span><span className="orch3-n">{pages.length}</span></h4>
                            {pages.map((p) => (
                                <div key={p.url} className={`orch3-page${stackUp(p) ? '' : ' is-stopped'}`} data-orch2-page={stackUp(p) ? 'up' : 'stopped'}>
                                    <span className="orch3-row-text"><span className="orch3-row-title">{p.from}</span>
                                        <span className="orch3-row-line">{stackNote[p.tree] || (stackUp(p) ? p.url : STACK_WORDS[stackState(p)])}</span></span>
                                    {stackUp(p)
                                        ? <button type="button" className={`preferences-inline-action orch-act${page?.url === p.url ? ' is-on' : ''}`} onClick={() => openPage(p)}>{page?.url === p.url ? 'Shown' : 'Show'}</button>
                                        : stackState(p) === 'stopped' ? <button type="button" className="preferences-inline-action orch-act" data-orch2-stack-up={p.tree} disabled={stackNote[p.tree] === 'starting…'} onClick={() => startStack(p.tree)}>Start it</button> : null}
                                </div>
                            ))}
                        </section>
                    ) : null}
                    <StartChat folders={folders} onStarted={refresh} />
                </nav>

                <main className="orch3-main">
                    {ownShown ? (
                        <section className="orch3-chat" data-orch3-own-shown={ownShown.id}>
                            <Head title={ownShown.title} row={ownShown} />
                            <Taps ask={questionOf(ownShown)} sent={sent} target="its terminal" why="answer it in its own terminal window" />
                            {ownShown.says ? <p className="orch3-says">{plain(ownShown.says)}</p> : null}
                            <p className="monitor-note">This chat runs in its own terminal window: read it here, type to it there.</p>
                        </section>
                    ) : shown ? (
                        <section className={`orch3-chat tone-${isLead ? 'warning' : 'accent'}`} data-orch2-lead={shown.name}>
                            <Head title={shown.title} row={shownRow} tag={isLead ? 'lead' : null}>
                                {lead && !isLead ? <button type="button" className="preferences-inline-action orch-act" data-orch2-back="" onClick={() => setWatch(null)}>Back to the lead</button> : null}
                                {shownPage && stackUp(shownPage) ? <button type="button" className={`preferences-inline-action orch-act${page?.url === shownPage.url ? ' is-on' : ''}`} data-orch-page={shown.name} onClick={() => openPage(shownPage)}>{page?.url === shownPage.url ? 'Page shown' : 'Its page'}</button> : null}
                                {shownRow?.group !== 'working' && !confirm && !isLead ? <button type="button" className="preferences-inline-action orch-act" data-orch-close={shown.name} onClick={() => setConfirm(true)}>Close chat</button> : null}
                                {confirm ? <>
                                    <button type="button" className="preferences-inline-action orch-act is-danger" data-orch-close-yes={shown.name} onClick={close}>Yes, close it</button>
                                    <button type="button" className="preferences-inline-action orch-act" onClick={() => setConfirm(false)}>Keep</button>
                                </> : null}
                            </Head>
                            <Taps ask={shownAsk} sent={sent} busy={busy} onPick={canAnswer ? answer : null} target={isLead ? 'the lead' : shown.title} />
                            {!shownAsk && shownRow?.says ? <p className="orch3-says" data-orch3-says="">{plain(shownRow.says)}</p> : null}
                            {note ? <p className="monitor-meta orch2-type-note" role="status">{note}</p> : null}
                            <MonitorChatTerm key={shown.name} name={shown.name} title={shown.title} onEnded={refresh} />
                            <TypeBox key={`type-${shown.name}`} name={shown.name} title={isLead ? 'the lead' : shown.title} />
                        </section>
                    ) : <p className="monitor-note">Pick a chat on the left.</p>}
                    {showPagePane ? <PagePane page={page} onClose={() => setPage(null)} /> : null}
                </main>
            </div>
        </div>
    )
}
