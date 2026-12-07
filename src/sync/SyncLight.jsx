import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import './syncLight.css'
import useSyncStatus from './useSyncStatus.js'
import InviteAMachine from './InviteAMachine.jsx'
import { stopFollowing } from './syncApi.js'
import { displayName, syncLight, syncMark, syncPanel } from './syncLight.js'

/**
 * The sync light in a space's bar, and the panel behind it.
 *
 * Owner-approved sketch A + C (2026-10-01). It shows only when this install
 * follows the space or is followed by someone — and for a visitor, or on an
 * install that shares nothing, it renders nothing at all. What it says is
 * decided in syncLight.js; this file only draws it and wires the two buttons.
 *
 * "Invite a machine" makes a four-word code (valid 10 minutes, one space, once)
 * through POST /api/spaces/:id/join-codes. The words are shown HERE, once; the
 * server keeps only a hash of them.
 */

const CODE_VIEW = 'code'

function useRect(ref, active) {
    const [rect, setRect] = useState(null)
    useLayoutEffect(() => {
        if (!active || !ref.current) return undefined
        const read = () => {
            const bar = ref.current.closest?.('.sbar') || ref.current
            const box = bar.getBoundingClientRect()
            const chip = ref.current.getBoundingClientRect()
            setRect({ top: box.bottom, right: Math.max(8, window.innerWidth - chip.right) })
        }
        read()
        window.addEventListener('resize', read)
        return () => window.removeEventListener('resize', read)
    }, [ref, active])
    return rect
}

// An element that shows only part of its words (a hidden one measures 0 wide).
const elided = (el) => Boolean(el) && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1
// How many px an element still needs to show all its words.
const needs = (el) => (el && el.clientWidth > 0 ? Math.max(0, el.scrollWidth - el.clientWidth) : 0)
// What the bar's destinations row can still give up: it moves links behind
// "More" down to its floor (SurfaceBar.jsx min-width), so a short form that is
// cut by less than that is whole once the row has given way (run1 of round 7h:
// the lamp alone on a 1536 px desk while "Studio" kept its place).
const linksSlack = (bar) => {
    const links = bar.querySelector('.sbar-links')
    if (!links || !links.clientWidth) return 0
    const floor = parseFloat(globalThis.getComputedStyle?.(links)?.minWidth) || 0
    return Math.max(0, links.clientWidth - floor)
}

/**
 * The light gives way first (round 7g of #1430). A long light ("MACHINE D NOT
 * ANSWERING · 21 S") on a full bar cut the place names (di.iiii · space ·
 * project) and itself. Before each paint the bar is tried with the full words:
 * if they, or any place name, would be cut, the light says its short form
 * ("1 MACHINE NOT ANSWERING · 21 S"), which still says what is wrong; the full words
 * stay in its tooltip, its accessible name and its panel. Tried again whenever
 * the bar, a place name or the words change, so it goes back to the full words
 * as soon as they fit.
 */
function useGiveWay(chipRef, text, short) {
    // 0: the full words, 1: the short form, 2: the lamp and its count only
    // (round 7h of #1430, review #8 S3: the last step, when the short form or
    // a place name is still cut — a very long place name on a narrow bar).
    const [level, setLevel] = useState(0)
    useLayoutEffect(() => {
        const chip = chipRef.current
        const bar = chip?.closest?.('.sbar')
        if (!chip || !bar) { setLevel(0); return undefined }
        const hasShort = Boolean(short) && short !== text
        const fit = () => {
            chip.classList.remove('slight--compact', 'slight--mark')
            const placesCut = () => [...bar.querySelectorAll('.sbar-where')].some(elided)
            let next = 0
            if (elided(chip.querySelector('.slight-text--long')) || placesCut()) {
                next = 1
                if (hasShort) chip.classList.add('slight--compact')
                // The last step only when the destinations row cannot make the room.
                const short = chip.querySelector('.slight-text--short')
                const wanted = needs(short) + [...bar.querySelectorAll('.sbar-where')].reduce((sum, el) => sum + needs(el), 0)
                if (!hasShort || (wanted > 1 && wanted > linksSlack(bar))) next = 2
            }
            chip.classList.toggle('slight--compact', next === 1 && hasShort)
            chip.classList.toggle('slight--mark', next === 2)
            setLevel(next)
        }
        fit()
        if (typeof ResizeObserver !== 'function') return undefined
        const observer = new ResizeObserver(fit)
        observer.observe(bar)
        bar.querySelectorAll('.sbar-where').forEach((el) => observer.observe(el))
        return () => observer.disconnect()
    }, [chipRef, text, short])
    return level
}

