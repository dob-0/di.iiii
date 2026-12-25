import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import SurfaceBar, { navigateInApp } from '../components/SurfaceBar.jsx'
import useSpaceIdentity from '../hooks/useSpaceIdentity.js'
import { RIG_STEPS, rigNeighbours, rigRow } from './rigTools.js'
import '../components/surfaceBar.css'
import './rigSteps.css'

// THE STEPS ROW — the same on every rig page and in the room (RIG_BUILD.md §14).
//
// A second row in the SurfaceBar's own words and tokens (src/components/surfaceBar.css:
// the mono, the dim names, the cyan "you are here", the rule under it). Nothing new is
// drawn: it IS the bar, holding the rig's steps in the order a show is made — room ·
// 1 equipment · 2 build · 3 plot · 4 cards & looks · 5 patch sheet · 6 crew link ·
// light desk — with the step before and the step after at its two ends.
//
// It takes no key. It hides while the pointer is locked (walking or building a room)
// and comes back with Esc, like everything else over the room. On a narrow screen the
// row folds to  ‹ back · 3/6 plot ▾ · next ›  : back and next one tap each, the whole
// list one tap away in the bar's own menu, every row a finger tall.

const stepAt = (row, key) => row.find((s) => s.key === key) || null

// Does the room have the pointer? (Walk mode and build mode lock it; Esc gives it back.)
export const usePointerLocked = () => {
    const [locked, setLocked] = useState(() => typeof document !== 'undefined' && document.pointerLockElement != null)
    useEffect(() => {
        const on = () => setLocked(document.pointerLockElement != null)
        document.addEventListener('pointerlockchange', on)
        return () => document.removeEventListener('pointerlockchange', on)
    }, [])
    return locked
}

function StepLink({ step, said, warn, hint, className = '', onPick, role, tabIndex }) {
    return (
        <a
            className={`sbar-link rigsteps-step${step.here ? ' is-here' : ''}${warn ? ' is-warn' : ''}${className ? ` ${className}` : ''}`}
            href={step.href}
            aria-current={step.here ? 'page' : undefined}
            role={role}
            tabIndex={tabIndex}
            title={hint || said ? `${step.hint} — ${hint || said}` : step.hint}
            onClick={(event) => {
                onPick?.()
                if (step.clientSide) navigateInApp(event, step.href)
            }}
        >
            {step.n ? <span className="rigsteps-n" aria-hidden="true">{step.n}</span> : null}
            <span className="rigsteps-label">{step.label}</span>
            {said ? <span className="rigsteps-said">{said}</span> : null}
        </a>
    )
}

/**
 * spaceId, projectId, projectLabel — the show
 * here        'room' or a step key; null in a place that is neither
 * progress    rigProgress(): what each step says, and the step the show waits on
 * hidden      the room has the pointer
 * className   placement (rigsteps--under: under a floating SurfaceBar)
 */
