import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import SurfaceBar from '../components/SurfaceBar.jsx'
import useLocalInstall from '../hooks/useLocalInstall.js'
import { loadCreate, makeOne } from './createApi.js'
import sketchData from './sketchData.json'
import './create.css'

// `/{space}/create` — anyone signed in to the space makes with open models:
// pictures first; 3D, video, voice and music follow as each gets its model.
// Owner 2026-12-06/07: "di open tools and everyone can login and create",
// "we dont sell". Each person has their own share per day; what is made is
// kept in the space's files with the words that made it.
//
// Sketch v3 (owner 2026-12-15 N9620/N9640/N9646: "more userfriendly",
// "its not in our stle... and not cool as much"): six things to make, each
// shown by what it made; one big words box and one Make; what you made as a
// contact sheet; every other choice behind More options; your models and
// where they run at the foot. With `?sketch` and Create off here, the page
// shows sketchData.json (real data of 14-15 Dec, built by
// agent-reports-2026-12-15/make-page-sketch/build3.py); Make is not wired to it.
const SHAPE_LABEL = { square: 'Square', wide: 'Wide', tall: 'Tall' }
// option names the page says in plain words; any other option shows its own name
const OPTION_LABEL = { format: 'Write as', language: 'Language', scale: 'Larger by' }
const choiceLabel = (name, value) => name === 'scale' ? `${value}×` : name === 'format' ? ({ text: 'Text', srt: 'Subtitles' }[value] || value) : String(value)
const QUALITY = ['Fast', 'Good', 'Fine', 'Best']

const ACCEPT = { picture: 'image/*', sound: 'audio/*', video: 'video/*' }
const fileKind = (mime = '') => mime.startsWith('image/') ? 'picture' : mime.startsWith('audio/') ? 'sound' : mime.startsWith('video/') ? 'video' : mime.startsWith('model/') ? 'model' : 'text'
const isSketch = () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('sketch')
const moreAtStart = () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('more') === '1'

// What was made, shown the way its kind is: a picture, a player, a 3D file, text.
function Made({ m }) {
    const k = fileKind(m.mime)
    if (k === 'picture') return <a className="cr-pic" href={m.url} target="_blank" rel="noreferrer"><img src={m.url} alt={m.prompt || m.name} loading="lazy" /></a>
    // Made by a model, so there is no caption file to carry; the words that made it are shown under it.
    // eslint-disable-next-line jsx-a11y/media-has-caption
    if (k === 'video') return <video className="cr-pic" src={m.url} controls preload="metadata" />
    // eslint-disable-next-line jsx-a11y/media-has-caption
    if (k === 'sound') return <div className="cr-pic cr-pic--sound"><audio src={m.url} controls preload="none" /></div>
    if (k === 'model') return <a className="cr-pic cr-pic--file" href={m.url} target="_blank" rel="noreferrer"><span className="cr-fact">3D model · {m.name}</span></a>
    return <a className="cr-pic cr-pic--file" href={m.url} target="_blank" rel="noreferrer"><span className="cr-fact">{m.name}</span></a>
}

