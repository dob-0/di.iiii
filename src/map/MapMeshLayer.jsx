import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { tessellate } from './sliceGeometry.js'
import { rackKeyFor } from './mediaRack.js'
import { MESH_STEPS, getMeshRenderer } from './meshRenderer.js'
import { chainIsAnimated, chainSignature, effectClock, glPasses } from './visualEffects.js'
import { deskBeat } from './deskBeat.js'

// One slice's picture, drawn through its mesh by the page's one WebGL
// renderer (meshRenderer.js) from the stage's one copy of each source
// (mediaRack.js), onto a plain canvas covering only the slice's bounding box.
//
// The same component draws a slice whether it is bent or not: an unbent slice
// is just a mesh that happens to be flat. That is the point — moving a warp
// point changes geometry and never swaps what draws the picture, so nothing
// restarts or blinks (2026-10-25).
//
// Kinds it can draw: anything whose pixels a page may read — video, image,
// camera, test card, colour — and an uploaded HTML visual, through the frame
// relay. A web link or a project stays a corner-pinned iframe (MapStage.jsx).
export const MESH_KINDS = new Set(['video', 'image', 'camera', 'test', 'colour'])

export const RackContext = createContext(null)
export const useRack = () => useContext(RackContext)

// The stage's one-canvas painter (stageBatch.js). Without one, a slice draws
// its own canvas, as it always did.
export const StageBatchContext = createContext(null)

/**
 * corners      the slice's corners in STAGE pixels
 * warp         surface.warp (absent = flat)
 * source       { kind, ref } of what plays
 * frame        { width, height } of the picture the input is taken from
 * input        [x, y, w, h] normalised to that picture
 * rotation     input rotation, degrees
 * flip         'none' | 'h' | 'v' | 'hv'
 * effects      the visual's running effect chain (visualEffects.js effectChain)
 * opacity      the visual's own opacity
 * paramsOwner  the visual's id when the clip has its own settings, so its page
 *              is its own (mediaRack.js rackKeyFor); '' shares the page
 * fxKey        names this chain's textures in the renderer: one per stage,
 *              source and visual, shared by every slice that shows it
 * fxScale      how big the effect pass draws, as a fraction of the frame
 * order        the surface's place in the mapping (later = in front), for
 *              the stage's one-canvas painter
 * phase        the crossfade layer's phase ('shown' when there is none)
 */
const NO_EFFECTS = []

