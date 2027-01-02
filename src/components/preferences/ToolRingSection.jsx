import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { apiBaseUrl } from '../../services/apiClient.js'
import { ModuleSection } from './PreferencesShared.jsx'
import '../../styles/tool-ring.css'

// The tool ring at your pointer, set from di (owner N11507 "we can have it as app and customzible where u can set what u want",
// N11509): which tools, their order, names and jobs, and the button that opens it. Source: /api/monitor/ring (serverXR →
// di-tool-ring on this computer). The picture is drawn by the ring's own code from what is on the page now, so what you see is
// what opens at your pointer. Nothing changes on the ring until Save; the save before is one press away.

const DOES = {
    ask: 'Takes you to the chat that asks you',
    press: 'Shows what waits for your Enter, you click Yes',
    merge: 'Shows what is ready to merge, you click Yes',
    note: 'You type, it goes to the chat',
    shot: 'A picture of the desktop goes to the chat',
    app: 'Lists the open di windows, you pick one',
    lock: 'Locks the screen',
    set: 'Opens the Tool ring window'
}
const OWN = [['web', 'Web page'], ['program', 'Program'], ['desk', 'Desktop']]
const MOUSE = [['front', 'Front thumb button'], ['back', 'Back thumb button'], ['none', 'No thumb button']]
// the other ways to open it, each with its own row. A ring older than a row does not send the setting, so the row stays away
const WAYS = [
    ['middle', 'Middle button', 'The middle button held opens the ring', [[true, 'Opens it'], [false, 'Off']]],
    ['swipe', 'Touchpad', 'A three-finger swipe opens the ring', [[true, 'Three fingers'], [false, 'Off']]],
    ['key', 'One key', 'The one key that opens the ring when it is held', [['tick', '` held'], ['caps', 'Caps Lock'], ['none', 'Off']]]
]
const DRAW_MS = 150
const RECHECK_MS = 1500

export async function callRing(path = '', { method = 'GET', body } = {}) {
    try {
        const res = await fetch(`${apiBaseUrl}/api/monitor/ring${path}`, { method, credentials: 'include', headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(navigator.webdriver ? { 'x-di-driven': '1' } : {}) }, body: body ? JSON.stringify(body) : undefined })
        const json = await res.json().catch(() => ({}))
        return { ...json, status: res.status, ok: res.ok && json.ok === true }
    } catch {
        return { status: 0, ok: false, said: 'di did not answer.' }
    }
}

// where the ring can be set: its own window, or di on the computer that has it
const RING_DOORS = 'On the computer that has the ring, open Tool ring from its launcher, or http://diiii.localhost/ → Admin → Tool ring.'

// why the page cannot open here, in words
export const ringDoorWords = (out) => {
    if (out.status === 404) return `This di cannot set the ring. ${RING_DOORS}`
    if (out.status === 401) return 'Sign in to your di to set the ring.'
    if (out.status === 403) return `${out.said || 'Refused.'} ${RING_DOORS}`
    return out.said || `The ring did not answer (status ${out.status}).`
}

const newId = (tools) => {
    let n = Date.now()
    while (tools.some((t) => t.id === `own${n.toString(36)}`)) n += 1
    return `own${n.toString(36)}`
}

// changes you did not save stay in this window when you open another part of Admin; they come back only over the settings they started from
const KEPT = 'di.toolRing.draft'
const keep = (value) => { try { if (value) sessionStorage.setItem(KEPT, JSON.stringify(value)); else sessionStorage.removeItem(KEPT) } catch { /* no storage: nothing is kept */ } }
const keptFor = (settings) => {
    try {
        const k = JSON.parse(sessionStorage.getItem(KEPT) || 'null')
        return k && JSON.stringify(k.from) === JSON.stringify(settings) && k.draft?.open && Array.isArray(k.draft.tools) ? k.draft : settings
    } catch { return settings }
}

export function savedWords(out) {
    if (out.applied) return 'Saved. Your ring has it now.'
    if (out.running) return 'Saved. The ring takes it when it is off the screen.'
    return 'Saved. The ring is not running on this computer: it takes it when it starts.'
}

// what a program is called on its tile: its own name, made short enough by the ring
const tileName = (p) => p.tile || p.name