const when = (iso) => {
    if (!iso) return ''
    const d = new Date(iso)
    return `${d.getDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
const took = (s) => s == null ? null : s >= 90 ? `${Math.round(s / 60)} min` : `${s} s`

export default function CreateSurface({ spaceId }) {
    const localInstall = useLocalInstall()
    const [state, setState] = useState({ status: 'loading' })
    const [picked, setPicked] = useState(null)
    const [prompt, setPrompt] = useState('')
    const [shape, setShape] = useState('square')
    const [seconds, setSeconds] = useState(null)
    const [extra, setExtra] = useState({}) // the kind's other options, by name
    const [start, setStart] = useState(null) // { assetId, label } or { file, label }
    const [agreed, setAgreed] = useState(false)
    const [making, setMaking] = useState(null)
    const [more, setMore] = useState(moreAtStart)
    const [quality, setQuality] = useState(0)
    const [howMany, setHowMany] = useState(1)
    const [keepLook, setKeepLook] = useState(false)

    const reload = useCallback(async () => {
        try {
            const live = await loadCreate(spaceId)
            // the sketch shows real data of 14-15 Dec only while Create is off here
            const sketch = isSketch() && !live.on
            setState({ status: 'ready', ...live, ...(sketch ? { ...sketchData, status: 'ready', wake: sketchData.status, sketch: true } : {}) })
            if (sketch) setPrompt((p) => p || sketchData.tries[0].prompt)
        } catch (error) {
            setState({ status: 'error', error: error.message })
        }
    }, [spaceId])
    useEffect(() => { reload() }, [reload])

    const kinds = useMemo(() => state.kinds || [], [state.kinds])
    // the six things to make; without a list from the server every kind is one
    const main = useMemo(() => state.main || kinds.map((k) => ({ key: k.key, name: k.label, line: k.group || '', pic: null, tools: [] })), [state.main, kinds])
    const kind = picked || (kinds.find((k) => k.ready) || kinds[0] || {}).key || null
    const mainOf = (key) => main.find((m) => m.key === key || m.tools?.includes(key)) || null
    const mainNow = mainOf(kind)
    const current = useMemo(() => kinds.find((k) => k.key === kind) || null, [kinds, kind])
    const labelOf = (key) => main.find((m) => m.key === key)?.name || kinds.find((k) => k.key === key)?.label || key
    const share = state.share || null
    const left = share ? Math.max(0, share.max - share.used) : 0
    const needsWords = (current?.prompt || 'required') === 'required'
    const takesWords = (current?.prompt || 'required') !== 'none'
    const needsStart = current && current.input && current.input !== 'none' && !current.inputOptional
    const takesStart = current && current.input && current.input !== 'none'
    const hasShape = Boolean(current?.options?.shape)
    const shapeNow = hasShape && current.options.shape.choices?.includes(shape) ? shape : (current?.options?.shape?.default || shape)
    const extraOptions = Object.entries(current?.options || {}).filter(([name, spec]) => name !== 'shape' && name !== 'seconds' && Array.isArray(spec?.choices))
    const secondsSpec = current?.options?.seconds || null
    const needsYes = Boolean(current?.consent && start)
    const canMake = Boolean(current?.ready && (!needsWords || prompt.trim()) && (!needsStart || start) && (!needsYes || agreed) && !making && left > 0 && !state.sketch)
    const startChoices = useMemo(() => (state.made || []).filter((m) => takesStart && fileKind(m.mime) === current.input), [state.made, takesStart, current])
    const pick = (key) => { setPicked(key); setStart(null); setSeconds(null); setExtra({}); setAgreed(false) }

    const make = useCallback(async () => {
        if (!canMake) return
        setMaking({ prompt: prompt.trim(), since: Date.now() })
        setState((prev) => ({ ...prev, makeError: null }))
        try {
            const options = {}
            if (hasShape) options.shape = shapeNow
            if (secondsSpec) options.seconds = seconds ?? secondsSpec.default
            for (const [name, spec] of extraOptions) options[name] = extra[name] ?? spec.default
            let input = null
            if (start?.assetId) input = { assetId: start.assetId }
            else if (start?.file) input = { file: start.file }
            await makeOne(spaceId, { kind, prompt: prompt.trim(), options, input, consent: needsYes && agreed })
            setPrompt('')
            setStart(null)
            await reload()
        } catch (error) {
            setState((prev) => ({ ...prev, makeError: error.message }))
        } finally {
            setMaking(null)
        }
    }, [canMake, spaceId, kind, prompt, shapeNow, seconds, secondsSpec, hasShape, extraOptions, extra, start, needsYes, agreed, reload])

    const made = state.made || []
    const status = state.sketch ? (state.wake || {})[mainNow?.key] || null : null
    const models = state.models || null
    const details = state.details || null

    const startBlock = takesStart ? (
        <div className="cr-start">
            <span className="cr-eyebrow">{needsStart ? 'Start from' : 'Start from (if you like)'} · a {current.input}</span>
            <div className="cr-drop">
                <label className="cr-btn">
                    Choose a file
                    <input type="file" hidden accept={ACCEPT[current.input] || ''} onChange={(e) => { const f = e.target.files?.[0]; if (f) setStart({ file: f, label: f.name }) }} />
                </label>
                <span className="cr-dim">drop one here, or</span>
                {startChoices.length ? (
                    <select className="cr-select" aria-label="Or one made here" value={start?.assetId || ''} onChange={(e) => { const m = startChoices.find((x) => x.id === e.target.value); setStart(m ? { assetId: m.id, label: m.prompt ? m.prompt.slice(0, 48) : m.name } : null) }}>
                        <option value="">pick one you made…</option>
                        {startChoices.map((m) => <option key={m.id} value={m.id}>{m.short || (m.prompt ? m.prompt.slice(0, 48) : m.name)}</option>)}
                    </select>
                ) : null}
            </div>
            {start ? <p className="cr-fact">starting from: {start.label}</p> : null}
            {needsYes ? (
                <label className="cr-yes">
                    <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
                    <span>{current.consent}</span>
                </label>
            ) : null}
        </div>
    ) : null

    return (
        <div className="cr" data-testid="create-surface">
            <SurfaceBar here="create" space={spaceId} isLocalInstall={localInstall.isLocal} />
            <header className="cr-head">
                <div className="cr-head-words">
                    <h1 className="cr-title">What do you want to make<span className="cr-dot">?</span></h1>
                </div>
                <div className="cr-head-facts">
                </div>
            </header>
            {state.sketch ? <p className="cr-sketchline"><span className="cr-eyebrow">Sketch</span> real data of 14-15 Dec · Make is not wired · options marked proposed do not exist yet</p> : null}

            <div className="cr-layout">
            <div className="cr-side">
                <p className="cr-step"><span className="cr-step-n">1</span>Pick what to make</p>
            {/* 1 · what to make: six tiles, each shown by what it made */}
            <div className="cr-kinds" role="tablist" aria-label="What to make">
                {main.map((m) => (
                    <button key={m.key} type="button" role="tab" className="cr-kind" aria-selected={mainNow?.key === m.key}
                        disabled={!kinds.find((k) => k.key === m.key)?.ready} onClick={() => pick(m.key)}>
                        <span className="cr-kind-pic">
                            {m.pic ? <img src={m.pic} alt="" /> : <span className="cr-kind-glyph" aria-hidden="true">Aa</span>}
                        </span>
                        <span className="cr-kind-words">
                            <span className="cr-kind-name">{m.name}</span>
                            <span className="cr-kind-line">{m.line}</span>
                        </span>
                    </button>
                ))}
            </div>
                {/* 2 · say it, then Make */}
                <section className="cr-ask" aria-label="Make">
                    <p className="cr-step"><span className="cr-step-n">2</span>Say it in your words</p>
                    {needsStart ? startBlock : null}
                    {takesWords ? (
                        <>
                            <label className="cr-hide" htmlFor="cr-prompt">{needsWords ? (current?.wordsLabel || 'Say what to make') : 'Words (if you like)'}</label>
                            <textarea
                                id="cr-prompt"
                                className="cr-prompt"
                                placeholder={current?.placeholder || 'Say what you want, in your own words'}
                                value={prompt}
                                onChange={(e) => setPrompt(e.target.value)}
                                onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) make() }}
                            />
                        </>
                    ) : null}
                    {state.tries?.length ? (
                        <div className="cr-tries">
                            <span className="cr-dim">Try one of yours:</span>
                            {state.tries.map((t) => (
                                <button key={t.short} type="button" className="cr-try" aria-pressed={prompt === t.prompt} onClick={() => setPrompt(t.prompt)}>{t.short}</button>
                            ))}
                        </div>
                    ) : null}
                    <p className="cr-step"><span className="cr-step-n">3</span>Make it</p>
                    <div className="cr-go">
                        <button type="button" className="cr-btn cr-btn--live cr-make" disabled={!canMake && !state.sketch} aria-disabled={!canMake} onClick={make}>
                            {making ? 'Making…' : 'Make'}
                        </button>
                        {status ? (
                            <p className="cr-status" aria-live="polite">
                                {status.wakeMins ? `The first one takes about ${status.wakeMins} min while the ${status.what} wakes up, then ${status.each.replace(/^then /, '')}.` : `The ${status.what} is not set up here yet.`}
                                {share ? <span className="cr-fact cr-left">{left} of {share.max} left today</span> : null}
                            </p>
                        ) : (share ? <span className="cr-fact cr-left">{left} of {share.max} left today</span> : null)}
                    </div>
                    <button type="button" role="switch" aria-checked={more} className="cr-switch" onClick={() => setMore((v) => !v)}>
                        <span className="cr-switch-box" aria-hidden="true"><span /></span>
                        More options
                    </button>
                {/* 3 · every other choice, behind the switch */}
                    {more ? (
                        <aside className="cr-more" aria-label="More options">
                            <div className="cr-more-head">
                                <span className="cr-eyebrow">More options · {kind === mainNow?.key ? mainNow?.name : current?.label || ''}</span>
                                <span className="cr-dim">every choice has a safe default</span>
                            </div>
                            {mainNow?.tools?.length ? (
                            <div className="cr-opt cr-tools">
                                <span className="cr-opt-l"><span>Start from a {current?.input && current.input !== 'none' ? current.input : (mainNow.key === 'voice' ? 'sound' : 'picture')} you have</span></span>
                                <div className="cr-seg" role="radiogroup" aria-label="Tools">
                                    {[mainNow.key, ...mainNow.tools].map((key) => (
                                        <button key={key} type="button" role="radio" aria-checked={kind === key} className="cr-seg-btn" onClick={() => pick(key)}>
                                            {key === mainNow.key ? `New ${mainNow.name.toLowerCase()}` : labelOf(key)}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        ) : null}
                            <div className="cr-opt">
                                <div className="cr-opt-l"><span>Quality <span className="cr-proposed">proposed</span></span><span className="cr-dim">more detail takes longer</span></div>
                                <input className="cr-range" type="range" min={0} max={3} step={1} value={quality} aria-label="Quality" onChange={(e) => setQuality(Number(e.target.value))} />
                                <div className="cr-ends cr-fact">{QUALITY.map((q, i) => <span key={q} className={i === quality ? 'is-on' : ''}>{q}</span>)}</div>
                            </div>
                            {hasShape ? (
                                <div className="cr-opt">
                                    <div className="cr-opt-l"><span>Shape</span></div>
                                    <div className="cr-seg" role="radiogroup" aria-label="Shape">
                                        {current.options.shape.choices.map((key) => (
                                            <button key={key} type="button" role="radio" aria-checked={shapeNow === key} className="cr-seg-btn" onClick={() => setShape(key)}>
                                                {SHAPE_LABEL[key] || key}{current.options.shape.sizes?.[key] ? <span className="cr-dim"> {current.options.shape.sizes[key].join('×')}</span> : null}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            ) : null}
                            {extraOptions.map(([name, spec]) => (
                                <div className="cr-opt" key={name}>
                                    <div className="cr-opt-l"><span>{OPTION_LABEL[name] || name}</span></div>
                                    {spec.choices.length <= 4 ? (
                                        <div className="cr-seg" role="radiogroup" aria-label={OPTION_LABEL[name] || name}>
                                            {spec.choices.map((value) => (
                                                <button key={value} type="button" role="radio" aria-checked={(extra[name] ?? spec.default) === value} className="cr-seg-btn" onClick={() => setExtra((prev) => ({ ...prev, [name]: value }))}>
                                                    {choiceLabel(name, value)}
                                                </button>
                                            ))}
                                        </div>
                                    ) : (
                                        <select className="cr-select cr-select--short" aria-label={OPTION_LABEL[name] || name} value={extra[name] ?? spec.default} onChange={(e) => setExtra((prev) => ({ ...prev, [name]: e.target.value }))}>
                                            {spec.choices.map((value) => <option key={value} value={value}>{value === 'auto' ? 'find it by itself' : value}</option>)}
                                        </select>
                                    )}
                                </div>
                            ))}
                            {secondsSpec ? (
                                <div className="cr-opt">
                                    <label className="cr-opt-l" htmlFor="cr-seconds"><span>Length</span><span className="cr-fact">{seconds ?? secondsSpec.default} s</span></label>
                                    <input id="cr-seconds" className="cr-range" type="range" min={secondsSpec.min} max={secondsSpec.max} step={1} value={seconds ?? secondsSpec.default} onChange={(e) => setSeconds(Number(e.target.value))} />
                                </div>
                            ) : null}
                            <div className="cr-opt">
                                <div className="cr-opt-l"><span>How many <span className="cr-proposed">proposed</span></span><span className="cr-dim">to choose from</span></div>
                                <div className="cr-seg" role="radiogroup" aria-label="How many">
                                    {[1, 2, 3, 4].map((n) => <button key={n} type="button" role="radio" aria-checked={howMany === n} className="cr-seg-btn" onClick={() => setHowMany(n)}>{n}</button>)}
                                </div>
                            </div>
                            <div className="cr-opt">
                                <div className="cr-opt-l"><span>Same result again <span className="cr-proposed">proposed</span></span><span className="cr-dim">keep it to repeat a look</span></div>
                                <div className="cr-seg" role="radiogroup" aria-label="Same result again">
                                    <button type="button" role="radio" aria-checked={!keepLook} className="cr-seg-btn" onClick={() => setKeepLook(false)}>New each time</button>
                                    <button type="button" role="radio" aria-checked={keepLook} className="cr-seg-btn" onClick={() => setKeepLook(true)}>Keep this one</button>
                                </div>
                            </div>
                            {!needsStart ? (startBlock || (
                                <div className="cr-start">
                                    <span className="cr-eyebrow">Start from a picture · to change one you have</span>
                                    <div className="cr-drop"><button type="button" className="cr-btn" onClick={() => pick('edit')}>Choose a picture</button><span className="cr-dim">drop one here, or tap one you made</span></div>
                                </div>
                            )) : null}
                            {current?.model ? (
                                <div className="cr-opt">
                                    <div className="cr-opt-l"><span>Model</span></div>
                                    <div className="cr-seg" role="radiogroup" aria-label="Model">
                                        <button type="button" role="radio" aria-checked="true" className="cr-seg-btn">{current.model.name}</button>
                                        <button type="button" className="cr-seg-btn">+ more models</button>
                                    </div>
                                    <span className="cr-dim">More models: every kind gets every open model that can run; the list per kind (fits a card, licence, gated) comes next.</span>
                                    <dl className="cr-facts">
                                        <dt>Model</dt><dd>{current.model.card ? <a className="cr-link" href={current.model.card} target="_blank" rel="noreferrer">{current.model.name}</a> : current.model.name}</dd>
                                        <dt>Licence</dt><dd>{current.model.licence} · {current.model.use}</dd>
                                        <dt>Runs on</dt><dd>{current.model.runsOn}</dd>
                                        <dt>Kept in</dt><dd>this space&apos;s files, with your words</dd>
                                        {current.rules ? <><dt>Rules</dt><dd>{current.rules}</dd></> : null}
                                    </dl>
                                </div>
                            ) : null}
                            {state.other?.length ? (
                                <div className="cr-opt">
                                    <div className="cr-opt-l"><span>Other kinds show their own <span className="cr-proposed">proposed</span></span></div>
                                    <dl className="cr-facts cr-facts--other">
                                        {state.other.map((o) => <Fragment key={o.kind}><dt>{o.kind}</dt><dd>{o.options}</dd></Fragment>)}
                                    </dl>
                                </div>
                            ) : null}
                        </aside>
                    ) : null}
                    {state.makeError ? <p className="cr-note cr-note--danger">{state.makeError}</p> : null}
                    {!state.sketch && state.note ? <p className="cr-note">{state.note}</p> : null}
                </section>
            </div>
            <div className="cr-stage">
                {/* 4 · what you made: a contact sheet */}
                <section className="cr-made" aria-label="Made here">
                    <div className="cr-section-head">
                        <h2 className="cr-h2">Your makes</h2>
                        <span className="cr-fact">{made.length}</span>
                    </div>
                    {made.length || making ? (
                        <ul className="cr-grid">
                            {making ? (
                                <li className="cr-tile cr-tile--making" aria-live="polite">
                                    <div className="cr-pic cr-pic--wait"><span className="cr-fact">making…</span></div>
                                    <p className="cr-words">{making.prompt || current?.label}</p>
                                </li>
                            ) : null}
                            {made.map((m) => (
                                <li key={m.id || m.name} className="cr-tile">
                                    <Made m={m} />
                                    <div className="cr-tile-words">
                                        <p className="cr-words">{m.short || m.prompt || m.name}</p>
                                        <p className="cr-fact" title={[m.by, when(m.at)].filter(Boolean).join(' · ')}>{[labelOf(m.kind), when(m.at).split(' ').slice(0, 2).join(' '), took(m.seconds)].filter(Boolean).join(' · ')}</p>
                                        <div className="cr-acts">
                                            <button type="button" className="cr-act" onClick={() => { if (m.prompt) setPrompt(m.prompt); pick(mainOf(m.kind)?.key || m.kind) }}>More like this</button>
                                            <button type="button" className="cr-act" onClick={() => { pick('edit'); setStart({ assetId: m.id, label: m.short || m.name }) }}>Change</button>
                                            <a className="cr-act" href={m.url} download>Keep</a>
                                        </div>
                                    </div>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="cr-note cr-empty">{state.status === 'error' ? state.error : (state.note || 'Nothing made here yet.')}</p>
                    )}
                </section>

            {/* 5 · your models: asleep or on, and where each one runs */}
            {models ? (
                <section className="cr-models" aria-label="Your models">
                    <details className="cr-models-fold">
                    <summary className="cr-section-head">
                        <h2 className="cr-h2">Your models</h2>
                        <span className="cr-fact">{models.filter((m) => m.state === 'asleep').length} asleep · {models.filter((m) => m.state === 'on').length} on · {models.filter((m) => !['asleep', 'on'].includes(m.state)).length} not set up · asleep costs nothing · open to see where they run</span>
                    </summary>
                    {state.memory ? <p className="cr-note cr-memory"><span className="cr-eyebrow">Where they stay</span> {state.memory}</p> : null}
                    <ul className="cr-model-row">
                        {models.map((m) => (
                            <li key={m.name} className={`cr-model cr-model--${m.state === 'on' ? 'on' : m.state === 'asleep' ? 'asleep' : 'none'}`}>
                                <span className="cr-model-name">{m.name}</span>
                                <span className="cr-fact"><span className="cr-sq" aria-hidden="true" />{m.state}{m.state === 'asleep' && m.wake ? ` · wakes in ~${m.wake} min` : ''}</span>
                                <span className="cr-fact cr-dim">{m.card} card</span>
                            </li>
                        ))}
                    </ul>
                    {details ? (
                        <details className="cr-details" open>
                            <summary className="cr-eyebrow">Details · where each model runs</summary>
                            <div className="cr-table-wrap">
                                <table className="cr-table">
                                    <thead><tr><th>Kind</th><th>Model</th><th>Runs on your Colab</th><th>Memory it needs</th><th>Between runs</th><th>Cost while on</th></tr></thead>
                                    <tbody>
                                        {details.map((d) => (
                                            <tr key={d.kind}>
                                                <td data-th="Kind">{d.kind}</td><td data-th="Model">{d.model}</td><td data-th="Runs on">{d.card} card</td>
                                                <td data-th="Memory">{d.memory}</td><td data-th="Between runs">{d.between}</td><td data-th="Cost while on">{d.cost}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                            <p className="cr-note">A model is only on while its card session runs. Text and code go to sleep by themselves after {state.idleStopMins} min with nothing to do; the making models get the same sleep with the make server. One L4 card holds one big model at a time, so switching kind may take a short wait. Units left: {state.unitsLeft}.</p>
                        </details>
                    ) : null}
                    </details>
                </section>
            ) : null}
            </div>
            </div>
        </div>
    )
}
