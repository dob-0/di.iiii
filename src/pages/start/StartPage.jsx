import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import useDocumentTitle from '../../hooks/useDocumentTitle.js'
import useMetaDescription from '../../hooks/useMetaDescription.js'
import { getAiProviders, createAiChat, sendAiChatMessage } from '../../services/aiChatApi.js'
import {
    SYSTEMS, SYSTEM_NAMES, INSTALL_LINES, WHERE_TO_TYPE, STEP_COUNT,
    stepsFor, detectSystem, loadProgress, saveProgress, nextStep, previousStep
} from './startSteps.js'
import { ANSWERERS_LINE, CONTACT_EMAIL, KNOWN_PROBLEMS, pickAnswerer } from './startGuide.js'
import './start.css'

// /start — install di and get going, two ways side by side (owner, 2026-12-03:
// "both parallel … manual way where u can by hand install and go for fast and also ai").
// Left: the steps by hand, the real install line, one step lit at a time.
// Right: the helper. It knows the step you are on and answers from the known
// problems in startGuide.js; pickAnswerer() there is the one seam that picks who
// answers. No desktop app button: there is no released app, only the install line.

export const START_TITLE = 'Start — di.iiii'
export const START_DESCRIPTION = 'Install di.iiii on your own computer: one line by hand, with a helper beside you that knows what goes wrong.'

// What a stuck person most likely sees on each step: one press asks the helper.
const STEP_SAMPLES = [
    ['curl: command not found', 'it says something else'],
    ['di: command not found', 'it says something else'],
    ['port 4000 is held by another program', 'it says something else'],
    ['Server storage is nearly full', 'it says something else']
]

function useCopy() {
    const [copied, setCopied] = useState('')
    const copy = useCallback(async (text) => {
        try {
            await navigator.clipboard.writeText(text)
            setCopied(text)
            setTimeout(() => setCopied((now) => (now === text ? '' : now)), 1600)
        } catch {
            setCopied('')
        }
    }, [])
    return [copied, copy]
}

function CommandLine({ text, copied, onCopy, big = false }) {
    return (
        <div className={big ? 'start-cmd start-cmd--big' : 'start-cmd'}>
            <code>{text}</code>
            <button type="button" className="start-copy" onClick={() => onCopy(text)} aria-label={`Copy ${text}`}>
                {copied === text ? 'copied' : 'copy'}
            </button>
        </div>
    )
}

function HelperMessage({ message, onGoToStep, onAskClaude, copied, onCopy }) {
    if (message.from === 'you') return <p className="start-msg start-msg--you">› {message.text}</p>
    return (
        <div className="start-msg">
            <p>{message.text}</p>
            {message.command ? <CommandLine text={message.command} copied={copied} onCopy={onCopy} /> : null}
            {message.mail ? (
                <p>
                    <a href={`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('Installing di')}&body=${encodeURIComponent(message.mail)}`}>
                        Write to {CONTACT_EMAIL}
                    </a>
                </p>
            ) : null}
            {Number.isInteger(message.goStep) ? (
                <button type="button" className="start-link" onClick={() => onGoToStep(message.goStep)}>
                    Go to step {message.goStep + 1}
                </button>
            ) : null}
            {message.askClaude ? (
                <button type="button" className="start-link" onClick={() => onAskClaude(message.askClaude)}>
                    Ask my Claude
                </button>
            ) : null}
        </div>
    )
}

