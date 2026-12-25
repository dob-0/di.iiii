import { useCallback, useEffect, useRef, useState } from 'react'
import { apiBaseUrl } from '../../services/apiClient.js'
import '../../styles/models.css'

// The Monitor's Models tab (owner 12-14 N9316 "i need to di ui for the models"; sketch yes N9350 "yes build the models page"):
// his models on his Colab, one group per card, with state, cost per hour, units left, Start and Stop, and one try box.
// Source: GET /api/monitor/models (serverXR → di-models on the main server, where the Colab sign-in and the key live; keys never here).
// Start and Stop are the coder-on-demand tools (start on use, the idle timer stops after 20 quiet minutes): never a second start.
// Owner only: Colab's terms allow his own use; the door is the local one (your own di on this computer).
// Every button does what it says, or says why it cannot.

const STATE = { running: ['Running', 'success'], starting: ['Starting', 'warning'], stopped: ['Stopped', 'muted'], next: ['Not set up', 'muted'] }
const POLL_MS = 30000
const POLL_BUSY_MS = 8000
const IDLE_MINS = 20
const units = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 1 })
const hoursLeft = (left, rate) => (rate && Number.isFinite(left) ? `${units(Math.floor(left / rate))} h left` : 'rate at first start')
const clock = (iso) => {
    const d = new Date(iso)
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
}

async function call(path, { method = 'GET', body } = {}) {
    try {
        const res = await fetch(`${apiBaseUrl}${path}`, { method, credentials: 'include', headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined })
        const json = await res.json().catch(() => ({}))
        return { ...json, status: res.status, ok: res.ok && json.ok !== false }
    } catch {
        return { status: 0, ok: false, said: 'di did not answer' }
    }
}

// why the door is shut, in words
export const doorWords = (out) => {
    if (out.status === 404) return 'Your models open only in your own di on this computer: http://diiii.localhost/ → Monitor → Models.'
    if (out.status === 403) return `${out.said || out.error || 'Refused.'} Open http://diiii.localhost/ on this computer.`
    if (out.status === 401) return 'Sign in to your di to see your models.'
    return null
}

const startLabel = (g) => (g.startMins ? `starts in about ${g.startMins} min` : 'start time: first start')

function Group({ g, left, burning, busy, onStart, onStop, onTry, picked }) {
    const [label, tone] = STATE[g.state] || STATE.stopped
    const next = g.state === 'next'
    const canAct = g.try === 'chat' || g.canStart
    let button
    if ((g.state === 'running' || g.state === 'starting') && g.canStop) button = <button type="button" className="preferences-inline-action models-go" disabled={busy} onClick={() => onStop(g)}>Stop</button>
    else if (g.state === 'starting') button = <button type="button" className="preferences-inline-action models-go" disabled>Starting</button>
    else button = <button type="button" className="preferences-inline-action models-go" disabled={busy || !g.canStart} onClick={() => onStart(g)}>Start</button>
    // a button that cannot act says why: while it starts, Stop comes once it runs (colab-llm refuses a stop mid-start)
    const note = g.state === 'starting' && !g.canStop ? `${g.said || 'Starting on Colab'}. Stop comes once it runs; unused, it stops by itself ${IDLE_MINS} min later.`
        : g.state === 'running' || g.state === 'starting' ? g.said : (!g.canStart && !next ? g.why : null)
    // another card than the usual one (an H100 or A100 for the coder) bills its own rate: the live units/h then, not the G4's
    const otherCard = g.onCard && g.onCard !== g.card
    const rate = otherCard ? (g.state === 'running' ? burning : null) : g.rate
    return (
        <section className={`models-group tone-${tone}`} data-models-group={g.id} data-state={g.state}>
            <header className="models-card">
                <span className="models-card-name">{g.onCard || g.card}{otherCard ? null : <i>{g.memory}</i>}</span>
                <span className={`models-state tone-${tone}`}><b aria-hidden="true" />{label}</span>
                <span className="models-cost">{next ? 'not set up' : rate ? `${otherCard ? units(rate) : rate} units/h` : '— units/h'}<i>{next ? `${g.card} card, ${g.memory}` : otherCard && !rate ? `${g.onCard}: its rate shows once it runs` : hoursLeft(left, rate)}</i></span>
                <span className="models-start-time">{next ? 'next wave' : startLabel(g)}</span>
                {button}
            </header>
            {note ? <p className="models-note" data-models-note="">{note}</p> : null}
            {g.shared ? <p className="models-shared">{g.shared}: starting one starts them all</p> : null}
            <ul className="models-rows">
                {g.rows.map((m) => (
                    <li key={m.kind} className={`models-row${m.kind === picked ? ' is-picked' : ''}`} data-models-row={m.kind}>
                        <span className="models-kind">{m.kind}</span>
                        <span className="models-name">{m.name}<i>{m.does}</i></span>
                        <span className="models-speed">{m.speed}</span>
                        <button type="button" className="preferences-inline-action models-try" disabled={next || !canAct} onClick={() => onTry(m.kind)}>Try</button>
                    </li>
                ))}
            </ul>
        </section>
    )
}