function ToField({ tool, programs, limits, onChange }) {
    if (tool.do === 'web') {
        return <input className="preferences-input" type="text" inputMode="url" value={tool.to} placeholder="address, like di.studio" aria-label={`Web address of ${tool.name || 'the new tool'}`} onChange={(e) => onChange({ to: e.target.value })} />
    }
    if (tool.do === 'desk') {
        return <input className="preferences-input" type="number" min={1} max={limits.desk} value={tool.to} aria-label={`Desktop number of ${tool.name || 'the new tool'}`} onChange={(e) => onChange({ to: e.target.value === '' ? '' : Number(e.target.value) })} />
    }
    const known = programs.some((p) => p.id === tool.to)
    return (
        <select className="preferences-input" value={tool.to} aria-label={`Program of ${tool.name || 'the new tool'}`}
            onChange={(e) => {
                const p = programs.find((x) => x.id === e.target.value)
                const wasOurs = !tool.name || tool.name === 'Program' || programs.some((x) => x.id === tool.to && tileName(x) === tool.name)
                onChange({ to: e.target.value, ...(p && wasOurs ? { name: tileName(p).slice(0, limits.name) } : {}) })
            }}>
            {known ? null : <option value={tool.to}>{tool.to ? `${tool.app || tool.to} (not installed here)` : 'Pick a program'}</option>}
            {programs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
    )
}

function ToolRow({ tool, place, first, last, picked, programs, limits, onChange, onMove, onRemove, onPick }) {
    const own = !(tool.do in DOES)
    const name = tool.name || 'the new tool'
    return (
        <li className={`tool-ring-row${tool.on ? '' : ' is-off'}${picked ? ' is-picked' : ''}`} data-ring-tool={tool.id} onFocus={() => tool.on && onPick(tool.id)}>
            <span className="tool-ring-place" aria-hidden="true">{place || '–'}</span>
            <button type="button" role="switch" aria-checked={tool.on} aria-label={`${name} on the ring`} className={`preferences-inline-action tool-ring-switch${tool.on ? ' is-on' : ''}`} onClick={() => onChange({ on: !tool.on })}>{tool.on ? 'On' : 'Off'}</button>
            <input className="preferences-input tool-ring-name" type="text" value={tool.name} maxLength={limits.name} aria-label={`Name of ${name}`} onChange={(e) => onChange({ name: e.target.value })} />
            <div className="tool-ring-does">
                {own ? <ToField tool={tool} programs={programs} limits={limits} onChange={onChange} /> : DOES[tool.do]}
            </div>
            <div className="tool-ring-move">
                <button type="button" className="preferences-inline-action" aria-label={`Move ${name} up`} title="Up" disabled={first} onClick={() => onMove(-1)}>
                    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 8l4-4 4 4" fill="none" stroke="currentColor" /></svg>
                </button>
                <button type="button" className="preferences-inline-action" aria-label={`Move ${name} down`} title="Down" disabled={last} onClick={() => onMove(1)}>
                    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" /></svg>
                </button>
                {own ? (
                    <button type="button" className="preferences-inline-action warning" aria-label={`Remove ${name}`} title="Remove" onClick={onRemove}>
                        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" fill="none" stroke="currentColor" /></svg>
                    </button>
                ) : null}
            </div>
        </li>
    )
}

function Choice({ label, options, value, onPick }) {
    return (
        <div className="tool-ring-choice" role="radiogroup" aria-label={label}>
            {options.map(([key, words]) => (
                <button key={String(key)} type="button" role="radio" aria-checked={value === key} className={`preferences-inline-action${value === key ? ' is-on' : ''}`} onClick={() => onPick(key)}>{words}</button>
            ))}
        </div>
    )
}

export default function ToolRingSection({ load = callRing }) {
    const [data, setData] = useState(null)
    const [door, setDoor] = useState(null)
    const [draft, setDraft] = useState(null)
    const [sel, setSel] = useState(null)
    const [pic, setPic] = useState(null)
    const [refused, setRefused] = useState(null) // why the ring cannot be like the page now
    const [said, setSaid] = useState(null)       // { words, bad } of the last press
    const [busy, setBusy] = useState(false)
    const drawn = useRef(0)

    // what the ring answered becomes the page, except what you changed while it was answering (`sent` = the page as it was sent)
    const take = useCallback((out, sent) => { setData(out); setDraft((now) => (sent && now !== sent ? now : sent ? out.settings : keptFor(out.settings))) }, [])
    useEffect(() => {
        let alive = true
        load().then((out) => {
            if (!alive) return
            if (!out.ok) { setDoor(ringDoorWords(out)); return }
            take(out)
            setSel(out.settings.tools.find((t) => t.on)?.id || null) // its card fills the picture from the start
        })
        return () => { alive = false }
    }, [load, take])

    // the picture follows the page: the ring's own code draws it, and says why when these settings cannot be
    useEffect(() => {
        if (!draft) return undefined
        const mine = ++drawn.current
        const t = setTimeout(async () => {
            const out = await load('/draw', { method: 'POST', body: { settings: draft, sel } })
            if (mine !== drawn.current) return
            if (out.ok) { setPic(out); setRefused(null) } else setRefused(out.said || 'The ring could not be drawn.')
        }, DRAW_MS)
        return () => clearTimeout(t)
    }, [draft, sel, load])

    const changed = useMemo(() => Boolean(data && draft) && JSON.stringify(draft) !== JSON.stringify(data.settings), [data, draft])
    const unsaved = changed || Boolean(data?.problem) // a refused file: the starting set on the page is not saved yet either
    useEffect(() => {
        if (data) keep(changed ? { from: data.settings, draft } : null)
        if (!changed) return undefined
        const stay = (e) => { e.preventDefault() }
        window.addEventListener('beforeunload', stay)
        return () => window.removeEventListener('beforeunload', stay)
    }, [changed, data, draft])

    if (door) return <ModuleSection title="Tool ring" subtitle="The tools at your pointer"><div className="preferences-empty" data-ring-door="">{door}</div></ModuleSection>
    if (!draft) return <ModuleSection title="Tool ring" subtitle="The tools at your pointer"><div className="preferences-empty">Reading your ring…</div></ModuleSection>

    const { limits, programs, defaults } = data
    const change = (next) => { setSaid(null); setDraft(next) }
    const setTool = (id, part) => change({ ...draft, tools: draft.tools.map((t) => (t.id === id ? { ...t, ...part } : t)) })
    const setOpen = (part) => change({ ...draft, open: { ...draft.open, ...part } })
    const move = (i, by) => {
        const tools = [...draft.tools]
        const [t] = tools.splice(i, 1)
        tools.splice(i + by, 0, t)
        change({ ...draft, tools })
    }
    const onCount = draft.tools.filter((t) => t.on).length
    const add = (kind, words) => {
        const id = newId(draft.tools)
        const t = { id, do: kind, name: words, on: onCount < limits.on, to: kind === 'desk' ? 1 : '' }
        // a new tool goes after the last one that is on, so it gets the next place on the ring
        const at = draft.tools.reduce((n, x, i) => (x.on ? i + 1 : n), 0)
        const tools = [...draft.tools]
        tools.splice(at, 0, t)
        change({ ...draft, tools })
        setSel(id)
    }
    const remove = (id) => { if (sel === id) setSel(null); change({ ...draft, tools: draft.tools.filter((t) => t.id !== id) }) }
    // the ring's own tools as they came, in their places; your own tools stay in the list, off
    const starting = () => change({ ...defaults, tools: [...defaults.tools, ...draft.tools.filter((t) => !(t.do in DOES)).map((t) => ({ ...t, on: false }))] })

    const send = async (path, options) => {
        const sent = draft
        setBusy(true)
        const out = await load(path, options)
        setBusy(false)
        if (!out.ok) { setSaid({ words: `Not saved. ${out.said || ''}`.trim(), bad: true }); return }
        take(out, sent)
        setSaid({ words: savedWords(out), bad: !out.applied })
        if (out.running && !out.applied) {
            setTimeout(async () => {
                const again = await load()
                if (again.ok && again.applied) { setData(again); setSaid((s) => (s ? { words: savedWords(again), bad: false } : s)) }
            }, RECHECK_MS)
        }
    }

    // the number on the tile, as the picture has it: with "the likeliest one" on top it is not always the list's own order
    const placeOf = (id) => (pic?.tiles.findIndex((t) => t.id === id) ?? -1) + 1
    const words = refused && unsaved ? refused : said?.words || (changed ? 'Not saved yet.' : data.problem ? `Your saved settings were refused (${data.problem}). This is the starting set: Save keeps it.` : data.running ? (data.applied ? 'This is what your ring has now.' : 'The ring has not taken these settings yet.') : 'The ring is not running on this computer.')
    const bad = refused && unsaved ? true : said ? said.bad : !changed && (Boolean(data.problem) || !data.applied)
    return (
        <div className="tool-ring" data-ring-page="">
            <section className="tool-ring-view" aria-label="Your ring">
                <div className={`tool-ring-pic${refused ? ' is-old' : ''}`}>
                    {pic ? (
                        <>
                            <img src={`data:image/png;base64,${pic.png}`} width={pic.w} height={pic.h} alt={`The ring with ${pic.tiles.length} tools`} />
                            {pic.tiles.map((t) => (
                                <button key={t.id} type="button" className="tool-ring-tile" aria-label={`Show ${draft.tools.find((x) => x.id === t.id)?.name || t.id}`} aria-pressed={sel === t.id}
                                    style={{ left: `${(t.x / pic.w) * 100}%`, top: `${(t.y / pic.h) * 100}%`, width: `${(t.w / pic.w) * 100}%`, height: `${(t.h / pic.h) * 100}%` }}
                                    onClick={() => setSel(sel === t.id ? null : t.id)} />
                            ))}
                        </>
                    ) : null}
                </div>
                <div className={`tool-ring-save${bad ? ' is-bad' : changed ? ' is-new' : ''}`}>
                    <p role="status" data-ring-said="">{words}</p>
                    <button type="button" className="preferences-inline-action tool-ring-go" disabled={!unsaved || busy || Boolean(refused)} onClick={() => send('', { method: 'PUT', body: { settings: draft } })}>{busy ? 'Saving' : 'Save'}</button>
                    <button type="button" className="preferences-inline-action" disabled={!changed || busy} onClick={() => { setSel(null); setSaid(null); setRefused(null); setDraft(data.settings) }}>Drop changes</button>
                </div>
                <dl className="tool-ring-open">
                    <dt>Opens with</dt>
                    <dd><Choice label="The mouse button that opens the ring" options={MOUSE} value={draft.open.mouse} onPick={(mouse) => setOpen({ mouse })} /></dd>
                    {WAYS.filter(([key]) => key in draft.open).map(([key, name, label, options]) => (
                        <Fragment key={key}>
                            <dt>{name}</dt>
                            <dd><Choice label={label} options={options} value={draft.open[key]} onPick={(value) => setOpen({ [key]: value })} /></dd>
                        </Fragment>
                    ))}
                    <dt>Shift + Super</dt>
                    <dd className="tool-ring-keys">
                        <Choice label="Shift and Super held open the ring" options={[[true, 'Opens it too'], [false, 'Off']]} value={draft.open.keys} onPick={(keys) => setOpen({ keys })} />
                        {draft.open.keys ? (
                            <label className="tool-ring-hold">after <input type="range" min={limits.holdMin} max={limits.holdMax} step={20} value={draft.open.hold_ms} aria-label="How long to hold Shift and Super" onChange={(e) => setOpen({ hold_ms: Number(e.target.value) })} /> <span className="mono">{(draft.open.hold_ms / 1000).toFixed(2)} s</span></label>
                        ) : null}
                    </dd>
                    {'place' in draft ? (
                        <>
                            <dt>Over a chat, the clock, a page</dt>
                            <dd><Choice label="What the ring shows over a chat, the clock or a page" options={[[true, 'Their own tools'], [false, 'Always this ring']]} value={draft.place} onPick={(place) => change({ ...draft, place })} /></dd>
                        </>
                    ) : null}
                    <dt>On top</dt>
                    <dd><Choice label="Which tool is on top" options={[['smart', 'The likeliest one'], ['fixed', 'Always number 1']]} value={draft.top} onPick={(top) => change({ ...draft, top })} /></dd>
                </dl>
            </section>

            <section className="tool-ring-tools" aria-label="Tools">
                <header>
                    <h2>Tools</h2>
                    <span className="mono" data-ring-count="">{onCount} of {limits.on} on</span>
                </header>
                <ol className="tool-ring-list">
                    {draft.tools.map((t, i) => (
                        <ToolRow key={t.id} tool={t} place={t.on ? placeOf(t.id) : 0} first={i === 0} last={i === draft.tools.length - 1} picked={sel === t.id} programs={programs} limits={limits}
                            onChange={(part) => setTool(t.id, part)} onMove={(by) => move(i, by)} onRemove={() => remove(t.id)} onPick={setSel} />
                    ))}
                </ol>
                <div className="tool-ring-add">
                    <span>Add your own</span>
                    {OWN.map(([kind, label]) => <button key={kind} type="button" className="preferences-inline-action" disabled={draft.tools.length >= limits.all} onClick={() => add(kind, label)}>{label}</button>)}
                </div>
                <div className="tool-ring-back">
                    <button type="button" className="preferences-inline-action" disabled={busy} onClick={starting}>Starting set</button>
                    <button type="button" className="preferences-inline-action" disabled={busy || changed || !data.back} title={changed ? 'Save or drop your changes first' : undefined} onClick={() => send('/back', { method: 'POST', body: {} })}>Back to the save before</button>
                </div>
            </section>
        </div>
    )
}
