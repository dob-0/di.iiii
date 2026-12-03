import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useLoader, useThree } from '@react-three/fiber'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import {
    Float,
    MeshPortalMaterial,
    MeshReflectorMaterial,
    PerformanceMonitor,
    ScrollControls,
    Sparkles,
    Text,
    useCursor,
    useScroll
} from '@react-three/drei'
import {
    Color,
    EdgesGeometry,
    Euler,
    LinearSRGBColorSpace,
    MathUtils,
    Matrix4,
    PlaneGeometry,
    ShaderMaterial,
    SRGBColorSpace,
    TextureLoader,
    UniformsLib,
    UniformsUtils,
    Vector3
} from 'three'
import { listServerSpaces } from '../services/serverSpaces.js'
import { getProjectDocument } from '../project/services/projectsApi.js'
import { buildAssetMap } from '../project/viewport/buildAssetMap.js'
import { TROIKA_FONT_URL } from '../project/viewport/troikaFont.js'
import WorldPost from './WorldPost.jsx'
import {
    doorLayout,
    doorsZ,
    doorViewDistance,
    focusDistance,
    journeyEndZ,
    litShift,
    offsetForWork,
    pad2,
    START_Z,
    SPACING,
    WORK_SIZE,
    workIndexAt,
    workPose,
    worldFromDocument
} from './worldData.js'
import './world.css'

// THE NEW WORLD (?world=new, 2026-12-02). One line forward through every work in the
// room, ending at its doors. Read-only: it GETs the spaces list and the `main`
// document and never writes. What is taken from where (HANDOVER-world-r3f.md):
//   drei ScrollControls/useScroll — the scroll IS the walk (pmndrs "scroll" examples)
//   drei MeshReflectorMaterial    — the dark mirror floor (pmndrs "image gallery")
//   the image-gallery hover idea  — grey until hovered, lift, slight zoom; written as a
//                                   fog-aware shader here, drei's Image has no fog chunk
//   drei MeshPortalMaterial       — a door is a window into its own small world; click
//                                   blends you in, then the real space opens
//   drei Text (troika)            — the words, scrambling in (Igloo Inc's type)
//   drei Float, Sparkles          — barely; drei PerformanceMonitor drops the pixel ratio
//   three EffectComposer          — glow over white only, vignette, light grain (WorldPost)
const CYAN = '#4df9ff'
// The accent pushed above white, so only it reaches the glow's threshold.
// troika packs colorRanges as bytes the shader reads as linear: hand it the linear value
// of #4df9ff, so the dot leaves the screen as exactly 77,249,255.
const CYAN_FOR_TROIKA = new Color(CYAN).getHex(LinearSRGBColorSpace)
const FOV = 50
const PREFERRED_SPACE_ID = 'main'

const mediaMatches = (query) => typeof window !== 'undefined' && Boolean(window.matchMedia?.(query)?.matches)

const damp = (from, to, lambda, delta) => MathUtils.damp(from, to, lambda, delta)

// ── data ────────────────────────────────────────────────────────────────────
function useWorld() {
    const [state, setState] = useState({ world: null, error: false })
    useEffect(() => {
        let cancelled = false
        ;(async () => {
            const spaces = await listServerSpaces()
            const withProject = spaces.filter((space) => space.publishedProjectId)
            const home = withProject.find((space) => space.id === PREFERRED_SPACE_ID) || withProject[0]
            if (!home) throw new Error('no public room')
            const response = await getProjectDocument(home.publishedProjectId)
            const doc = response?.document || response || {}
            const world = worldFromDocument(doc, buildAssetMap(doc, home.publishedProjectId), spaces)
            if (!cancelled) setState({ world, error: false })
        })().catch(() => { if (!cancelled) setState({ world: null, error: true }) })
        return () => { cancelled = true }
    }, [])
    return state
}

