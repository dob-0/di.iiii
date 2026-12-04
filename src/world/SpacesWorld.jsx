import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Billboard, Grid, PerformanceMonitor, Text } from '@react-three/drei'
import { createXRStore, XR, XROrigin } from '@react-three/xr'
import { SRGBColorSpace, TextureLoader, Vector3 } from 'three'
import { listServerSpaces } from '../services/serverSpaces.js'
import { apiBaseUrl } from '../services/apiClient.js'
import { getProjectDocument } from '../project/services/projectsApi.js'
import { buildAssetMap } from '../project/viewport/buildAssetMap.js'
import { portalHref } from '../project/viewport/portalHref.js'
import { buildWikiPath } from '../utils/spaceRouting.js'
import { buildSpacesPath } from '../studio/utils/studioRouting.js'
import { buildJamPublicPath } from '../project/routing/jamRouting.js'
import { TROIKA_FONT_URL } from '../project/viewport/troikaFont.js'
import links from './storySpaces.json'
import MakePanel from './MakePanel.jsx'
import { EYE, NEAR, SPEED, START, projectPhotos, ringLayout, ringRadius, turnTo, viewPoint, worldSpaces } from './spacesWorld.js'
import './start.css'
import './spaces.css'

// The spaces world: the front door (/ on a hosted di, /?tour=1 on a local one, also ?world=spaces) is one
// world you walk in (owner N8376, yes N8383).
// The di mark stands in the middle; every public space stands around it with its picture and name, and its
// photos come up under it as you come near. Click a space to walk to it, then walk in: its own world.
// Desktop: drag to look, WASD or arrows to walk, wheel to step. Phone: drag to look, tap a space.
// Headset: Enter VR when the browser offers it; point at a space and pull to go to it.
// Old pages stay one switch away: ?world=classic (the landing page), ?world=start (the walk), ?world=new.
//
// Two looks (owner N8413 "use the 3d space and the 2d together mixed reality", N8416 "minimalist and in our
// style", yes N8418): the default, "mixed", opens at the first space: the 3D world behind, the 2D front page on
// top (a line, Step inside, Open space), a 2D name under the space you stand at that follows it as you walk,
// and one line of every space's name along the bottom that flies you there. No mark in the middle, the other
// spaces dimmed. The first world (the mark in the middle of the ring) stays as ?world=ring.

const CYAN = '#4df9ff'
const ROW = 4.2
const ORDER = links.works.map((work) => work.space)
const STORIES = Object.fromEntries(links.works.filter((work) => work.project).map((work) => [work.space, work.project]))
const pictureUrl = (space) => (space.picture ? `${apiBaseUrl}/api/spaces/${space.id}/assets/${space.picture}` : null)
const mediaMatches = (q) => typeof window !== 'undefined' && window.matchMedia?.(q).matches
const lookFromUrl = () => (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('world') === 'ring' ? 'ring' : 'mixed')
// a hairline at 0.30 and 0.15 of the accent and of white, on black (di-brand SYSTEM.md rule 1 and 3)
const LINE_ON = '#174b4d'
const LINE = '#262626'
// mixed: more metres per space round the ring, so the neighbours stand off to the sides, not beside the one you look at
const MIXED_SLOT = 5.6

function useTexture(url, on) {
    const [texture, setTexture] = useState(null)
    const gl = useThree((s) => s.gl)
    useEffect(() => {
        if (!on || !url) return undefined
        let alive = true, loaded = null
        new TextureLoader().load(url, (tex) => {
            if (!alive) { tex.dispose(); return }
            tex.colorSpace = SRGBColorSpace
            tex.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy())
            loaded = tex
            setTexture(tex)
        }, undefined, () => {})
        return () => { alive = false; loaded?.dispose(); setTexture(null) }
    }, [url, on, gl])
    return texture
}

