import { createContext, Suspense, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import Canvas from '../../components/GuardedCanvas.jsx'
import { ContactShadows, Grid, Html, OrbitControls, useTexture } from '@react-three/drei'
import BoxObject from '../../objectComponents/BoxObject.jsx'
import ConeObject from '../../objectComponents/ConeObject.jsx'
import CylinderObject from '../../objectComponents/CylinderObject.jsx'
import TorusObject from '../../objectComponents/TorusObject.jsx'
import PrimitiveMaterial from '../../objectComponents/PrimitiveMaterial.jsx'
import SphereObject from '../../objectComponents/SphereObject.jsx'
import ModelObject from '../../objectComponents/ModelObject.jsx'
import VideoObject from '../../objectComponents/VideoObject.jsx'
import AudioObject from '../../objectComponents/AudioObject.jsx'
import SpotLightObject from '../../objectComponents/SpotLightObject.jsx'
import { lampModeOf, lampPicture, lampTypeOf, loadLampType } from '../../project/nodes/light.lamp/lampType.js'
import { beamStopUserData } from '../utils/beamStops.js'
import { detectModelFormatFromMeta } from '../../utils/modelFormats.js'
import EntityContent from '../../project/viewport/EntityContent.jsx'
import { buildAssetMap } from '../../project/viewport/buildAssetMap.js'
import { getNodeType } from '../../project/nodeRegistry.js'
import { resolveSceneLighting, getRawWorldBackgroundColor, pickActiveTypeNode, readSceneObjects, sceneObjectSourceIds } from '../utils/viewportWorldState.js'
import { createFrameMemory, createNodeGraphContext, evaluateNodeInputs } from '../../project/graph/nodeGraphRuntime.js'
import { wearConstructorGeometry } from '../../project/graph/constructorGeometry.js'
import { pruneGeometryDescriptor } from '../../project/graph/geometryDescriptor.js'
import { CIRCLE_SEGMENTS } from '../../objectComponents/primitiveSegments.js'
import { createTapTracker } from '../utils/useDoubleTap.js'
import { useDocumentClock } from '../../project/graph/useDocumentClock.js'
import { useLampTypeVersion } from '../../project/nodes/light.lamp/useLampTypeVersion.js'
import { WebglContextLostOverlay, useWebglContextGuard } from '../../components/WebglContextGuard.jsx'
import { asColor } from '../../utils/colorValue.js'
import SceneEntityErrorBoundary from '../../components/SceneEntityErrorBoundary.jsx'
import ScenePictureFeed from './ScenePictureFeed.jsx'
import { buildEntityTree } from '../../project/entityTree.js'
import { rendererWithFallback } from '../../project/viewport/rendererFallback.js'

export const isSpatialNode = (node) => getNodeType(node?.typeId)?.render === 'spatial-3d'

// The authored eye is EXPLICIT-ONLY: unlike Light/Background/Grid (additive,
// safe to default to first-created), an active camera hijacks the view — so
// placing a Camera must never steal the shot. Seen 2026-08-20: the palette
// drops spatial nodes at the click point, and the first-created fallback cut
// the room to an accidental floor-level close-up the moment the card landed.
// Only the ● toggle makes a camera the eye.
export const pickAuthoredCameraNode = (nodes, scopeId, activeMap) => {
    const markedId = (activeMap || {})[`world.camera::${scopeId || ''}`]
    if (!markedId) return null
    return (nodes || []).find((node) =>
        node.id === markedId && node.typeId === 'world.camera' && (node.parentId || null) === (scopeId || null)
    ) || null
}

// A mesh that is drawn but never picked.
const NO_RAYCAST = () => null

// A thing with a new position, for the drag preview only — never written.
const withPosition = (entity, position) => ({
    ...entity,
    components: {
        ...entity.components,
        transform: { ...(entity.components?.transform || {}), position }
    }
})

// How deep things may nest under groups before the room stops drawing further.
// Studio has no cap; this is only a guard against a hand-edited file.
const MAX_ENTITY_DEPTH = 32

const asFiniteNumber = (value, fallback = 0) => {
    const next = Number(value)
    return Number.isFinite(next) ? next : fallback
}

const asVec3 = (value, fallback = [0, 0, 0]) => {
    if (!Array.isArray(value)) return fallback
    return [
        asFiniteNumber(value[0], fallback[0]),
        asFiniteNumber(value[1], fallback[1]),
        asFiniteNumber(value[2], fallback[2])
    ]
}

const asPositiveVec3 = (value, fallback = [1, 1, 1], min = 0.001, max = 100) => {
    const vec = asVec3(value, fallback)
    return vec.map((entry, index) => {
        const next = Math.abs(asFiniteNumber(entry, fallback[index]))
        return Math.min(max, Math.max(min, next))
    })
}


// A thing, and — inside its transform — whatever stands under it. A grouped
// thing's position is relative to its group (Studio subtracts the group's
// centre when it groups), so it has to be drawn INSIDE the group's transform,
// exactly as StudioViewport's SceneEntityNode does; drawn from the room's
// centre it stood somewhere else in Nodes' room than in Studio (unit 4 of
// decisions/2026-09-23-layers-what-inside-what.md, seen before it was fixed).
function EntityVisual({ entity, childrenOf = null, depth = 0, assetMap, selectedEntityId = null, onSelect, showSelectionPills = true, onPointerDown, onPointerMove, onPointerUp }) {
    const transform = entity.components?.transform || {}
    const content = <EntityContent entity={entity} assetMap={assetMap} />
    const children = childrenOf?.get(entity.id) || []
    const selected = entity.id === selectedEntityId

    return (
        <group
            position={transform.position || [0, 0, 0]}
            rotation={transform.rotation || [0, 0, 0]}
            scale={transform.scale || [1, 1, 1]}
            onClick={(event) => {
                event.stopPropagation()
                onSelect?.(entity.id)
            }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
        >
            {content}
            {selected && showSelectionPills && (
                <Html position={[0, 1.8, 0]} center>
                    <span className="raw-selection-pill">{entity.name}</span>
                </Html>
            )}
            {/* Depth-capped like the node hierarchy walk: a tree is read from
                its roots, so a cycle is never reached, but a hand-edited file
                can still nest absurdly deep. */}
            {depth < MAX_ENTITY_DEPTH ? children.map((child) => (
                <SceneEntityErrorBoundary key={child.id} resetKey={child.id}>
                    <EntityVisual
                        entity={child}
                        childrenOf={childrenOf}
                        depth={depth + 1}
                        assetMap={assetMap}
                        selectedEntityId={selectedEntityId}
                        onSelect={onSelect}
                        showSelectionPills={showSelectionPills}
                    />
                </SceneEntityErrorBoundary>
            )) : null}
        </group>
    )
}

function PlaneWithTexture({ w, h, textureUrl }) {
    const texture = useTexture(textureUrl)
    return (
        <mesh>
            <planeGeometry args={[w, h]} />
            <meshStandardMaterial map={texture} color="#ffffff" side={2} />
        </mesh>
    )
}

// assetMap is optional so the pre-existing two-argument calls (and tests) keep
// working; only the file-backed cases below need it. Without it those nodes
// render nothing rather than throwing — a node with no file chosen yet is a
// normal state, not an error.
// Turns a geometry descriptor — plain data off a wire — into meshes. The
// counterpart of renderNodeBody's per-type cases, for shapes that arrived by
// value instead of by standing in the room. Same components as the standing
// versions (BoxObject, SphereObject), so a cube worn by a Constructor and a
// cube standing beside it are pixel-identical by construction.
//
// The caps live in pruneGeometryDescriptor — a pure pass that hands this
// component a tree already inside MAX_GEOMETRY_PIECES/DEPTH. The render walk
// itself holds no budget: the old shared mutable countdown was safe only
// while R3F v8 kept StrictMode out of the Canvas, and a double-invoked render
// would have silently halved the cap on the v9 upgrade.
// A stroke between two points, drawn as a thin cylinder so it has real
// thickness (GPU line width is unreliable across platforms). The cylinder's
// axis is +Y; two nested groups steer it: yaw about Y, then tilt about X —
// spherical angles of the direction, no quaternion needed.
function LineStroke({ from, to, thickness, color, opacity, emissive }) {
    const a = asVec3(from, [0, 0, 0])
    const b = asVec3(to, [0, 1.5, 0])
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const length = Math.hypot(d[0], d[1], d[2])
    if (length < 0.0001) return null
    const yaw = Math.atan2(d[0], d[2])
    const tilt = Math.acos(Math.min(1, Math.max(-1, d[1] / length)))
    const radius = Math.min(10, Math.max(0.0005, Math.abs(asFiniteNumber(thickness, 0.02)) / 2))
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]
    return (
        <group position={mid} rotation={[0, yaw, 0]}>
            <group rotation={[tilt, 0, 0]}>
                <mesh>
                    <cylinderGeometry args={[radius, radius, length, 12]} />
                    <PrimitiveMaterial
                        color={asColor(color, '#5fa8ff')}
                        opacity={asFiniteNumber(opacity, 1)}
                        emissive={emissive}
                    />
                </mesh>
            </group>
        </group>
    )
}

function GeometryPieces({ descriptor, pruned = false }) {
    const shaped = pruned ? descriptor : pruneGeometryDescriptor(descriptor)
    if (!shaped) return null
    if (shaped.kind === 'group') {
        return (
            <group
                position={asVec3(shaped.position, [0, 0, 0])}
                rotation={asVec3(shaped.rotation, [0, 0, 0])}
                scale={asPositiveVec3(shaped.scale, [1, 1, 1], 0.001, 20)}
            >
                {shaped.children.map((child, index) => (
                    <GeometryPieces key={index} descriptor={child} pruned />
                ))}
            </group>
        )
    }
    const descriptorLeaf = shaped
    const place = {
        position: asVec3(descriptorLeaf.position, [0, 0, 0]),
        rotation: asVec3(descriptorLeaf.rotation, [0, 0, 0])
    }
    switch (descriptorLeaf.kind) {
        case 'box':
            return (
                <group {...place}>
                    <BoxObject color={asColor(descriptorLeaf.color, '#5fa8ff')} boxSize={asPositiveVec3(descriptorLeaf.size, [1, 1, 1])} />
                </group>
            )
        case 'sphere':
            return (
                <group {...place}>
                    <SphereObject
                        color={asColor(descriptorLeaf.color, '#5fa8ff')}
                        sphereRadius={Math.min(100, Math.max(0.001, Math.abs(asFiniteNumber(descriptorLeaf.radius, 0.5))))}
                    />
                </group>
            )
        case 'plane':
            return (
                <mesh {...place}>
                    <planeGeometry args={[
                        Math.min(100, Math.max(0.001, Math.abs(asFiniteNumber(descriptorLeaf.width, 2)))),
                        Math.min(100, Math.max(0.001, Math.abs(asFiniteNumber(descriptorLeaf.height, 2))))
                    ]} />
                    <meshStandardMaterial color={asColor(descriptorLeaf.color, '#ffffff')} side={2} />
                </mesh>
            )
        case 'cylinder':
            return (
                <group {...place}>
                    <CylinderObject
                        color={asColor(descriptorLeaf.color, '#5fa8ff')}
                        cylinderRadiusTop={Math.min(100, Math.max(0.001, Math.abs(asFiniteNumber(descriptorLeaf.radius, 0.5))))}
                        cylinderRadiusBottom={Math.min(100, Math.max(0.001, Math.abs(asFiniteNumber(descriptorLeaf.radius, 0.5))))}
                        cylinderHeight={Math.min(100, Math.max(0.001, Math.abs(asFiniteNumber(descriptorLeaf.height, 1.5))))}
                    />
                </group>
            )
        case 'cone':
            return (
                <group {...place}>
                    <ConeObject
                        color={asColor(descriptorLeaf.color, '#5fa8ff')}
                        coneRadius={Math.min(100, Math.max(0.001, Math.abs(asFiniteNumber(descriptorLeaf.radius, 0.5))))}
                        coneHeight={Math.min(100, Math.max(0.001, Math.abs(asFiniteNumber(descriptorLeaf.height, 1.5))))}
                    />
                </group>
            )
        case 'torus':
            return (
                <group {...place}>
                    <TorusObject
                        color={asColor(descriptorLeaf.color, '#5fa8ff')}
                        torusRadius={Math.min(100, Math.max(0.001, Math.abs(asFiniteNumber(descriptorLeaf.radius, 0.5))))}
                        torusTube={Math.min(100, Math.max(0.001, Math.abs(asFiniteNumber(descriptorLeaf.tube, 0.18))))}
                    />
                </group>
            )
        case 'line':
            return (
                <LineStroke
                    from={descriptorLeaf.from}
                    to={descriptorLeaf.to}
                    thickness={descriptorLeaf.thickness}
                    color={descriptorLeaf.color}
                />
            )
        case 'circle':
            return (
                <mesh {...place}>
                    <circleGeometry args={[
                        Math.min(100, Math.max(0.001, Math.abs(asFiniteNumber(descriptorLeaf.radius, 0.5)))), CIRCLE_SEGMENTS
                    ]} />
                    <meshStandardMaterial color={asColor(descriptorLeaf.color, '#5fa8ff')} side={2} />
                </mesh>
            )
        default:
            return null
    }
}

// evaluateNodeInputs plus the one value no input carries: what a Constructor
// is wearing, read off its own Out doors. Computed HERE, where the whole
// document and the running context both exist, because renderNodeBody gets
// only (node, values, assetMap) and threading a context through every call
// site for one type's sake would put the plumbing in eleven files.
export const resolveSpatialValues = (node, graphContext, allNodes) => {
    const values = evaluateNodeInputs(node, graphContext)
    if (node.typeId === 'geom.constructor') {
        values.wornGeometry = wearConstructorGeometry(node, allNodes, graphContext)
    }
    return values
}

// Whether the surface around this scene has painted its own world
// (RawViewport's `ambience`, below). A context rather than one more argument
// threaded through renderNodeBody — the note above resolveSpatialValues gives
// the reason, and it holds for exactly one type here as it did for that one.
const AmbienceContext = createContext(null)

// A geo's footprint: the faint floor tile that makes an empty container read as
// a PLACE rather than as void. Cyan on near-black, which is Raw's language and
// is right on Raw's bench. A surface with an ambience of its own has already
// said what its ground looks like, and a second, smaller, differently-coloured
// grid inside it is the technical look leaking back in — so there, the geo is
// its contents and nothing else.
function GeoFootprint() {
    const ambience = useContext(AmbienceContext)
    if (ambience) return null
    return (
        <group>
            {/* the pickable ground of the place — near-invisible but
                clickable, so an empty geo can still be selected and
                dragged in the room */}
            <mesh position={[0, 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                <planeGeometry args={[2, 2]} />
                <meshBasicMaterial color="#4df9ff" transparent opacity={0.05} side={2} />
            </mesh>
            <Grid
                args={[2, 2]}
                position={[0, 0.02, 0]}
                cellSize={0.25}
                sectionSize={1}
                cellColor="rgba(77,249,255,0.35)"
                sectionColor="rgba(77,249,255,0.6)"
                fadeDistance={14}
                infiniteGrid={false}
            />
        </group>
    )
}

// A beam in the air for one cell: a cone, apex at the cell, opening down its
// local -Y, unit length (scaled by the throw), brightest at the lamp and
// fading out — added light, so beams that cross get brighter, as in haze.
const CELL_BEAM_VERTEX = 'varying float v; void main(){ v = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }'
const CELL_BEAM_FRAGMENT = 'uniform vec3 c; uniform float o; varying float v; void main(){ gl_FragColor = vec4(c * o * pow(v, 1.6), 1.0); }'

// A lamp the fixture library has no file for, drawn at the size the venue's
// data gives (values.bodySize, metres W x H x D) with its cells spread along
// its long side: a moving bar's 7 heads, a pixel bar's 12. Pan and Tilt turn
// it as they turn a typed lamp; Dimmer and Colour light its beams. No scene
// light is added: 33 real spot lights cost every material in the room a pass
// each, and the beams are what the room is read by.
function CellLampBody({ values, look, cells }) {
    const [w, h, d] = values.bodySize.map((v) => Math.max(0.02, Number(v) || 0.02))
    const alongX = w >= d
    const length = (alongX ? w : d) * 0.92
    const throwM = Math.max(0.2, Number(values.throw) || 4)
    const half = Math.max(0.5, Number(values.beamDeg) || 6) / 2 * Math.PI / 180
    const dimmer = Math.max(0, Math.min(1, Number(values.dimmer ?? 1)))
    const beamGeometry = useMemo(() => {
        const g = new THREE.ConeGeometry(Math.tan(half), 1, 14, 1, true)
        g.translate(0, -0.5, 0)
        return g
    }, [half])
    const beamMaterial = useMemo(() => new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: { c: { value: new THREE.Color(look.color) }, o: { value: 0.5 } },
        vertexShader: CELL_BEAM_VERTEX,
        fragmentShader: CELL_BEAM_FRAGMENT
    // One material for the lamp's life; its colour and level change in place (the effect below).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }), [])
    useEffect(() => {
        beamMaterial.uniforms.c.value.set(look.color)
        beamMaterial.uniforms.o.value = 0.5 * dimmer
    }, [beamMaterial, look.color, dimmer])
    useEffect(() => () => { beamGeometry.dispose() }, [beamGeometry])
    useEffect(() => () => { beamMaterial.dispose() }, [beamMaterial])
    const offsets = Array.from({ length: cells }, (_, i) => (cells === 1 ? 0 : (i / (cells - 1) - 0.5) * length))
    return (
        <group name="lamp-cells" rotation={[0, look.pan, 0]}>
            <group rotation={[look.tilt, 0, 0]}>
                <mesh position={[0, h / 2, 0]}>
                    <boxGeometry args={[w, h, d]} />
                    <meshStandardMaterial color="#2b3340" roughness={0.6} metalness={0.3} />
                </mesh>
                {offsets.map((at, i) => (
                    <group key={i} position={alongX ? [at, -0.005, 0] : [0, -0.005, at]}>
                        <mesh rotation={[Math.PI / 2, 0, 0]}>
                            <circleGeometry args={[Math.min(alongX ? d : w, length / cells) * 0.4, 16]} />
                            <meshBasicMaterial color={look.color} side={2} />
                        </mesh>
                        <mesh geometry={beamGeometry} material={beamMaterial} scale={[throwM, throwM, throwM]} />
                    </group>
                ))}
            </group>
        </group>
    )
}

// A room's shell: every part a named box from the venue's data (room frame:
// x right, y to the stage, z up, floor z = -1; drawn as x, z + 1, -y), so the
// room is only what its facts say. A see-through part (opacity < 1) does not
// hide what stands behind it; a part with an edge colour draws its outline.
const roomBox = (box) => {
    const [x0, x1, y0, y1, z0, z1] = box.map((v) => Number(v) || 0)
    return {
        size: [Math.max(0.01, x1 - x0), Math.max(0.01, z1 - z0), Math.max(0.01, y1 - y0)],
        at: [(x0 + x1) / 2, (z0 + z1) / 2 + 1, -(y0 + y1) / 2]
    }
}
// A shell drawn round you (`pickable` false) never takes a click: the lamps
// behind a wall, a pipe or the beam must stay pickable through it (his N10343).
function RoomPart({ part, pickable = true }) {
    const { size: [sx, sy, sz], at } = roomBox(part.box)
    const opacity = Number.isFinite(Number(part.opacity)) ? Number(part.opacity) : 1
    const geometry = useMemo(() => new THREE.BoxGeometry(sx, sy, sz), [sx, sy, sz])
    const edges = useMemo(() => (part.edge ? new THREE.EdgesGeometry(geometry) : null), [geometry, part.edge])
    useEffect(() => () => { geometry.dispose(); edges?.dispose() }, [geometry, edges])
    return (
        <group position={at} name={part.name || 'part'}>
            <mesh geometry={geometry} raycast={pickable ? undefined : NO_RAYCAST}>
                <meshBasicMaterial color={part.color || '#10141a'} transparent={opacity < 1} opacity={opacity} depthWrite={opacity >= 1} />
            </mesh>
            {edges ? (
                <lineSegments geometry={edges} raycast={NO_RAYCAST}>
                    <lineBasicMaterial color={part.edge} />
                </lineSegments>
            ) : null}
        </group>
    )
}
// Dev only: hands a test the room's camera and scene, so a check can count
// what the 3D view really shows (lamps in view), not what the page lays out.
export function DevSceneProbe() {
    const { camera, scene, gl } = useThree()
    useEffect(() => {
        if (!import.meta.env.DEV || typeof window === 'undefined') return undefined
        // Every canvas that draws a room registers: a page can hold more than one (a preview and the full view).
        const views = (window.__diRoomViews = window.__diRoomViews || [])
        const view = { camera, scene, canvas: gl.domElement }
        views.push(view)
        return () => { const at = views.indexOf(view); if (at >= 0) views.splice(at, 1) }
    }, [camera, scene, gl])
    return null
}

export function RoomShell({ room, pickable = true }) {
    const parts = Array.isArray(room?.parts) ? room.parts.filter((p) => Array.isArray(p?.box) && p.box.length === 6) : []
    return (
        <group name="room-shell">
            {parts.map((part, i) => <RoomPart key={`${part.name || 'part'}-${i}`} part={part} pickable={pickable} />)}
        </group>
    )
}

// A stage lamp's body. Its type's file loads on demand (lampType.js), so the body re-renders when it arrives;
// until then it draws as an untyped lamp, as before a type is named.
function LampBody({ values }) {
    const [, setLoaded] = useState(0)
    useEffect(() => {
        const want = typeof values.type === 'string' ? values.type.trim() : ''
        if (!want) return undefined
        let live = true
        loadLampType(want).then(() => { if (live) setLoaded((n) => n + 1) })
        return () => { live = false }
    }, [values.type])
    const type = lampTypeOf(values.type)
    const look = lampPicture(type, lampModeOf(type, values.mode), values)
    const cells = Math.round(Number(values.cells) || 0)
    if (cells >= 1 && Array.isArray(values.bodySize) && values.bodySize.length === 3) {
        return <CellLampBody values={values} look={look} cells={cells} />
    }
    const [w, d, h] = look.size
    const rawStrobe = Number(values.strobe ?? 0)
    const strobeHz = Number.isFinite(rawStrobe) && rawStrobe > 0.01 ? 1 + Math.min(1, rawStrobe) * 19 : 0
    return (
        <group rotation={[0, look.pan, 0]}>
            <group rotation={[look.tilt, 0, 0]}>
                <mesh position={[0, h / 2 - 0.02, 0]}>
                    <boxGeometry args={[w, h, d]} />
                    <meshStandardMaterial color="#3a3f4a" roughness={0.48} metalness={0.4} />
                </mesh>
                <mesh position={[0, -0.015, 0]} rotation={[Math.PI / 2, 0, 0]}>
                    <circleGeometry args={[Math.min(w, d) * 0.35, 24]} />
                    <meshBasicMaterial color={look.color} side={2} />
                </mesh>
                <group position={[0, -0.03, 0]}>
                    <SpotLightObject
                        color={look.color}
                        intensity={look.intensity}
                        angle={look.angle}
                        penumbra={0.2}
                        beam={{ visible: true, strobeHz }}
                        fitted={look.fitted}
                    />
                </group>
            </group>
        </group>
    )
}

export function renderNodeBody(node, values, assetMap = null) {
    switch (node.typeId) {
        case 'geom.model': {
            const asset = values.src ? assetMap?.get(values.src) : null
            if (!asset) return null
            return (
                <ModelObject
                    assetRef={asset}
                    data={asset.url || null}
                    modelFormat={detectModelFormatFromMeta(asset)}
                    applyModelColor={false}
                    playAnimations={values.playAnimations !== false}
                    animationSpeed={asFiniteNumber(values.animationSpeed, 1)}
                    animationClip={values.animationClip || ''}
                />
            )
        }
        case 'media.video': {
            const asset = values.src ? assetMap?.get(values.src) : null
            if (!asset) return null
            return (
                <VideoObject
                    assetRef={asset}
                    data={asset.url || null}
                    muted={values.muted !== false}
                    volume={Math.min(1, Math.max(0, asFiniteNumber(values.volume, 1)))}
                    loop={values.loop !== false}
                />
            )
        }
        case 'media.audio': {
            const asset = values.src ? assetMap?.get(values.src) : null
            if (!asset) return null
            return (
                <AudioObject
                    assetRef={asset}
                    data={asset.url || null}
                    audioVolume={Math.min(1, Math.max(0, asFiniteNumber(values.volume, 1)))}
                    audioDistance={Math.max(0, asFiniteNumber(values.distance, 10))}
                    audioLoop={values.loop !== false}
                    audioAutoplay={values.autoplay !== false}
                    audioPaused={false}
                />
            )
        }
        case 'geom.cube':
            return (
                <BoxObject
                    color={values.color || '#5fa8ff'}
                    boxSize={asPositiveVec3(values.size, [1, 1, 1])}
                    opacity={asFiniteNumber(values.opacity, 1)}
                    material={{ roughness: asFiniteNumber(values.roughness, 1), metalness: asFiniteNumber(values.metalness, 0), emissive: values.emissive }}
                />
            )
        case 'geom.sphere':
            return (
                <SphereObject
                    color={values.color || '#5fa8ff'}
                    sphereRadius={Math.min(100, Math.max(0.001, Math.abs(asFiniteNumber(values.radius, 0.6))))}
                    opacity={asFiniteNumber(values.opacity, 1)}
                    material={{ roughness: asFiniteNumber(values.roughness, 1), metalness: asFiniteNumber(values.metalness, 0), emissive: values.emissive }}
                />
            )
        case 'geom.cylinder':
            return (
                <CylinderObject
                    color={values.color || '#5fa8ff'}
                    cylinderRadiusTop={Math.min(100, Math.max(0.001, Math.abs(asFiniteNumber(values.radius, 0.5))))}
                    cylinderRadiusBottom={Math.min(100, Math.max(0.001, Math.abs(asFiniteNumber(values.radius, 0.5))))}
                    cylinderHeight={Math.min(100, Math.max(0.001, Math.abs(asFiniteNumber(values.height, 1.5))))}
                    opacity={asFiniteNumber(values.opacity, 1)}
                    material={{ roughness: asFiniteNumber(values.roughness, 1), metalness: asFiniteNumber(values.metalness, 0), emissive: values.emissive }}
                />
            )
        case 'geom.cone':
            return (
                <ConeObject
                    color={values.color || '#5fa8ff'}
                    coneRadius={Math.min(100, Math.max(0.001, Math.abs(asFiniteNumber(values.radius, 0.5))))}
                    coneHeight={Math.min(100, Math.max(0.001, Math.abs(asFiniteNumber(values.height, 1.5))))}
                    opacity={asFiniteNumber(values.opacity, 1)}
                    material={{ roughness: asFiniteNumber(values.roughness, 1), metalness: asFiniteNumber(values.metalness, 0), emissive: values.emissive }}
                />
            )
        case 'geom.torus':
            return (
                <TorusObject
                    color={values.color || '#5fa8ff'}
                    torusRadius={Math.min(100, Math.max(0.001, Math.abs(asFiniteNumber(values.radius, 0.5))))}
                    torusTube={Math.min(100, Math.max(0.001, Math.abs(asFiniteNumber(values.tube, 0.18))))}
                    opacity={asFiniteNumber(values.opacity, 1)}
                    material={{ roughness: asFiniteNumber(values.roughness, 1), metalness: asFiniteNumber(values.metalness, 0), emissive: values.emissive }}
                />
            )
        case 'geom.line':
            return (
                <LineStroke
                    from={values.from}
                    to={values.to}
                    thickness={values.thickness}
                    color={values.color}
                    opacity={values.opacity}
                    emissive={values.emissive}
                />
            )
        case 'geom.circle':
            return (
                <mesh>
                    <circleGeometry args={[
                        Math.min(100, Math.max(0.001, Math.abs(asFiniteNumber(values.radius, 0.5)))), 48
                    ]} />
                    <PrimitiveMaterial
                        color={asColor(values.color, '#5fa8ff')}
                        opacity={asFiniteNumber(values.opacity, 1)}
                        roughness={asFiniteNumber(values.roughness, 1)}
                        metalness={asFiniteNumber(values.metalness, 0)}
                        emissive={values.emissive}
                        side={2}
                    />
                </mesh>
            )
        case 'geom.plane': {
            const w = Math.min(100, Math.max(0.001, Math.abs(asFiniteNumber(values.width, 1))))
            const h = Math.min(100, Math.max(0.001, Math.abs(asFiniteNumber(values.height, 1))))
            // A live texture (source.webcam.frame etc.) wins over textureUrl —
            // it's a THREE.Texture instance from the graph's liveOutputs, not
            // a loadable URL, so it renders directly instead of via useTexture.
            if (values.texture?.isTexture) {
                return (
                    <mesh>
                        <planeGeometry args={[w, h]} />
                        <PrimitiveMaterial
                            color="#ffffff"
                            textureLive={values.texture}
                            opacity={asFiniteNumber(values.opacity, 1)}
                            roughness={asFiniteNumber(values.roughness, 1)}
                            metalness={asFiniteNumber(values.metalness, 0)}
                            emissive={values.emissive}
                            side={2}
                        />
                    </mesh>
                )
            }
            if (values.textureUrl) {
                return <PlaneWithTexture w={w} h={h} textureUrl={values.textureUrl} />
            }
            return (
                <mesh>
                    <planeGeometry args={[w, h]} />
                    <PrimitiveMaterial
                        color={asColor(values.color, '#5fa8ff')}
                        opacity={asFiniteNumber(values.opacity, 1)}
                        roughness={asFiniteNumber(values.roughness, 1)}
                        metalness={asFiniteNumber(values.metalness, 0)}
                        emissive={values.emissive}
                        side={2}
                    />
                </mesh>
            )
        }
        // A registered node type with no case here silently rendered
        // nothing when placed in World (it's category:'universe',
        // render:'spatial-3d', so it IS eligible for World's palette) -
        // audit finding #22. Represented as a translucent boundary box
        // tinted by its own bgColor field, with a small floor grid when
        // gridVisible is on - values.scale already sizes it via the outer
        // group transform (see NodeVisual), so this only needs a unit body.
        case 'geom.constructor':
            // Wearing something: the doors' geometry IS the body. Wearing
            // nothing: a wireframe placeholder in the geometry port's own hue,
            // so "not wired yet" and "wired to something invisible" cannot be
            // confused — an unwired door carries undefined and draws nothing,
            // this draws a frame saying "shape goes here".
            if (values.wornGeometry) {
                return <GeometryPieces descriptor={values.wornGeometry} />
            }
            return (
                <group>
                    <mesh>
                        <boxGeometry args={[1, 1, 1]} />
                        <meshStandardMaterial color="#bd93f9" transparent opacity={0.08} />
                    </mesh>
                    <mesh>
                        <boxGeometry args={[1, 1, 1]} />
                        <meshBasicMaterial color="#bd93f9" wireframe />
                    </mesh>
                </group>
            )
        case 'geom.geo':
            // A PLACE, visibly, even empty. The faint floor tile is the geo's
            // footprint — "no even grid, nothing in it" was the owner's exact
            // report of an empty container reading as void. Children render
            // through the childMap like any spatial parent's; this body adds
            // nothing else, which is the whole point of the type.
            return <GeoFootprint />
        case 'world.light':
            // Standing INSIDE a container, a Light is a real point light plus
            // a small glowing marker — "collect what you need: object,
            // light…". Unparented at root it draws nothing, so every existing
            // document keeps exactly the look it had (there, Light is the
            // per-scope ambient/directional settings card it always was).
            if (!node.parentId) return null
            return (
                <group>
                    <pointLight
                        color={asColor(values.color, '#ffe9c4')}
                        intensity={Math.max(0, asFiniteNumber(values.intensity, 6))}
                        distance={0}
                        decay={2}
                    />
                    <mesh>
                        <sphereGeometry args={[0.07, 12, 12]} />
                        <meshStandardMaterial
                            color={asColor(values.color, '#ffe9c4')}
                            emissive={asColor(values.color, '#ffe9c4')}
                            emissiveIntensity={2}
                        />
                    </mesh>
                </group>
            )
        case 'light.point':
            // The lamp half of the old dual Light, standing on its own two
            // feet: a real point light wherever it is — root included, which
            // is exactly what the legacy node refused to be.
            return (
                <group>
                    <pointLight
                        color={asColor(values.color, '#ffe9c4')}
                        intensity={Math.max(0, asFiniteNumber(values.intensity, 6))}
                        distance={0}
                        decay={2}
                    />
                    <mesh>
                        <sphereGeometry args={[0.07, 12, 12]} />
                        <meshStandardMaterial
                            color={asColor(values.color, '#ffe9c4')}
                            emissive={asColor(values.color, '#ffe9c4')}
                            emissiveIntensity={2}
                        />
                    </mesh>
                </group>
            )
        case 'world.room':
            // A venue: its shell from data; its lamps stand inside it (childMap).
            return <RoomShell room={values.room} />
        case 'light.lamp': {
            // A stage lamp: its body (the type's published size), turned by
            // Pan about Y and Tilt about X, and Studio's own spot with a beam
            // in the air (SpotLightObject) — whose reach probe stops the beam
            // at the first surface it meets. No second beam is drawn here.
            return <LampBody values={values} />
        }
        case 'world.camera': {
            // The eye you can pick up: a small housing with a lens cone aimed
            // at its Look At. Only INACTIVE cameras are drawn — the active one
            // is what the room is seen through (SceneContent filters it out;
            // a housing centred on the near plane would only shed clipped
            // fragments).
            const camPos = asVec3(values.position, [0, 2.4, 6.5])
            const camLook = asVec3(values.lookAt, [0, 0.75, 0])
            const dx = camLook[0] - camPos[0]
            const dy = camLook[1] - camPos[1]
            const dz = camLook[2] - camPos[2]
            const yaw = Math.atan2(dx, dz)
            const pitch = -Math.atan2(dy, Math.sqrt(dx * dx + dz * dz) || 1)
            return (
                <group rotation={[0, yaw, 0]}>
                    <group rotation={[pitch, 0, 0]}>
                        <mesh>
                            <boxGeometry args={[0.22, 0.16, 0.28]} />
                            <meshStandardMaterial color="#9aa7ff" />
                        </mesh>
                        <mesh position={[0, 0, 0.24]} rotation={[Math.PI / 2, 0, 0]}>
                            <coneGeometry args={[0.09, 0.16, 12, 1, true]} />
                            <meshStandardMaterial color="#dfe6ff" wireframe />
                        </mesh>
                    </group>
                </group>
            )
        }
        case 'universe.desk.3d':
            // The shell takes no clicks: it wraps whatever stands inside it, so
            // a pickable skin would swallow every pointer aimed at its contents
            // and nothing in the desk could be selected or dragged.
            return (
                <group>
                    <mesh raycast={NO_RAYCAST}>
                        <boxGeometry args={[1, 1, 1]} />
                        <meshStandardMaterial color={asColor(values.bgColor, '#0a0e16')} transparent opacity={0.35} />
                    </mesh>
                    <mesh raycast={NO_RAYCAST}>
                        <boxGeometry args={[1, 1, 1]} />
                        <meshBasicMaterial color={asColor(values.bgColor, '#0a0e16')} wireframe />
                    </mesh>
                    {values.gridVisible !== false && (
                        <Grid args={[1, 1]} position={[0, -0.5, 0]} cellSize={0.1} sectionSize={0.5} fadeDistance={2} infiniteGrid={false} />
                    )}
                </group>
            )
        default:
            return null
    }
}

// Everything standing inside a container, keyed by the container it stands
// in. Descent stops at a nested universe.world: a World is its own stage,
// and seeing through one into another would be a different feature.
//
// Values are resolved for the WHOLE subtree here, not only the top row —
// NodeVisual reads node.values directly, so a nested node whose position is
// wired to a Time node would otherwise freeze the moment it went inside
// something. That would be the "can't connect" complaint, newly caused by
// the fix for the other one.
//
// One function for every room that draws nodes — Nodes' own (SceneContent
// below) and Studio's (GraphRoomNodes.jsx) — so the two can never disagree
// about what a container shows.
export const buildSpatialChildMap = (allNodes, graphContext) => {
    const spatial = (allNodes || []).filter(isSpatialNode)
    const byParent = new Map()
    for (const node of spatial) {
        const parentId = node.parentId || null
        if (!parentId) continue
        if (!byParent.has(parentId)) byParent.set(parentId, [])
        byParent.get(parentId).push({ ...node, values: resolveSpatialValues(node, graphContext, allNodes) })
    }
    for (const [parentId, kids] of byParent) {
        const parent = spatial.find((node) => node.id === parentId)
        // A World is its own stage. A Constructor's inside is a WORKSHOP:
        // the parts standing in it are its definition, and only what
        // reaches a door is its result — drawing both would show a snowman
        // AND its three loose spheres. Same split TouchDesigner draws
        // between a COMP's network and its output.
        if (parent?.typeId === 'universe.world' || parent?.typeId === 'geom.constructor') byParent.set(parentId, [])
        else byParent.set(parentId, kids)
    }
    return byParent
}

// A node and everything standing on it. A container's children render INSIDE
// its own <group>, so moving, turning or scaling the container carries its
// contents with it — the geo-COMP behaviour, and the reason a table can have
// props on it.
//
// nodeScale is the workspace's own zoom and belongs to the whole scene, not to
// each object: applied per level it would compound with depth, so it is folded
// in at the roots only and passed down as 1.
export function NodeVisual({
    node,
    selected,
    onSelect,
    onPointerDown,
    onPointerMove = null,
    onPointerUp = null,
    nodeScale = 1,
    assetMap = null,
    childMap = null,
    selectedNodeId = null,
    onSelectNode = null,
    depth = 0,
    showSelectionPills = true,
    // The outer group, for a host that attaches its own gizmo to this node
    // (Studio inside a Geo, src/raw/components/GraphRoomNodes.jsx). Optional:
    // every Raw caller passes none.
    groupRef = null
}) {
    const values = node.values || {}
    const scale = asPositiveVec3(values.scale, [1, 1, 1], 0.001, 20)
    const safeNodeScale = Math.min(4, Math.max(0.25, asFiniteNumber(nodeScale, 1)))
    const nodeScaleFactor = [
        scale[0] * safeNodeScale,
        scale[1] * safeNodeScale,
        scale[2] * safeNodeScale
    ]
    const children = childMap?.get(node.id) || []
    const suppressFootprint = node.typeId === 'geom.geo' && children.some((c) => c?.typeId === 'light.lamp')
    const body = suppressFootprint ? null : renderNodeBody(node, values, assetMap)
    // A container with no body of its own is still a place. Returning null on
    // an empty body used to be right; now it would swallow everything standing
    // inside it.
    if (!body && !children.length) return null

    return (
        <group
            ref={groupRef || undefined}
            // a solid shape is where a Lamp's beam stops (utils/beamStops.js)
            userData={beamStopUserData(node.typeId)}
            position={asVec3(values.position, [0, 0, 0])}
            rotation={asVec3(values.rotation, [0, 0, 0])}
            scale={nodeScaleFactor}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove || undefined}
            onPointerUp={onPointerUp || undefined}
            // The room selects what stands in THIS room. A nested node gets no
            // click of its own (onSelect null) so the click bubbles to the
            // scope-level node — clicking a cube inside a Geo picks up the GEO,
            // the thing this room can actually move. Enter the Geo and the cube
            // is scope-level there, selectable again. While the child also
            // self-selected, the pill said "Cube", the inspector edited the
            // cube, and the Geo was unreachable from the room entirely.
            onClick={onSelect ? (event) => {
                event.stopPropagation()
                onSelect(node.id)
            } : undefined}
        >
            {body}
            {children.map((child) => (
                <SceneEntityErrorBoundary key={child.id} resetKey={child.id}>
                    <NodeVisual
                        node={child}
                        selected={child.id === selectedNodeId}
                        onSelect={null}
                        onSelectNode={onSelectNode}
                        selectedNodeId={selectedNodeId}
                        assetMap={assetMap}
                        childMap={childMap}
                        depth={depth + 1}
                        showSelectionPills={showSelectionPills}
                        // Deliberately no onPointerDown below the top level.
                        // The drag writes a world-space raycast point into
                        // values.position, which is read as a position LOCAL to
                        // the parent — so dragging a nested node would teleport
                        // it by the parent's transform, silently. StudioViewport
                        // refuses the same move for the same reason
                        // (`!entity.parentId`). Nested position is editable in
                        // the inspector until there is a real gizmo.
                        nodeScale={1}
                    />
                </SceneEntityErrorBoundary>
            ))}
            {selected && showSelectionPills ? (
                <Html position={[0, 1.5, 0]} center>
                    <span className="raw-selection-pill">{node.label}</span>
                </Html>
            ) : null}
        </group>
    )
}

function SceneContent({
    document,
    selectedEntityId,
    selectedNodeId,
    onSelectEntity,
    onSelectNode,
    onClearSelection = null,
    onWorldDoubleClick,
    onMoveNode,
    // A thing (a Studio object) dragged in this room: called ONCE, on
    // release, with where it was let go. Optional — a caller that passes
    // none gets a room where things are clicked, never dragged.
    onMoveEntity = null,
    nodeScale = 1,
    scopeId,
    worldNode,
    liveOutputs = null,
    showSelectionPills = true,
    // false = a pure LOOK: no picking, no dragging, no double-click placing.
    // The /out projector view passes false — "handlers simply not passed" was
    // not enough, because OrbitControls mounts its own DOM listeners.
    interactive = true,
    // A STANDING PLACE instead of a technical grid. Null everywhere but the
    // toybox — see the prop on RawViewport below for the whole argument.
    ambience = null
}) {
    // Keyed on assets + project id so the map only rebuilds when assets change,
    // not on every document identity change from a sync tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const assetMap = useMemo(() => buildAssetMap(document), [document.assets, document.projectMeta?.id])
    // Things under their groups, read the same way the canvas lists them.
    const entityTree = useMemo(() => buildEntityTree(document.entities), [document.entities])
    // Rebuilt every frame while a Time node exists — the per-pass outputCache
    // must not survive a tick or the clock would freeze at its first sample.
    const clockNow = useDocumentClock(document)
    const lampTypes = useLampTypeVersion()
    // Between-pass node state (a Lag's last answer) — this window's own,
    // never React state, dropped whole when the document changes.
    const [frameMemory] = useState(() => createFrameMemory())
    useEffect(() => { frameMemory.clear() }, [frameMemory, document.projectMeta?.id])
    const graphContext = useMemo(
        () => createNodeGraphContext(document, { now: clockNow, liveOutputs, frameMemory }),
        [document, clockNow, lampTypes, liveOutputs, frameMemory]
    )
    // scopeId undefined = unscoped, matches the old document-wide behavior; a real
    // scope (including root, `null`) only renders/uses siblings of that scope — see
    // the identical comment in viewportWorldState.js.
    //
    // With one carve-out either way: a constructor's parts are its DEFINITION,
    // not standing objects, and the unscoped mode admitted every spatial node
    // flat — so a legacy caller drew the snowman AND its loose spheres side by
    // side, the exact double the childMap rule below exists to prevent.
    const constructorIds = useMemo(
        () => new Set((document.nodes || []).filter((node) => node.typeId === 'geom.constructor').map((node) => node.id)),
        [document.nodes]
    )
    const inScope = (node) => (
        scopeId === undefined
            ? !constructorIds.has(node.parentId || null)
            : (node.parentId || null) === scopeId
    )
    // `ambience` also leaves the BENCH'S OWN RIG out of the picture. A
    // `world.camera` node draws itself as a wireframe gizmo with a frustum fan,
    // and a `world.light` as a marker; both are controls, and both were sitting
    // in the middle of a child's room looking like something they had made by
    // accident. Raw keeps them — that is where they are controls.
    // What feeds the live Scene's Objects is drawn ONCE, by the Scene — not
    // also standing in the room (sceneObjectSourceIds, viewportWorldState.js).
    const sceneObjectSources = useMemo(
        () => sceneObjectSourceIds(document, worldNode),
        [document, worldNode]
    )
    const renderableNodes = useMemo(
        () => (document.nodes || []).filter((node) => isSpatialNode(node) && inScope(node)
            && !sceneObjectSources.has(node.id)
            && !(ambience && node.typeId !== 'world.room' && String(node.typeId || '').startsWith('world.'))),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [document.nodes, scopeId, ambience, sceneObjectSources]
    )
    const scopeRoom = useMemo(
        () => (scopeId ? (document.nodes || []).find((node) => node.id === scopeId && node.typeId === 'world.room') || null : null),
        [document.nodes, scopeId]
    )
    // Everything standing inside a container — see buildSpatialChildMap above.
    const childMap = useMemo(() => buildSpatialChildMap(document.nodes, graphContext), [document.nodes, graphContext])
    // What is wired into the live Scene's Objects input — viewportWorldState.js.
    const sceneObjects = useMemo(() => readSceneObjects(worldNode, graphContext), [worldNode, graphContext])
    const resolvedLight = useMemo(
        () => resolveSceneLighting(document, graphContext, { scopeId }),
        [document, graphContext, scopeId]
    )
    // The authored eye: the scope's active Camera node drives the view every
    // frame (position, Look At, FOV — all wireable, so a Time→Sin dolly works
    // with no further machinery). The active camera's own body is filtered out
    // below: the room is seen THROUGH it, and a housing centred on the near
    // plane would only shed clipped fragments.
    const authoredCameraNode = useMemo(
        () => pickAuthoredCameraNode(document.nodes, scopeId, document.workspaceState?.activeNodeIdByTypeScope),
        [document.nodes, document.workspaceState?.activeNodeIdByTypeScope, scopeId]
    )
    useFrame(({ camera }) => {
        if (!authoredCameraNode) return
        const values = resolveSpatialValues(authoredCameraNode, graphContext, document.nodes)
        const pos = asVec3(values.position, [0, 2.4, 6.5])
        const look = asVec3(values.lookAt, [0, 0.75, 0])
        const fov = asFiniteNumber(values.fov, 50)
        camera.position.set(pos[0], pos[1], pos[2])
        if (camera.fov !== fov) {
            camera.fov = fov
            camera.updateProjectionMatrix()
        }
        camera.lookAt(look[0], look[1], look[2])
    })
    const gridNode = useMemo(
        () => pickActiveTypeNode(document.nodes, 'world.grid', { scopeId, activeMap: document.workspaceState?.activeNodeIdByTypeScope }),
        [document.nodes, document.workspaceState?.activeNodeIdByTypeScope, scopeId]
    )
    const resolvedGrid = gridNode ? evaluateNodeInputs(gridNode, graphContext) : null
    const [draggingNodeId, setDraggingNodeId] = useState(null)
    // A THING being dragged. Unlike a node — whose drag writes an edit every
    // animation frame — a thing moves as a local preview and writes ONE edit
    // when it is let go: one undo step, one line in the project's history, and
    // a Studio open in another tab sees one move, not sixty.
    const [draggingEntityId, setDraggingEntityId] = useState(null)
    const [entityDragPreview, setEntityDragPreview] = useState(null)
    // { id, start } while a thing is held; cleared by whichever release lands
    // first (the room's own pointerup or the window's), so it commits once.
    const entityDragRef = useRef(null)
    const dragging = Boolean(draggingNodeId || draggingEntityId)
    // Orbit yields while a node is being dragged: the controls listen on the
    // DOM canvas, which R3F stopPropagation never reaches, so without this
    // every drag moved the object AND spun the camera under it (measured —
    // the second half of the teleport).
    const controls = useThree((state) => state.controls)
    useEffect(() => {
        if (!controls) return undefined
        controls.enabled = !dragging
        return () => { controls.enabled = true }
    }, [controls, dragging])
    const dragNodeYRef = useRef(0)
    // Where on the ground the grab STARTED, relative to the object — subtracted
    // on every move. Without it the raw plane-hit was written straight into
    // position, and a 160px drag MEASURED as a teleport from [0,1.2,0] to
    // [13.8,1.2,-9.9]: the pointer ray meets the y=0 plane far behind an
    // elevated object, and that far point became the object's new home.
    const dragGrabRef = useRef({ offX: 0, offZ: 0, x0: 0, z0: 0 })
    // rAF-gated (2026-07-17 perf audit): R3F's pointer events fire on every
    // raw DOM pointermove, which can exceed the display refresh rate on
    // high-poll-rate input devices -- each call was committing a document op
    // + re-evaluating the whole node graph. Capping to one commit per
    // animation frame is a real, safe win with no change in drag feel.
    const dragRafRef = useRef(null)
    const dragPendingRef = useRef(null)
    // Touch double-tap on the floor = place here, same as double-click. The
    // browser cannot be trusted to synthesize dblclick from touch (dead on
    // the 08-20 real-phone test); the tracker also guards Chromium's double
    // fire. R3F pointer events carry pointerType/clientX/clientY and the
    // floor raycast point, which is all the tracker and the palette need.
    const roomTap = useMemo(() => createTapTracker(), [])
    useEffect(() => () => {
        if (dragRafRef.current !== null) cancelAnimationFrame(dragRafRef.current)
    }, [])

    // The drag's move/end logic, shared: it hangs on the floor plane AND on
    // the grabbed object itself. On real touch hardware the browser can route
    // the moves to the pressed object only — with the handler in both places
    // the drag survives whichever one receives them (idempotent: same ray,
    // same frame, last write wins in dragPendingRef).
    const handleDragMove = (event) => {
                    if (!draggingNodeId && !draggingEntityId) return
                    event.stopPropagation()
                    // Same plane the grab measured on — the object's height —
                    // computed from the ray, not from where the floor mesh was
                    // hit (the mesh is only the event source).
                    const { origin: rayOrigin, direction: rayDirection } = event.ray
                    const th = Math.abs(rayDirection.y) > 1e-6
                        ? (dragNodeYRef.current - rayOrigin.y) / rayDirection.y
                        : -1
                    const point = th > 0
                        ? [rayOrigin.x + rayDirection.x * th, dragNodeYRef.current, rayOrigin.z + rayDirection.z * th]
                        : (event.point?.toArray?.() || [0, 0, 0])
                    const { offX, offZ, x0, z0 } = dragGrabRef.current
                    if (event.nativeEvent?.shiftKey) {
                        // Shift lifts. The ray is intersected with a vertical,
                        // camera-facing plane through the object, so the object
                        // tracks the pointer up and down the screen at any
                        // orbit angle — the audit's ask, arranging needs height.
                        // Anchored to where the drag STARTED, never to the
                        // pointer: a lift that began with Shift already held
                        // used to bake a sideways step into its anchor
                        // (measured: z drifted −1.5 during a pure lift).
                        const held = dragPendingRef.current || [x0 ?? point[0] + offX, dragNodeYRef.current, z0 ?? point[2] + offZ]
                        const { origin, direction } = event.ray
                        const camera = event.camera
                        let nx = camera ? camera.position.x - held[0] : 0
                        let nz = camera ? camera.position.z - held[2] : 1
                        const len = Math.hypot(nx, nz) || 1
                        nx /= len; nz /= len
                        const denom = nx * direction.x + nz * direction.z
                        if (Math.abs(denom) > 1e-6) {
                            const t = (nx * (held[0] - origin.x) + nz * (held[2] - origin.z)) / denom
                            if (t > 0) {
                                dragNodeYRef.current = Math.max(0, Math.min(40, origin.y + direction.y * t))
                                dragPendingRef.current = [held[0], dragNodeYRef.current, held[2]]
                            }
                        }
                    } else {
                        // Near the drag plane's horizon the depth axis explodes
                        // (measured: an 80px downward move threw a geo from z=0
                        // to z=13.8 — off past the camera). The room is the
                        // grid; nothing dragged by hand should leave it.
                        const clampXZ = (value) => Math.max(-40, Math.min(40, value))
                        dragPendingRef.current = [clampXZ(point[0] + offX), dragNodeYRef.current, clampXZ(point[2] + offZ)]
                    }
                    if (dragRafRef.current === null) {
                        dragRafRef.current = requestAnimationFrame(() => {
                            dragRafRef.current = null
                            if (!dragPendingRef.current) return
                            // A node writes as it goes; a thing only shows
                            // where it would land, and writes on release.
                            if (draggingNodeId) onMoveNode?.(draggingNodeId, dragPendingRef.current)
                            else if (draggingEntityId) setEntityDragPreview({ id: draggingEntityId, position: dragPendingRef.current })
                        })
                    }
    }
    const handleDragEnd = (event) => {
                    if (roomTap.up(event) && !dragging) {
                        onWorldDoubleClick?.({
                            point: event.point?.toArray?.() || [0, 0, 0],
                            clientX: event.nativeEvent?.clientX ?? 0,
                            clientY: event.nativeEvent?.clientY ?? 0
                        })
                        return
                    }
                    if (draggingEntityId) {
                        event.stopPropagation()
                        finishEntityDrag({ commit: true })
                        return
                    }
                    if (!draggingNodeId) return
                    event.stopPropagation()
                    if (dragRafRef.current !== null) {
                        cancelAnimationFrame(dragRafRef.current)
                        dragRafRef.current = null
                        if (dragPendingRef.current) onMoveNode?.(draggingNodeId, dragPendingRef.current)
                    }
                    dragPendingRef.current = null
                    setDraggingNodeId(null)
    }

    // Grab a thing. The same grab maths as a node (above, on NodeVisual): the
    // plane is at the thing's own height, and the offset between where the ray
    // meets it and where the thing stands is kept for the whole drag, so hand
    // and thing move one-to-one. Only a thing standing at the top of the room
    // is grabbed — pressing any part of a group grabs the group, the way a
    // press inside a Geo grabs the Geo — and a thing locked in Studio is not.
    const startEntityDrag = (entity, event) => {
        if (event.button !== 0) return
        event.stopPropagation()
        const position = asVec3(entity.components?.transform?.position, [0, 0, 0])
        dragNodeYRef.current = position[1]
        const { origin, direction } = event.ray
        const t = Math.abs(direction.y) > 1e-6 ? (position[1] - origin.y) / direction.y : 0
        dragGrabRef.current = {
            x0: position[0],
            z0: position[2],
            ...(t > 0
                ? { offX: position[0] - (origin.x + direction.x * t), offZ: position[2] - (origin.z + direction.z * t) }
                : { offX: 0, offZ: 0 })
        }
        dragPendingRef.current = null
        entityDragRef.current = { id: entity.id, start: position }
        setDraggingEntityId(entity.id)
    }

    // Let go of a thing: ONE edit, and only if it actually moved (a press
    // that never travelled is a click, and a click is not an edit). Guarded
    // by the ref so the room's pointerup and the window's cannot both write.
    // A cancelled pointer (the browser took the gesture) writes nothing.
    function finishEntityDrag({ commit }) {
        const drag = entityDragRef.current
        if (!drag) return
        entityDragRef.current = null
        if (dragRafRef.current !== null) {
            cancelAnimationFrame(dragRafRef.current)
            dragRafRef.current = null
        }
        const landed = dragPendingRef.current
        dragPendingRef.current = null
        setDraggingEntityId(null)
        setEntityDragPreview(null)
        if (!commit || !landed) return
        const moved = landed.some((value, index) => Math.abs(value - drag.start[index]) > 1e-4)
        if (moved) onMoveEntity?.(drag.id, landed)
    }

    // A release can land where no mesh is — past the floor, in the sky — and
    // then the room never hears it. The window always does.
    useEffect(() => {
        if (!draggingEntityId) return undefined
        const release = () => finishEntityDrag({ commit: true })
        const abandon = () => finishEntityDrag({ commit: false })
        window.addEventListener('pointerup', release)
        window.addEventListener('pointercancel', abandon)
        return () => {
            window.removeEventListener('pointerup', release)
            window.removeEventListener('pointercancel', abandon)
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [draggingEntityId])


    return (
        <AmbienceContext.Provider value={ambience}>
            <color attach="background" args={[ambience?.sky || getRawWorldBackgroundColor(document, graphContext, { scopeId, worldNode })]} />
            {ambience ? (
                <>
                    {/* Fog the colour of the sky. This is the whole horizon
                        trick: a flat ground plane dissolving into the
                        background at distance reads as somewhere that carries
                        on past the frame, where a hard-edged one reads as a
                        tabletop. */}
                    <fog attach="fog" args={[ambience.sky, ambience.fogNear ?? 12, ambience.fogFar ?? 60]} />
                    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.004, 0]}>
                        <planeGeometry args={[400, 400]} />
                        <meshStandardMaterial color={ambience.ground} roughness={1} metalness={0} />
                    </mesh>
                    {ambience.shadow === false ? null : (
                        <ContactShadows
                            position={[0, 0.006, 0]}
                            scale={ambience.shadowScale ?? 24}
                            far={4}
                            blur={2.6}
                            opacity={ambience.shadowOpacity ?? 0.3}
                            resolution={384}
                            color={ambience.shadowColor || '#4a4034'}
                        />
                    )}
                </>
            ) : null}
            <ambientLight
                color={resolvedLight?.ambientColor ?? document.worldState?.ambientLight?.color ?? '#ffffff'}
                intensity={resolvedLight?.ambientIntensity ?? document.worldState?.ambientLight?.intensity ?? 0.8}
            />
            <directionalLight
                color={resolvedLight?.directionalColor ?? document.worldState?.directionalLight?.color ?? '#fff7ea'}
                intensity={resolvedLight?.directionalIntensity ?? document.worldState?.directionalLight?.intensity ?? 1.05}
                position={resolvedLight?.directionalPosition ?? document.worldState?.directionalLight?.position ?? [8, 12, 4]}
            />
            {!ambience && (resolvedGrid?.visible ?? document.worldState?.gridVisible) !== false ? (
                <Grid
                    args={[resolvedGrid?.size ?? document.worldState?.gridSize ?? 24, resolvedGrid?.size ?? document.worldState?.gridSize ?? 24]}
                    cellColor={resolvedGrid?.color ?? 'rgba(255,255,255,0.10)'}
                    sectionColor={resolvedGrid?.color ?? 'rgba(255,255,255,0.22)'}
                    position={[0, 0, 0]}
                    fadeDistance={60}
                    fadeStrength={1}
                />
            ) : null}
            <mesh
                rotation={[-Math.PI / 2, 0, 0]}
                position={[0, 0, 0]}
                onClick={interactive ? (event) => {
                    if (dragging) return
                    if ((event.delta ?? 0) > 4) return
                    onClearSelection?.()
                } : undefined}
                onDoubleClick={interactive ? (event) => {
                    event.stopPropagation()
                    if (dragging) return
                    if (roomTap.justFired()) return
                    onWorldDoubleClick?.({
                        point: event.point?.toArray?.() || [0, 0, 0],
                        clientX: event.nativeEvent?.clientX || 0,
                        clientY: event.nativeEvent?.clientY || 0
                    })
                } : undefined}
                onPointerDown={interactive ? (event) => {
                    roomTap.down(event)
                } : undefined}
                onPointerMove={interactive ? handleDragMove : undefined}
                onPointerUp={interactive ? handleDragEnd : undefined}
            >
                <planeGeometry args={[400, 400]} />
                <meshBasicMaterial transparent opacity={0} />
            </mesh>
            {/* While a node is held, every ray must land somewhere: looking UP
                at a lamp on a pipe, the pointer never crosses the floor, so the
                floor alone never heard the move (his N10343: a lamp would not
                move). The move itself is still worked out from the ray at the
                object's own height (handleDragMove); this only hears it. */}
            {interactive && draggingNodeId ? (
                <mesh onPointerMove={handleDragMove} onPointerUp={handleDragEnd}>
                    <sphereGeometry args={[300, 16, 12]} />
                    <meshBasicMaterial transparent opacity={0} side={2} depthWrite={false} />
                </mesh>
            ) : null}
            <Suspense fallback={null}>
                {/* Objects (document.entities) are ROOT-scope citizens: they
                    have no parent concept, so they stand in the top room and
                    only there. They used to render unscoped — every object
                    haunted every interior at every depth. */}
                {(scopeId ? [] : entityTree.roots).map((entity) => {
                    const canDrag = interactive && Boolean(onMoveEntity)
                        && entity.components?.runtime?.locked !== true
                    const shown = entityDragPreview?.id === entity.id
                        ? withPosition(entity, entityDragPreview.position)
                        : entity
                    return (
                        <SceneEntityErrorBoundary key={entity.id} resetKey={entity.id}>
                            <EntityVisual
                                entity={shown}
                                childrenOf={entityTree.childrenOf}
                                assetMap={assetMap}
                                selectedEntityId={selectedEntityId}
                                onSelect={onSelectEntity}
                                showSelectionPills={showSelectionPills}
                                onPointerDown={canDrag ? (event) => startEntityDrag(entity, event) : undefined}
                                onPointerMove={canDrag ? handleDragMove : undefined}
                                onPointerUp={canDrag ? handleDragEnd : undefined}
                            />
                        </SceneEntityErrorBoundary>
                    )
                })}
                {sceneObjects ? (
                    <SceneEntityErrorBoundary key="scene-objects" resetKey={worldNode?.id}>
                        <group name="scene-objects">
                            <GeometryPieces descriptor={sceneObjects} />
                        </group>
                    </SceneEntityErrorBoundary>
                ) : null}
                {/* Boundaried like entities are: a node can now load an
                    arbitrary file off someone's disk, and a corrupt mesh must
                    cost that one node, not the whole scene. */}
                {/* Inside a Room you stand IN it: its shell stays round you
                    while its lamps are the things you pick up and aim. */}
                {import.meta.env.DEV ? <DevSceneProbe /> : null}
                {scopeRoom ? (
                    <SceneEntityErrorBoundary key="scope-room" resetKey={scopeRoom.id}>
                        <RoomShell room={scopeRoom.values?.room} pickable={false} />
                    </SceneEntityErrorBoundary>
                ) : null}
                {renderableNodes.filter((node) => node.id !== authoredCameraNode?.id).map((node) => (
                    <SceneEntityErrorBoundary key={node.id} resetKey={node.id}>
                        <NodeVisual
                            node={{ ...node, values: resolveSpatialValues(node, graphContext, document.nodes) }}
                            selected={node.id === selectedNodeId}
                            onSelect={onSelectNode}
                            onSelectNode={onSelectNode}
                            selectedNodeId={selectedNodeId}
                            childMap={childMap}
                            nodeScale={nodeScale}
                            assetMap={assetMap}
                            showSelectionPills={showSelectionPills}
                            onPointerMove={interactive ? handleDragMove : undefined}
                            onPointerUp={interactive ? handleDragEnd : undefined}
                            onPointerDown={interactive ? (event) => {
                                if (event.button !== 0) return
                                event.stopPropagation()
                                const position = node.values?.position || [0, 0, 0]
                                dragNodeYRef.current = position[1] || 0
                                // The pointer ray's own ground hit, at grab
                                // time — the same intersection the move
                                // handler will keep computing, so the offset
                                // between it and the object is exactly what
                                // must be added back on every move.
                                // Grab on the plane at the OBJECT's height,
                                // not the floor: an elevated object's ray hits
                                // the floor far behind it, and that lever arm
                                // made a 180px drag move it four units
                                // (measured). At its own height, hand and
                                // object move one-to-one.
                                const { origin, direction } = event.ray
                                const t = Math.abs(direction.y) > 1e-6
                                    ? (position[1] - origin.y) / direction.y
                                    : 0
                                dragGrabRef.current = {
                                    x0: position[0],
                                    z0: position[2],
                                    ...(t > 0
                                        ? { offX: position[0] - (origin.x + direction.x * t), offZ: position[2] - (origin.z + direction.z * t) }
                                        : { offX: 0, offZ: 0 })
                                }
                                setDraggingNodeId(node.id)
                                onSelectNode?.(node.id)
                            } : undefined}
                        />
                    </SceneEntityErrorBoundary>
                ))}
            </Suspense>
        </AmbienceContext.Provider>
    )
}

// DEV ONLY, for a shot script (scripts/measure/light-env-shots.cjs): the room page's own camera, moved the way a hand would.
// window.__diRoom exists only with bloom and SmartView only with Inside, and the document's fixedCamera never moved this view.
function DevViewHandle() {
    const camera = useThree((state) => state.camera)
    const controls = useThree((state) => state.controls)
    useEffect(() => {
        if (!import.meta.env.DEV || typeof window === 'undefined') return undefined
        window.__diView = {
            camera,
            setView: ({ position, target, fov }) => {
                if (Number.isFinite(fov)) { camera.fov = fov; camera.updateProjectionMatrix() }
                camera.position.set(...position)
                if (controls?.target) { controls.target.set(...target); controls.update?.() } else camera.lookAt(...target)
                camera.updateMatrixWorld(true)
                return { position: camera.position.toArray(), fov: camera.fov }
            }
        }
        return () => { window.__diView = null }
    }, [camera, controls])
    return null
}


// RE-AIM AFTER MOUNT.
//
// The Canvas `camera` prop is read once, when the renderer is created, and
// never again — handing it a new position on a later render does nothing at
// all. That is fine for every Raw surface, whose camera is either the saved
// view or the mentor's authored one and does not move on its own. It is not
// fine for a surface that has to re-frame when the phone is turned or when a
// child adds something outside the current shot, so this applies a view
// imperatively, once per `key`, through the same OrbitControls the hand is
// using.
function ViewRequestApplier({ request }) {
    const camera = useThree((state) => state.camera)
    const controls = useThree((state) => state.controls)
    const appliedRef = useRef(null)

    useEffect(() => {
        if (!request?.key) return
        // Keyed on the controls too: this effect runs once before OrbitControls
        // has registered itself, and a target set on nothing is a target lost.
        const stamp = `${request.key}::${controls ? 'controls' : 'bare'}`
        if (appliedRef.current === stamp) return
        const isFirst = appliedRef.current === null
        appliedRef.current = stamp

        const target = request.target || [0, 0, 0]
        let position = request.position || [0, 2.4, 6.5]

        // KEEP THE WAY THEY WERE ALREADY LOOKING. A re-frame exists to put what
        // somebody just made back in the picture — spinning the room round to
        // north while doing it takes away the one thing they had already
        // chosen. So on every re-frame after the first, the distance and the
        // elevation come from the request and the compass bearing comes from
        // wherever the camera is now.
        if (isFirst || !Number.isFinite(request.distance) || !Number.isFinite(request.elevation)) {
            // The first application has no "already looking" to keep.
        } else {
            const dx = camera.position.x - target[0]
            const dz = camera.position.z - target[2]
            if (Math.hypot(dx, dz) > 1e-4) {
                const bearing = Math.atan2(dx, dz)
                const cosE = Math.cos(request.elevation)
                position = [
                    target[0] + Math.sin(bearing) * cosE * request.distance,
                    target[1] + Math.sin(request.elevation) * request.distance,
                    target[2] + Math.cos(bearing) * cosE * request.distance
                ]
            }
        }

        if (Number.isFinite(request.fov) && camera.fov !== request.fov) {
            camera.fov = request.fov
            camera.updateProjectionMatrix()
        }
        camera.position.set(position[0], position[1], position[2])
        if (controls?.target) {
            controls.target.set(target[0], target[1], target[2])
            controls.update?.()
        } else {
            camera.lookAt(target[0], target[1], target[2])
        }
    }, [request, camera, controls])

    return null
}

export default function RawViewport({
    topInset = 0,
    document,
    selectedEntityId,
    selectedNodeId,
    onSelectEntity,
    onSelectNode,
    onClearSelection,
    onWorldDoubleClick,
    onMoveNode,
    onMoveEntity = null,
    cursors = {},
    onCursorMove,
    onCursorLeave,
    nodeScale = 1,
    showEmptyHint = true,
    scopeId,
    worldNode,
    liveOutputs = null,
    // The Scene whose Picture this canvas gives, and where to report it
    // (ScenePictureFeed.jsx). Both null for every surface but the live
    // Scene's own window.
    pictureNodeId = null,
    onPictureChange = null,
    // In the backdrop the graph card IS the selection feedback; a floating
    // name pill duplicated it in the room's sky, detached from its object
    // (the "GEO" chip the audit photographed). Fullscreen keeps pills — the
    // cards are gone there.
    showSelectionPills = true,
    interactive = true,
    // The lens. 50° vertical is what every Raw surface has always used and what
    // a wide screen wants — the default keeps every existing caller byte-
    // identical. A full-bleed PORTRAIT surface needs a wider one: three.js
    // derives the horizontal field from the aspect, so 50° across a 390×750
    // canvas is 27° of room and everything else is off both edges. See
    // src/make/makeFraming.js, which is where the number that gets passed in
    // is worked out.
    cameraFov = 50,
    // A STANDING PLACE instead of a technical grid.
    //
    // Null for every existing caller, and null is exactly today's behaviour:
    // the document's own background colour and its white technical grid. Raw's
    // world is right for a bench in a dark studio and it is the language the
    // toybox exists to escape — a child asked to make a room should feel they
    // are standing somewhere, not inspecting a scene. Given
    // `{ sky, ground, fogNear, fogFar }` this paints a calm ground, fogs it into
    // the sky at the horizon, drops a soft contact shadow under everything, and
    // leaves the grid unmounted.
    ambience = null,
    // A view to apply AFTER mount — `{ key, target, position, fov }`, applied
    // once per key. See ViewRequestApplier above.
    viewRequest = null
}) {
    const viewportRef = useRef(null)
    const { canvasKey, contextLost, bindContextGuard, restoreContext } = useWebglContextGuard()
    const camera = document.worldState?.savedView || {}
    const spatialNodes = useMemo(
        () => (document.nodes || []).filter((node) => isSpatialNode(node) && (scopeId === undefined || (node.parentId || null) === scopeId)),
        [document.nodes, scopeId]
    )
    // An active Camera node owns the view: orbit stays unmounted while one
    // exists in this scope, or the two would fight over the same eye every
    // frame. Deactivate (or delete) the Camera to orbit freely again.
    const hasAuthoredCamera = useMemo(
        () => Boolean(pickAuthoredCameraNode(document.nodes, scopeId, document.workspaceState?.activeNodeIdByTypeScope)),
        [document.nodes, document.workspaceState?.activeNodeIdByTypeScope, scopeId]
    )
    const isEmpty = spatialNodes.length === 0 && (document.entities || []).length === 0

    const handleViewportDoubleClick = (event) => {
        if (event.target?.closest?.('.raw-cursor-layer, .raw-cursor-marker, .raw-selection-pill')) return
        onWorldDoubleClick?.({
            point: [0, 0, 0],
            clientX: event.clientX,
            clientY: event.clientY
        })
    }

    const handleViewportKeyDown = (event) => {
        if (event.key !== 'Enter' || event.target !== event.currentTarget) return
        const rect = viewportRef.current?.getBoundingClientRect?.()
        if (!rect) return
        event.preventDefault()
        onWorldDoubleClick?.({
            point: [0, 0, 0],
            clientX: rect.left + rect.width / 2,
            clientY: rect.top + rect.height / 2
        })
    }

    const handlePointerMove = (event) => {
        const rect = viewportRef.current?.getBoundingClientRect?.()
        if (!rect || !rect.width || !rect.height) return
        const x = (event.clientX - rect.left) / rect.width
        const y = (event.clientY - rect.top) / rect.height
        onCursorMove?.({
            x: Math.max(0, Math.min(1, x)),
            y: Math.max(0, Math.min(1, y))
        })
    }

    const openWorldCreateAtCenter = () => {
        const rect = viewportRef.current?.getBoundingClientRect?.()
        if (!rect) return
        onWorldDoubleClick?.({
            point: [0, 0, 0],
            clientX: rect.left + rect.width / 2,
            clientY: rect.top + rect.height / 2
        })
    }

    return (
        <div
            className="raw-viewport-shell"
            ref={viewportRef}
            style={{ top: `${topInset}px` }}
            role="button"
            tabIndex={0}
            aria-label="Scene — double-click to place a node"
            onPointerMove={handlePointerMove}
            onPointerLeave={onCursorLeave}
            onDoubleClick={handleViewportDoubleClick}
            onKeyDown={handleViewportKeyDown}
        >
            {showEmptyHint && isEmpty ? (
                <div className="raw-viewport-empty-hint">
                    <div className="raw-viewport-empty-stage" aria-hidden="true">
                        <div className="raw-viewport-empty-grid" />
                        <div className="raw-viewport-empty-crosshair" />
                    </div>
                    <div className="raw-viewport-empty-panel">
                        <span className="raw-window-kicker">Scene</span>
                        <strong>Cursor is material.</strong>
                        <p>Double-click anywhere to place a node, or use the button below.</p>
                        <button type="button" onClick={openWorldCreateAtCenter}>
                            Place Node
                        </button>
                    </div>
                </div>
            ) : null}
            <Canvas
                key={canvasKey}
                shadows="percentage"
                gl={rendererWithFallback()}
                // offsetSize: measure the layout box, not the painted one. A
                // Scene window is placed through the graph's viewport
                // transform (translate + scale), and getBoundingClientRect
                // returns the SCALED box there — at 70% zoom the canvas sized
                // itself to 70% of its window and then got scaled again by
                // the transform, double-shrinking it.
                resize={{ scroll: true, debounce: { scroll: 50, resize: 0 }, offsetSize: true }}
                onCreated={({ gl }) => bindContextGuard(gl)}
                camera={{
                    position: camera.position || [0, 2.4, 6.5],
                    fov: cameraFov,
                    near: 0.1,
                    far: 200
                }}
                onPointerMissed={interactive ? () => {
                    // A node selection lives in the shared workspace state, so
                    // clearing it costs an op — only pay that when a node is
                    // actually selected; otherwise keep the cheap local clear.
                    if (selectedNodeId && onClearSelection) onClearSelection()
                    else onSelectEntity?.(null)
                } : undefined}
            >
                {interactive && !hasAuthoredCamera && <OrbitControls makeDefault target={camera.target || [0, 0.75, 0]} />}
                {viewRequest ? <ViewRequestApplier request={viewRequest} /> : null}
                {import.meta.env.DEV ? <DevViewHandle /> : null}
                <SceneContent
                    ambience={ambience}
                    showSelectionPills={showSelectionPills}
                    interactive={interactive}
                    document={document}
                    selectedEntityId={selectedEntityId}
                    selectedNodeId={selectedNodeId}
                    onSelectEntity={onSelectEntity}
                    onSelectNode={onSelectNode}
                    onClearSelection={onClearSelection}
                    onWorldDoubleClick={onWorldDoubleClick}
                    onMoveNode={onMoveNode}
                    onMoveEntity={onMoveEntity}
                    nodeScale={nodeScale}
                    scopeId={scopeId}
                    worldNode={worldNode}
                    liveOutputs={liveOutputs}
                />
                {pictureNodeId && onPictureChange
                    ? <ScenePictureFeed nodeId={pictureNodeId} onPictureChange={onPictureChange} />
                    : null}
            </Canvas>
            {contextLost && <WebglContextLostOverlay onRestore={restoreContext} />}
            <div className="raw-cursor-layer">
                {Object.values(cursors).map((cursor) => (
                    <div
                        key={cursor.socketId || cursor.userId}
                        className="raw-cursor-marker"
                        style={{
                            left: `${(cursor.cursor?.x || 0) * 100}%`,
                            top: `${(cursor.cursor?.y || 0) * 100}%`
                        }}
                    >
                        <span>{cursor.userName || cursor.userId}</span>
                    </div>
                ))}
            </div>
        </div>
    )
}
