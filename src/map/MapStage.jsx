import { useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import MapSourceView from './MapSourceView.jsx'
import MapCrossfade from './MapCrossfade.jsx'
import MapMeshLayer, { MESH_KINDS, RackContext, StageBatchContext } from './MapMeshLayer.jsx'
import { cornerPinTransform, cornersToPixels, isDegenerateQuad, maskToClipPath } from './cornerPin.js'
import { isScreenKind, rectsToClipPath, screenInput, sharesWallLayer, visualKey } from './wallScreens.js'
import { colourTransfer, isWarpActive, softEdgeMask } from './sliceGeometry.js'
import { createMediaRack, rackKeyFor } from './mediaRack.js'
import { getMeshRenderer } from './meshRenderer.js'
import { createStageBatch } from './stageBatch.js'
import { SharedRackContext } from './MapRackHost.jsx'
import MapFxDom from './MapFxDom.jsx'
import { effectChain } from './visualEffects.js'
import { clipMotion, clipParams } from './paramLfo.js'
import { baseLayerOf, extraLayersOf, layerBlendCss, layersInUse } from './mapLayers.js'

// Every surface, pinned, at a given pixel size. The desk and the output route
// both render exactly this — the desk at whatever size its frame ended up,
// the output at the window's — which is why what you align is what projects:
// there is no second code path that could disagree about the geometry.
//
// Corners are normalised, so "the same mapping at a different size" is a
// multiply, not a re-solve.
//
// SCREENS (src/map/wallScreens.js). A surface whose source is `wall` shows its
// piece of whatever `mapping.playing` names, drawn at the OUTPUT's resolution
// so a visual made for a 3200x1440 wall lands pixel for pixel.
//
// HOW A SCREEN IS DRAWN (2026-10-25). Everything a page can read as pixels —
// a video, an image, a camera, a test card, a colour, and an uploaded HTML
// visual through the frame relay — is held ONCE in the stage's media rack
// (mediaRack.js) and drawn on every screen through a mesh by the page's one
// WebGL renderer (MapMeshLayer.jsx, meshRenderer.js), bent or not. So moving
// a warp point only ever changes geometry: nothing is swapped, restarted or
// faded, and every screen of one visual is on the same frame. A web link or a
// project — pixels nobody may read — stays an iframe under a CSS corner-pin,
// and unwarped screens of it share one copy, clipped to their rectangles.
//
// SLICE SETTINGS (the mapping window, MapAdvancedOutput.jsx): flip, colour
// (brightness, contrast, red, green, blue as one SVG filter), key, black
// background and soft edge apply to every surface.

const CSS_FILTER_PARTS = ({ saturation = 1, hue = 0 }) => [
    saturation !== 1 ? `saturate(${saturation})` : '',
    hue !== 0 ? `hue-rotate(${hue}deg)` : ''
]

// The CSS filter for a slice. Brightness and contrast go through the SVG
// colour filter when one is needed (so they are not applied twice), and as
// plain CSS filters otherwise.
const sliceFilter = (surface, filterId) => {
    const transfer = colourTransfer(surface)
    const parts = transfer
        ? [`url(#${filterId})`, ...CSS_FILTER_PARTS(surface)]
        : [
            surface.brightness !== undefined && surface.brightness !== 1 ? `brightness(${surface.brightness})` : '',
            surface.contrast !== undefined && surface.contrast !== 1 ? `contrast(${surface.contrast})` : '',
            ...CSS_FILTER_PARTS(surface)
        ]
    // A key is a luma key: its brightness says how much of what is under it
    // shows. Grey, multiplied over everything beneath, is exactly that.
    if (surface.isKey) parts.push('grayscale(1)')
    const joined = parts.filter(Boolean).join(' ')
    return joined || 'none'
}

const flipTransform = (flip) => {
    if (flip === 'h') return 'scale(-1, 1)'
    if (flip === 'v') return 'scale(1, -1)'
    if (flip === 'hv') return 'scale(-1, -1)'
    return null
}

const maskStyle = (softEdge) => {
    const mask = softEdgeMask(softEdge)
    if (!mask) return {}
    return { maskImage: mask, WebkitMaskImage: mask, maskComposite: 'intersect', WebkitMaskComposite: 'source-in' }
}

const filterIdFor = (surfaceId) => `map-colour-${String(surfaceId).replace(/[^a-zA-Z0-9_-]/g, '')}`

const NO_CHAIN = []

// A look the one-canvas painter can draw (stageBatch.js): no CSS opacity,
// filter or blend between the slice and the wall.
const plainLook = (surface, look) => (surface.opacity ?? 1) === 1
    && look.filter === 'none'
    && (!look.mixBlendMode || look.mixBlendMode === 'normal')

export default function MapStage({
    mapping,
    spaceId = '',
    width,
    height,
    live = true,
    soloSurfaceId = null,
    network = null,
    assets = null,
    projectId = null,
    className = ''
}) {
    const wallWidth = Math.max(1, Math.round(mapping?.output?.width || 1920))
    const wallHeight = Math.max(1, Math.round(mapping?.output?.height || 1080))
    const visuals = mapping?.visuals
    const visualById = useMemo(() => new Map((visuals || []).map((visual) => [visual.id, visual])), [visuals])
    const playing = visualById.get(mapping?.playing) || null

    // The stage's one copy of every source its screens draw — or, on the
    // desk, the one copy all its stages share (MapRackHost.jsx).
    const sharedRack = useContext(SharedRackContext)
    const ownRack = useMemo(() => (sharedRack ? null : createMediaRack({ onDispose: (key) => getMeshRenderer()?.forget(key) })), [sharedRack])
    const rack = sharedRack || ownRack
    // Each stage names its own effect textures: the desk's Preview and Output
    // monitors may run the same visual with different chains.
    const stageKey = useId()
    useEffect(() => () => ownRack?.destroy(), [ownRack])
    useSyncExternalStore(rack.subscribeStatus, rack.statusVersion, () => 0)
    const rackRef = useRef(null)
    useEffect(() => { ownRack?.setContainer(rackRef.current) }, [ownRack])
    useEffect(() => { ownRack?.setScale(width / wallWidth) }, [ownRack, width, wallWidth])

    // The stage's one-canvas painter: every plain slice in one picture.
    const batch = useMemo(() => createStageBatch({ renderer: getMeshRenderer() }), [])
    useEffect(() => getMeshRenderer()?.add(batch.layer), [batch])
    const stageCanvasRef = useRef(null)
    useLayoutEffect(() => { batch.setCanvas(stageCanvasRef.current) }, [batch])
    useLayoutEffect(() => { batch.setSize(width, height) }, [batch, width, height])

    // Can the mesh draw this source at this size? A page whose relay gave up
    // (no canvas, an old server) cannot, and goes back to an iframe.
    const meshable = (source, frame) => Boolean(source) && (
        (MESH_KINDS.has(source.kind) && (source.kind === 'colour' || source.kind === 'camera' || source.kind === 'test' || Boolean(source.ref)))
        || (source.kind === 'html' && Boolean(source.ref) && rack.status(rackKeyFor(source, frame)) !== 'none')
    )

    const surfaces = useMemo(() => {
        if (!(width > 0) || !(height > 0)) return []
        return (mapping?.surfaces || []).map((surface) => {
            const hidden = !surface.enabled || (soloSurfaceId && surface.id !== soloSurfaceId)
            const corners = cornersToPixels(surface.corners, width, height)
            const degenerate = isDegenerateQuad(corners)
            const warped = isWarpActive(surface.warp)
            if (!isScreenKind(surface.source?.kind)) {
                const transform = degenerate ? null : cornerPinTransform(surface.resolution[0], surface.resolution[1], corners)
                return { surface, hidden, transform, corners, warped, screen: null }
            }
            const input = screenInput(surface)
            const boxWidth = Math.max(1, Math.round(input[2] * wallWidth))
            const boxHeight = Math.max(1, Math.round(input[3] * wallHeight))
            const transform = degenerate ? null : cornerPinTransform(boxWidth, boxHeight, corners)
            const shared = !warped && sharesWallLayer(surface, input)
            return { surface, hidden, transform, corners, warped, screen: { input, boxWidth, boxHeight, shared } }
        })
    }, [mapping, width, height, soloSurfaceId, wallWidth, wallHeight])

    const wallFrame = { width: wallWidth, height: wallHeight }

    // The shared iframe layer, for a wall visual the mesh cannot draw: every
    // visible unwarped wall screen, one copy, painted where the first of them
    // sits in the list. Per layer: each layer's clip decides for itself.
    const sharedMembers = useMemo(
        () => surfaces.filter((entry) => entry.screen?.shared && !entry.hidden && entry.transform),
        [surfaces]
    )
    const sharedFor = (wallMeshed) => {
        if (wallMeshed || !sharedMembers.length) return null
        return {
            firstId: sharedMembers[0].surface.id,
            clipPath: rectsToClipPath(sharedMembers.map((entry) => entry.screen.input), wallWidth, wallHeight),
            transform: cornerPinTransform(wallWidth, wallHeight, [[0, 0], [width, 0], [width, height], [0, height]])
        }
    }

    const colourFilters = useMemo(() => surfaces
        .filter((entry) => !entry.hidden)
        .map((entry) => ({ id: filterIdFor(entry.surface.id), transfer: colourTransfer(entry.surface) }))
        .filter((entry) => entry.transfer), [surfaces])

    // EFFECTS (visualEffects.js): per visual, its clip chain, and for the
    // wall the clip chain followed by the composition's.
    const compEffects = mapping?.effects
    const chains = useMemo(() => {
        const out = new Map()
        ;(visuals || []).forEach((visual) => {
            out.set(visual.id, { wall: effectChain(visual.effects, compEffects), screen: effectChain(visual.effects) })
        })
        return out
    }, [visuals, compEffects])
    const chainFor = (visual, scope) => (visual ? chains.get(visual.id)?.[scope] : null) || NO_CHAIN
    // A clip's LFOs on its opacity and its own settings (paramLfo.js), and
    // its settings as a whole set; one of each per clip, not per screen.
    const clipParts = useMemo(() => {
        const out = new Map()
        ;(visuals || []).forEach((visual) => out.set(visual.id, { motion: clipMotion(visual), params: clipParams(visual) }))
        return out
    }, [visuals])
    const motionFor = (visual) => (visual ? clipParts.get(visual.id)?.motion : null) || null
    const fxScale = Math.min(1, (width / wallWidth) * Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1))

    const fade = mapping?.fade || 0
    const wallItem = playing ? { key: visualKey(playing, 'wall'), visual: playing } : null
    const sourceProps = { spaceId, live, network, assets, projectId }

    // The wall picture at full output size, placed so the screen's input
    // rectangle (and its rotation) fills a box of boxWidth x boxHeight.
    function renderWallPicture(item, onReady, screen, rotation = 0) {
        const cx = (screen.input[0] + (screen.input[2] / 2)) * wallWidth
        const cy = (screen.input[1] + (screen.input[3] / 2)) * wallHeight
        const transform = `translate(${screen.boxWidth / 2}px, ${screen.boxHeight / 2}px) rotate(${-rotation}deg) translate(${-cx}px, ${-cy}px)`
        return (
            <div className="map-wall-picture" style={{ width: wallWidth, height: wallHeight, transform }}>
                <MapFxDom effects={chainFor(item.visual, 'wall')} opacity={item.visual.opacity ?? 1} motion={motionFor(item.visual)}>
                    <MapSourceView
                        surface={{ resolution: [wallWidth, wallHeight], source: item.visual.source, name: item.visual.name, effect: null }}
                        {...sourceProps}
                        label={item.visual.name}
                        onReady={onReady}
                    />
                </MapFxDom>
            </div>
        )
    }

    let allPlain = true
    // One pass draws every screen with one layer's clip on the wall screens.
    // Layer 1 (`playing`) also draws the screens that play their own clip and
    // the old-style surfaces; the layers above it only draw wall screens.
    const renderPass = (wallItem, base, passIndex) => {
        const wallMeshed = meshable(wallItem?.visual?.source, wallFrame)
        const shared = sharedFor(wallMeshed)
        return surfaces.map(({ surface, hidden, transform, corners, warped, screen }, surfaceIndex) => {
            // A quad collapsed onto itself has no transform to give. The
            // surface is dropped for that frame rather than drawn wrong —
            // a corner dragged onto its neighbour must not take the whole
            // wall down with it.
            if (hidden || !transform) return null

            const kind = surface.source.kind
            if (!base && kind !== 'wall') return null
            const order = (passIndex * surfaces.length) + surfaceIndex
            const own = kind === 'visual' ? (visualById.get(surface.source.ref) || null) : null
            const item = kind === 'wall' ? wallItem : (own ? { key: visualKey(own, 'screen'), visual: own } : null)
            const frame = kind === 'wall'
                ? wallFrame
                : { width: screen ? screen.boxWidth : surface.resolution[0], height: screen ? screen.boxHeight : surface.resolution[1] }
            const showing = screen ? item?.visual?.source : surface.source
            // Screens always go through the mesh when they can — bent or
            // not — so a point edit never swaps the drawing. An old-style
            // surface keeps its corner-pin until it is actually bent.
            const meshed = screen ? meshable(showing, frame) : (warped && meshable(showing, frame))

            if (!meshed) allPlain = false

            if (screen?.shared && !meshed) {
                if (surface.id !== shared?.firstId) return null
                return (
                    <div
                        key="wall-shared"
                        className="map-stage-surface map-stage-wall"
                        data-surface-id="wall"
                        style={{ width: wallWidth, height: wallHeight, transform: shared.transform, clipPath: shared.clipPath }}
                    >
                        <MapCrossfade item={wallItem} fade={fade} renderItem={(entry, onReady) => renderWallPicture(entry, onReady, { input: [0, 0, 1, 1], boxWidth: wallWidth, boxHeight: wallHeight })} />
                    </div>
                )
            }

            const look = {
                opacity: surface.opacity,
                // The fade lives on the mapping, not on a timer in
                // this component: the desk preview and the wall
                // read the same number out of the same document,
                // so one cue cannot fade at two speeds.
                transitionDuration: `${fade}s`,
                filter: sliceFilter(surface, filterIdFor(surface.id)),
                mixBlendMode: surface.isKey ? 'multiply' : (surface.blend === 'add' ? 'plus-lighter' : surface.blend)
            }
            if (!plainLook(surface, look)) allPlain = false

            if (meshed) {
                const input = kind === 'wall' ? screen.input : [0, 0, 1, 1]
                const rotation = kind === 'wall' ? (surface.inputRotation || 0) : 0
                const scope = kind === 'wall' ? 'wall' : 'screen'
                const renderMesh = (source, onReady, visual = null, phase = 'shown') => (
                    <MapMeshLayer
                        order={order}
                        phase={phase}
                        effects={chainFor(visual, scope)}
                        opacity={visual ? (visual.opacity ?? 1) : 1}
                        fxKey={visual ? `${stageKey}|${rackKeyFor(source, frame)}|${visual.id}|${scope}` : ''}
                        fxScale={fxScale}
                        params={visual ? (clipParts.get(visual.id)?.params ?? null) : null}
                        motion={motionFor(visual)}
                        corners={corners}
                        warp={surface.warp}
                        source={source}
                        frame={frame}
                        input={input}
                        rotation={rotation}
                        flip={surface.flip}
                        blackBg={surface.blackBg !== false}
                        softEdge={surface.softEdge}
                        stageWidth={width}
                        stageHeight={height}
                        onReady={onReady}
                    />
                )
                return (
                    <div key={surface.id} className="map-stage-mesh" data-surface-id={surface.id} style={{ ...look, width, height }}>
                        {screen
                            ? <MapCrossfade item={item} fade={fade} renderItem={(entry, onReady, phase) => renderMesh(entry.visual.source, onReady, entry.visual, phase)} />
                            : renderMesh(surface.source, null)}
                    </div>
                )
            }

            const style = {
                ...look,
                width: screen ? screen.boxWidth : surface.resolution[0],
                height: screen ? screen.boxHeight : surface.resolution[1],
                transform,
                clipPath: maskToClipPath(surface.mask),
                background: surface.blackBg === false ? 'transparent' : undefined,
                ...maskStyle(surface.softEdge)
            }

            let content
            if (screen && kind === 'wall') {
                content = <MapCrossfade item={wallItem} fade={fade} renderItem={(entry, onReady) => renderWallPicture(entry, onReady, screen, surface.inputRotation || 0)} />
            } else if (screen) {
                // One visual on this screen alone, fitted to it.
                content = (
                    <MapCrossfade
                        item={item}
                        fade={fade}
                        renderItem={(entry, onReady) => (
                            <MapFxDom effects={chainFor(entry.visual, 'screen')} opacity={entry.visual.opacity ?? 1} motion={motionFor(entry.visual)}>
                                <MapSourceView
                                    surface={{ resolution: [screen.boxWidth, screen.boxHeight], source: entry.visual.source, name: entry.visual.name, effect: null }}
                                    {...sourceProps}
                                    label={entry.visual.name}
                                    onReady={onReady}
                                />
                            </MapFxDom>
                        )}
                    />
                )
            } else {
                content = <MapSourceView surface={surface} {...sourceProps} label={surface.name || surface.id} />
            }

            const flip = flipTransform(surface.flip)
            return (
                <div key={surface.id} className="map-stage-surface" data-surface-id={surface.id} style={style}>
                    {flip ? <div className="map-stage-flip" style={{ transform: flip }}>{content}</div> : content}
                </div>
            )
        })
    }

    // LAYERS (mapLayers.js): Layer 1 is `playing`, drawn as it always was,
    // inside its own pass. Each layer above it is one more pass of the wall
    // screens with its own clip, its fader as the pass's opacity and its blend
    // as the pass's mix-blend-mode, so it mixes over everything under it. A
    // bypassed layer stays mounted at 0, so B brings it back on the same frame.
    const layered = layersInUse(mapping)
    const baseLayer = baseLayerOf(mapping)
    const surfaceNodes = renderPass(wallItem, true, 0)
    const layerNodes = extraLayersOf(mapping)
        .map((layer) => ({ layer, visual: visualById.get(layer.playing) || null }))
        .filter((entry) => entry.visual)
        .map(({ layer, visual }, index) => (
            <div
                key={`layer-${layer.id}`}
                className="map-stage-pass is-layer"
                data-layer-id={layer.id}
                style={{ opacity: layer.bypass ? 0 : layer.opacity, mixBlendMode: layerBlendCss(layer.blend) }}
            >
                {renderPass({ key: visualKey(visual, 'wall'), visual }, false, index + 1)}
            </div>
        ))
    // Layers mix through CSS (opacity, mix-blend-mode), which the one-canvas
    // painter cannot do: each slice draws its own canvas then.
    if (layered) allPlain = false
    useLayoutEffect(() => { batch.setEligible(allPlain) })

    return (
        <RackContext.Provider value={rack}>
            <StageBatchContext.Provider value={batch}>
            <div
                className={`map-stage ${className}`.trim()}
                style={{ width, height, background: mapping?.background || '#000000', ...(layered ? { isolation: 'isolate' } : {}) }}
            >
                {/* The rack's hidden relay pages live here: inside the stage,
                    scaled to it, so the browser keeps animating them. */}
                {ownRack ? <div className="map-relay-rack" ref={rackRef} aria-hidden="true" /> : null}
                {colourFilters.length ? (
                    <svg className="map-colour-defs" width="0" height="0" aria-hidden="true" focusable="false">
                        <defs>
                            {colourFilters.map(({ id, transfer }) => (
                                <filter key={id} id={id} colorInterpolationFilters="sRGB">
                                    <feComponentTransfer>
                                        <feFuncR type="linear" slope={transfer.r.slope} intercept={transfer.r.intercept} />
                                        <feFuncG type="linear" slope={transfer.g.slope} intercept={transfer.g.intercept} />
                                        <feFuncB type="linear" slope={transfer.b.slope} intercept={transfer.b.intercept} />
                                    </feComponentTransfer>
                                </filter>
                            ))}
                        </defs>
                    </svg>
                ) : null}
                <div
                    className="map-stage-pass"
                    data-layer-id="layer-1"
                    style={layered ? { opacity: baseLayer.bypass ? 0 : baseLayer.opacity } : undefined}
                >
                    {surfaceNodes}
                </div>
                {layerNodes}
                <canvas ref={stageCanvasRef} className="map-stage-canvas" style={{ width, height }} aria-hidden="true" />
            </div>
            </StageBatchContext.Provider>
        </RackContext.Provider>
    )
}
