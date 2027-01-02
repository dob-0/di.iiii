import { Suspense, lazy, useCallback, useEffect, useId, useRef, useState } from 'react'
import useAuthSession from '../hooks/useAuthSession.js'
import useDocumentTitle from '../hooks/useDocumentTitle.js'
import useNoIndex from '../hooks/useNoIndex.js'
import { useKeyboardPageScroll } from '../hooks/useKeyboardPageScroll.js'
import { clearServerUnavailable } from '../services/apiClient.js'
import { decideAsk, listAsks } from '../services/asksApi.js'
import LoadingScreen from '../components/LoadingScreen.jsx'
import './legal.css'
import './deviceLogin.css'
import './yes.css'
import PhonePlaces from '../components/PhonePlaces.jsx'

// `/yes` — the approve tap (docs/architecture/APPROVE_TAP.md).
//
// A terminal login (your own agent, `di login`) may not open a door by itself: delete, mint a
// key, move a project, make something public (serverXR/src/cliTokenGate.js). When it needs one,
// it ASKS: the server keeps the step as a pending action (serverXR/src/approvalGate.js), and it
// waits here for your yes (di.net is owed: docs/architecture/APPROVE_TAP.md). Your tap runs it as you, with this
// browser's own session. Nothing runs without the tap; nothing is bypassed.
//
// The pattern is the one /device uses (RFC 8628: a device asks, a person approves on a device
// they trust), turned around: the agent is already you, the step is what needs the person.
// Only asks made by YOUR OWN terminal logins are listed; nobody else can put one here.
//
// What the agent wrote (its reason, its label) is machine-chosen text: shown as text only,
// set apart in the code face, with the characters that can hide or reorder text taken out.

const SignInSurface = lazy(() => import('../components/AuthGate.jsx').then((m) => ({ default: m.SignInSurface })))

// The look check only (B6 sketch): on the dev server, /yes?sample shows sample asks and answers locally, with no
// server call. import.meta.env.DEV is false in a build, so none of it ships.
const SAMPLE = Boolean(import.meta.env.DEV) && typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('sample')
const sampleAsks = () => {
    const now = Date.now()
    const by = { label: 'studio-laptop · Claude (di login)' }
    return [
        { id: 'sample-trash-000000000000', kind: 'ask.project.trash', intentHash: 'sample', status: 'pending', askedBy: by,
            what: 'Put "OLD copy of the wiki: put me in the trash" in the trash',
            where: 'dev.diiii.xyz · space di x Gallery · project di-x-gallery-wiki',
            undo: 'Restore it from the space\'s trash within 30 days.',
            why: 'Its id clashes with the wiki source on studio-laptop; it must go before studio-laptop can follow di-x-gallery.',
            createdAt: now - 4 * 60000, expiresAt: now + 56 * 60000 },
        { id: 'sample-join-0000000000000', kind: 'ask.space.join-code', intentHash: 'sample', status: 'pending', askedBy: by,
            what: 'Let studio-laptop follow the space "di x Gallery"',
            where: 'dev.diiii.xyz · space di-x-gallery',
            undo: 'On that machine: its sync light → Stop following. Edits stop crossing; nothing is deleted.',
            why: 'So the team link on studio-laptop shows exactly what dev shows: one copy, followed.',
            createdAt: now - 3 * 60000, expiresAt: now + 57 * 60000 },
        { id: 'sample-move-0000000000000', kind: 'ask.project.move', intentHash: 'sample', status: 'approved', askedBy: by,
            what: 'Move multimedia-art-course into di x Gallery', where: 'dev.diiii.xyz · from gallery-research',
            undo: 'Move it back the same way; nothing inside it changes.', outcome: 'Moved.',
            createdAt: now - 70 * 60000, expiresAt: now - 10 * 60000 }
    ]
}

const LOCALE = 'en-GB'
const HIDDEN_MARKS = /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g
const plain = (value, max = 400) => String(value ?? '').replace(HIDDEN_MARKS, '').slice(0, max)

const toMillis = (value) => {
    const ms = typeof value === 'number' ? value : Date.parse(String(value ?? ''))
    return Number.isFinite(ms) ? ms : null
}

const timeOnly = (ms) => new Date(ms).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' })

// "in 52 min", "in 3 h" — how long the ask still waits before it ends by itself (as a no).
export const timeLeft = (expiresAt, now = Date.now()) => {
    const ms = toMillis(expiresAt)
    if (ms === null) return 'unknown'
    const left = ms - now
    if (left <= 0) return 'ended'
    const min = Math.ceil(left / 60000)
    return min < 90 ? `in ${min} min` : `in ${Math.round(min / 60)} h`
}

