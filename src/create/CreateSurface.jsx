import { useCallback, useEffect, useMemo, useState } from 'react'
import SurfaceBar from '../components/SurfaceBar.jsx'
import useLocalInstall from '../hooks/useLocalInstall.js'
import { loadCreate, makeOne } from './createApi.js'
import './create.css'

// `/{space}/create` — anyone signed in to the space makes with open models:
// pictures first; 3D, video, voice and music follow as each gets its model.
// Owner 2026-12-06/07: "di open tools and everyone can login and create",
// "we dont sell". Each person has their own share per day; what is made is
// kept in the space's files with the words that made it.
const SHAPE_LABEL = { square: 'Square', wide: 'Wide', tall: 'Tall' }
// option names the page says in plain words; any other option shows its own name
const OPTION_LABEL = { format: 'Write as', language: 'Language', scale: 'Larger by' }
const choiceLabel = (name, value) => name === 'scale' ? `${value}×` : name === 'format' ? ({ text: 'Text', srt: 'Subtitles' }[value] || value) : String(value)

const ACCEPT = { picture: 'image/*', sound: 'audio/*', video: 'video/*' }
const fileKind = (mime = '') => mime.startsWith('image/') ? 'picture' : mime.startsWith('audio/') ? 'sound' : mime.startsWith('video/') ? 'video' : mime.startsWith('model/') ? 'model' : 'text'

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
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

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

    const reload = useCallback(async () => {
        try {
            setState({ status: 'ready', ...(await loadCreate(spaceId)) })
        } catch (error) {
            setState({ status: 'error', error: error.message })
        }
    }, [spaceId])
    useEffect(() => { reload() }, [reload])

    const kinds = useMemo(() => state.kinds || [], [state.kinds])
    // the kind shown: the one picked, else the first that can be made
    const kind = picked || (kinds.find((k) => k.ready) || kinds[0] || {}).key || null
    const setKind = setPicked
    // kinds in their groups (Pictures · 3D and video · Sound), in the server's order
    const groups = useMemo(() => {
        const out = new Map()
        for (const k of kinds) { const g = k.group || ''; if (!out.has(g)) out.set(g, []); out.get(g).push(k) }
        return [...out.entries()]
    }, [kinds])
    const current = useMemo(() => kinds.find((k) => k.key === kind) || null, [kinds, kind])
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
    const canMake = Boolean(current?.ready && (!needsWords || prompt.trim()) && (!needsStart || start) && (!needsYes || agreed) && !making && left > 0)
    const startChoices = useMemo(() => (state.made || []).filter((m) => takesStart && fileKind(m.mime) === current.input), [state.made, takesStart, current])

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
    return (
        <div className="cr" data-testid="create-surface">
            <SurfaceBar here="create" space={spaceId} isLocalInstall={localInstall.isLocal} />
            <header className="cr-head">
                <h1 className="cr-title">create</h1>
                {share ? <span className="cr-fact">your share today · {left} of {share.max} left</span> : null}
            </header>
            <div className="cr-main">
                <section className="cr-col cr-col--make" aria-label="Make">
                    <div className="cr-groups" role="tablist" aria-label="What to make">
                        {groups.map(([group, list]) => (
                            <div className="cr-group" key={group || 'all'}>
                                {group ? <span className="cr-eyebrow cr-group-name">{group}</span> : null}
                                <div className="cr-kinds" style={{ gridTemplateColumns: `repeat(${list.length}, minmax(0, 1fr))` }}>
                                    {list.map((k) => (
                                        <button
                                            key={k.key}
                                            type="button"
                                            role="tab"
                                            className="cr-kind"
                                            aria-selected={k.key === kind}
                                            disabled={!k.ready}
                                            onClick={() => { setKind(k.key); setStart(null); setSeconds(null); setExtra({}); setAgreed(false) }}
                                        >
                                            <span>{k.label}</span>
                                        </button>
                                    ))}
                                </div>
                            </div>
                        ))}
                    </div>
                    {state.note ? <p className="cr-note">{state.note}</p> : null}
                    {takesStart ? (
                        <div className="cr-start">
                            <span className="cr-eyebrow">{needsStart ? 'Start from' : 'Start from (if you like)'} · a {current.input}</span>
                            <div className="cr-row">
                                <label className="cr-btn">
                                    Choose a file
                                    <input type="file" hidden accept={ACCEPT[current.input] || ''} onChange={(e) => { const f = e.target.files?.[0]; if (f) setStart({ file: f, label: f.name }) }} />
                                </label>
                                {startChoices.length ? (
                                    <select className="cr-select" aria-label="Or one made here" value={start?.assetId || ''} onChange={(e) => { const m = startChoices.find((x) => x.id === e.target.value); setStart(m ? { assetId: m.id, label: m.prompt ? m.prompt.slice(0, 48) : m.name } : null) }}>
                                        <option value="">or one made here…</option>
                                        {startChoices.map((m) => <option key={m.id} value={m.id}>{m.prompt ? m.prompt.slice(0, 48) : m.name}</option>)}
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
                    ) : null}
                    {takesWords ? (
                        <>
                            <label className="cr-eyebrow" htmlFor="cr-prompt">{needsWords ? (current?.wordsLabel || 'Say what to make') : 'Words (if you like)'}</label>
                            <textarea
                                id="cr-prompt"
                                className="cr-prompt"
                                placeholder={current?.placeholder || ''}
                                value={prompt}
                                onChange={(e) => setPrompt(e.target.value)}
                                onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) make() }}
                            />
                        </>
                    ) : null}
                    {hasShape ? (
                        <div className="cr-row">
                            <span className="cr-eyebrow">Shape</span>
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
                        <div className="cr-row" key={name}>
                            <span className="cr-eyebrow">{OPTION_LABEL[name] || name}</span>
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
                        <div className="cr-row">
                            <label className="cr-eyebrow" htmlFor="cr-seconds">Length · {seconds ?? secondsSpec.default} s</label>
                            <input id="cr-seconds" className="cr-range" type="range" min={secondsSpec.min} max={secondsSpec.max} step={1} value={seconds ?? secondsSpec.default} onChange={(e) => setSeconds(Number(e.target.value))} />
                        </div>
                    ) : null}
                    <button type="button" className="cr-btn cr-btn--live cr-make" disabled={!canMake} onClick={make}>
                        {making ? 'Making…' : 'Create'}
                    </button>
                    {state.makeError ? <p className="cr-note cr-note--danger">{state.makeError}</p> : null}
                    {current?.model ? (
                        <dl className="cr-facts">
                            <dt>Model</dt><dd>{current.model.card ? <a className="cr-link" href={current.model.card} target="_blank" rel="noreferrer">{current.model.name}</a> : current.model.name}</dd>
                            <dt>Licence</dt><dd>{current.model.licence} · {current.model.use}</dd>
                            <dt>Runs on</dt><dd>{current.model.runsOn}</dd>
                            <dt>Kept in</dt><dd>this space&apos;s files, with your words</dd>
                            {current.rules ? <><dt>Rules</dt><dd>{current.rules}</dd></> : null}
                        </dl>
                    ) : null}
                </section>
                <section className="cr-col cr-col--made" aria-label="Made here">
                    <div className="cr-made-head">
                        <span className="cr-eyebrow">Made in this space · {made.length}</span>
                    </div>
                    <div className="cr-scroll">
                        {made.length || making ? (
                            <ul className="cr-grid">
                                {making ? (
                                    <li className="cr-tile cr-tile--making" aria-live="polite">
                                        <div className="cr-pic cr-pic--wait"><span className="cr-fact">making…</span></div>
                                        <p className="cr-words">{making.prompt || current?.label}</p>
                                    </li>
                                ) : null}
                                {made.map((m) => (
                                    <li key={m.name} className="cr-tile">
                                        <Made m={m} />
                                        {m.prompt ? <p className="cr-words">{m.prompt}</p> : null}
                                        <p className="cr-fact">{[kinds.find((k) => k.key === m.kind)?.label || m.kind, m.by, when(m.at), m.seconds != null ? `${m.seconds} s` : null].filter(Boolean).join(' · ')}</p>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className="cr-note cr-empty">{state.status === 'error' ? state.error : (state.note || 'Nothing made here yet.')}</p>
                        )}
                    </div>
                </section>
            </div>
        </div>
    )
}
