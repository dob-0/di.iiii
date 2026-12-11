import { useMemo, useState } from 'react'
import '../../styles/orchestra.css'

// The Monitor's Chats tab: every agent chat, steered with taps (owner N9179, 2026-12-11:
// "agents is tooo much ... UI in di style in di.iiii so to easy orchestra the agents").
// B6 SKETCH STAGE: on the dev server /orchestra-sketch shows sample chats; nothing is sent.
// Built from the Monitor's own parts (monitor-chat cards, chips, hero, notes): the same look as the Board.
//
// Planned wiring (after his yes): rows from the chats block (serverXR/src/monitorChats.js, fed by di-chats-now);
// every tap (answer, start, close) becomes an ask on the approve tap (Job D, /api/asks) that runs as him;
// the answer reaches the chat verbatim as "yes — to your question: …".

const plain = (text) => String(text || '').replace(/^\s*(?:!!|\?\?|\+\+|\.\.|->|==|--)\s*/, '').trim()
const GROUP_TONE = { ask: 'warning', working: 'success', idle: 'muted', done: 'accent' }
const GROUP_LABEL = { ask: 'asks you', working: 'working', idle: 'idle', done: 'finished' }

function Steps({ steps }) {
    const pct = steps.total ? Math.round((steps.done * 100) / steps.total) : 0
    return (
        <span className="orch-steps" data-chat-steps={`${steps.done}/${steps.total}`}>
            <span className="monitor-chat-bar" role="img" aria-label={`${steps.done} of ${steps.total} steps done`}><i style={{ width: `${pct}%` }} /></span>
            <span className="orch-step-now">{steps.done}/{steps.total} · {steps.now}</span>
        </span>
    )
}

function Ask({ chat, sent, onAnswer }) {
    if (sent) {
        return (
            <div className="orch-sent" data-orch-sent="">
                <span className="orch-label">sent to the chat, word for word</span>
                <q>{sent}</q>
            </div>
        )
    }
    return (
        <div className="orch-ask" data-orch-ask="">
            <p className="monitor-chat-ask">{plain(chat.ask.text)}</p>
            <div className="orch-picks" role="group" aria-label={`Answer ${chat.title}`}>
                {chat.ask.picks.map((p, i) => (
                    <button key={p} type="button" className={`orch-pick${i === 0 ? ' is-first' : ''}`} data-orch-pick={p}
                        onClick={() => onAnswer(chat, p)}>{p}</button>
                ))}
            </div>
        </div>
    )
}

function Card({ chat, sent, selected, onAnswer, onOpenPage }) {
    const tone = GROUP_TONE[chat.group] || 'muted'
    return (
        <article className={`monitor-chat orch-card tone-${tone}${selected ? ' is-selected' : ''}`} data-chat-group={chat.group} data-orch-card={chat.id}>
            <header className="monitor-chat-head">
                <i className={`monitor-live-square${chat.group === 'working' ? '' : ' is-off'}`} aria-hidden="true" />
                <span className="monitor-chat-title">{chat.title}</span>
                <span className="monitor-chat-tag">{GROUP_LABEL[chat.group]}</span>
            </header>
            {chat.steps ? <Steps steps={chat.steps} /> : null}
            {chat.ask ? <Ask chat={chat} sent={sent} onAnswer={onAnswer} /> : null}
            {chat.says ? <p className="monitor-chat-says">{plain(chat.says)}</p> : null}
            <footer className="orch-foot">
                <span className="monitor-meta">{chat.group === 'working' ? 'working now' : chat.idle} · {chat.cost}</span>
                <span className="orch-actions">
                    {chat.page ? (
                        <button type="button" className={`preferences-inline-action orch-act${selected ? ' is-on' : ''}`} data-orch-page={chat.id} onClick={() => onOpenPage(chat)}>
                            {selected ? 'Shown →' : 'Its page'}
                        </button>
                    ) : null}
                    {chat.group === 'done' ? <button type="button" className="preferences-inline-action orch-act" data-orch-close={chat.id}>Close chat</button> : null}
                </span>
            </footer>
        </article>
    )
}

