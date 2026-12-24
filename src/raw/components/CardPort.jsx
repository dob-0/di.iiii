import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { formatPortValue } from '../../project/graph/formatPortValue.js'
import { cardPortText } from '../utils/cardPortValue.js'
import { clampValue, computeDragValue } from './ScrubNumberInput.jsx'

// The value on a joint of a card, live, and changed right there: drag a number sideways, click it to type,
// click a switch, click a colour. A joint with a wire in it only reads.

// one timer for every value on screen
const readers = new Set()
let timer = null
const subscribe = (fn) => {
    readers.add(fn)
    timer ??= setInterval(() => { for (const read of readers) read() }, 100)
    return () => { readers.delete(fn); if (!readers.size) { clearInterval(timer); timer = null } }
}

const takeFocus = (field) => field?.focus()
const HOLDS = new Set(['value.number', 'value.color', 'value.boolean'])

export default function CardPort({ node, port, dir, wired = false, beside = false, read, onSet = null }) {
    const text = useSyncExternalStore(subscribe, () => {
        const v = cardPortText(node, port, read(node, port, dir), { dir })
        return v ? `${v.swatch || ''}|${v.text}` : ''
    })
    const [typing, setTyping] = useState(null)
    const held = useRef(null)
    const colour = useRef(null)
    // a Number, a Colour, a Boolean: what it gives is what you set on it
    const own = dir === 'out' && HOLDS.has(node.typeId)
    const editable = (own || (dir === 'in' && !wired)) && Boolean(onSet) && !port.options && !port.optionsFrom
    const kind = !editable ? null : port.type === 'number' ? 'number' : port.type === 'color' ? 'colour' : port.type === 'boolean' || port.toggle ? 'switch' : null
    const set = useCallback((value) => onSet?.(node.id, own ? 'value' : port.id, value), [onSet, node.id, own, port.id])
    useEffect(() => () => held.current?.end?.(), [])

    const press = (event) => {
        if (!kind || event.button !== 0) return
        event.stopPropagation()
        if (kind === 'switch') { event.preventDefault(); const now = read(node, port, dir); set(!(now === true || Number(now) > 0)); return }
        if (kind === 'colour') { colour.current?.click(); return }
        event.preventDefault()
        const startValue = Number(read(node, port, dir)) || 0
        const start = event.clientX
        const h = held.current = { moved: false, frame: null, next: null }
        const flush = () => { h.frame = null; if (h.next !== null) set(h.next) }
        const move = (e) => {
            const deltaX = e.clientX - start
            if (!h.moved && Math.abs(deltaX) < 3) return
            h.moved = true
            h.next = computeDragValue({ startValue, deltaX, step: port.step, min: port.min, max: port.max, shiftKey: e.shiftKey, altKey: e.altKey, ctrlKey: e.ctrlKey })
            h.frame ??= requestAnimationFrame(flush)
        }
        const up = () => { h.end(); if (h.moved) flush(); else setTyping(String(startValue)) }
        h.end = () => { cancelAnimationFrame(h.frame); h.frame = null; window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); held.current = null }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', up)
        window.addEventListener('pointercancel', up)
    }
    const done = (keep) => {
        const n = Number(String(typing).replace(',', '.'))
        if (keep && typing !== null && String(typing).trim() !== '' && Number.isFinite(n)) set(clampValue(n, port.min, port.max))
        setTyping(null)
    }
    if (typing !== null) {
        return (
            <input
                className="raw-graph-port-type"
                aria-label={port.label || port.id}
                ref={takeFocus}
                value={typing}
                onFocus={(event) => event.target.select()}
                onChange={(event) => setTyping(event.target.value)}
                onPointerDown={(event) => event.stopPropagation()}
                onDoubleClick={(event) => event.stopPropagation()}
                onBlur={() => done(true)}
                onKeyDown={(event) => { event.stopPropagation(); if (event.key === 'Enter') done(true); if (event.key === 'Escape') { event.preventDefault(); done(false) } }}
            />
        )
    }
    if (!text && !kind) return null
    // the keyboard's way to the same value is the settings beside the canvas
    const quiet = (event) => event.stopPropagation()
    const hands = kind ? { role: 'button', tabIndex: -1, onPointerDown: press, onClick: quiet, onDoubleClick: quiet } : {}
    const [swatch, words] = [text.slice(0, text.indexOf('|')), text.slice(text.indexOf('|') + 1)]
    return (
        <span
            className={`raw-graph-port-value${beside ? ' is-beside' : ''}${kind ? ` is-live is-${kind}` : ''}`}
            data-port-value={port.id}
            title={kind === 'number' ? 'Drag sideways, or click to type' : kind ? 'Click to change' : undefined}
            {...hands}
        >
            {swatch ? <i style={{ background: swatch }} /> : null}
            {text ? words : kind === 'switch' ? 'off' : 'set'}
            {kind === 'colour' ? <input ref={colour} type="color" tabIndex={-1} aria-hidden="true" value={swatch || '#ffffff'} onChange={(event) => set(event.target.value)} onPointerDown={(event) => event.stopPropagation()} /> : null}
        </span>
    )
}

// What runs through the wire under the pointer.
export function WireValue({ x, y, node, port, read }) {
    const text = useSyncExternalStore(subscribe, () => {
        const v = formatPortValue(read(node, port, 'out'), port.type)
        return v.empty ? '' : v.text
    })
    return <text className="raw-graph-wire-value" x={x} y={y}>{text ? `${port.label || port.id}: ${text}` : port.label || port.id}</text>
}