// A picture that keeps its own shape inside a box of width w, height h, centred at height y; with a frame
// colour it sits on a hairline frame cut to its own shape.
function Picture({ url, on, w, h, y, dim = 1, frame = null, onSize = null }) {
    const tex = useTexture(url, on)
    const r = tex?.image ? tex.image.width / tex.image.height : w / h
    const pw = Math.min(w, h * r), ph = pw / r
    useEffect(() => { onSize?.(pw, ph) }, [onSize, pw, ph])
    return (
        <group position={[0, y, 0]}>
            {frame && (
                <mesh position={[0, 0, -0.01]}>
                    <planeGeometry args={[pw + 0.06, ph + 0.06]} />
                    <meshBasicMaterial color={frame} toneMapped={false} />
                </mesh>
            )}
            <mesh>
                <planeGeometry args={[pw, ph]} />
                {/* keyed on the texture: a material that gains a map must be rebuilt, or it stays a flat colour */}
                <meshBasicMaterial key={tex ? tex.uuid : 'none'} map={tex || null} color={tex ? [dim, dim, dim] : '#0d0d0d'} toneMapped={false} />
            </mesh>
        </group>
    )
}

// A space without a picture stands as its name on a dark card, the same size as a picture, so it never
// reads as an empty box (fresh review 12-04).
function NameCard({ label, lit, dim = 1 }) {
    return (
        <group position={[0, 2.0, 0]}>
            <mesh position={[0, 0, -0.01]}>
                <planeGeometry args={[3.36, 2.26]} />
                <meshBasicMaterial color={lit ? CYAN : '#2a2a2a'} toneMapped={false} />
            </mesh>
            <mesh>
                <planeGeometry args={[3.3, 2.2]} />
                <meshBasicMaterial color="#0a0a0a" toneMapped={false} />
            </mesh>
            <Text font={TROIKA_FONT_URL} position={[-1.45, -0.85, 0.01]} fontSize={0.34} letterSpacing={-0.03} lineHeight={1} color={dim < 1 ? '#5c5c5c' : '#fff'} anchorX="left" anchorY="bottom" maxWidth={2.9}>
                {label}
            </Text>
        </group>
    )
}

function Photos({ space, on }) {
    const [photos, setPhotos] = useState([])
    useEffect(() => {
        if (!on || photos.length) return undefined
        let alive = true
        getProjectDocument(space.photos).then((res) => {
            const doc = res?.document || res || {}
            if (alive) setPhotos(projectPhotos(doc, buildAssetMap(doc, space.photos)).filter((p) => p.id !== space.picture))
        }).catch(() => {})
        return () => { alive = false }
    }, [on, space, photos.length])
    if (!on || !photos.length) return null
    // one row no wider than ROW metres, so the stop distance can always fit it on screen
    const n = photos.length, gap = 0.12, w = Math.min(1.1, (ROW - gap * (n - 1)) / n)
    return photos.map((photo, i) => (
        <group key={photo.id} position={[(i - (n - 1) / 2) * (w + gap), 0, 0]}>
            <Picture url={photo.url} on={on} w={w} h={0.8} y={0.4} />
        </group>
    ))
}

function Stand({ space, place, index, near, open, hovered, focused, onHover, onPick, mixed }) {
    const url = pictureUrl(space)
    const lit = hovered || focused
    // mixed: the space you stand at is sharp, the others step back
    const dim = mixed ? (lit || open ? 1 : 0.3) : (lit ? 1 : 0.9)
    const onSize = useCallback((pw, ph) => SIZES.set(space.id, { pw, ph }), [space.id])
    const frame = mixed ? (lit ? CYAN : open ? LINE_ON : LINE) : (lit ? CYAN : '#1c1c1c')
    return (
        <group position={[place.x, 0, place.z]} rotation={[0, place.ry, 0]}>
            <group
                onClick={(e) => { e.stopPropagation(); onPick(index) }}
                onPointerOver={(e) => { e.stopPropagation(); onHover(index) }}
                onPointerOut={() => onHover(null, index)}
            >
                {url
                    ? <Picture url={url} on={near < 40} w={3.3} h={2.2} y={2.0} dim={dim} frame={frame} onSize={onSize} />
                    : <NameCard label={space.label} lit={lit} dim={dim} />}
            </group>
            {url && !focused && !mixed && (
                <Text font={TROIKA_FONT_URL} position={[-1.65, 3.25, 0]} fontSize={0.26} letterSpacing={-0.02} color="#fff" anchorX="left" anchorY="bottom" maxWidth={3.3}>
                    {space.label}
                </Text>
            )}
            <group position={[0, focused ? 3.25 : 3.75, 0]}>
                <Photos space={space} on={open} />
            </group>
        </group>
    )
}