export function RigSteps({ spaceId, projectId, projectLabel = null, here = null, progress = null, isLocalInstall = true, hidden = false, className = '' }) {
    const [menuOpen, setMenuOpen] = useState(false)
    const [menuTop, setMenuTop] = useState(0)
    const navRef = useRef(null)
    const pickRef = useRef(null)
    const menuRef = useRef(null)
    const menuId = useId()

    useEffect(() => {
        if (!menuOpen) return undefined
        // WAI-ARIA APG menu button: Esc closes and returns focus to the trigger; Tab closes
        // (focus goes back to the trigger first, so Tab moves on from there, not from <body>).
        const close = (event) => {
            if (event.type === 'keydown') {
                if (event.key === 'Escape') pickRef.current?.focus()
                else if (event.key === 'Tab') pickRef.current?.focus()
                else return
            }
            if (event.type === 'pointerdown' && (pickRef.current?.contains(event.target) || event.target.closest?.('.rigsteps-menu'))) return
            setMenuOpen(false)
        }
        window.addEventListener('pointerdown', close)
        window.addEventListener('keydown', close)
        window.addEventListener('resize', close)
        return () => {
            window.removeEventListener('pointerdown', close)
            window.removeEventListener('keydown', close)
            window.removeEventListener('resize', close)
        }
    }, [menuOpen])
    useEffect(() => { if (hidden) setMenuOpen(false) }, [hidden])
    // Opening puts focus on the first item.
    useEffect(() => {
        if (menuOpen) menuRef.current?.querySelector('[role="menuitem"]')?.focus()
    }, [menuOpen])

    const onMenuKeyDown = (event) => {
        const items = Array.from(menuRef.current?.querySelectorAll('[role="menuitem"]') || [])
        if (!items.length) return
        const at = items.indexOf(document.activeElement)
        const to = { ArrowDown: (at + 1) % items.length, ArrowUp: (at - 1 + items.length) % items.length, Home: 0, End: items.length - 1 }[event.key]
        if (to === undefined) return
        event.preventDefault()
        items[to].focus()
    }

    const row = rigRow({ spaceId, projectId, projectLabel, here, isLocalInstall })
    if (hidden || !row.length) return null
    const { back, next } = rigNeighbours(here, progress?.suggested)
    const backStep = back ? stepAt(row, back.key) : null
    const nextStep = next ? stepAt(row, next.key) : null
    const current = stepAt(row, here)
    const said = (key) => progress?.said?.[key] || ''
    const warn = (key) => Boolean(progress?.warn?.[key])
    const numbered = current?.n ? `${current.n}/${RIG_STEPS.length}` : ''

    const toggleMenu = () => {
        const rect = navRef.current?.getBoundingClientRect()
        setMenuTop(rect ? rect.bottom : 0)
        setMenuOpen((open) => !open)
    }

    return (
        <nav className={`sbar rigsteps${className ? ` ${className}` : ''}`} aria-label="The rig, step by step" ref={navRef}>
            <span className="rigsteps-title" aria-hidden="true">rig</span>
            {backStep ? (
                <a className="sbar-link rigsteps-back" href={backStep.href} title={`back to ${backStep.label}`} aria-label={`back to ${backStep.label}`}>
                    ‹<span className="rigsteps-wide"> {backStep.label}</span>
                </a>
            ) : null}
            <ol className="rigsteps-list">
                {row.map((step) => (
                    <li key={step.key}>
                        <StepLink step={step} said={said(step.key)} warn={warn(step.key)} hint={progress?.hints?.[step.key] || ''} />
                    </li>
                ))}
            </ol>
            <button
                type="button"
                ref={pickRef}
                className={`sbar-link rigsteps-pick${current ? ' is-here' : ''}`}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-controls={menuOpen ? menuId : undefined}
                onClick={toggleMenu}
            >
                {numbered ? <span className="rigsteps-n">{numbered}</span> : null}
                <span className="rigsteps-label">{current ? current.label : 'all steps'}</span>
                <span aria-hidden="true"> ▾</span>
            </button>
            {nextStep ? (
                <a className="sbar-link rigsteps-next" href={nextStep.href} title={nextStep.hint} onClick={(event) => { if (nextStep.clientSide) navigateInApp(event, nextStep.href) }}>
                    next<span className="rigsteps-wide"> · {nextStep.n ? `${nextStep.n} ` : ''}{nextStep.label}</span> ›
                </a>
            ) : null}
            {menuOpen && typeof document !== 'undefined' && createPortal(
                <div id={menuId} ref={menuRef} className="sbar-menu rigsteps-menu" style={{ top: menuTop }} role="menu" tabIndex={-1} aria-label="The rig, step by step" onKeyDown={onMenuKeyDown}>
                    {row.map((step) => (
                        <StepLink key={step.key} step={step} said={said(step.key)} warn={warn(step.key)} hint={progress?.hints?.[step.key] || ''} className="sbar-menu-link" role="menuitem" tabIndex={-1} onPick={() => setMenuOpen(false)} />
                    ))}
                </div>,
                document.body
            )}
        </nav>
    )
}

/**
 * The top of a rig page: the platform's bar (where you are in di.iiii, the way out)
 * and under it the steps row. `float` over a room (build, crew); the paper pages give
 * it a row of their own. `layout="flow"` for a page that scrolls (the patch sheet).
 */
export default function RigBar({ spaceId, projectId, projectLabel = null, here, progress = null, isLocalInstall = false, hidden = false, float = false, layout = 'fixed' }) {
    // The space's name and address, so this bar says the same word as every other surface of the space
    // (utils/oneNamePerSpace.js). Not asked for while the bar is hidden.
    const identity = useSpaceIdentity(hidden ? null : spaceId)
    // The bar publishes its REAL height as --rigbar-h, so the pages fixed under it start
    // below it. The token guess (2 × --sbar-h = 76px) was short of the drawn 98px at 1536
    // (each row grows to the 24px target floor plus its padding), and the equipment and
    // cards headers sat under it (measured 2026-11-29, new look build 3).
    const barRef = useRef(null)
    useEffect(() => {
        const el = barRef.current
        if (!el || layout !== 'fixed' || float || typeof ResizeObserver === 'undefined') return undefined
        const root = document.documentElement
        const publish = () => root.style.setProperty('--rigbar-h', `${Math.ceil(el.getBoundingClientRect().height)}px`)
        publish()
        const watch = new ResizeObserver(publish)
        watch.observe(el)
        return () => { watch.disconnect(); root.style.removeProperty('--rigbar-h') }
    }, [layout, float, hidden])
    if (hidden) return null
    return (
        <div ref={barRef} className={`rigbar rigbar--${layout}${float ? ' rigbar--float' : ''}`}>
            <SurfaceBar space={spaceId} spaceLabel={identity.spaceLabel} spaceAddress={identity.spaceAddress} project={projectId} projectLabel={projectLabel} isLocalInstall={isLocalInstall} />
            <RigSteps spaceId={spaceId} projectId={projectId} projectLabel={projectLabel} here={here} progress={progress} isLocalInstall={isLocalInstall} />
        </div>
    )
}