// Text that types itself in through a few random glyphs (Igloo Inc's headings).
const GLYPHS = '01/\\_-:+*#<>'
function useScramble(text, run = true, duration = 700) {
    const [out, setOut] = useState(run ? '' : text)
    useEffect(() => {
        if (!run || !text) { setOut(text || ''); return undefined }
        const start = performance.now()
        const timer = window.setInterval(() => {
            const t = Math.min(1, (performance.now() - start) / duration)
            const shown = Math.floor(t * text.length)
            let next = text.slice(0, shown)
            for (let i = shown; i < text.length; i += 1) {
                next += text[i] === ' ' ? ' ' : GLYPHS[Math.floor(Math.random() * GLYPHS.length)]
            }
            setOut(next)
            if (t >= 1) window.clearInterval(timer)
        }, 45)
        return () => window.clearInterval(timer)
    }, [text, run, duration])
    return out
}

// A picture's texture exists only while the walker is near it: 76 pages of
// 1500 × 1500 at once would hold ~900 MB of video memory.
function useNearTexture(url, near) {
    const [texture, setTexture] = useState(null)
    const gl = useThree((s) => s.gl)
    useEffect(() => {
        if (!near || !url) return undefined
        let alive = true
        let loaded = null
        new TextureLoader().load(url, (tex) => {
            if (!alive) { tex.dispose(); return }
            tex.colorSpace = SRGBColorSpace
            tex.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy())
            loaded = tex
            setTexture(tex)
        }, undefined, () => {})
        return () => {
            alive = false
            loaded?.dispose()
            setTexture(null)
        }
    }, [url, near, gl])
    return texture
}

// ── the pictures ────────────────────────────────────────────────────────────
const workVertex = /* glsl */`
    #include <common>
    #include <fog_pars_vertex>
    varying vec2 vUv;
    void main() {
        vUv = uv;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
    }
`
const workFragment = /* glsl */`
    uniform sampler2D map;
    uniform float hasMap;
    uniform float grayscale;
    uniform float dim;
    uniform float zoom;
    varying vec2 vUv;
    #include <common>
    #include <fog_pars_fragment>
    void main() {
        vec2 uv = (vUv - 0.5) / zoom + 0.5;
        vec3 color = mix(vec3(0.035), texture2D(map, uv).rgb, hasMap);
        float grey = dot(color, vec3(0.299, 0.587, 0.114));
        color = mix(color, vec3(grey), grayscale) * dim;
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
    }
`
const makeWorkMaterial = () => new ShaderMaterial({
    uniforms: UniformsUtils.merge([UniformsLib.fog, {
        map: { value: null },
        hasMap: { value: 0 },
        grayscale: { value: 0.2 },
        dim: { value: 0.12 },
        zoom: { value: 1 }
    }]),
    vertexShader: workVertex,
    fragmentShader: workFragment,
    fog: true
})

function Work({ work, near, lit, hovered, focused, dimmed, onHover, onPick, edges, compact }) {
    const pose = workPose(work.index, compact)
    const texture = useNearTexture(work.url, near)
    const material = useMemo(() => makeWorkMaterial(), [])
    const group = useRef(null)
    const edge = useRef(null)
    useEffect(() => {
        material.uniforms.map.value = texture
        material.uniforms.hasMap.value = texture ? 1 : 0
    }, [material, texture])
    useEffect(() => () => material.dispose(), [material])
    useFrame((_, dt) => {
        const delta = Math.min(dt, 0.05)
        const on = hovered || focused
        const u = material.uniforms
        // The picture is always itself, only lower: full while lit (whole on the screen),
        // hovered or chosen; dimmed into the black while it waits or passes (dim is in
        // linear light: 0.12 reads as about 38 % on the screen, 0.06 as about 27 %).
        u.grayscale.value = damp(u.grayscale.value, on || lit ? 0 : 0.2, 6, delta)
        u.dim.value = damp(u.dim.value, dimmed ? 0.04 : (on || lit ? 1 : (compact ? 0.06 : 0.12)), 5, delta)
        u.zoom.value = damp(u.zoom.value, hovered && !focused ? 1.06 : 1, 6, delta)
        if (group.current) group.current.position.y = damp(group.current.position.y, pose.position[1] + (hovered && !focused ? 0.1 : 0), 6, delta)
        if (edge.current) edge.current.material.opacity = damp(edge.current.material.opacity, on ? 1 : 0, 8, delta)
    })
    return (
        <group ref={group} position={pose.position} rotation={[0, pose.rotationY, 0]}>
            <mesh
                material={material}
                onPointerOver={(event) => { event.stopPropagation(); onHover(work.index) }}
                onPointerOut={() => onHover(null, work.index)}
                onClick={(event) => { event.stopPropagation(); onPick(work.index) }}
            >
                <planeGeometry args={[pose.size, pose.size]} />
            </mesh>
            <lineSegments ref={edge} geometry={edges} scale={[pose.size / WORK_SIZE, pose.size / WORK_SIZE, 1]} position={[0, 0, 0.003]}>
                <lineBasicMaterial color={CYAN} transparent opacity={0} toneMapped={false} />
            </lineSegments>
        </group>
    )
}