function TryBox({ groups, kind, setKind, words, setWords, waiting, answer, busy, onMake, promptRef }) {
    const kinds = groups.filter((g) => g.state !== 'next').flatMap((g) => g.rows.map((r) => ({ kind: r.kind, g })))
    const pick = kinds.find((k) => k.kind === kind) || kinds[0]
    const g = pick?.g
    let hint
    let can = false
    if (!g) hint = 'No model to try yet.'
    else if (g.try !== 'chat') hint = g.why || 'This one cannot take words here yet.'
    else if (g.state === 'running') { hint = `The ${g.onCard || g.card} runs: your words go now.`; can = true }
    else if (g.state === 'starting') { hint = `The ${g.card} is starting: your words wait here and go when it runs.`; can = true }
    else if (g.canStart) { hint = `The ${g.card} is stopped: Make it starts it first (about ${g.startMins} min), then sends your words.`; can = true }
    else hint = g.why || 'It cannot start from here yet.'
    return (
        <section className="models-try-box" aria-label="Try a model" data-models-try="">
            <div className="models-try-kinds" role="tablist" aria-label="Model to try">
                {kinds.map((k) => (
                    <button key={k.kind} type="button" role="tab" aria-selected={k.kind === pick?.kind} className={`monitor-tab${k.kind === pick?.kind ? ' is-active' : ''}`} onClick={() => setKind(k.kind)}>{k.kind}</button>
                ))}
            </div>
            <textarea ref={promptRef} className="models-prompt" rows={3} value={words} onChange={(e) => setWords(e.target.value)} aria-label="Your words for the model" placeholder="Write what you want…" disabled={!can} />
            <div className="models-send">
                <button type="button" className="preferences-inline-action models-go" disabled={!can || busy || Boolean(waiting) || !words.trim()} onClick={() => onMake(g)}>{waiting ? 'Waiting' : busy ? 'Sending' : 'Make it'}</button>
                <span data-models-hint="">{waiting ? `Your words wait on this page for the ${waiting.card}: they go when it runs (keep this tab open).` : hint}</span>
            </div>
            {answer ? (
                <figure className={`models-result${answer.ok ? '' : ' is-refused'}`} data-models-answer="">
                    {answer.ok ? <p className="models-answer">{answer.text || '(an empty answer)'}</p> : null}
                    <figcaption>
                        <b>{answer.ok ? `Answered in ${answer.seconds} s on the ${answer.card}` : 'Not sent'}</b>
                        {answer.ok ? [answer.tokens ? `${answer.tokens} tokens` : null, answer.perSecond ? `${answer.perSecond} tokens/s` : null, answer.kind].filter(Boolean).join(' · ') : answer.said}
                    </figcaption>
                </figure>
            ) : null}
        </section>
    )
}

