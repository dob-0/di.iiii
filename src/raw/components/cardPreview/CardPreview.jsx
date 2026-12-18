import { useEffect, useMemo, useRef, useState } from 'react'
import { TOP_PICTURE_HEIGHT, TOP_PICTURE_WIDTH } from '../../utils/cardGeometry.js'
import { canPreview, registerCardPreview } from './cardPreviewHub.js'
import { resolveCardPreview } from './resolvePreview.js'
import { drawRigPreview } from './rigPreviewCanvas.js'
import { cardEmptyHint } from '../../utils/cardEmptyHint.js'
import { useLightDeskOverview, useLightMirrorFrame } from '../../../project/nodes/light.mirror/lightMirrorStore.js'
import './cardPreview.css'

const RIG_PREVIEW_TYPES = new Set(['light.desk', 'light.apc40', 'light.cues', 'light.decode', 'light.lamp', 'world.room'])
const FIXTURE_TYPES = new Set(['light.lamp', 'light.decode'])

// Pictures a group's face shows (resolvePreview 'mosaic'), loaded once per
// address for every card on the page; a card asks again when one arrives.
const pictureCache = new Map()
const loadPicture = (url, onReady) => {
    let entry = pictureCache.get(url)
    if (!entry) {
        const img = new Image()
        entry = { img, ready: false, waiting: new Set() }
        pictureCache.set(url, entry)
        img.onload = () => { entry.ready = true; entry.waiting.forEach((fn) => fn()); entry.waiting.clear() }
        img.onerror = () => { entry.waiting.clear(); pictureCache.delete(url) }
        img.src = url
    }
    if (entry.ready) return entry.img
    entry.waiting.add(onReady)
    return null
}
const DESK_OVERVIEW_TYPES = new Set(['light.desk', 'light.apc40', 'light.cues'])