// ── the doors ───────────────────────────────────────────────────────────────
// Inside a door: the space's own name in our type, close to the glass so the
// portal's parallax never pushes it past the frame. (The four spaces give no cover
// picture: previewImageAssetId is empty for all of them.)
function DoorInside({ label, hovered, width, height }) {
    const size = Math.min(height * 0.085, (width * 0.78) / (Math.max(5, label.length) * 0.56))
    return (
        <>
            <color attach="background" args={['#050506']} />
            <Text
                font={TROIKA_FONT_URL}
                position={[0, 0, -0.12]}
                fontSize={size}
                maxWidth={width * 0.8}
                textAlign="center"
                letterSpacing={-0.01}
                color={hovered ? CYAN : '#ffffff'}
                anchorX="center"
                anchorY="middle"
            >
                {label}
            </Text>
        </>
    )
}

function Door({ door, index, layout, z, hovered, onHover, onStep, stepping, reduced, phone, edges }) {
    const [x, y] = layout.doors[index].position
    const material = useRef(null)
    const edge = useRef(null)
    const label = useScramble(door.label, hovered && !reduced, 500)
    useFrame((_, dt) => {
        const delta = Math.min(dt, 0.05)
        if (material.current) {
            material.current.blend = stepping ? Math.min(1, material.current.blend + delta * 0.85) : 0
        }
        if (edge.current) edge.current.material.opacity = damp(edge.current.material.opacity, hovered || stepping ? 1 : 0.3, 8, delta)
    })
    const body = (
        <group position={[x, y, z]}>
            <mesh
                onPointerOver={(event) => { event.stopPropagation(); onHover(index) }}
                onPointerOut={() => onHover(null, index)}
                onClick={(event) => { event.stopPropagation(); onStep(index) }}
            >
                <planeGeometry args={[layout.width, layout.height]} />
                <MeshPortalMaterial ref={material} resolution={phone ? 256 : 512} blur={0}>
                    <DoorInside label={label || door.label} hovered={hovered} width={layout.width} height={layout.height} />
                </MeshPortalMaterial>
            </mesh>
            <lineSegments geometry={edges} ref={edge} scale={[layout.width / WORK_SIZE, layout.height / WORK_SIZE, 1]} position={[0, 0, 0.003]}>
                <lineBasicMaterial color={phone ? CYAN : CYAN} transparent opacity={0.3} toneMapped={false} />
            </lineSegments>
        </group>
    )
    return body
}

// ── the words, the line, the floor ──────────────────────────────────────────
function Words({ words, reduced }) {
    const aspect = useThree((s) => s.size.width / Math.max(1, s.size.height))
    const visibleWidth = 2 * (START_Z - 0) * Math.tan((FOV * Math.PI) / 360) * aspect
    const titleSize = Math.min(1.15, (visibleWidth * 0.62) / 2.1)
    const title = useScramble(words.title, !reduced, 900)
    const dot = title.indexOf('.')
    const colorRanges = dot >= 0 && title === words.title ? { 0: 0xffffff, [dot]: CYAN_FOR_TROIKA, [dot + 1]: 0xffffff } : undefined
    const content = (
        <group position={[0, 2.0, 0]}>
            <Text font={TROIKA_FONT_URL} fontSize={titleSize} letterSpacing={-0.04} color="#ffffff" anchorX="center" anchorY="bottom" colorRanges={colorRanges} material-toneMapped={false}>
                {title || ' '}
            </Text>
            <Text font={TROIKA_FONT_URL} position={[0, -0.18, 0]} fontSize={Math.max(0.075, titleSize * 0.1)} maxWidth={visibleWidth * 0.8} textAlign="center" letterSpacing={0.02} color="#9aa3ad" anchorX="center" anchorY="top">
                {words.line}
            </Text>
        </group>
    )
    if (reduced) return content
    return <Float speed={0.8} rotationIntensity={0.04} floatIntensity={0.25} floatingRange={[-0.04, 0.04]}>{content}</Float>
}