function Pace({ week }) {
    const over = week.used > week.pace
    return (
        <div className={`orch-pace tone-${over ? 'warning' : 'success'}`} data-orch-pace="">
            <span className="orch-label">week</span>
            <span className="orch-pace-bar" role="img" aria-label={`${week.used} % used, pace ${week.pace} %`}>
                <i style={{ width: `${week.used}%` }} />
                <b style={{ left: `${week.pace}%` }} aria-hidden="true" />
            </span>
            <span className="orch-pace-text">{week.used} % used · pace {week.pace} % · {over ? 'over pace' : 'on pace'} · resets {week.resets}</span>
            <span className="monitor-meta">today {week.today}</span>
        </div>
    )
}

function PagePane({ chat, onClose }) {
    if (!chat) {
        return (
            <aside className="orch-pane is-empty" data-orch-pane="empty">
                <p className="monitor-note">A chat&rsquo;s page opens here when you tap “Its page”. One pane, no stack of windows.</p>
            </aside>
        )
    }
    return (
        <aside className="orch-pane" data-orch-pane={chat.id}>
            <header className="orch-pane-head">
                <span className="orch-pane-title">
                    <span className="orch-label">page from {chat.title}</span>
                    <strong>{chat.page.title}</strong>
                </span>
                <span className="orch-actions">
                    <button type="button" className="preferences-inline-action orch-act" data-orch-reload="">Reload</button>
                    <button type="button" className="preferences-inline-action orch-act" data-orch-window="">Own window</button>
                    <button type="button" className="preferences-inline-action orch-act" onClick={onClose}>Close</button>
                </span>
            </header>
            <p className="monitor-meta orch-address">{chat.page.address}</p>
            <iframe className="orch-frame" title={chat.page.title} src={chat.page.src} />
        </aside>
    )
}

export default function MonitorOrchestra({ data }) {
    const [sent, setSent] = useState({})
    // wide screens show the newest page beside the cards at once; narrow ones only on a tap, so the asks stay on the first screen
    const [pageFor, setPageFor] = useState(() => (typeof window !== 'undefined' && window.innerWidth >= 1100 ? data.openPage || null : null))
    const asking = data.leads.flatMap((l) => l.chats).filter((c) => c.ask && !sent[c.id])
    const pageChat = useMemo(() => data.leads.flatMap((l) => l.chats).find((c) => c.id === pageFor) || null, [data, pageFor])
    const answer = (chat, pick) => setSent((s) => ({ ...s, [chat.id]: `${pick} — to your question: ${plain(chat.ask.text)}` }))
    return (
        <div className="orch" data-orch="">
            <div className={`monitor-hero tone-${asking.length ? 'warning' : 'success'}`} data-orch-hero="">
                <span className="monitor-hero-text">{asking.length ? `${asking.length} chat${asking.length === 1 ? '' : 's'} ask you` : 'No chat waits for you'}</span>
                <span className="monitor-meta">{data.counts}</span>
            </div>
            <Pace week={data.week} />
            {data.clashes.map((c) => (
                <p key={c} className="monitor-note is-down orch-clash" data-orch-clash=""><span className="orch-label">clash</span> {c}</p>
            ))}
            <div className={`orch-body${pageChat ? ' has-page' : ''}`}>
                <div className="orch-leads">
                    {data.leads.map((lead) => (
                        <section key={lead.id} className="orch-lead" data-orch-lead={lead.id}>
                            <h3 className="orch-lead-head">
                                <span className="orch-label">lead</span> {lead.title}
                                <span className="monitor-meta"> · {lead.note}</span>
                            </h3>
                            <div className="monitor-chat-grid orch-grid">
                                {lead.chats.map((c) => (
                                    <Card key={c.id} chat={c} sent={sent[c.id]} selected={pageFor === c.id}
                                        onAnswer={answer} onOpenPage={(ch) => { setPageFor(pageFor === ch.id ? null : ch.id); if (pageFor !== ch.id && window.innerWidth < 1100) window.requestAnimationFrame(() => document.querySelector('.orch-pane')?.scrollIntoView({ block: 'start' })) }} />
                                ))}
                            </div>
                        </section>
                    ))}
                    <section className="orch-start" data-orch-start="">
                        <h3 className="orch-lead-head"><span className="orch-label">start</span> ready to run</h3>
                        <ul className="orch-ready">
                            {data.ready.map((r) => (
                                <li key={r.id} className="orch-ready-row">
                                    <span className="orch-ready-text"><strong>{r.title}</strong><span className="monitor-meta">{r.from}</span></span>
                                    <button type="button" className="preferences-inline-action orch-act" data-orch-startbtn={r.id}>Start</button>
                                </li>
                            ))}
                        </ul>
                    </section>
                </div>
                <PagePane chat={pageChat} onClose={() => setPageFor(null)} />
            </div>
        </div>
    )
}