export default function StartPage({ nav, storage, providersLoader = getAiProviders }) {
    useDocumentTitle(START_TITLE)
    useMetaDescription(START_DESCRIPTION)

    const detected = useMemo(() => detectSystem(nav), [nav])
    const saved = useMemo(() => loadProgress(storage), [storage])
    const [system, setSystem] = useState(saved?.system || detected.system)
    const [step, setStep] = useState(saved?.step ?? 0)
    const [copied, copy] = useCopy()
    const [said, setSaid] = useState('')
    const [messages, setMessages] = useState([])
    const [providers, setProviders] = useState(null)
    const inputRef = useRef(null)
    const helperRef = useRef(null)
    const logRef = useRef(null)

    const steps = useMemo(() => stepsFor(system), [system])
    const done = step >= STEP_COUNT
    const current = done ? null : steps[step]

    useEffect(() => { saveProgress({ step, system }, storage) }, [step, system, storage])

    // Signed in with a Claude connected? Asked only after the visitor pressed send and
    // the di guide had no answer (privacy, N8315): nothing leaves the page on load.
    // A visitor who is not signed in gets 401 there, which simply means "no".
    const providersAsked = useRef(false)
    const loadProviders = useCallback(async () => {
        if (providersAsked.current) return providers
        providersAsked.current = true
        try {
            const found = (await providersLoader?.()) || null
            setProviders(found)
            return found
        } catch {
            return null
        }
    }, [providers, providersLoader])

    useEffect(() => {
        const log = logRef.current
        if (log) log.scrollTop = log.scrollHeight
    }, [messages])

    const goToStep = useCallback((n) => setStep(Math.max(0, Math.min(STEP_COUNT, n))), [])

    const answer = useCallback(async (text) => {
        const typed = String(text || '').trim()
        if (!typed) return
        let pick = pickAnswerer({ text: typed, providers })
        if (pick.who === 'person') pick = pickAnswerer({ text: typed, providers: await loadProviders() })
        const you = { from: 'you', text: typed }
        let reply
        if (pick.who === 'guide') {
            const problem = pick.problem
            const where = Number.isInteger(problem.step) && problem.step !== step
                ? ` This belongs to step ${problem.step + 1}.`
                : ''
            reply = {
                from: 'helper',
                text: `${problem.fix}${where}`,
                command: problem.command,
                goStep: Number.isInteger(problem.step) && problem.step !== step ? problem.step : null
            }
        } else if (pick.who === 'claude') {
            reply = {
                from: 'helper',
                text: 'I do not know this one yet. Your own Claude can look at it with you.',
                askClaude: typed
            }
        } else {
            reply = {
                from: 'helper',
                text: `I do not know this one yet. A person from us can help: write what your screen says to ${CONTACT_EMAIL}.`,
                mail: `I am on step ${Math.min(step, STEP_COUNT - 1) + 1} on ${SYSTEM_NAMES[system]}. My screen says:\n\n${typed}`
            }
        }
        setMessages((list) => [...list, you, reply])
    }, [providers, loadProviders, step, system])

    const askClaude = useCallback(async (typed) => {
        const index = { current: -1 }
        setMessages((list) => { index.current = list.length; return [...list, { from: 'helper', text: '…' }] })
        const put = (text) => setMessages((list) => list.map((m, i) => (i === index.current ? { ...m, text } : m)))
        const where = current ? `step ${step + 1} of ${STEP_COUNT} ("${current.title}")` : 'the end of the steps'
        try {
            const chat = await createAiChat({ title: 'Installing di' })
            let text = ''
            await sendAiChatMessage(chat.id, [
                `I am installing di.iiii on ${SYSTEM_NAMES[system]} with https://diiii.xyz/start, at ${where}.`,
                'Answer in two or three plain sentences for a person who does not know computers.',
                'My screen says:', typed
            ].join('\n'), {
                onDelta: (chunk) => { text += chunk; put(text) },
                onError: (message) => put(message)
            })
        } catch {
            put(`Your Claude did not answer. Write to ${CONTACT_EMAIL}.`)
        }
    }, [current, step, system])

    const send = (event) => {
        event.preventDefault()
        answer(said)
        setSaid('')
    }

    const toHelper = () => {
        helperRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
        inputRef.current?.focus?.({ preventScroll: true })
    }

    const samples = STEP_SAMPLES[Math.min(step, STEP_COUNT - 1)]

    return (
        <div className="start-root" data-page="start">
            <header className="start-top">
                <a href="/" className="start-logo">di<span className="start-dot">.</span>iiii</a>
                <p className="start-tagline">two ways, side by side: use one, the other, or both at once</p>
            </header>

            <main className="start-cols">
                <section className="start-col start-hand" aria-label="By hand">
                    <p className="start-kicker">By hand · fast</p>
                    <h1 className="start-h">Install di on your {SYSTEM_NAMES[system]}</h1>
                    <div className="start-systems" role="group" aria-label="Your computer">
                        {SYSTEMS.map((id) => (
                            <button
                                key={id}
                                type="button"
                                className="start-system"
                                aria-pressed={id === system}
                                onClick={() => setSystem(id)}
                            >
                                {SYSTEM_NAMES[id]}
                            </button>
                        ))}
                    </div>
                    {detected.phone ? (
                        <p className="start-note">di installs on a computer. Open this page on your Mac, Linux or Windows computer.</p>
                    ) : null}
                    <CommandLine text={INSTALL_LINES[system]} copied={copied} onCopy={copy} big />
                    <p className="start-dim">{WHERE_TO_TYPE[system]}</p>
                    <p className="start-dim" data-testid="start-source">
                        Rather build it yourself? All of di is open source on{' '}
                        <a href="https://github.com/dob-0/di.iiii" className="start-link">GitHub</a>.
                    </p>

                    <ol className="start-steps">
                        {steps.map((s, i) => {
                            const state = i < step ? 'done' : (i === step ? 'now' : 'next')
                            return (
                                <li key={s.id} className={`start-step start-step--${state}`} aria-current={state === 'now' ? 'step' : undefined}>
                                    <button type="button" className="start-step-head" onClick={() => goToStep(i)}>
                                        <span className="start-num">{i + 1}</span>
                                        <span className="start-step-title">{s.title}{state === 'done' ? ' ✓' : ''}</span>
                                    </button>
                                    {state === 'now' ? (
                                        <div className="start-step-body">
                                            <p>{s.say}</p>
                                            {i > 0 ? <CommandLine text={s.command} copied={copied} onCopy={copy} /> : null}
                                            <p className="start-see-label">You will see:</p>
                                            <pre className="start-see">{s.see.join('\n')}</pre>
                                            <div className="start-pic" data-picture-slot={s.id}>picture still to come</div>
                                            <div className="start-step-actions">
                                                <button type="button" className="start-did" onClick={() => setStep(nextStep(step))}>I did it</button>
                                                {i > 0 ? <button type="button" className="start-link" onClick={() => setStep(previousStep(step))}>Back</button> : null}
                                                <button type="button" className="start-link start-stuck" onClick={toHelper}>Stuck? Tell the helper</button>
                                            </div>
                                        </div>
                                    ) : null}
                                </li>
                            )
                        })}
                    </ol>
                    {done ? (
                        <div className="start-done">
                            <p>Done. di runs on your computer, and your first space is at <code>http://localhost:4000/my-first-space</code>.</p>
                            <p className="start-dim">When you stop for today, type <code>di down</code>. Your work stays.</p>
                            <button type="button" className="start-link" onClick={() => setStep(previousStep(step))}>Back</button>
                            <button type="button" className="start-link" onClick={() => setStep(0)}>Start again</button>
                        </div>
                    ) : null}
                </section>

                <section className="start-col start-talk" aria-label="Helper" id="start-helper" ref={helperRef}>
                    <p className="start-kicker">Talk · helper</p>
                    <h2 className="start-h">Or just tell me</h2>
                    <p className="start-dim" data-testid="start-helper-step">
                        {current
                            ? `You are on step ${step + 1}: ${current.title}. Type or paste what your screen says.`
                            : 'You are through all the steps. Ask me anything about them.'}
                    </p>
                    <div className="start-log" ref={logRef} aria-live="polite">
                        {messages.length === 0 ? (
                            samples.map((sample) => (
                                <button
                                    key={sample}
                                    type="button"
                                    className="start-sample"
                                    onClick={() => (sample === 'it says something else' ? toHelper() : answer(sample))}
                                >
                                    › {sample}
                                </button>
                            ))
                        ) : messages.map((message, i) => (
                            <HelperMessage
                                key={i}
                                message={message}
                                onGoToStep={goToStep}
                                onAskClaude={askClaude}
                                copied={copied}
                                onCopy={copy}
                            />
                        ))}
                    </div>
                    <form className="start-say" onSubmit={send}>
                        <input
                            ref={inputRef}
                            className="start-input"
                            value={said}
                            onChange={(e) => setSaid(e.target.value)}
                            placeholder="Type or paste what you see…"
                            aria-label="What your screen says"
                        />
                        <button type="submit" className="start-send">send</button>
                    </form>
                    <p className="start-who">{ANSWERERS_LINE}</p>
                    <p className="start-who" data-testid="start-privacy">
                        No tracking. This page sends nothing about you; the di guide answers here, in your browser. Only when it has no
                        answer does it check whether you are signed in with your own Claude. The installer only fetches di from GitHub
                        and Node from nodejs.org.
                    </p>
                </section>
            </main>

            <button type="button" className="start-bar" onClick={toHelper}>Stuck? Tell the helper ↓</button>
        </div>
    )
}

// For tests and for the report: how many known problems the helper answers.
export const KNOWN_PROBLEM_COUNT = KNOWN_PROBLEMS.length