// The room's own 3D piece (Yeva's heart, from the document's model entity), the
// first thing on the walk: alone on the line, under the words, lit white with a cyan rim.
const PIECE_Z = -3.6
function Piece({ piece, phone, reduced }) {
    const source = useLoader(STLLoader, piece.url)
    const height = phone ? 0.95 : 1.05
    const geometry = useMemo(() => {
        const g = source.clone()
        g.applyMatrix4(new Matrix4().makeRotationFromEuler(new Euler(...piece.rotation)))
        g.computeBoundingBox()
        const box = g.boundingBox
        const scale = height / Math.max(1e-6, box.max.y - box.min.y)
        g.translate(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2)
        g.scale(scale, scale, scale)
        if (!g.attributes.normal) g.computeVertexNormals()
        return g
    }, [source, piece.rotation, height])
    useEffect(() => () => geometry.dispose(), [geometry])
    const turn = useRef(null)
    useFrame((_, dt) => { if (turn.current && !reduced) turn.current.rotation.y += Math.min(dt, 0.05) * 0.3 })
    return (
        <group position={[0, 0.03, PIECE_Z]}>
            <group ref={turn}>
                <mesh geometry={geometry} raycast={() => null}>
                    <meshStandardMaterial color="#6a6a70" roughness={0.38} metalness={0.25} />
                </mesh>
            </group>
            <pointLight position={[1.3, 2.3, 1.6]} intensity={7} distance={5} decay={2} color="#ffffff" />
            <pointLight position={[-1.1, 0.9, -1.2]} intensity={5} distance={3} decay={2} color={CYAN} />
            <Text font={TROIKA_FONT_URL} position={[0, height + 0.16, 0]} fontSize={phone ? 0.06 : 0.085} letterSpacing={0.04} color="#9aa3ad" anchorX="center" anchorY="bottom">
                {piece.label}
            </Text>
        </group>
    )
}

function PathLine({ endZ, phone }) {
    const length = START_Z + 2 - endZ
    return (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.004, START_Z + 2 - length / 2]}>
            <planeGeometry args={[0.014, length]} />
            <meshBasicMaterial color={phone ? CYAN : CYAN} toneMapped={false} />
        </mesh>
    )
}

function Floor({ endZ }) {
    const length = START_Z + 30 - endZ
    return (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, START_Z + 15 - length / 2]}>
            <planeGeometry args={[60, length]} />
            <MeshReflectorMaterial
                resolution={1024}
                blur={[400, 120]}
                mixBlur={1}
                mixStrength={40}
                mixContrast={1}
                roughness={1}
                depthScale={1.1}
                minDepthThreshold={0.4}
                maxDepthThreshold={1.4}
                color="#202024"
                metalness={0}
                mirror={0.6}
            />
        </mesh>
    )
}