export default function MapMeshLayer({
    corners, warp, source, frame, input = [0, 0, 1, 1], rotation = 0, flip = 'none',
    blackBg = true, softEdge = null, stageWidth, stageHeight, onReady = null,
    effects = NO_EFFECTS, opacity = 1, fxKey = '', fxScale = 1, params = null, paramsOwner = '', motion = null,
    order = 0, phase = 'shown'
}) {
    const rack = useRack()
    const batch = useContext(StageBatchContext)
    const canvasRef = useRef(null)
    const key = rackKeyFor(source, frame, paramsOwner)
    const readyRef = useRef(onReady)
    useEffect(() => { readyRef.current = onReady })

    // Hold this slice's source in the rack for as long as the slice shows it.
    useEffect(() => {
        if (source?.kind === 'colour') { readyRef.current?.(); return undefined }
        if (!rack || !key) return undefined
        const entry = rack.acquire(key, source, frame)
        let unsubscribe = null
        if (entry?.ready) readyRef.current?.()
        else if (entry) {
            unsubscribe = rack.subscribe(key, () => {
                if (!entry.ready) return
                unsubscribe?.()
                unsubscribe = null
                readyRef.current?.()
            })
        }
        return () => { unsubscribe?.(); rack.release(key) }
        // The rack key already names the source and its size.
    }, [rack, key]) // eslint-disable-line react-hooks/exhaustive-deps

    // The clip's own settings (visualParams.js), to every copy of its page.
    // While an LFO swings one of them, the frame loop below sends them instead.
    useEffect(() => {
        if (rack && key && params && !motion?.movesParams) rack.setParams(key, params)
    }, [rack, key, params, motion])

    const mesh = useMemo(() => tessellate(corners, warp, MESH_STEPS), [corners, warp])

    const box = useMemo(() => {
        if (!mesh) return null
        const xs = mesh.lattice.map(({ point }) => point[0])
        const ys = mesh.lattice.map(({ point }) => point[1])
        const left = Math.max(0, Math.floor(Math.min(...xs)))
        const top = Math.max(0, Math.floor(Math.min(...ys)))
        const right = Math.min(stageWidth, Math.ceil(Math.max(...xs)))
        const bottom = Math.min(stageHeight, Math.ceil(Math.max(...ys)))
        return right > left && bottom > top ? { left, top, width: right - left, height: bottom - top } : null
    }, [mesh, stageWidth, stageHeight])

    // Vertex data in the box's clip space (this slice's own canvas) and in the
    // stage's (the one-canvas painter), rebuilt only when the shape moves.
    const geometry = useMemo(() => {
        if (!mesh || !box) return null
        const positions = new Float32Array(mesh.lattice.length * 2)
        const stagePositions = new Float32Array(mesh.lattice.length * 2)
        const locals = new Float32Array(mesh.lattice.length * 2)
        mesh.lattice.forEach(({ u, v, point }, index) => {
            positions[index * 2] = (((point[0] - box.left) / box.width) * 2) - 1
            positions[(index * 2) + 1] = 1 - (((point[1] - box.top) / box.height) * 2)
            stagePositions[index * 2] = ((point[0] / stageWidth) * 2) - 1
            stagePositions[(index * 2) + 1] = 1 - ((point[1] / stageHeight) * 2)
            locals[index * 2] = u
            locals[(index * 2) + 1] = v
        })
        return { positions, stagePositions, locals }
    }, [mesh, box, stageWidth, stageHeight])

    // Everything the renderer needs, read fresh on each of its frames; any
    // render of this slice marks it for one redraw.
    const specRef = useRef(null)
    const dirtyRef = useRef(true)
    const signature = useMemo(() => chainSignature(effects), [effects])
    const animated = useMemo(() => chainIsAnimated(effects), [effects])
    // Before paint, and before the layer below joins: its first frame reads it.
    useLayoutEffect(() => {
        specRef.current = {
            key, source, frame, input, rotation, flip, blackBg, softEdge, box, geometry,
            effects, opacity, signature, animated, fxKey: fxKey || key, fxScale, motion, order, phase
        }
        dirtyRef.current = true
    })

    // A layout effect: joining a stage that already paints as one picture
    // hides this canvas before it is ever shown (it would flash empty).
    useLayoutEffect(() => {
        const renderer = getMeshRenderer()
        const canvas = canvasRef.current
        if (!renderer || !canvas) return undefined
        const context = canvas.getContext('2d')
        let lastVersion = -1
        let lastTick = -1
        // This slice's draw item if it changed since it last drew (or, with
        // force, in any case); null when there is nothing to draw.
        const prepare = (force) => {
            const spec = specRef.current
            if (!spec?.box || !spec.geometry) return null
            const colour = spec.source?.kind === 'colour' ? (spec.source.ref || '#ffffff') : null
            const entry = colour ? null : rack?.entry(spec.key)
            const live = entry && (entry.kind === 'video' || entry.kind === 'camera')
            const moved = entry && (live ? renderer.tick !== lastTick : entry.version !== lastVersion)
            // The clip's LFOs: its settings go to its page, its opacity into the pass.
            const motion = spec.motion
            const beat = motion ? deskBeat() : 0
            if (motion?.movesParams && entry && renderer.tick !== lastTick) rack.setParams(spec.key, motion.paramsAt(beat))
            const opacity = motion?.movesOpacity ? motion.opacityAt(beat) : spec.opacity
            const animated = spec.animated || Boolean(motion?.movesOpacity)
            // A strobe, a spin or a wave moves every frame on a still picture.
            if (!force && !dirtyRef.current && !moved && !(animated && renderer.tick !== lastTick)) return null
            const fit = coverFit(spec, entry)
            const effected = spec.effects.length > 0 || opacity < 1 || Boolean(motion?.movesOpacity)
            const fx = effected ? {
                key: spec.fxKey,
                sourceKey: spec.key,
                passes: glPasses(spec.effects, effectClock()),
                signature: `${spec.signature}#${opacity}`,
                animated,
                frame: spec.frame,
                scale: spec.fxScale,
                fit: {
                    origin: [-fit.offX / fit.shownW, -fit.offY / fit.shownH],
                    scale: [spec.frame.width / fit.shownW, spec.frame.height / fit.shownH]
                },
                opacity
            } : null
            return {
                spec,
                positions: spec.geometry.stagePositions, locals: spec.geometry.locals,
                entry, colour, mapping: textureMapping(spec, effected ? null : fit), blackBg: spec.blackBg, softEdge: spec.softEdge,
                fx,
                done: () => {
                    dirtyRef.current = false
                    lastTick = renderer.tick
                    lastVersion = entry?.version ?? -1
                }
            }
        }
        const layer = {
            canvas,
            order: () => specRef.current?.order ?? 0,
            phase: () => specRef.current?.phase || 'shown',
            prepare,
            invalidate: () => { dirtyRef.current = true },
            // On its own canvas: the slice's box, at the screen's pixel ratio.
            frame: () => {
                const item = prepare(false)
                if (!item) return
                const dpr = Math.min(2, window.devicePixelRatio || 1)
                const width = Math.max(1, Math.round(item.spec.box.width * dpr))
                const height = Math.max(1, Math.round(item.spec.box.height * dpr))
                if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height }
                const drawn = renderer.draw({ ...item, positions: item.spec.geometry.positions, target: context, width, height })
                if (drawn) item.done()
            }
        }
        return batch ? batch.add(layer) : renderer.add(layer)
    }, [rack, batch])

    if (!box) return null
    return (
        <canvas
            ref={canvasRef}
            className="map-mesh-canvas"
            style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
        />
    )
}