// The live picture on the card of a node that makes something visible — the
// cube itself, turning slowly, in its real size and colour, or live lighting
// beams/APC40 matrix/cue stack/stage plan for lighting rig nodes.
export default function CardPreview({ node, nodes, edges, top, zoom = 1, liveOutputs = null, assetMap = null }) {
    const [pictureTick, setPictureTick] = useState(0)
    // A Beat card steps through its four beats at its own tempo (the face
    // must not stand still on one beat and look live; reviewer, N10532).
    const [beatNow, setBeatNow] = useState(0)
    const canvasRef = useRef(null)
    const handleRef = useRef(null)
    const lastRigDrawKeyRef = useRef('')

    // Only subscribe to live /api/light-mirror/* polling when a light.desk node
    // actually exists in the graph (so standalone light.lamp nodes never boot /light).
    const hasLightDesk = useMemo(
        () => Array.isArray(nodes) && nodes.some((other) => other?.typeId === 'light.desk'),
        [nodes]
    )

    const needsLiveRig = useMemo(() => {
        if (!node || !hasLightDesk) return false
        if (RIG_PREVIEW_TYPES.has(node.typeId)) return true
        if (node.typeId === 'geom.geo' && Array.isArray(nodes)) {
            return nodes.some((other) => other?.parentId === node.id && FIXTURE_TYPES.has(other.typeId))
        }
        return false
    }, [node, nodes, hasLightDesk])

    const needsLiveDesk = Boolean(hasLightDesk && node && DESK_OVERVIEW_TYPES.has(node.typeId))

    // Subscribe to live DMX / Desk frames ONLY for lighting nodes & rig containers.
    const liveFrame = useLightMirrorFrame(needsLiveRig)
    const liveDesk = useLightDeskOverview(needsLiveDesk)

    // Collision-free composite key capturing BOTH `ok` status and server `rev` so
    // an offline disconnect immediately drops stale beams to OFFLINE/DARK.
    const liveKey = useMemo(() => {
        if (!needsLiveRig && !needsLiveDesk) return ''
        const fKey = needsLiveRig ? `${liveFrame?.ok ? 1 : 0}:${liveFrame?.rev || 0}` : ''
        const dKey = needsLiveDesk ? `${liveDesk?.ok ? 1 : 0}:${liveDesk?.rev || 0}` : ''
        return `${fKey}|${dKey}`
    }, [needsLiveRig, needsLiveDesk, liveFrame?.ok, liveFrame?.rev, liveDesk?.ok, liveDesk?.rev])

    const resolved = useMemo(
        () => resolveCardPreview(node, { nodes, edges, liveRev: liveKey, liveOutputs }),
        [node, nodes, edges, liveKey, liveOutputs]
    )
    const isRig = resolved?.payload?.kind === 'rig'
    const beatBpm = resolved?.payload?.mode === 'beat' ? Number(resolved.payload.bpm) || 0 : 0
    useEffect(() => {
        if (!beatBpm || !canPreview()) return undefined
        const ms = Math.max(120, Math.round(60000 / beatBpm))
        const timer = setInterval(() => setBeatNow(Math.floor(Date.now() / ms) % 4), ms)
        return () => clearInterval(timer)
    }, [beatBpm])

    // Quantized HiDPI + zoom backing-store multiplier for 2D rig canvases so text
    // and hairlines stay razor-sharp even when zoomed in 3×–5× on a HiDPI screen.
    const dpr = typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio)
        ? window.devicePixelRatio
        : 1
    const backingScale = isRig
        ? Math.min(6, Math.max(2, Math.ceil(dpr * Math.max(1, Number(zoom) || 1))))
        : 1
    const pixelW = TOP_PICTURE_WIDTH * backingScale
    const pixelH = TOP_PICTURE_HEIGHT * backingScale

    // Native 2D canvas draw for live lighting rig previews (zero WebGL overhead,
    // deduplicated by fingerprint + backingScale so static frames don't redraw).
    useEffect(() => {
        if (!isRig || !canPreview()) return
        const drawKey = `${resolved.fingerprint}@${backingScale}#${pictureTick}:${beatBpm ? beatNow : ''}`
        if (lastRigDrawKeyRef.current === drawKey) return
        const ctx = canvasRef.current?.getContext?.('2d')
        if (!ctx) return
        lastRigDrawKeyRef.current = drawKey
        const image = (assetId) => {
            const url = (assetMap?.get?.(assetId)?.url || '').trim()
            return url ? loadPicture(url, () => setPictureTick((t) => t + 1)) : null
        }
        const payload = beatBpm ? { ...resolved.payload, beat: beatNow } : resolved.payload
        drawRigPreview(ctx, payload, { image })
    }, [isRig, resolved, backingScale, pictureTick, assetMap, beatBpm, beatNow])

    // Shared offscreen WebGL renderer for 3D geometry / body / studio light cards.
    useEffect(() => {
        if (isRig) return undefined
        const context = canPreview() ? canvasRef.current?.getContext('2d') : null
        const handle = registerCardPreview(context)
        handleRef.current = handle
        return () => {
            handle?.unregister()
            if (handleRef.current === handle) handleRef.current = null
        }
    }, [isRig])

    useEffect(() => {
        if (!isRig) handleRef.current?.update(resolved)
    }, [isRig, resolved])

    // An empty shape box says what it is waiting for (cardEmptyHint.js); a Geo
    // holding stage lamps now draws its live rig preview instead of an empty hint.
    const hint = cardEmptyHint(node, {
        edges,
        hasShape: Boolean(resolved?.payload?.descriptor || isRig),
        scopeNodes: nodes,
    })

    return (
        <>
            <canvas
                ref={canvasRef}
                className="raw-card-preview"
                width={pixelW}
                height={pixelH}
                style={{ top, width: TOP_PICTURE_WIDTH, height: TOP_PICTURE_HEIGHT }}
                data-preview-kind={resolved?.payload?.kind || undefined}
                aria-hidden="true"
            />
            {hint ? <span className="raw-card-empty-hint" style={{ top, width: TOP_PICTURE_WIDTH, height: TOP_PICTURE_HEIGHT }}>{hint}</span> : null}
        </>
    )
}
