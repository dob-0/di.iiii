import { useEffect, useRef, useState } from 'react'
import '../../styles/orchestra.css'

// Sketch 2 of the Monitor's Chats tab (owner, 12-12): the LEAD chat lives inside the page and he types to it there
// (N9201 "i need to lead chat there ... the same chat but there", N9202, N9213 "still cant see where to type"),
// and the other chats run headless in the background, listed beside it "to see what is what" (N9208, N9209).
// A page whose dev stack is stopped says so with a Start tap, never a dead frame (N9199).
// B6 SKETCH STAGE: /orchestra-sketch?v=2 on the dev server reads a local snapshot (public/orchestra-sketch-live.json,
// git-excluded: real chat names stay out of code). Nothing is typed or sent from here.
//
// Planned wiring (after his yes): the lead's screen is a web terminal (xterm.js) attached as one more tmux client to
// the lead's session on the di-chat socket, through a local-only door on his own di (his login, never on dev);
// the typing box sends keys into that same pane, so it is the same chat, not a copy.

const BADGE_TONE = { 'NEEDS YOU': 'danger', QUESTION: 'warning', DONE: 'success', RUNNING: 'accent', IDEA: 'accent', SUMMARY: 'muted', LIMIT: 'muted' }
const GROUP_TONE = { ask: 'warning', working: 'success', idle: 'muted', done: 'accent' }
const GROUP_LABEL = { ask: 'asks you', working: 'working', idle: 'idle', done: 'finished' }
const plain = (t) => String(t || '').replace(/^\s*(?:!!|\?\?|\+\+|\.\.|->|==|--)\s*(?:[A-Z]{3,6}\s)?/, '').trim()
const picksFor = (q) => (/,\s*or wait\b/i.test(q) ? ['Go on now', 'Wait'] : ['Yes', 'No'])

function Screen({ lines }) {
    const ref = useRef(null)
    useEffect(() => { if (ref.current) ref.current.scrollTop = ref.current.scrollHeight }, [lines]) // newest line at the bottom, like the CLI
    return (
        <div ref={ref} className="orch2-term" role="log" aria-label="The lead chat's screen" data-orch2-term="">
            {lines.map((l, i) => {
                if (l.kind === 'peer') return <p key={i} className="orch2-line is-peer"><span className="orch2-from">from a chat</span> {l.text}</p>
                if (l.kind === 'in') return <p key={i} className="orch2-line is-you">&gt; {l.text}</p>
                return (
                    <p key={i} className={`orch2-line${l.dot ? ' has-dot' : ''}`}>
                        {l.badge ? <span className={`orch2-badge tone-${BADGE_TONE[l.badge] || 'muted'}`}>{l.badge}</span> : null}
                        {l.chip ? <span className="orch2-chip">{l.chip}</span> : null}
                        {l.text}
                    </p>
                )
            })}
        </div>
    )
}

function LeadAsks({ asks, sent, onPick }) {
    const qs = asks.filter((a) => a.startsWith('??'))
    if (!qs.length) return null
    return (
        <div className="orch2-asks" data-orch2-asks="">
            {qs.map((a) => (
                <div key={a} className="orch2-ask tone-warning">
                    <p className="orch2-ask-text">{plain(a)}</p>
                    {sent[a]
                        ? <q className="orch2-sent">{sent[a]}</q>
                        : (
                            <span className="orch-picks" role="group" aria-label="Answer the lead">
                                {picksFor(a).map((p, i) => (
                                    <button key={p} type="button" className={`orch-pick${i === 0 ? ' is-first' : ''}`} data-orch-pick={p}
                                        onClick={() => onPick(a, p)}>{p}</button>
                                ))}
                            </span>
                        )}
                </div>
            ))}
        </div>
    )
}

function TypeBox({ title }) {
    const [text, setText] = useState('')
    return (
        <form className="orch2-type" data-orch2-type="" onSubmit={(e) => e.preventDefault()}>
            <label className="orch2-type-label" htmlFor="orch2-type-input">Type to the lead</label>
            <div className="orch2-type-row">
                <span className="orch2-prompt" aria-hidden="true">❯</span>
                <textarea id="orch2-type-input" className="orch2-input" rows={2} value={text} onChange={(e) => setText(e.target.value)}
                    placeholder={`Write to ${title}. Enter sends.`} />
                <button type="submit" className="orch-pick is-first orch2-send">Send</button>
            </div>
        </form>
    )
}