function Mark() {
    return (
        <Billboard position={[0, 4.2, 0]}>
            <Text font={TROIKA_FONT_URL} fontSize={0.8} letterSpacing={-0.04} color="#fff" anchorX="center" anchorY="middle" colorRanges={{ 0: 0xffffff, 2: 0x4df9ff, 3: 0xffffff }}>
                di.iiii
            </Text>
        </Billboard>
    )
}

// The walker: keys, drag and wheel move a body; a glide takes it to a space. The camera (or the headset's
// origin) follows the body every frame.
function Walker({ body, target, keys, origin, bound }) {
    const camera = useThree((s) => s.camera)
    const xr = useThree((s) => s.gl.xr)
    useFrame((_, dt) => {
        const b = body.current
        const t = target.current
        const step = Math.min(dt, 0.05)
        const fwd = (keys.current.f ? 1 : 0) - (keys.current.b ? 1 : 0)
        const side = (keys.current.r ? 1 : 0) - (keys.current.l ? 1 : 0)
        if (fwd || side) {
            target.current = null
            const s = SPEED * step
            b.x += (-Math.sin(b.yaw) * fwd + Math.cos(b.yaw) * side) * s
            b.z += (-Math.cos(b.yaw) * fwd - Math.sin(b.yaw) * side) * s
        } else if (t) {
            const k = 1 - Math.exp(-step * 3.2)
            b.x += (t.x - b.x) * k
            b.z += (t.z - b.z) * k
            b.yaw += (turnTo(b.yaw, t.yaw) - b.yaw) * k
            b.pitch += ((t.pitch ?? 0) - b.pitch) * k
            if (Math.hypot(t.x - b.x, t.z - b.z) < 0.01) target.current = null
        }
        // stay inside the world: a little beyond the outer ring
        const r = Math.hypot(b.x, b.z), max = bound
        if (r > max) { b.x *= max / r; b.z *= max / r }
        if (xr.isPresenting) {
            origin.current?.position.set(b.x, 0, b.z)
            origin.current?.rotation.set(0, b.yaw, 0)
        } else {
            camera.position.set(b.x, EYE, b.z)
            camera.rotation.set(b.pitch, b.yaw, 0, 'YXZ')
        }
    })
    return null
}

function Distances({ body, places, onNear }) {
    const last = useRef('')
    useFrame(() => {
        const b = body.current
        const d = places.map((p) => Math.round(Math.hypot(p.x - b.x, p.z - b.z)))
        // a new answer only when a space crosses a reach, or the nearest one changes
        let nearest = -1
        d.forEach((v, i) => { if (v < NEAR && (nearest < 0 || v < d[nearest])) nearest = i })
        const key = `${nearest}|${d.map((v) => (v < NEAR ? 0 : v < 40 ? 1 : 2)).join('')}`
        if (key !== last.current) { last.current = key; onNear(d) }
    })
    return null
}

