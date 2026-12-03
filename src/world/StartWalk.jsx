import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import useRoomWorld from './useRoomWorld.js'
import cuts from './pageCuts.json'
import checked from './startWorks.json'
import { cutSize, justify, place, shownPhotos, stage, startWorks } from './startData.js'
import { buildJamPublicPath } from '../project/routing/jamRouting.js'
import './start.css'

const PATH_KEY = 'di.path'
// The make path's ways in, fastest first.
// Install: the one line itself, ready to copy (the same lines as the wiki's di-cli-local article).
const INSTALL = {
    unix: { label: 'macOS · Linux', line: 'curl -fsSL https://diiii.xyz/get | sh' },
    windows: { label: 'Windows · PowerShell', line: 'irm https://diiii.xyz/get.ps1 | iex' }
}
const isWindows = () => /win/i.test(navigator.userAgentData?.platform || navigator.platform || '')
const STOP_KEY = 'di.path.story'

// The start walk (?world=start; owner N8345 "where u touch the di and your path is starting in to
// tech", N8347 "diiii.xyz its the home ... next to other spaces", N8350 brand fonts and a composed
// space, N8358 "yes better" to sketch 3). The page scrolls natively and snaps one work per screen;
// the scroll drives a CSS 3D camera through the works, each work's photos cut from its slide pages
// and set beside its words. The end is the spaces, the home one of them.
//
// Speed: no WebGL. One download per slide page, only for works within two stops of the camera;
// the camera loop writes transforms and opacity straight to the elements and sleeps when still.

const GAP = 1500 // depth between two works
const P = 1100 // perspective, the same as start.css
const pad = (n) => String(n).padStart(2, '0')
const area = (photo) => (photo.box[2] - photo.box[0]) * (photo.box[3] - photo.box[1])
const clamp01 = (v) => Math.max(0, Math.min(1, v))

function Mark({ core = true }) {
    return (
        <svg viewBox="0 0 100 100" aria-hidden="true">
            <rect x="4" y="4" width="92" height="92" fill="none" stroke="currentColor" strokeWidth="11" />
            <rect className={core ? 'core' : undefined} x="37" y="37" width="26" height="26" fill="currentColor" />
        </svg>
    )
}

// A photo cut from its slide page: the page image inside a box of the cut's shape, moved so only
// the cut shows. Percentages, so the same element fits any box of that shape.
function Cut({ photo, load = true, alt = '', onLoad }) {
    const [x0, y0, x1, y1] = photo.box
    const bw = x1 - x0
    const bh = y1 - y0
    return (
        <img
            src={load ? photo.url : undefined}
            alt={alt}
            decoding="async"
            draggable={false}
            onLoad={onLoad}
            style={{ width: `${100 / bw}%`, height: `${100 / bh}%`, left: `${(-x0 / bw) * 100}%`, top: `${(-y0 / bh) * 100}%` }}
        />
    )
}

const SQUARE = { w: 1, h: 1 }
const ratioOf = (photo, page = SQUARE) => cutSize(photo.box, page).ratio