export const normaliseAsks = (list) => (Array.isArray(list) ? list : [])
    .filter((ask) => ask && typeof ask.id === 'string' && typeof ask.intentHash === 'string')
    .map((ask) => ({
        id: ask.id,
        intentHash: ask.intentHash,
        kind: plain(ask.kind, 60),
        what: plain(ask.what, 300) || 'A step with no description',
        where: plain(ask.where, 200),
        undo: plain(ask.undo, 300),
        why: plain(ask.why, 300),
        askedBy: plain(ask.askedBy?.label, 80) || 'a terminal login',
        createdAt: toMillis(ask.createdAt),
        expiresAt: toMillis(ask.expiresAt),
        status: ask.status || 'pending',
        waitsForPickup: ask.waitsForPickup === true,
        outcome: plain(ask.outcome, 300)
    }))

// The server's answer to a Yes or No, as the card and the status line show it (tested in YesPage.test.jsx).
// executed false = the yes landed but the step failed; executed null = the yes waits for the asking terminal.
export const answerToAsk = (answer) => {
    const status = answer?.status === 'approved' && answer?.executed === false ? 'failed' : (answer?.status || 'approved')
    const waitsForPickup = status === 'approved' && answer?.executed === null
    const outcome = plain(answer?.outcome || '', 300)
    return {
        ask: { status, waitsForPickup, outcome: plain(answer?.outcome || answer?.error || '', 300) },
        note: outcome || (status === 'approved' ? 'Done.' : status === 'denied' ? 'Said no. Nothing ran.' : STATUS_WORDS[status] || '')
    }
}

const STATUS_WORDS = {
    approved: 'Done',
    denied: 'You said no',
    expired: 'Ended without an answer: nothing ran',
    failed: 'Your yes landed, but the step failed'
}

function AskCard({ ask, onDecided, onNeedsAccount }) {
    const titleId = useId()
    const [busy, setBusy] = useState(null)
    const [problem, setProblem] = useState(null)
    const waiting = ask.status === 'pending'

    const decide = async (approve) => {
        if (busy) return
        clearServerUnavailable()
        setBusy(approve ? 'yes' : 'no')
        setProblem(null)
        try {
            const answer = SAMPLE
                ? { status: approve ? 'approved' : 'denied', executed: approve, outcome: approve ? 'Done (sample: nothing ran).' : 'You said no. Nothing ran.' }
                : await decideAsk(ask.id, ask.intentHash, approve)
            onDecided(ask.id, answer)
        } catch (error) {
            if (error?.status === 401 || error?.data?.error === 'account_required') {
                onNeedsAccount()
                return
            }
            if (error?.data?.error === 'signin_required') {
                setProblem('A yes needs you signed in yourself on this browser, not through a link from another device. Sign out, sign in again, then say yes. Nothing changed.')
                return
            }
            if (error?.status === 409) {
                setProblem('This step changed after you opened the page. Reload to see what it asks now. Nothing changed.')
                return
            }
            setProblem(error?.isTimeout || !error?.status
                ? 'di.iiii did not answer, so nothing changed. Try again.'
                : `Could not send your answer (error ${error.status}). Nothing changed.`)
        } finally {
            setBusy(null)
        }
    }

    return (
        <li className={`device-card yes-card${waiting ? '' : ' yes-card-done'}`} aria-labelledby={titleId} data-ask={ask.kind}>
            <p className="yes-card-eyebrow">
                {waiting ? 'waits for your yes' : ask.waitsForPickup ? 'Yes given: waiting for the terminal' : (STATUS_WORDS[ask.status] || ask.status)}
            </p>
            <h2 id={titleId} className="yes-card-what">{ask.what}</h2>
            <dl className="device-facts yes-facts">
                {ask.where && (<><dt>where</dt><dd>{ask.where}</dd></>)}
                <dt>undo</dt>
                <dd>{ask.undo || <span className="device-muted">none: this cannot be undone</span>}</dd>
                {ask.why && (<><dt>why</dt><dd className="device-asked">{ask.why}</dd></>)}
                {!waiting && ask.outcome && (<><dt>result</dt><dd>{ask.outcome}</dd></>)}
            </dl>
            <p className="yes-card-meta device-muted">
                asked by <span className="device-asked">{ask.askedBy}</span>
                {ask.createdAt !== null && <> at {timeOnly(ask.createdAt)}</>}
                {waiting && <> · ends {timeLeft(ask.expiresAt)}, as a no</>}
            </p>
            {waiting && (
                <div className="device-actions yes-actions">
                    <button
                        type="button"
                        className="device-btn device-btn-primary yes-btn"
                        aria-busy={busy === 'yes'}
                        onClick={() => decide(true)}
                    >
                        Yes, do it
                    </button>
                    <button
                        type="button"
                        className="device-btn yes-btn"
                        aria-busy={busy === 'no'}
                        onClick={() => decide(false)}
                    >
                        No
                    </button>
                </div>
            )}
            {problem && <div className="device-problem" role="alert"><p>{problem}</p></div>}
        </li>
    )
}