// The 2D name under the space you stand at follows it on screen: each frame the bottom-left corner of its
// picture is projected and the caption moved there (a transform, no re-render). Off screen or behind: hidden.
const CORNER = new Vector3()
// each picture's drawn size, so the caption starts at the picture's own left edge (a name card is 3.3 x 2.2)
const SIZES = new Map()
function Follow({ place, id, captionRef, keepClearRef }) {
    const camera = useThree((s) => s.camera)
    const size = useThree((s) => s.size)
    useFrame(() => {
        const el = captionRef.current
        if (!el) return
        const show = (on) => { el.style.opacity = on ? '1' : '0'; el.style.visibility = on ? 'visible' : 'hidden' }
        if (!place) { show(false); return }
        const c = Math.cos(place.ry), sn = Math.sin(place.ry)
        const { pw, ph } = SIZES.get(id) || { pw: 3.3, ph: 2.2 }
        const left = -pw / 2
        CORNER.set(place.x + left * c, 2.0 - ph / 2 - 0.14, place.z - left * sn).project(camera)
        const x = ((CORNER.x + 1) / 2) * size.width, y = ((1 - CORNER.y) / 2) * size.height
        const seen = CORNER.z < 1 && x > -40 && x < size.width - 60 && y > 0 && y < size.height - 120
        const sx = Math.round(Math.max(16, x)), sy = Math.round(y)
        // never over the intro (fresh review 12-04: one step sideways put the name on its line)
        const box = keepClearRef.current?.getBoundingClientRect()
        const clash = box && sx < box.right && sx + el.offsetWidth > box.left && sy < box.bottom && sy + el.offsetHeight > box.top
        show(seen && !clash)
        el.style.transform = `translate3d(${sx}px, ${sy}px, 0)`
    })
    return null
}