// ── the walk ────────────────────────────────────────────────────────────────
function Walk({ world, env, focus, setFocus, hoverWork, setHoverWork, hoverDoor, setHoverDoor, stepping, onStep, scrollRef, focusRawRef, progressRef, onIndex, onAway }) {
    const scroll = useScroll()
    useEffect(() => { scrollRef.current = scroll }, [scroll, scrollRef])
    const { camera, pointer, size } = useThree()
    const aspect = size.width / Math.max(1, size.height)
    const count = world.works.length
    const layout = useMemo(() => doorLayout(world.doors.length, env.phone), [world.doors.length, env.phone])
    const viewDistance = doorViewDistance(layout, FOV, aspect)
    const endZ = journeyEndZ(count, viewDistance)
    const zDoors = doorsZ(count)
    const doorCenterY = layout.tall / 2 + 0.45
    const edges = useMemo(() => new EdgesGeometry(new PlaneGeometry(WORK_SIZE, WORK_SIZE)), [])
    const [index, setIndex] = useState(0)
    const indexRef = useRef(0)
    const [lit, setLit] = useState(-1)
    const litRef = useRef(-1)
    const shift = litShift(FOV, aspect, env.phone)
    const awayRef = useRef(false)
    const look = useRef(new Vector3(0, 1.3, 0))
    const goal = useMemo(() => ({ position: new Vector3(), look: new Vector3() }), [])
    const sparkles = useRef(null)
    useCursor(hoverWork !== null || hoverDoor !== null)

    useFrame((state, dt) => {
        const delta = Math.min(dt, 0.05)
        const offset = scroll.offset
        const el = scroll.el
        const raw = el ? el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight) : offset
        const perWork = SPACING / Math.max(1, START_Z - endZ)
        if (focus !== null && Math.abs(raw - focusRawRef.current) > perWork * 0.7) setFocus(null)

        const walkZ = START_Z + (endZ - START_Z) * offset
        // A touch leaves its point behind; following it would leave the view off centre.
        const parallax = env.phone ? 0 : 0.35
        const atDoors = MathUtils.smoothstep(offset, 0.93, 1)
        let lambda = 3.2
        if (stepping !== null) {
            const [dx, dy] = layout.doors[stepping].position
            goal.position.set(dx, dy, zDoors + 0.5)
            goal.look.set(dx, dy, zDoors - 3)
            lambda = 1.8
        } else if (focus !== null) {
            const pose = workPose(focus, env.phone)
            const distance = focusDistance(FOV, aspect, pose.size)
            const [px, py, pz] = pose.position
            goal.position.set(px + pose.normal[0] * distance, py, pz + pose.normal[2] * distance)
            goal.look.set(px, py, pz)
        } else {
            goal.position.set(pointer.x * parallax, 1.35 + pointer.y * 0.12 * (parallax ? 1 : 0) + (doorCenterY - 1.35) * atDoors * 0.6, walkZ)
            goal.look.set(pointer.x * parallax * 1.4, MathUtils.lerp(1.25, doorCenterY, atDoors), walkZ - 6)
            lambda = 4
        }
        if (env.reduced) lambda = 40
        camera.position.x = damp(camera.position.x, goal.position.x, lambda, delta)
        camera.position.y = damp(camera.position.y, goal.position.y, lambda, delta)
        camera.position.z = damp(camera.position.z, goal.position.z, lambda, delta)
        look.current.x = damp(look.current.x, goal.look.x, lambda, delta)
        look.current.y = damp(look.current.y, goal.look.y, lambda, delta)
        look.current.z = damp(look.current.z, goal.look.z, lambda, delta)
        camera.lookAt(look.current)

        if (sparkles.current) sparkles.current.position.z = camera.position.z - 5
        const next = workIndexAt(camera.position.z, count)
        if (next !== indexRef.current) {
            indexRef.current = next
            setIndex(next)
            onIndex(next)
        }
        // Lit: the one work that is whole on the screen now (none on the title, none at the doors).
        const ahead = workIndexAt(camera.position.z - shift, count)
        const litNow = offset > 0.004 && offset < 0.97 ? ahead : -1
        if (litNow !== litRef.current) { litRef.current = litNow; setLit(litNow) }
        const away = offset > 0.02
        if (away !== awayRef.current) { awayRef.current = away; onAway(away) }
        if (progressRef.current) progressRef.current.style.transform = `scaleX(${offset.toFixed(4)})`
    })

    // DEV only, for the test harness: where a work or a door is on the screen.
    useEffect(() => {
        if (!import.meta.env.DEV) return undefined
        const project = (x, y, z) => {
            const v = new Vector3(x, y, z).project(camera)
            return { x: (v.x + 1) / 2 * size.width, y: (1 - v.y) / 2 * size.height }
        }
        window.__diWorld = {
            works: count,
            doors: world.doors.length,
            work: (i) => { const p = workPose(i, env.phone).position; return project(p[0], p[1], p[2]) },
            lit: () => litRef.current,
            // a work's four corners on the screen, for the fit check
            corners: (i) => {
                const pose = workPose(i, env.phone)
                const h = pose.size / 2
                const c = Math.cos(pose.rotationY)
                const sn = Math.sin(pose.rotationY)
                return [[-h, -h], [h, -h], [h, h], [-h, h]].map(([u, v]) => project(pose.position[0] + u * c, pose.position[1] + v, pose.position[2] - u * sn))
            },
            door: (i) => { const p = layout.doors[i].position; return project(p[0], p[1], zDoors) }
        }
        return () => { delete window.__diWorld }
    }, [camera, size, count, world.doors.length, layout, zDoors, env.phone])

    const reach = env.phone ? 3 : 5
    const anyFocus = focus !== null
    const doorsNear = index >= count - (env.phone ? 4 : 6)
    return (
        <>
            {!env.phone && <Floor endZ={zDoors - 10} />}
            <PathLine endZ={zDoors} phone={env.phone} />
            <Words words={world.words} reduced={env.reduced} />
            {world.pieces[0] && index < 3 && (
                <Suspense fallback={null}>
                    <Piece piece={world.pieces[0]} phone={env.phone} reduced={env.reduced} />
                </Suspense>
            )}
            {world.works.map((work) => (Math.abs(work.index - index) <= reach + 2 ? (
                <Work
                    key={work.id}
                    work={work}
                    near={Math.abs(work.index - index) <= reach}
                    lit={lit === work.index}
                    hovered={hoverWork === work.index}
                    focused={focus === work.index}
                    dimmed={anyFocus && focus !== work.index}
                    onHover={setHoverWork}
                    onPick={(i) => (focus === i ? setFocus(null) : setFocus(i))}
                    edges={edges}
                    compact={env.phone}
                />
            ) : null))}
            {doorsNear && world.doors.map((door, i) => (
                <Door
                    key={door.id}
                    door={door}
                    index={i}
                    layout={layout}
                    z={zDoors}
                    hovered={hoverDoor === i}
                    onHover={setHoverDoor}
                    onStep={onStep}
                    stepping={stepping === i}
                    reduced={env.reduced}
                    phone={env.phone}
                    edges={edges}
                />
            ))}
            {!env.reduced && (
                <group ref={sparkles}>
                    <Sparkles count={env.phone ? 14 : 36} scale={[7, 3.2, 12]} position={[0, 1.7, 0]} size={1.6} speed={0.18} color={CYAN} opacity={0.45} />
                </group>
            )}
        </>
    )
}