function AskList({ onNeedsAccount }) {
    const alive = useRef(true)
    const [status, setStatus] = useState('loading')
    const [asks, setAsks] = useState([])
    const [note, setNote] = useState(null)

    const load = useCallback(async () => {
        clearServerUnavailable()
        try {
            const answer = SAMPLE ? { asks: sampleAsks() } : await listAsks()
            if (!alive.current) return
            setAsks(normaliseAsks(answer?.asks))
            setStatus('ready')
        } catch (error) {
            if (!alive.current) return
            if (error?.status === 401 || error?.data?.error === 'account_required') {
                onNeedsAccount()
                return
            }
            setStatus('failed')
        }
    }, [onNeedsAccount])

    useEffect(() => {
        alive.current = true
        load()
        // A new ask shows up without a reload: the page looks again every 20 s while it is open.
        const timer = SAMPLE ? null : setInterval(load, 20000)
        return () => {
            alive.current = false
            clearInterval(timer)
        }
    }, [load])

    const decided = (id, answer) => {
        const after = answerToAsk(answer)
        setAsks((list) => list.map((ask) => (ask.id === id ? { ...ask, ...after.ask } : ask)))
        setNote(after.note)
    }

    const waiting = asks.filter((ask) => ask.status === 'pending')
    const done = asks.filter((ask) => ask.status !== 'pending')

    if (status === 'loading') return <LoadingScreen variant="inline" label="Loading" text="loading" />
    if (status === 'failed') {
        return (
            <div className="device-problem" role="alert">
                <p>Could not load what waits for you. Check your connection, then try again.</p>
                <button type="button" className="device-btn" onClick={load}>Try again</button>
            </div>
        )
    }
    return (
        <>
            <p className="device-status" role="status" aria-live="polite" aria-atomic="true">{note}</p>
            {waiting.length === 0 && (
                <p className="device-lead yes-empty">Nothing waits for you. When one of your agents needs a door opened, it shows up here.</p>
            )}
            {waiting.length > 0 && (
                <ul className="yes-asks" aria-label="Waiting for your yes">
                    {waiting.map((ask) => <AskCard key={ask.id} ask={ask} onDecided={decided} onNeedsAccount={onNeedsAccount} />)}
                </ul>
            )}
            {done.length > 0 && (
                <section className="yes-done" aria-label="Earlier today">
                    <h2 className="device-card-title">Earlier today</h2>
                    <ul className="yes-asks">
                        {done.map((ask) => <AskCard key={ask.id} ask={ask} onDecided={decided} onNeedsAccount={onNeedsAccount} />)}
                    </ul>
                </section>
            )}
        </>
    )
}

export default function YesPage() {
    const rootRef = useRef(null)
    useKeyboardPageScroll(rootRef)
    useDocumentTitle('Your yes — di.iiii')
    useNoIndex()

    const session = useAuthSession()
    const { refresh } = session
    const [refused, setRefused] = useState(false)
    const needAccount = useCallback(() => setRefused(true), [])
    const afterSignIn = useCallback(() => {
        setRefused(false)
        refresh?.()
    }, [refresh])

    const isAccount = SAMPLE || (Boolean(session.authenticated) && session.type !== 'guest' && !refused)

    let body
    if (SAMPLE) {
        body = <AskList onNeedsAccount={needAccount} />
    } else if (session.loading) {
        body = <p className="device-note" role="status">Checking your session…</p>
    } else if (session.local) {
        body = <p className="device-note">The approve tap needs accounts, and this di.iiii runs without them.</p>
    } else if (!isAccount) {
        body = (
            <>
                <p className="device-lead">Sign in with your account to see what waits for your yes.</p>
                <Suspense fallback={<LoadingScreen variant="inline" label="Loading" text="loading" />}>
                    <SignInSurface onSignedIn={afterSignIn} />
                </Suspense>
            </>
        )
    } else {
        body = <AskList onNeedsAccount={needAccount} />
    }

    return (
        <div className="legal-root device-root yes-root" data-page="yes" ref={rootRef}>
            <nav className="legal-nav">
                <a href="/" className="legal-nav-logo">di<span className="legal-dot">.</span>iiii</a>
                <div className="legal-nav-links">
                    <a href="/" className="legal-nav-link">← Home</a>
                    <a href="/device" className="legal-nav-link">Your terminals</a>
                </div>
            </nav>
            <header className="legal-header">
                <p className="legal-eyebrow">your yes</p>
                <h1 className="legal-title">waiting for your yes</h1>
                <p className="legal-lede">
                    Your agents may not open a door alone. Each step they ask for waits here, with what happens and the undo.
                    One tap runs it as you. No answer is a no.
                </p>
            </header>
            <main className="legal-content device-main yes-main">
                {body}
            </main>
            <PhonePlaces />
        </div>
    )
}