export default function SpacesWorld() {
    const [env] = useState(() => ({
        phone: mediaMatches('(pointer: coarse)') || (typeof window !== 'undefined' && window.innerWidth < 700),
        reduced: mediaMatches('(prefers-reduced-motion: reduce)')
    }))
    const [spaces, setSpaces] = useState(null)
    const [error, setError] = useState(false)
    const [dpr, setDpr] = useState(() => (env.phone ? 1.5 : 2))
    const [hover, setHoverState] = useState(null)
    const [focus, setFocus] = useState(null)
    const [near, setNear] = useState([])
    const [panel, setPanel] = useState(null) // 'index' | 'make' | null
    const [vr, setVr] = useState(false)
    const [look] = useState(lookFromUrl)
    const mixed = look === 'mixed'
    const captionRef = useRef(null)
    const introRef = useRef(null)
    // the name line fades at an edge that has more names past it, so a cut name reads as "more this way"
    const [edges, setEdges] = useState({ start: true, end: false })
    const readEdges = useCallback(() => {
        const bar = indexRef.current
        if (!bar) return
        const start = bar.scrollLeft < 4, end = bar.scrollLeft + bar.clientWidth > bar.scrollWidth - 4
        setEdges((e) => (e.start === start && e.end === end ? e : { start, end }))
    }, [])
    const indexRef = useRef(null)
    const moved = useRef(false)
    const body = useRef({ x: START[0], z: START[2], yaw: 0, pitch: -0.04 })
    const target = useRef(null)
    const keys = useRef({})
    const origin = useRef(null)
    const closeRef = useRef(null)
    const store = useMemo(() => createXRStore({ offerSession: false, emulate: false }), [])

    useEffect(() => {
        let alive = true
        listServerSpaces().then((list) => { if (alive) setSpaces(worldSpaces(list, ORDER, STORIES)) }).catch(() => { if (alive) setError(true) })
        navigator.xr?.isSessionSupported?.('immersive-vr').then((ok) => { if (alive) setVr(Boolean(ok)) }, () => {})
        return () => { alive = false }
    }, [])
    const places = useMemo(() => ringLayout(spaces?.length || 0, mixed ? MIXED_SLOT : undefined), [spaces, mixed])

    const setHover = useCallback((i, leaving) => setHoverState((h) => (i === null ? (h === leaving ? null : h) : i)), [])
    useEffect(() => { document.body.style.cursor = hover !== null ? 'pointer' : ''; return () => { document.body.style.cursor = '' } }, [hover])

    // far enough that the picture and its photos (3.6 m wide) fit across the screen, phone included
    const viewFor = useCallback((i) => {
        const aspect = window.innerWidth / Math.max(1, window.innerHeight)
        const half = Math.atan(Math.tan((60 / 2) * (Math.PI / 180)) * aspect)
        return { ...viewPoint(places[i], Math.max(5.4, (ROW / 2 + 0.15) / Math.tan(half))), pitch: 0.12 }
    }, [places])
    // mixed: the world opens standing at the first space, not at the mark
    useEffect(() => {
        if (!mixed || !places.length || moved.current) return
        moved.current = true
        Object.assign(body.current, viewFor(0))
    }, [mixed, places, viewFor])
    const goTo = useCallback((i) => {
        setPanel(null)
        setFocus(i)
        if (i === null) {
            target.current = mixed && places.length ? viewFor(0) : { x: START[0], z: START[2], yaw: 0, pitch: -0.04 }
            return
        }
        const view = viewFor(i)
        target.current = view
        if (env.reduced) Object.assign(body.current, { x: view.x, z: view.z, yaw: view.yaw, pitch: view.pitch })
    }, [places, env.reduced, mixed, viewFor])
    const home = useCallback(() => goTo(null), [goTo])
    const walkIn = useCallback((i) => { if (spaces?.[i]) window.location.assign(portalHref(spaces[i].id)) }, [spaces])

    // keys: walk, Esc back to the mark / close a panel, Enter walks into the space in front
    useEffect(() => {
        const map = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r' }
        const down = (e) => {
            if (panel) { if (e.key === 'Escape') setPanel(null); return }
            if (map[e.code]) { keys.current[map[e.code]] = true; setFocus(null); e.preventDefault() }
            else if (e.key === 'Escape') home()
            // Enter on a focused link or button is that control's own (fresh review 12-04: Tab then Enter walked into the wrong space)
            else if (e.key === 'Enter' && focus !== null && !e.target.closest?.('a, button, input, textarea, select')) walkIn(focus)
        }
        const up = (e) => { if (map[e.code]) keys.current[map[e.code]] = false }
        const blur = () => { keys.current = {} }
        window.addEventListener('keydown', down)
        window.addEventListener('keyup', up)
        window.addEventListener('blur', blur)
        return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur) }
    }, [panel, focus, home, walkIn])

    // drag to look (mouse and touch), wheel to step
    const drag = useRef(null)
    const onPointerDown = (e) => { drag.current = { x: e.clientX, y: e.clientY, moved: 0 } }
    const onPointerMove = (e) => {
        const d = drag.current
        if (!d) return
        const dx = e.clientX - d.x, dy = e.clientY - d.y
        d.x = e.clientX; d.y = e.clientY; d.moved += Math.abs(dx) + Math.abs(dy)
        if (d.moved < 6) return
        target.current = null
        const b = body.current
        b.yaw += dx * 0.0042
        b.pitch = Math.max(-0.6, Math.min(0.5, b.pitch + dy * 0.0032))
    }
    const onPointerUp = () => { setTimeout(() => { drag.current = null }, 0) }
    const onWheel = (e) => {
        if (panel) return
        target.current = null
        const b = body.current, s = Math.max(-1.2, Math.min(1.2, -e.deltaY * 0.004))
        b.x += -Math.sin(b.yaw) * s
        b.z += -Math.cos(b.yaw) * s
    }
    const pick = useCallback((i) => {
        if (drag.current?.moved > 6) return
        if (focus === i) walkIn(i)
        else goTo(i)
    }, [focus, goTo, walkIn])

    useEffect(() => { if (panel) closeRef.current?.focus() }, [panel])

    const current = focus !== null ? spaces?.[focus] : null
    const nearest = useMemo(() => {
        let best = null
        near.forEach((d, i) => { if (d < NEAR && (best === null || d < near[best])) best = i })
        return best
    }, [near])
    const open = focus ?? nearest
    const here = open !== null ? spaces?.[open] : null
    useEffect(() => {
        readEdges()
        window.addEventListener('resize', readEdges)
        return () => window.removeEventListener('resize', readEdges)
    }, [readEdges, spaces])
    // the name line along the bottom keeps the space you stand at in view
    useEffect(() => {
        const bar = indexRef.current
        const item = bar?.querySelector(`[data-i="${open}"]`)
        if (!bar || !item) return
        bar.scrollTo({ left: item.offsetLeft - bar.clientWidth / 2 + item.offsetWidth / 2, behavior: env.reduced ? 'auto' : 'smooth' })
    }, [open, env.reduced])
    let hint = env.phone ? 'Drag to look · Tap a space' : mixed ? 'Drag to look · W A S D to walk' : 'Drag to look · W A S D to walk · Click a space'
    if (current) hint = env.phone ? 'Tap it again to walk in' : 'Enter or click again to walk in · Esc back'
    else if (hover !== null && spaces?.[hover]) hint = spaces[hover].label

    return (
        <main className="sp-root" data-page="spaces-world">
            <div className="sp-stage" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerLeave={onPointerUp} onWheel={onWheel} inert={panel ? '' : undefined}>
                <Canvas dpr={dpr} flat camera={{ fov: 60, position: [START[0], EYE, START[2]], near: 0.1, far: 120 }} gl={{ antialias: !env.phone, powerPreference: 'high-performance' }} onPointerMissed={() => { if (!(drag.current?.moved > 6)) setFocus(null) }}>
                    <XR store={store}>
                        <color attach="background" args={['#000']} />
                        <fog attach="fog" args={['#000', 14, 52]} />
                        <PerformanceMonitor onDecline={() => setDpr(1)} />
                        <XROrigin ref={origin} />
                        <Walker body={body} target={target} keys={keys} origin={origin} bound={ringRadius(spaces?.length || 0, mixed ? MIXED_SLOT : undefined) + 8} />
                        {mixed
                            ? <Grid args={[120, 120]} position={[0, 0, 0]} cellSize={2} cellThickness={0.6} cellColor="#141414" sectionSize={6} sectionThickness={0.6} sectionColor="#1e1e1e" fadeDistance={46} fadeStrength={1.6} infiniteGrid />
                            : <Grid args={[120, 120]} position={[0, 0, 0]} cellSize={1} cellThickness={0.5} cellColor="#0f2a2d" sectionSize={6} sectionThickness={0.8} sectionColor="#1a4f53" fadeDistance={60} fadeStrength={1.4} infiniteGrid />}
                        <Suspense fallback={null}>
                            {!mixed && <Mark />}
                            {spaces && places.length === spaces.length && spaces.map((space, i) => (
                                <Stand key={space.id} space={space} place={places[i]} index={i} near={near[i] ?? 99} open={open === i} hovered={hover === i} focused={focus === i} onHover={setHover} onPick={pick} mixed={mixed} />
                            ))}
                        </Suspense>
                        {spaces && <Distances body={body} places={places} onNear={setNear} />}
                        {mixed && <Follow place={open !== null ? places[open] : null} id={open !== null ? spaces[open]?.id : null} captionRef={captionRef} keepClearRef={introRef} />}
                    </XR>
                </Canvas>
            </div>

            <header className="sp-head">
                <button className="sp-word" onClick={home} aria-label={mixed ? 'di.iiii — back to the first space' : 'di.iiii — back to the mark'}>di<i>.</i>iiii</button>
                <nav className="sp-nav sp-mono">
                    <button onClick={() => setPanel('index')}>Spaces</button>
                    {mixed && <a href={buildWikiPath()}>Wiki</a>}
                    <button onClick={() => setPanel('make')}>Make</button>
                    {vr && <button onClick={() => store.enterVR()}>Enter VR</button>}
                </nav>
            </header>

            {mixed && (
                <>
                    <section ref={introRef} className="sp-intro">
                        <div className="sp-mono k">Public spaces · on the open web</div>
                        <p>Make a space, hand out the address.<br />A link while it runs, a file when it ends.</p>
                        <div className="ways">
                            <a className="sp-step sp-mono" href={buildSpacesPath()}>Step inside</a>
                            <a className="sp-back sp-mono" href={buildJamPublicPath()}>Open space</a>
                        </div>
                    </section>
                    <div ref={captionRef} className="sp-here" aria-live="polite" style={{ opacity: 0 }}>
                        {here && (
                            <>
                                <div className="n">{here.label}</div>
                                <div className="sp-mono k">
                                    {String(open + 1).padStart(2, '0')} / {String(spaces.length).padStart(2, '0')} · <a href={portalHref(here.id)}>{focus === open ? 'Walk in →' : 'Open →'}</a>
                                </div>
                            </>
                        )}
                    </div>
                    <div className="sp-hint sp-mono">{error ? 'The spaces did not answer — reload' : spaces ? hint : 'Loading the spaces…'}</div>
                    <nav ref={indexRef} className={`sp-index sp-mono${edges.start ? '' : ' more-left'}${edges.end ? '' : ' more-right'}`} aria-label="Every space" onScroll={readEdges}>
                        {spaces?.map((space, i) => (
                            <button key={space.id} data-i={i} className={open === i ? 'on' : undefined} aria-current={open === i ? 'true' : undefined} onClick={() => goTo(i)}>{space.label}</button>
                        ))}
                    </nav>
                </>
            )}
            {!mixed && <div className={`sp-cap${current ? ' on' : ''}`} aria-live="polite">
                {current && (
                    <>
                        <div className="sp-mono k">{String(focus + 1).padStart(2, '0')} / {String(spaces.length).padStart(2, '0')} · space</div>
                        <h1>{current.label}</h1>
                        {current.line && <p>{current.line}</p>}
                        <div className="ways">
                            <a className="sp-in sp-mono" href={portalHref(current.id)}>Walk in<span aria-hidden="true"> →</span></a>
                            <button className="sp-back sp-mono" onClick={home}>↺ the mark</button>
                        </div>
                    </>
                )}
            </div>}
            {!mixed && (
                <footer className="sp-foot sp-mono">
                    <span>{error ? 'The spaces did not answer — reload' : spaces ? `${spaces.length} spaces` : 'Loading the spaces…'}</span>
                    <span className="hint">{hint}</span>
                </footer>
            )}

            {panel === 'make' && (
                <div className="sw sp-over">
                    <MakePanel closeRef={closeRef} onClose={() => setPanel(null)} onHome={home} />
                </div>
            )}
            {panel === 'index' && spaces && (
                <div className="sw sp-over">
                    <div className="sw-over sw-index sp-list" role="dialog" aria-modal="true" aria-label="Spaces">
                        <div className="bar">
                            <button className="sw-word" onClick={home} aria-label="di.iiii — back to the mark">di<i>.</i>iiii</button>
                            <button ref={closeRef} className="close sw-mono" onClick={() => setPanel(null)}>Close<span className="esc"> · Esc</span></button>
                        </div>
                        <div className="inner">
                            <div className="sw-mono k">Spaces</div>
                            <h2>every space in the world</h2>
                            <ol>
                                {spaces.map((space, i) => (
                                    <li key={space.id}>
                                        <button onClick={() => goTo(i)}>
                                            <span className="sw-mono k">{String(i + 1).padStart(2, '0')}</span>
                                            <b>{space.label}</b>
                                            {space.line && <span className="line">{space.line}</span>}
                                        </button>
                                    </li>
                                ))}
                            </ol>
                        </div>
                    </div>
                </div>
            )}
        </main>
    )
}