function BgCard({ chat, watching, onWatch }) {
    const tone = GROUP_TONE[chat.group] || 'muted'
    const steps = chat.steps
    const ask = (chat.asks || []).find((a) => a.startsWith('??'))
    return (
        <article className={`monitor-chat orch-card orch2-bg tone-${tone}${watching ? ' is-selected' : ''}`} data-orch2-bg={chat.title}>
            <header className="monitor-chat-head">
                <i className={`monitor-live-square${chat.group === 'working' ? '' : ' is-off'}`} aria-hidden="true" />
                <span className="monitor-chat-title">{chat.title}</span>
                <span className="monitor-chat-tag">{GROUP_LABEL[chat.group]}</span>
            </header>
            {steps ? (
                <span className="orch-steps">
                    <span className="monitor-chat-bar" role="img" aria-label={`${steps.done} of ${steps.total} steps done`}><i style={{ width: `${Math.round((steps.done * 100) / steps.total)}%` }} /></span>
                    <span className="orch-step-now">{steps.done}/{steps.total} · {steps.open?.[0] || 'all done'}</span>
                </span>
            ) : null}
            <p className="monitor-chat-says">{plain(ask || chat.says)}</p>
            <footer className="orch-foot">
                <span className="monitor-meta">{chat.group === 'working' ? 'working now' : `idle ${chat.idle} min`}{ask ? ' · its question goes through the lead' : ''}</span>
                <button type="button" className={`preferences-inline-action orch-act${watching ? ' is-on' : ''}`} onClick={onWatch}>{watching ? 'Watching' : 'Watch'}</button>
            </footer>
        </article>
    )
}

export default function MonitorOrchestraLead() {
    const [data, setData] = useState(null)
    const [sent, setSent] = useState({})
    const [watch, setWatch] = useState(null)
    useEffect(() => { fetch('/orchestra-sketch-live.json').then((r) => r.json()).then(setData).catch(() => setData(false)) }, [])
    if (data === false) return <p className="monitor-note is-down">No snapshot: run sketch2/capture.py first.</p>
    if (!data) return null
    const lead = data.lead
    const openAsks = (lead.asks || []).filter((a) => a.startsWith('??') && !sent[a]).length
    const over = data.week.used > data.week.pace
    return (
        <div className="orch orch2" data-orch="">
            <div className={`monitor-hero tone-${openAsks ? 'warning' : 'success'}`} data-orch-hero="">
                <span className="monitor-hero-text">{openAsks ? `The lead asks you ${openAsks} thing${openAsks === 1 ? '' : 's'}` : 'The lead waits for your word'}</span>
                <span className="monitor-meta">{data.background.length} chats in the background, no windows · snapshot {data.at}</span>
            </div>
            <div className={`orch-pace tone-${over ? 'warning' : 'success'}`} data-orch-pace="">
                <span className="orch-label">week</span>
                <span className="orch-pace-bar" role="img" aria-label={`${data.week.used} % used, pace ${data.week.pace} %`}>
                    <i style={{ width: `${data.week.used}%` }} /><b style={{ left: `${data.week.pace}%` }} aria-hidden="true" />
                </span>
                <span className="orch-pace-text">{data.week.used} % used · pace {data.week.pace} % · {over ? 'over pace' : 'on pace'} · resets {data.week.resets}</span>
            </div>
            <div className="orch2-body">
                <section className="orch2-lead tone-warning" data-orch2-lead="">
                    <header className="orch2-lead-head">
                        <i className="monitor-live-square" aria-hidden="true" />
                        <span className="orch-label">lead chat</span>
                        <strong className="orch2-lead-title">{watch || lead.title}</strong>
                        <span className="monitor-meta">{watch ? 'background chat, shown here while you watch' : `live · the same chat as tmux "${lead.tmux}"`}</span>
                        {watch ? <button type="button" className="preferences-inline-action orch-act" onClick={() => setWatch(null)}>Back to the lead</button> : null}
                    </header>
                    <Screen lines={lead.screen} />
                    <LeadAsks asks={lead.asks || []} sent={sent} onPick={(a, p) => setSent((s) => ({ ...s, [a]: `${p} — to your question: ${plain(a)}` }))} />
                    <TypeBox title={watch || 'the lead'} />
                    <p className="monitor-meta orch2-status">{(lead.status || []).join(' · ')}</p>
                </section>
                <aside className="orch2-side" data-orch2-side="">
                    <h3 className="orch-lead-head"><span className="orch-label">background</span> no window, the lead steers them</h3>
                    <div className="orch2-bg-list">
                        {data.background.map((c) => (
                            <BgCard key={c.title} chat={c} watching={watch === c.title} onWatch={() => setWatch(watch === c.title ? null : c.title)} />
                        ))}
                    </div>
                    <h3 className="orch-lead-head"><span className="orch-label">pages</span> from the chats</h3>
                    <div className="orch-ready-row orch2-page is-stopped" data-orch2-page="stopped">
                        <span className="orch-ready-text"><strong>Yes page</strong><span className="monitor-meta">its dev stack is stopped, so nothing to show</span></span>
                        <button type="button" className="preferences-inline-action orch-act">Start it</button>
                    </div>
                    <div className="orch-ready-row" data-orch2-start="">
                        <span className="orch-ready-text"><strong>New chat</strong><span className="monitor-meta">starts in the background from a spec or handover</span></span>
                        <button type="button" className="preferences-inline-action orch-act">Start</button>
                    </div>
                </aside>
            </div>
        </div>
    )
}
