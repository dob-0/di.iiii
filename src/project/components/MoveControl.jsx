// The visitor's Move control: how fast and how the view moves (the standard move, studio/navigation/freeMove.js), in the
// corner with Walk / Fly, Inside and Low / High. One small button; it opens a card with the two settings and nothing else —
// Speed (empty is Auto, a number is metres a wheel step) and Turn (around a point ahead, or where you stand). The same two
// the Studio's Scene window has, written to the same per-device preference, so what is set in one holds in the other.
// Loaded lazily (PublicProjectViewer.jsx): it reads the move's own speed reading, which comes with three.
import { useEffect, useId, useRef, useState } from 'react'
import { overlayButtonStyle, overlayCardStyle } from './publicViewerStyles.js'
import { TURN_MODES } from '../../studio/navigation/freeMove.js'
import { FLY_KEYS, FLY_KEYS_LABEL, flyKeysFor } from '../../studio/navigation/flyKeys.js'
import { MOVES, moveFor } from '../../studio/navigation/moves.js'
import { MOVE_HINT, MOVE_LABEL, SPEED_LABEL, TURN_LABELS, autoLabel, metresText, useMoveSettings, useSpeedField } from '../../studio/navigation/useMoveSettings.js'

const CYAN = 'var(--di-cyan, #4df9ff)'
const lit = { background: 'rgba(77, 249, 255, 0.22)', border: `1px solid ${CYAN}`, color: CYAN }

const card = {
    ...overlayCardStyle,
    position: 'absolute',
    top: 'calc(100% + 0.4rem)',
    right: 0,
    zIndex: 21,
    boxSizing: 'border-box',
    width: '17.5rem',
    maxWidth: 'calc(100vw - 2rem)',
    padding: '0.6rem',
    display: 'grid',
    // one column that may shrink: without it the row's two items (the field and Auto) keep their natural width and run past the card
    gridTemplateColumns: 'minmax(0, 1fr)',
    gap: '0.35rem',
    textAlign: 'left'
}
const caption = { fontSize: '0.75rem', color: 'rgba(245, 247, 250, 0.62)' }
const row = { display: 'flex', gap: '0.35rem', alignItems: 'stretch' }
const field = {
    ...overlayButtonStyle,
    boxSizing: 'border-box',
    flex: 1,
    minWidth: 0,
    minHeight: 40,
    padding: '0 0.6rem',
    fontFamily: 'inherit',
    fontSize: '0.9rem',
    cursor: 'text'
}
const choice = { ...overlayButtonStyle, boxSizing: 'border-box', flex: 1, minHeight: 44, padding: '0 0.5rem', fontFamily: 'inherit', fontSize: '0.85rem', lineHeight: 1.2 }

// In the phone's row (components/PhoneBar.jsx) the row gives the button its look and the card opens upwards, as wide as the phone.
// under one line of buttons on a phone on its side: as high as what is left of the screen, the rest scrolls
const cardInLine = { ...card, maxHeight: 'calc(100dvh - 8rem)', overflowY: 'auto' }
const cardInRow = { ...card, top: 'auto', bottom: '100%', left: 0, width: 'auto', maxWidth: 'none' }

// `moves` is the list of named moves (moves.js); a test passes a second one. With one move: a heading line, no picker.
export default function MoveControl({ buttonStyle = overlayButtonStyle, wrapStyle = { position: 'relative' }, inRow = false, inLine = false, moves = MOVES }) {
    const [open, setOpen] = useState(false)
    const wrap = useRef(null)
    const trigger = useRef(null)
    const speedId = useId()
    const { speed, turn, move, flyKeys, setSpeed, setTurn, setMove, setFlyKeys, isAuto, auto } = useMoveSettings()
    const current = moveFor(move, moves)
    const speedField = useSpeedField({ speed, setSpeed })

    // The card closes on a press anywhere else (a drag in the room, the next button) and on Escape.
    useEffect(() => {
        if (!open) return undefined
        const away = (event) => { if (!wrap.current?.contains(event.target)) setOpen(false) }
        const onKey = (event) => {
            if (event.key !== 'Escape') return
            setOpen(false)
            trigger.current?.focus()
        }
        document.addEventListener('pointerdown', away, true)
        document.addEventListener('keydown', onKey)
        return () => {
            document.removeEventListener('pointerdown', away, true)
            document.removeEventListener('keydown', onKey)
        }
    }, [open])

    return (
        <div ref={wrap} style={inRow ? undefined : wrapStyle}>
            <button
                ref={trigger}
                type="button"
                aria-expanded={open}
                title={MOVE_HINT}
                style={inRow ? undefined : { ...buttonStyle, minWidth: 104, minHeight: 44, ...(open ? lit : null) }}
                onClick={() => setOpen((was) => !was)}
            >
                Move
            </button>
            {open ? (
                <div role="group" aria-label="Move" style={inRow ? cardInRow : inLine ? cardInLine : card}>
                    {moves.length < 2 ? (
                        <span style={{ ...caption, color: 'inherit' }}><strong>{current.label}</strong>{' \u00b7 '}{current.about}</span>
                    ) : (
                        <>
                            <div style={row} role="group" aria-label={MOVE_LABEL}>
                                {moves.map((m) => (
                                    <button key={m.id} type="button" aria-pressed={current.id === m.id} style={{ ...choice, ...(current.id === m.id ? lit : null) }} onClick={() => setMove(m.id)}>
                                        {m.label}
                                    </button>
                                ))}
                            </div>
                            <span style={caption}>{current.about}</span>
                        </>
                    )}
                    <label htmlFor={speedId} style={caption}>{SPEED_LABEL}</label>
                    <div style={row}>
                        <input
                            id={speedId}
                            type="number"
                            inputMode="decimal"
                            step="any"
                            style={field}
                            placeholder={metresText(auto) || 'metres'}
                            value={speedField.value}
                            onChange={speedField.onChange}
                            onBlur={speedField.onBlur}
                        />
                        <button type="button" aria-pressed={isAuto} title="Set from the size of the space" style={{ ...choice, flex: '0 0 auto', minHeight: 40, ...(isAuto ? lit : null) }} onClick={speedField.reset}>
                            {autoLabel(auto)}
                        </button>
                    </div>
                    <span style={caption}>Turn</span>
                    <div style={row} role="group" aria-label="Turn">
                        {TURN_MODES.map((mode) => (
                            <button key={mode} type="button" aria-pressed={turn === mode} style={{ ...choice, ...(turn === mode ? lit : null) }} onClick={() => setTurn(mode)}>
                                {TURN_LABELS[mode]}
                            </button>
                        ))}
                    </div>
                    <span style={caption}>{FLY_KEYS_LABEL}</span>
                    <div style={row} role="group" aria-label={FLY_KEYS_LABEL}>
                        {FLY_KEYS.map((f) => (
                            <button key={f.id} type="button" aria-pressed={flyKeysFor(flyKeys).id === f.id} style={{ ...choice, ...(flyKeysFor(flyKeys).id === f.id ? lit : null) }} onClick={() => setFlyKeys(f.id)}>
                                {f.label}
                            </button>
                        ))}
                    </div>
                </div>
            ) : null}
        </div>
    )
}