// A cover-fit of the source's own shape into the frame, in frame pixels. A
// relayed page and a test card are laid out at the frame's size, so they
// already have its shape.
const coverFit = (spec, entry) => {
    const W = spec.frame.width
    const H = spec.frame.height
    const element = entry?.element
    const own = entry && (entry.kind === 'video' || entry.kind === 'camera' || entry.kind === 'image')
    const sw = own ? (element?.videoWidth || element?.naturalWidth || W) : W
    const sh = own ? (element?.videoHeight || element?.naturalHeight || H) : H
    const scale = Math.max(W / sw, H / sh)
    const shownW = sw * scale
    const shownH = sh * scale
    return { shownW, shownH, offX: (W - shownW) / 2, offY: (H - shownH) / 2 }
}

// Local square -> source uv: through the input rectangle, its rotation, the
// flip, and the cover-fit. With no fit given the texture is already the
// frame's shape (the effect pass made it).
const textureMapping = (spec, fit) => {
    const W = spec.frame.width
    const H = spec.frame.height
    const { shownW, shownH, offX, offY } = fit || { shownW: W, shownH: H, offX: 0, offY: 0 }
    const [ix, iy, iw0, ih0] = spec.input
    const cx = (ix + (iw0 / 2)) * W
    const cy = (iy + (ih0 / 2)) * H
    const iw = iw0 * W
    const ih = ih0 * H
    const radians = ((spec.rotation || 0) * Math.PI) / 180
    const fx = spec.flip === 'h' || spec.flip === 'hv' ? -1 : 1
    const fy = spec.flip === 'v' || spec.flip === 'hv' ? -1 : 1
    const ax = [Math.cos(radians) * iw * fx, Math.sin(radians) * iw * fx]
    const ay = [-Math.sin(radians) * ih * fy, Math.cos(radians) * ih * fy]
    const origin = [cx - (ax[0] / 2) - (ay[0] / 2), cy - (ax[1] / 2) - (ay[1] / 2)]
    return {
        origin: [(origin[0] - offX) / shownW, (origin[1] - offY) / shownH],
        axisX: [ax[0] / shownW, ax[1] / shownH],
        axisY: [ay[0] / shownW, ay[1] / shownH]
    }
}