export default function SyncLight({ space, onShown = () => {} }) {
    const [open, setOpen] = useState(false)
    const [view, setView] = useState('panel')
    const [confirmStop, setConfirmStop] = useState(false)
    const [stopError, setStopError] = useState(null)
    const chipRef = useRef(null)
    const panelRef = useRef(null)
    const { status, now, refresh } = useSyncStatus(space, { fast: open && view === CODE_VIEW })
    const light = syncLight(status, now)
    const rect = useRect(chipRef, open && Boolean(light))
    const level = useGiveWay(chipRef, light?.text, light?.short)
    const mark = syncMark(status, now)
    const short = light?.short && light.short !== light.text ? light.short : null

    const shown = Boolean(light)
    useEffect(() => { onShown(shown) }, [shown, onShown])
    useEffect(() => () => onShown(false), [onShown])

    const close = useCallback(() => { setOpen(false); setView('panel'); setConfirmStop(false); setStopError(null) }, [])

    useEffect(() => {
        if (!open) return undefined
        const onKey = (event) => { if (event.key === 'Escape') close() }
        const onDown = (event) => {
            if (panelRef.current?.contains(event.target) || chipRef.current?.contains(event.target)) return
            close()
        }
        window.addEventListener('keydown', onKey)
        window.addEventListener('pointerdown', onDown)
        return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('pointerdown', onDown) }
    }, [open, close])

    if (!light) return null

    const panel = syncPanel(status, now)
    const hostName = displayName(status.follows?.host?.name).toLowerCase()

    const stop = async () => {
        try {
            await stopFollowing(space)
            close()
            refresh()
        } catch (failure) {
            setStopError(failure?.message || 'Could not stop following.')
        }
    }

    return (
        <div className="sbar-sync">
            <button
                type="button"
                ref={chipRef}
                className={`slight slight--${light.tone}${short && level === 1 ? ' slight--compact' : ''}${level === 2 ? ' slight--mark' : ''}`}
                aria-haspopup="dialog"
                aria-expanded={open}
                aria-label={light.text}
                title={light.text}
                data-sync-state={light.state}
                onClick={() => { setOpen((was) => !was); setView('panel'); setConfirmStop(false) }}
            >
                <span className="slight-lamp" aria-hidden="true" />
                <span className="slight-text slight-text--long">{light.text}</span>
                {short ? <span className="slight-text slight-text--short" aria-hidden="true">{short}</span> : null}
                <span className="slight-text slight-text--mark" aria-hidden="true">{mark}</span>
            </button>
            {open && rect && typeof document !== 'undefined' && createPortal(
                <div
                    ref={panelRef}
                    className="spanel"
                    role="dialog"
                    aria-label="Sync with other machines"
                    style={{ top: rect.top + 4, right: rect.right }}
                >
                    {view === CODE_VIEW ? (
                        <InviteAMachine space={space} onChange={refresh} onBack={() => setView('panel')} />
                    ) : (
                        <>
                            <p className="spanel-label">{panel.title}</p>
                            {panel.rows.map(([what, value]) => (
                                <div className="spanel-row" key={what}>
                                    <span>{what}</span>
                                    <span>{value}</span>
                                </div>
                            ))}
                            {panel.note && <p className="spanel-note">{panel.note}</p>}
                            {stopError && <p className="spanel-error" role="alert">{stopError}</p>}
                            {confirmStop ? (
                                <>
                                    <p className="spanel-note">
                                        Stop following {hostName}? Edits stop crossing. Nothing here is deleted, and you can follow again with a new invite.
                                    </p>
                                    <div className="spanel-actions">
                                        <button type="button" className="sbtn" onClick={stop}>Stop following</button>
                                        <button type="button" className="sbtn sbtn--quiet" onClick={() => setConfirmStop(false)}>Keep following</button>
                                    </div>
                                </>
                            ) : (
                                <div className="spanel-actions">
                                    <button type="button" className="sbtn" onClick={() => setView(CODE_VIEW)}>Invite a machine</button>
                                    {panel.canStopFollowing && (
                                        <button type="button" className="sbtn sbtn--quiet" onClick={() => setConfirmStop(true)}>Stop following</button>
                                    )}
                                </div>
                            )}
                        </>
                    )}
                </div>,
                document.body
            )}
        </div>
    )
}