// place: 'tab' (Monitor → Models) or 'card' (the Models card on the Desk, N9473): the same parts, data and Start/Stop; only its words name where it is
export default function MonitorModels({ load = call, place = 'tab' }) {
    const [data, setData] = useState(null)
    const [door, setDoor] = useState(null)
    const [kind, setKind] = useState('Text')
    const [words, setWords] = useState('')
    const [busy, setBusy] = useState('')
    const [said, setSaid] = useState(null)
    // words waiting for a start: { id, card, kind, words }. A ref read by the status read itself (not an effect on state), so
    // they go exactly once, the first read that sees the card running; the state only draws it.
    const waitRef = useRef(null)
    const sendRef = useRef(null)
    const [waiting, setWaitingShown] = useState(null)
    const setWaiting = (w) => { waitRef.current = w; setWaitingShown(w) }
    const [answer, setAnswer] = useState(null)
    const promptRef = useRef(null)

    const refresh = useCallback(async (fresh = false) => {
        const out = await load(`/api/monitor/models${fresh ? '?fresh=1' : ''}`)
        const shut = doorWords(out)
        if (shut) { setDoor(shut); return null }
        setDoor(null)
        if (!out.ok) { setSaid(out.said || `The models did not answer (status ${out.status}).`); return null }
        setData(out)
        const w = waitRef.current
        const g = w ? out.groups.find((x) => x.id === w.id) : null
        if (g?.state === 'running') { waitRef.current = null; setWaitingShown(null); sendRef.current?.(g, w.words, w.kind) }
        else if (g?.state === 'stopped' && (w.stopped || 0) >= 1) { waitRef.current = null; setWaitingShown(null); setAnswer({ ok: false, said: g.said || `The ${w.card} did not start.` }) }
        else if (w) w.stopped = g?.state === 'stopped' ? (w.stopped || 0) + 1 : 0 // two stopped reads in a row, not one blip
        return out
    }, [load])

    const anyStarting = Boolean(data?.groups?.some((g) => g.state === 'starting')) || Boolean(waiting)
    useEffect(() => {
        refresh()
        const id = setInterval(() => refresh(), anyStarting ? POLL_BUSY_MS : POLL_MS)
        return () => clearInterval(id)
    }, [refresh, anyStarting])

    const send = useCallback(async (g, text, k) => {
        setBusy('try')
        const out = await load(`/api/monitor/models/${g.id}/try`, { method: 'POST', body: { prompt: text } })
        setBusy('')
        setAnswer({ ...out, kind: k, card: out.card || g.card })
        refresh(true)
    }, [load, refresh])

    useEffect(() => { sendRef.current = send }, [send])

    const start = async (g) => {
        setBusy(`start-${g.id}`); setSaid(null)
        const out = await load(`/api/monitor/models/${g.id}/start`, { method: 'POST' })
        setBusy('')
        setSaid(out.ok ? null : out.said || `Start refused (status ${out.status}).`)
        await refresh(true)
        return out
    }
    const stop = async (g) => {
        setBusy(`stop-${g.id}`); setSaid(null)
        const out = await load(`/api/monitor/models/${g.id}/stop`, { method: 'POST' })
        setBusy('')
        setSaid(out.ok ? null : out.said || `Stop refused (status ${out.status}).`)
        refresh(true)
    }
    const make = async (g) => {
        const text = words.trim()
        if (!text) return
        setAnswer(null)
        if (g.state === 'running') { send(g, text, kind); return }
        if (g.state === 'stopped') {
            const out = await start(g)
            if (!out.ok) { setAnswer({ ok: false, said: out.said }); return }
        }
        setWaiting({ id: g.id, card: g.card, kind, words: text })
    }
    const tryKind = (k) => { setKind(k); promptRef.current?.focus() }

    if (door) return <div className="monitor-note" data-models-door="">{door}</div>
    if (!data) return <div className="monitor-note" data-models-loading="">{said || 'Reading your models on Colab…'}</div>
    const left = Number(data.unitsLeft)
    const selfStop = data.groups.filter((g) => g.idleStop).flatMap((g) => g.rows.map((r) => r.kind))
    return (
        <div className="models" data-models-tab="" data-models-place={place}>
            <div className="models-strip">
                <span className="models-big" data-models-left="">{data.unitsLeft == null ? '—' : units(data.unitsLeft)}<i>units left</i></span>
                <span className="models-big" data-models-burn="">{data.burning == null ? '—' : units(data.burning)}<i>units/h now</i></span>
                <p className="models-only">Only you see this {place === 'card' ? 'card' : 'tab'}. Colab is for your own use; keys stay on {data.server || 'your main server'}. {selfStop.length ? `${selfStop.join(' and ')} stop${selfStop.length === 1 ? 's' : ''} by ${selfStop.length === 1 ? 'itself' : 'themselves'} after ${data.idleStopMins} quiet minutes.` : ''}</p>
                <span className="models-read">Colab read {clock(data.read)}</span>
            </div>
            {said || data.balanceSaid || data.sessionsSaid ? <div className="monitor-note models-said" role="status" data-models-said="">{said || data.balanceSaid || data.sessionsSaid}</div> : null}
            <div className="models-body">
                <div className="models-list">
                    {data.groups.map((g) => <Group key={g.id} g={g} left={left} burning={Number(data.burning)} busy={busy.startsWith('start') || busy.startsWith('stop')} onStart={start} onStop={stop} onTry={tryKind} picked={kind} />)}
                </div>
                <TryBox groups={data.groups} kind={kind} setKind={setKind} words={words} setWords={setWords} waiting={waiting} answer={answer} busy={busy === 'try'} onMake={make} promptRef={promptRef} />
            </div>
        </div>
    )
}