export default function StartWalk() {
    const { world, error } = useRoomWorld()
    const works = useMemo(() => startWorks(world, cuts, checked.works), [world])
    const shown = useMemo(() => works.map((work) => shownPhotos(work.photos, area)), [works])
    const doors = useMemo(() => {
        const list = (world?.doors || []).map((door) => ({ ...door, here: false }))
        list.splice(Math.floor(list.length / 2), 0, { id: 'here', label: 'di.iiii', here: true })
        return list
    }, [world])
    const N = works.length

    const [cur, setCur] = useState(0)
    const [indexOpen, setIndexOpen] = useState(false)
    const [view, setView] = useState(null) // { work, j }
    const [makeOpen, setMakeOpen] = useState(false)
    const dialog = Boolean(indexOpen || view || makeOpen)
    const [pageSizes, setPageSizes] = useState({}) // the same page sizes, for what renders
    const [viewport, setViewport] = useState(() => ({ W: window.innerWidth, H: window.innerHeight }))

    const scrollEl = useRef(null) // the walk's own scroller: the app shell pins the page itself
    const worldEl = useRef(null)
    const enterEl = useRef(null)
    const capEl = useRef(null)
    const doorsEl = useRef(null)
    const barEl = useRef(null)
    const dotEls = useRef([])
    const photoEls = useRef(new Map())
    const sizes = useRef(new Map()) // page url -> { w, h }
    const layout = useRef([]) // per work: where its caption goes, or null until its pages are in
    const live = useRef({ cam: 0, cur: -1, alpha: [], placedAt: -1, raf: 0 })

    // Lay every work out for this screen: justified rows beside (desk) or above (phone) the words.
    const placeAll = useCallback(() => {
        const W = window.innerWidth
        const H = window.innerHeight
        const s = stage(W, H)
        works.forEach((work, i) => {
            const photos = shown[i]
            const pages = photos.map((photo) => sizes.current.get(photo.url))
            if (pages.some((page) => !page)) {
                layout.current[i] = null
                return
            }
            const group = justify(photos.map((photo, j) => cutSize(photo.box, pages[j])), s.frame, s.gap, s.maxRows, s.minSide)
            const at = place(W, H, s, group)
            photos.forEach((photo, j) => {
                const el = photoEls.current.get(photo.key)
                if (!el) return
                const item = group.items[j]
                const scale = (P - photo.depth) / P // drawn deeper and bigger, so it lands here in focus
                el.style.width = `${item.w * scale}px`
                el.style.height = `${item.h * scale}px`
                el.style.transform = `translate3d(${(at.left + item.x - W / 2) * scale}px, ${(at.top + item.y - 0.46 * H) * scale}px, ${-(i + 1) * GAP + photo.depth}px)`
            })
            layout.current[i] = at.caption
        })
        dotEls.current.forEach((el) => {
            if (el) el.style.transform = `translate3d(0px, ${0.36 * H}px, ${el.dataset.z}px)`
        })
        live.current.alpha = []
        live.current.placedAt = -1
    }, [works, shown])

    // The camera: eases toward the scroll, then sleeps until the next scroll, resize or load.
    const tick = useCallback(() => {
        const state = live.current
        state.raf = 0
        const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
        const scroller = scrollEl.current
        const target = scroller ? (scroller.scrollTop / scroller.clientHeight) * GAP : 0
        state.cam += (target - state.cam) * (reduced ? 1 : 0.07)
        if (Math.abs(target - state.cam) < 0.05) state.cam = target
        const cam = state.cam
        const at = cam / GAP
        if (worldEl.current) worldEl.current.style.transform = `translateZ(${cam.toFixed(1)}px)`
        works.forEach((work, i) => {
            const d = (i + 1) * GAP - cam // how far ahead the work's focus plane is
            const a = layout.current[i] ? Math.round(clamp01(d < 0 ? 1 + d / 260 : 1 - d / (GAP * 0.8)) * 1000) / 1000 : 0
            if (state.alpha[i] === a) return
            state.alpha[i] = a
            for (const photo of shown[i]) {
                const el = photoEls.current.get(photo.key)
                if (!el) continue
                el.style.opacity = a
                el.style.visibility = a > 0 ? 'visible' : 'hidden'
                el.classList.toggle('off', a < 0.6)
            }
        })
        dotEls.current.forEach((el) => {
            if (el) el.style.opacity = -(Number(el.dataset.z) + cam) > 0 ? clamp01(1 - at * 2) * 0.22 : 0
        })
        if (enterEl.current) {
            enterEl.current.style.opacity = clamp01(1 - at * 2.5)
            enterEl.current.style.pointerEvents = at < 0.3 ? 'auto' : 'none'
            enterEl.current.inert = at >= 0.3
        }
        const stop = Math.round(at)
        const L = layout.current[stop - 1]
        if (capEl.current) {
            // the words fade out as the camera leaves a work and in as it arrives, never swapped in sight
            capEl.current.style.opacity = L ? clamp01(1 - Math.abs(at - stop) * 4) : 0
            if (L && state.placedAt !== stop) {
                state.placedAt = stop
                capEl.current.style.left = `${L.left}px`
                capEl.current.style.top = L.top != null ? `${L.top}px` : 'auto'
                capEl.current.style.bottom = L.bottom != null ? `${L.bottom}px` : 'auto'
            }
        }
        if (doorsEl.current) {
            const end = clamp01(1 - Math.abs(at - (N + 1)) * 3)
            doorsEl.current.style.opacity = end
            doorsEl.current.style.pointerEvents = end > 0.6 ? 'auto' : 'none'
            doorsEl.current.inert = end <= 0.6
        }
        if (barEl.current) barEl.current.style.transform = `scaleX(${clamp01(at / (N + 1))})`
        if (stop !== state.cur) {
            state.cur = stop
            setCur(stop)
        }
        if (state.cam !== target) state.raf = requestAnimationFrame(tick)
    }, [works, shown, N])

    const wake = useCallback(() => {
        if (!live.current.raf) live.current.raf = requestAnimationFrame(tick)
    }, [tick])

    useEffect(() => {
        const state = live.current
        placeAll()
        wake()
        const onResize = () => {
            setViewport({ W: window.innerWidth, H: window.innerHeight })
            placeAll()
            wake()
        }
        const scroller = scrollEl.current
        scroller?.addEventListener('scroll', wake, { passive: true })
        window.addEventListener('resize', onResize)
        return () => {
            scroller?.removeEventListener('scroll', wake)
            window.removeEventListener('resize', onResize)
            cancelAnimationFrame(state.raf)
            state.raf = 0
        }
    }, [placeAll, wake])

    const pageLoaded = useCallback((photo) => (event) => {
        if (sizes.current.has(photo.url)) return
        const size = { w: event.currentTarget.naturalWidth, h: event.currentTarget.naturalHeight }
        sizes.current.set(photo.url, size)
        setPageSizes((before) => ({ ...before, [photo.url]: size }))
        placeAll()
        wake()
    }, [placeAll, wake])

    const go = useCallback((stop) => {
        const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
        const scroller = scrollEl.current
        if (document.activeElement?.closest?.('.sw-enter, .sw-doors')) scroller?.focus({ preventScroll: true })
        scroller?.scrollTo({ top: stop * scroller.clientHeight, behavior: reduced ? 'auto' : 'smooth' })
    }, [])

    // diiii.xyz is a crossroads (owner N8367/N8368, 12-04): at the mark you pick a path — the story
    // (the works, for a first visit), the spaces, or make (start, install, work). The path taken is
    // remembered, so a returning visitor opens where they went last time.
    const choose = useCallback((path, stop) => {
        try { localStorage.setItem(PATH_KEY, path) } catch { /* private mode: nothing remembered */ }
        if (path === 'make') setMakeOpen(true)
        else if (path === 'spaces') scrollEl.current?.scrollTo({ top: stop * scrollEl.current.clientHeight, behavior: 'auto' }) // the fast way: no flight through every work
        else go(stop)
    }, [go])
    const install = useMemo(() => (isWindows() ? INSTALL.windows : INSTALL.unix), [])
    const [copied, setCopied] = useState(false)
    const copy = useCallback(() => {
        navigator.clipboard?.writeText(install.line).then(() => setCopied(true), () => setCopied(false))
    }, [install])
    const restored = useRef(false)
    useEffect(() => {
        if (restored.current || !N) return
        restored.current = true
        let path = null, stop = 0
        try { path = localStorage.getItem(PATH_KEY); stop = Number(localStorage.getItem(STOP_KEY)) || 0 } catch { /* nothing remembered */ }
        const jump = (to) => scrollEl.current?.scrollTo({ top: to * scrollEl.current.clientHeight, behavior: 'auto' })
        if (path === 'spaces') jump(N + 1)
        else if (path === 'story' && stop > 1 && stop <= N) jump(stop)
        else if (path === 'make') setMakeOpen(true)
    }, [N])
    useEffect(() => {
        if (cur < 1 || cur > N) return
        try { if (localStorage.getItem(PATH_KEY) === 'story') localStorage.setItem(STOP_KEY, String(cur)) } catch { /* nothing remembered */ }
    }, [cur, N])

    // A dialog takes focus and gives it back to what opened it (or to the walk, on first load).
    const closeRef = useRef(null)
    const opener = useRef(null)
    useEffect(() => {
        if (dialog) {
            // Safari does not focus a button on click: then the walk itself takes focus back.
            if (!opener.current) opener.current = document.activeElement === document.body ? scrollEl.current : document.activeElement
            closeRef.current?.focus()
            return
        }
        const back = opener.current?.isConnected ? opener.current : scrollEl.current
        opener.current = null
        back?.focus({ preventScroll: true })
    }, [dialog])
    useEffect(() => {
        const onKey = (event) => {
            if (event.key === 'Tab' && dialog) {
                // The open dialog keeps focus inside it, wrapping at both ends (WAI-ARIA modal dialog pattern).
                const all = [...(scrollEl.current?.querySelectorAll('.sw-over button, .sw-over a[href]') || [])]
                if (!all.length) return
                const first = all[0], last = all[all.length - 1]
                const inside = all.includes(document.activeElement)
                if (event.shiftKey && (document.activeElement === first || !inside)) { event.preventDefault(); last.focus() }
                else if (!event.shiftKey && (document.activeElement === last || !inside)) { event.preventDefault(); first.focus() }
                return
            }
            if (event.key === 'Escape') {
                setIndexOpen(false)
                setView(null)
                setMakeOpen(false)
                return
            }
            if (!dialog && !event.altKey && !event.ctrlKey && !event.metaKey) {
                const onControl = event.target?.closest?.('button, a, input, textarea')
                const stop = live.current.cur < 0 ? 0 : live.current.cur
                const steps = { ArrowDown: 1, PageDown: 1, ArrowUp: -1, PageUp: -1, ' ': event.shiftKey ? -1 : 1 }
                if (event.key in steps && !(event.key === ' ' && onControl)) {
                    event.preventDefault()
                    go(Math.max(0, Math.min(N + 1, stop + steps[event.key])))
                } else if (event.key === 'Home' || event.key === 'End') {
                    event.preventDefault()
                    go(event.key === 'Home' ? 0 : N + 1)
                }
            }
            if (view && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) {
                event.preventDefault()
                const n = works[view.work].photos.length
                setView({ work: view.work, j: (view.j + (event.key === 'ArrowRight' ? 1 : n - 1)) % n })
            }
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [view, works, dialog, N, go])

    const current = works[cur - 1]
    const dots = []
    for (let z = -240; z > -GAP; z -= 120) dots.push(z)

    return (
        <div className="sw" ref={scrollEl} tabIndex={-1}>
            {Array.from({ length: N + 2 }, (_, i) => <div key={i} className="sw-snap" />)}

            <div className="sw-walk" inert={dialog ? '' : undefined}>
            <div className="sw-stage">
                <div className="sw-world" ref={worldEl}>
                    {dots.map((z, i) => (
                        <div key={z} className="sw-o sw-dot" data-z={z} ref={(el) => { dotEls.current[i] = el }} />
                    ))}
                    {works.map((work, i) => shown[i].map((photo, j) => (
                        <div
                            key={photo.key}
                            className="sw-o off"
                            ref={(el) => { if (el) photoEls.current.set(photo.key, el); else photoEls.current.delete(photo.key) }}
                        >
                            <button className="sw-cut" onClick={() => setView({ work: i, j: work.photos.indexOf(photo) })} tabIndex={i + 1 === cur ? 0 : -1}>
                                <Cut photo={photo} load={Math.abs(i + 1 - cur) <= 2} alt={`${work.title}, photo ${j + 1}`} onLoad={pageLoaded(photo)} />
                            </button>
                        </div>
                    )))}
                </div>
            </div>

            <header className="sw-head">
                <button className="sw-word" onClick={() => go(0)} aria-label="di.iiii, back to the start">di<i>.</i>iiii</button>
                <nav className="sw-nav sw-mono">
                    <button onClick={() => setIndexOpen(true)}>Index</button>
                    <button onClick={() => choose('spaces', N + 1)}>Spaces</button>
                </nav>
            </header>

            <nav className="sw-enter" ref={enterEl} aria-label="Pick a path">
                <button className="sw-path left sw-mono" onClick={() => choose('spaces', N + 1)}><span aria-hidden="true">← </span>Spaces</button>
                <button className="sw-mark" onClick={() => choose('story', 1)} aria-label="The story — walk the works"><Mark /></button>
                <button className="sw-path right sw-mono" onClick={() => choose('make', 0)}>Make<span aria-hidden="true"> →</span></button>
                <span className="rule" />
                <button className="sw-path down sw-mono" onClick={() => choose('story', 1)}>The story<span aria-hidden="true"> ↓</span></button>
            </nav>

            <div className="sw-cap" ref={capEl} style={{ opacity: 0 }}>
                {current && (
                    <>
                        <div className="eyebrow sw-mono">
                            <b>{pad(cur)}</b> / {pad(N)}<span className="sep"> — </span><span className="kind">{current.kind}</span>
                        </div>
                        <h1 style={{ '--len': Math.max(...current.title.split(/\s+/).map((word) => word.length)) }}>{current.title}</h1>
                        <p>{current.line}</p>
                    </>
                )}
            </div>

            <div className="sw-doors" ref={doorsEl} inert="" style={{ opacity: 0, pointerEvents: 'none', '--sw-cols': Math.min(5, doors.length) }}>
                <div className="sw-doors-head">
                    <div className="sw-mono">Spaces</div>
                    <h2>the home is one of them</h2>
                    <button className="sw-back sw-mono" onClick={() => go(0)}>↺ back to the di</button>
                </div>
                {doors.map((door) => door.here ? (
                    <button key="here" className="sw-door here" onClick={() => go(0)}>
                        <span className="top"><span className="sw-mono">You are here</span><Mark core={false} /></span>
                        <span className="name">{door.label}</span>
                    </button>
                ) : (
                    <a key={door.id} className="sw-door" href={door.href}>
                        <span className="top"><span className="sw-mono">Space</span><span className="sw-mono" aria-hidden="true">↗</span></span>
                        <span className="name">{door.label}</span>
                    </a>
                ))}
            </div>

            <div className="sw-foot sw-mono">
                <span>diiii.xyz</span>
                <span className={cur > 0 && cur <= N && !error ? 'count' : undefined}>{error ? 'the works did not load — reload' : cur === 0 ? 'Scroll ↓' : cur === N + 1 ? '' : `${pad(cur)} / ${pad(N)}`}</span>
            </div>
            <div className="sw-bar"><i ref={barEl} /></div>
            </div>

            {makeOpen && (
                <div className="sw-over sw-index sw-make" role="dialog" aria-modal="true" aria-label="Make">
                    <div className="bar">
                        <button className="sw-word" onClick={() => { setMakeOpen(false); go(0) }} aria-label="di.iiii, back to the start">di<i>.</i>iiii</button>
                        <button ref={closeRef} className="close sw-mono" onClick={() => setMakeOpen(false)}>Close<span className="esc"> · Esc</span></button>
                    </div>
                    <div className="inner">
                        <div className="sw-mono k">Make</div>
                        <h2>start working</h2>
                        <ol>
                            <li>
                                <a href={buildJamPublicPath()}>
                                    <span className="sw-mono k">Now · no account</span>
                                    <b>Walk into the Open Space</b>
                                    <span className="line">Build right here in the browser. Anyone can.</span>
                                </a>
                            </li>
                            <li className="install">
                                <div className="pad">
                                    <span className="sw-mono k">On your machine · {install.label}</span>
                                    <b>Install di.iiii</b>
                                    <span className="line">One line. Your work lives on your disk and runs with no internet.</span>
                                    <span className="cmd"><code>{install.line}</code><button className="sw-mono" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button></span>
                                    <a className="more sw-mono" href="/wiki#di-cli-local">Other systems · how it works →</a>
                                </div>
                            </li>
                            <li>
                                <a href="/spaces">
                                    <span className="sw-mono k">Signed in</span>
                                    <b>Your spaces</b>
                                    <span className="line">Pick up where you left off.</span>
                                </a>
                            </li>
                        </ol>
                    </div>
                </div>
            )}

            {indexOpen && (
                <div className="sw-over sw-index" role="dialog" aria-modal="true" aria-label="Index">
                    <div className="bar">
                        <span className="sw-word">di<i>.</i>iiii</span>
                        <button ref={closeRef} className="close sw-mono" onClick={() => setIndexOpen(false)}>Close<span className="esc"> · Esc</span></button>
                    </div>
                    <div className="inner">
                        <div className="sw-mono k">Index</div>
                        <h2>all works</h2>
                        <ol>
                            {works.map((work, i) => {
                                const first = shown[i][0]
                                const r = ratioOf(first, pageSizes[first.url])
                                const cover = r > 1.5
                                    ? { height: '100%', aspectRatio: r, left: '50%', top: 0, transform: 'translateX(-50%)' }
                                    : { width: '100%', aspectRatio: r, top: '50%', left: 0, transform: 'translateY(-50%)' }
                                return (
                                    <li key={work.title}>
                                        <button onClick={() => { setIndexOpen(false); go(i + 1) }}>
                                            <span className="thumb"><span style={{ position: 'absolute', overflow: 'hidden', ...cover }}><Cut photo={first} /></span></span>
                                            <span className="sw-mono k">{pad(i + 1)} — {work.kind}</span>
                                            <b>{work.title}</b>
                                        </button>
                                    </li>
                                )
                            })}
                        </ol>
                    </div>
                </div>
            )}

            {view && (() => {
                const work = works[view.work]
                const photo = work.photos[view.j]
                const page = pageSizes[photo.url]
                const { ratio, pixels } = cutSize(photo.box, page || { w: 1500, h: 1500 })
                const m = Math.min(72, Math.max(20, viewport.W * 0.04))
                const fw = viewport.W - 2 * m
                const fh = viewport.H - 136
                const w = Math.min(fw, fh * ratio, pixels)
                const h = w / ratio
                const n = work.photos.length
                return (
                    <div className="sw-over sw-view" role="dialog" aria-modal="true" aria-label={`${work.title}, photo ${view.j + 1} of ${n}`}>
                        <div className="bar">
                            <span className="sw-word">di<i>.</i>iiii</span>
                            <button ref={closeRef} className="close sw-mono" onClick={() => setView(null)}>Close<span className="esc"> · Esc</span></button>
                        </div>
                        <div className="frame">
                            <div style={{ width: w, height: h, left: (fw - w) / 2, top: (fh - h) / 2 }}>
                                <Cut photo={photo} alt={`${work.title}, photo ${view.j + 1}`} onLoad={pageLoaded(photo)} />
                            </div>
                        </div>
                        <div className="info sw-mono">
                            <span>{work.title} — {pad(view.j + 1)} / {pad(n)}</span>
                            {n > 1 && (
                                <span style={{ display: 'flex', gap: 24 }}>
                                    <button onClick={() => setView({ work: view.work, j: (view.j + n - 1) % n })}>← Prev</button>
                                    <button onClick={() => setView({ work: view.work, j: (view.j + 1) % n })}>Next →</button>
                                </span>
                            )}
                        </div>
                    </div>
                )
            })()}
        </div>
    )
}