// Sample chats for the B6 sketch: today's chats, with job names only (no private names in code).
export const SAMPLE = {
    counts: '9 chats · 5 working · 3 ask you · 1 finished',
    week: { used: 35, pace: 24, resets: 'Mon 10:00', today: '270 M tokens in 11 chats' },
    clashes: [
        'Test lane 2 is held by Wiki look audit · Job C2 until about 14:40; Job A waits for a lane.',
        'Culture pages · Job A and Wiki content · Job E both want to publish the team link: one at a time.'
    ],
    openPage: 'd',
    leads: [
        {
            id: 'e9', title: 'Lead chat e9', note: 'relays your answers to 6 chats',
            chats: [
                {
                    id: 'b', title: 'Culture history · Job B', group: 'ask', idle: 'idle 4 min', cost: '89 k now · 38 M sent',
                    steps: { done: 1, total: 2, now: 'Hand chapters to Job A' },
                    ask: { text: '?? Hand the checked chapters to Job A now, keeping “Where we stand” as a draft?', picks: ['Yes', 'No'] },
                    page: { title: 'Draft chapters', address: 'sample: di\'s front page stands in for the draft', src: '/?tour=1' }
                },
                {
                    id: 'e', title: 'Wiki content · Job E', group: 'ask', idle: 'idle 1 min', cost: '104 k now · 39 M sent',
                    steps: { done: 3, total: 5, now: 'Test copy, pictures, review' },
                    ask: { text: '?? Publish the content fixes when?', picks: ['Now', 'After Job A', 'Tomorrow'] },
                    page: { title: 'Fixes before / after', address: 'sample: di\'s front page stands in for the fixes page', src: '/?tour=1' }
                },
                {
                    id: 'd', title: 'Approve tap · Job D', group: 'ask', idle: 'idle 2 min', cost: '104 k now · 2.6 M sent',
                    steps: { done: 2, total: 4, now: 'Merge the server half' },
                    ask: { text: '?? The reviewer found nothing to fix. Merge the server half into dev?', picks: ['Yes', 'No'] },
                    page: { title: 'The yes page (Job D sketch)', address: 'http://approve-tap.diiii.localhost/yes?sample', src: 'http://approve-tap.diiii.localhost/yes?sample' }
                },
                {
                    id: 'a', title: 'Culture pages · Job A', group: 'working', cost: '155 k now · 8 M sent',
                    steps: { done: 1, total: 5, now: 'Build the two pages' },
                    says: '.. Building the timeline row of cards; pictures next.'
                },
                {
                    id: 'c2', title: 'Wiki look audit · Job C2', group: 'working', cost: '217 k now · 24 M sent',
                    steps: { done: 2, total: 5, now: 'Wave 2: 8 walkers' },
                    says: '.. All tablet and phone pictures checked; desk sizes now.'
                },
                {
                    id: 'o', title: 'Agents orchestra', group: 'working', cost: '90 k now · 2 M sent',
                    steps: { done: 1, total: 3, now: 'Make one sketch inside di' },
                    says: '.. Picturing this sketch at your sizes.'
                }
            ]
        },
        {
            id: 'own', title: 'Your own chats', note: 'not led by a lead chat',
            chats: [
                {
                    id: 't', title: 'Team link handover', group: 'done', idle: 'idle 9 h 50 min', cost: '279 k now · 63 M sent',
                    steps: { done: 4, total: 4, now: 'All done' },
                    says: '++ Both machines follow dev; the link answers.'
                }
            ]
        }
    ],
    ready: [
        { id: 'r1', title: 'Wiki look audit, part 3', from: 'from its handover · waits for wave 2 to end' },
        { id: 'r2', title: 'New chat from a spec', from: 'pick a spec or handover file' }
    ]
}
