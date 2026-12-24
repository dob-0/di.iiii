import { useEffect, useRef, useSyncExternalStore } from 'react'
import { addLiveFace, faceScale } from '../liveFaces.js'
import { drawSay } from '../light.engine/lightDraw.js'
import { controlName, fromWanted, isControl, MIDI_STATE_TEXT, midiHub } from './midiHub.js'
import { controlOutput, toggleLearn } from './MidiFeeds.jsx'

const FONT = '"JetBrains Mono", ui-monospace, monospace'
const CYAN = '#4df9ff', GREEN = '#50fa7b', TEXT = '#d7dee3', MUTED = '#8b979e', DIM = 'rgba(255,255,255,.07)'

// MIDI In: every note of the keyboard on one strip, every knob and fader heard so far as a bar with its number.
const drawIn = (g, w, h, values, now) => {
    const mine = [...midiHub.controls().values()].filter((m) => fromWanted(m, values))
    const strip = 22
    const note = w / 128
    g.fillStyle = DIM; g.fillRect(0, 0, w, strip)
    for (let i = 0; i < 128; i += 12) { g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(i * note, 0, 0.5, strip) }
    const ccs = []
    for (const m of mine) {
        if (m.kind === 'note') {
            const fade = m.on ? 1 : Math.max(0, 1 - (now - m.at) / 600)
            if (fade) { g.globalAlpha = fade; g.fillStyle = m.on ? GREEN : MUTED; g.fillRect(m.number * note, strip * (1 - Math.max(0.25, m.value || 0.25)), Math.max(2, note), strip); g.globalAlpha = 1 }
        } else if (m.kind !== 'program') ccs.push(m)
    }
    ccs.sort((a, b) => a.channel - b.channel || a.number - b.number)
    const top = strip + 5, room = h - 15 - top
    g.textBaseline = 'middle'
    if (!ccs.length) { g.font = `500 9px ${FONT}`; g.textAlign = 'left'; g.fillStyle = MUTED; g.fillText('knobs and faders show here as you move them', 2, top + 10, w - 4) }
    const channels = new Set(ccs.map((m) => m.channel)).size > 1
    const cols = Math.max(4, Math.min(16, Math.floor(w / 24)))
    const rows = Math.max(1, Math.ceil(ccs.length / cols))
    const cw = w / cols, ch = Math.min(46, room / rows)
    ccs.slice(0, cols * rows).forEach((m, i) => {
        const x = (i % cols) * cw, y = top + Math.floor(i / cols) * ch
        const at = m.kind === 'bend' ? (m.value + 1) / 2 : m.value
        const bar = ch - 11
        g.fillStyle = DIM; g.fillRect(x + 1, y, cw - 3, bar)
        g.fillStyle = now - m.at < 250 ? GREEN : CYAN; g.fillRect(x + 1, y + bar * (1 - at), cw - 3, Math.max(1, bar * at))
        g.font = `500 7.5px ${FONT}`; g.textAlign = 'center'; g.fillStyle = MUTED
        g.fillText(m.kind === 'cc' ? (channels ? `${m.number}·${m.channel}` : String(m.number)) : m.kind.slice(0, 4), x + cw / 2 - 0.5, y + bar + 5, cw - 2)
    })
}
const sayIn = (values) => {
    const s = midiHub.state()
    if (s !== 'ready') return { text: MIDI_STATE_TEXT[s], warn: !['asking', 'off', 'empty'].includes(s) }
    const names = midiHub.devices()
    const wanted = values.deviceName || values.deviceId
    if (wanted && !names.some((d) => d.id === values.deviceId || d.name === values.deviceName)) return { text: `${values.deviceName || 'the chosen controller'} is not plugged in`, warn: true }
    const m = midiHub.last()
    if (m && fromWanted(m, values)) return { text: `${controlName(m)} = ${m.raw} · ch ${m.channel} · ${m.deviceName}` }
    return { text: `listening: ${wanted ? values.deviceName || 'one controller' : `${names.length} ${names.length === 1 ? 'input' : 'inputs'}`}` }
}

const drawControl = (g, w, h, node, now) => {
    const { control, min = 0, max = 1 } = node.values || {}
    const m = control ? [...midiHub.controls().values()].find((x) => isControl(x, control)) : null
    const at = m ? (m.kind === 'bend' ? (m.value + 1) / 2 : m.value) : 0
    g.fillStyle = DIM; g.fillRect(0, 30, w, h - 47)
    g.fillStyle = m && now - m.at < 250 ? GREEN : CYAN; g.fillRect(0, 30, w * at, h - 47)
    g.font = `600 17px ${FONT}`; g.textAlign = 'right'; g.textBaseline = 'middle'; g.fillStyle = m ? TEXT : MUTED
    g.fillText(m ? controlOutput(m, { min, max }).toFixed(2) : '–', w - 4, 15)
}
const sayControl = (node) => {
    if (midiHub.isLearning(node.id)) return { text: 'touch the knob, fader or pad now' }
    const s = midiHub.state()
    if (!['ready', 'asking', 'off'].includes(s)) return { text: MIDI_STATE_TEXT[s], warn: s !== 'empty' }
    const c = node.values?.control
    return { text: c ? `${controlName(c)} · ch ${c.channel} · ${c.deviceName || 'any'}` : 'press Learn, then touch a control' }
}

export default function MidiFace({ node, top, width, height, zoom = 1 }) {
    const ref = useRef(null)
    const nodeRef = useRef(node)
    useEffect(() => { nodeRef.current = node })
    const control = node.typeId === 'device.midi.control'
    const learning = useSyncExternalStore(midiHub.onChange, () => midiHub.isLearning(node.id), () => false)
    const scale = faceScale(zoom)
    useEffect(() => {
        const canvas = ref.current
        const g = canvas?.getContext?.('2d')
        if (!g) return undefined
        return addLiveFace(canvas, 33, () => {
            const now = performance.now()
            g.setTransform(scale, 0, 0, scale, 0, 0)
            g.fillStyle = '#05080a'; g.fillRect(0, 0, width, height)
            if (control) drawControl(g, width, height, nodeRef.current, now)
            else drawIn(g, width, height, nodeRef.current.values || {}, now)
            const say = control ? sayControl(nodeRef.current) : sayIn(nodeRef.current.values || {})
            drawSay(g, say.text, width, height, say)
        })
    }, [control, width, height, scale])
    const stop = (event) => event.stopPropagation()
    return (
        <>
            <canvas ref={ref} className="raw-card-preview" width={Math.round(width * scale)} height={Math.round(height * scale)} style={{ top, width, height }} data-live-face={node.typeId} aria-hidden="true" />
            {control ? (
                <button type="button" className={`raw-card-learn${learning ? ' is-on' : ''}`} style={{ top: top + 4 }} aria-pressed={learning} onPointerDown={stop} onDoubleClick={stop} onClick={(event) => { stop(event); toggleLearn(node.id) }}>
                    {learning ? 'Listening…' : 'Learn'}
                </button>
            ) : null}
        </>
    )
}