// ── the page ────────────────────────────────────────────────────────────────
export default function NewWorld() {
    const [env] = useState(() => ({
        phone: mediaMatches('(pointer: coarse)') || (typeof window !== 'undefined' && window.innerWidth < 700),
        reduced: mediaMatches('(prefers-reduced-motion: reduce)')
    }))
    const { world, error } = useWorld()
    const [dpr, setDpr] = useState(() => (env.phone ? 1.5 : 2))
    const [focus, setFocusState] = useState(null)
    const [hoverWork, setHoverWorkState] = useState(null)
    const [hoverDoor, setHoverDoorState] = useState(null)
    const [stepping, setStepping] = useState(null)
    const [index, setIndex] = useState(0)
    const [away, setAway] = useState(false)
    const scrollRef = useRef(null)
    const focusRawRef = useRef(0)
    const progressRef = useRef(null)
    const count = world?.works.length || 0

    // Hover handlers clear only their own hover, so leaving one picture for the next never blinks.
    const setHoverWork = useCallback((i, leaving) => setHoverWorkState((h) => (i === null ? (h === leaving ? null : h) : i)), [])
    const setHoverDoor = useCallback((i, leaving) => setHoverDoorState((h) => (i === null ? (h === leaving ? null : h) : i)), [])

    const setFocus = useCallback((i) => {
        setFocusState(i)
        if (i === null || !world) return
        const scroll = scrollRef.current
        const el = scroll?.el
        if (!el) return
        const aspect = window.innerWidth / Math.max(1, window.innerHeight)
        const layout = doorLayout(world.doors.length, env.phone)
        const endZ = journeyEndZ(world.works.length, doorViewDistance(layout, FOV, aspect))
        const target = offsetForWork(i, world.works.length, endZ)
        focusRawRef.current = target
        el.scrollTop = target * (el.scrollHeight - el.clientHeight)
    }, [world, env.phone])

    const onStep = useCallback((i) => {
        const door = world?.doors[i]
        if (!door || stepping !== null) return
        if (env.reduced) { window.location.assign(door.href); return }
        setStepping(i)
        window.setTimeout(() => window.location.assign(door.href), 1400)
    }, [world, env.reduced, stepping])

    useEffect(() => {
        const onKey = (event) => {
            if (!count) return
            if (event.key === 'Escape') setFocus(null)
            else if (event.key === 'ArrowRight') setFocus(Math.min(count - 1, (focus ?? index - 1) + 1))
            else if (event.key === 'ArrowLeft') setFocus(Math.max(0, (focus ?? index + 1) - 1))
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [count, focus, index, setFocus])

    const focusLabel = useScramble(focus !== null ? `${pad2(focus + 1)} / ${pad2(count)}` : '', focus !== null && !env.reduced, 450)
    let hint = env.phone ? 'Swipe to walk · Tap a work' : 'Scroll to walk · Click a work'
    if (focus !== null) hint = env.phone ? 'Tap again to step back' : '← → next · Esc back'
    else if (hoverDoor !== null && world) hint = `Step into ${world.doors[hoverDoor].label}`
    else if (world && index >= count - 1) hint = env.phone ? 'Tap a door' : 'Choose a door'

    return (
        <main className="dw-root" data-page="world">
            <Canvas
                className="dw-canvas"
                dpr={dpr}
                flat
                camera={{ fov: FOV, position: [0, 1.35, START_Z], near: 0.1, far: 80 }}
                gl={{ antialias: env.phone, powerPreference: 'high-performance' }}
                onPointerMissed={() => setFocus(null)}
            >
                <color attach="background" args={['#000']} />
                <fog attach="fog" args={['#000', 5, env.phone ? 15 : 18]} />
                <ambientLight intensity={1} />
                <PerformanceMonitor onDecline={() => setDpr(1)} />
                <Suspense fallback={null}>
                    {world && (
                        <ScrollControls pages={Math.max(4, Math.round(count * 0.45))} damping={env.reduced ? 0.05 : 0.22} style={{ scrollbarWidth: 'none' }}>
                            <Walk
                                world={world}
                                env={env}
                                focus={focus}
                                setFocus={setFocus}
                                hoverWork={hoverWork}
                                setHoverWork={setHoverWork}
                                hoverDoor={hoverDoor}
                                setHoverDoor={setHoverDoor}
                                stepping={stepping}
                                onStep={onStep}
                                scrollRef={scrollRef}
                                focusRawRef={focusRawRef}
                                progressRef={progressRef}
                                onIndex={setIndex}
                                onAway={setAway}
                            />
                        </ScrollControls>
                    )}
                </Suspense>
                {!env.phone && stepping === null && <WorldPost />}
            </Canvas>

            <header className="dw-top">
                <a className={`dw-mark${away ? ' dw-mark--on' : ''}`} href="/">di<span>.</span>iiii</a>
                <a className="dw-out" href="/">← Back</a>
            </header>

            <div className="dw-shade" aria-hidden="true" />
            <footer className="dw-foot">
                <div className="dw-count">
                    {focus === null && !away
                        ? <span className="dw-count-now">{count ? `${count} works` : ''}</span>
                        : (
                            <>
                                <span className="dw-count-now">{focus !== null ? focusLabel : pad2(Math.min(count, index + 1))}</span>
                                {focus === null && <span className="dw-count-all"> / {pad2(count)}</span>}
                            </>
                        )}
                    <span className="dw-bar"><i ref={progressRef} /></span>
                </div>
                <p className="dw-hint">{error ? 'The room did not answer.' : (world ? hint : 'Loading the room…')}</p>
            </footer>
        </main>
    )
}
