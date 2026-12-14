import { useState } from 'react'
import '../../styles/models.css'

// The Monitor's Models tab (owner 12-14 N9316 "i need to di ui for the models"): his models on his Colab, one row each,
// with state, cost per hour, start and stop, and one try box. B6 SKETCH: the buttons do nothing yet; the numbers in SAMPLE
// are the measured ones of 12-14 (colab-llm README "Models" table, the create-models pilot, Colab's own balance read).
// Owner only: Colab's terms allow his own use, never the team's or the public's.

export const SAMPLE = {
    read: '14 Dec 04:58',
    unitsLeft: 1804.4,
    burning: 0,
    groups: [
        {
            id: 'text', card: 'T4', cardNote: '16 GB', rate: 1.32, start: null, state: 'stopped',
            models: [{ kind: 'Text', name: 'Qwen3.5 9B', does: 'answers, writes', speed: '32.5 tokens/s' }],
        },
        {
            id: 'code', card: 'G4', cardNote: '96 GB', rate: 15.08, start: '~21 min', state: 'stopped',
            models: [{ kind: 'Code', name: 'Qwen3-Coder-Next 80B', does: 'OpenCode, 262k context', speed: '208 tokens/s' }],
        },
        {
            id: 'create', card: 'L4', cardNote: '24 GB', rate: null, start: null, state: 'stopped', shared: 'one card runs all four',
            models: [
                { kind: 'Picture', name: 'FLUX.2 klein 4B', does: 'make, edit', speed: '6.3 s a picture' },
                { kind: 'Voice', name: 'VoxCPM2', does: 'speak, clone a voice', speed: '4.6 s of speech in 4.1 s' },
                { kind: 'Speech to text', name: 'Whisper large v3 turbo', does: 'listen, write down', speed: '4.6 s heard in 1.4 s' },
                { kind: 'Music', name: 'ACE-Step 1.5', does: 'a track from words', speed: '30 s made in 21.1 s' },
            ],
        },
        {
            id: '3d', card: 'A100', cardNote: '40 GB', rate: null, start: null, state: 'next',
            models: [{ kind: '3D', name: 'TRELLIS.2 4B', does: 'a 3D object from a picture', speed: 'not set up yet' }],
        },
    ],
    tryBox: {
        kind: 'Picture',
        prompt: 'A wide photo of a laser show in a dark concert hall: thin green beams fan out through haze over a crowd in silhouette, a DJ booth glowing at the far end',
        result: { src: '/models-sketch/picture.jpg', made: '6.3 s on the L4', when: '14 Dec 03:58, first test' },
    },
}

const STATE = { running: ['Running', 'success'], starting: ['Starting', 'warning'], stopped: ['Stopped', 'muted'], next: ['Not set up', 'muted'] }
const units = (n) => n.toLocaleString('en-US', { maximumFractionDigits: 1 })
const hoursLeft = (left, rate) => (rate ? `${units(Math.floor(left / rate))} h left` : 'rate read at first start')

function Group({ g, left, onTry, picked }) {
    const [label, tone] = STATE[g.state]
    const idle = g.state === 'next'
    return (
        <section className={`models-group tone-${tone}`} data-models-group={g.id} data-state={g.state}>
            <header className="models-card">
                <span className="models-card-name">{g.card}<i>{g.cardNote}</i></span>
                <span className={`models-state tone-${tone}`}><b aria-hidden="true" />{label}</span>
                <span className="models-cost">{idle ? 'not set up' : g.rate ? `${g.rate} units/h` : '— units/h'}<i>{idle ? 'A100 card, 40 GB' : hoursLeft(left, g.rate)}</i></span>
                <span className="models-start-time">{idle ? 'next wave' : g.start ? `starts in ${g.start}` : 'start time: first start'}</span>
                <button type="button" className="preferences-inline-action models-go" disabled={idle}>{g.state === 'running' ? 'Stop' : 'Start'}</button>
            </header>
            {g.shared ? <p className="models-shared">{g.shared}: starting one starts them all</p> : null}
            <ul className="models-rows">
                {g.models.map((m) => (
                    <li key={m.kind} className={`models-row${m.kind === picked ? ' is-picked' : ''}`} data-models-row={m.kind}>
                        <span className="models-kind">{m.kind}</span>
                        <span className="models-name">{m.name}<i>{m.does}</i></span>
                        <span className="models-speed">{m.speed}</span>
                        <button type="button" className="preferences-inline-action models-try" disabled={idle} onClick={() => onTry(m.kind)}>Try</button>
                    </li>
                ))}
            </ul>
        </section>
    )
}

export default function MonitorModels({ data = SAMPLE }) {
    const [kind, setKind] = useState(data.tryBox.kind)
    const kinds = data.groups.filter((g) => g.state !== 'next').flatMap((g) => g.models.map((m) => m.kind))
    const t = data.tryBox
    return (
        <div className="models" data-models-tab="">
            <div className="models-strip">
                <span className="models-big">{units(data.unitsLeft)}<i>units left</i></span>
                <span className="models-big">{data.burning}<i>units/h now</i></span>
                <p className="models-only">Only you see this tab. Colab is for your own use; keys stay on di‑server. Every model stops by itself after 20 idle minutes.</p>
                <span className="models-read">Colab read {data.read}</span>
            </div>
            <div className="models-body">
                <div className="models-list">
                    {data.groups.map((g) => <Group key={g.id} g={g} left={data.unitsLeft} onTry={setKind} picked={kind} />)}
                </div>
                <section className="models-try-box" aria-label="Try a model">
                    <div className="models-try-kinds" role="tablist" aria-label="Model to try">
                        {kinds.map((k) => (
                            <button key={k} type="button" role="tab" aria-selected={k === kind} className={`monitor-tab${k === kind ? ' is-active' : ''}`} onClick={() => setKind(k)}>{k}</button>
                        ))}
                    </div>
                    <textarea className="models-prompt" rows={3} defaultValue={t.prompt} aria-label="What to make" />
                    <div className="models-send">
                        <button type="button" className="preferences-inline-action models-go">Make it</button>
                        <span>The L4 is stopped: Make it starts it first, then makes.</span>
                    </div>
                    <figure className="models-result">
                        <img src={t.result.src} alt="What the model made from these words" />
                        <figcaption><b>Made in {t.result.made}</b>{t.result.when}</figcaption>
                    </figure>
                </section>
            </div>
        </div>
    )
}
