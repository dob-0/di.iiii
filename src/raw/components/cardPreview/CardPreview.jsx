import { useEffect, useMemo, useRef } from 'react'
import { TOP_PICTURE_HEIGHT, TOP_PICTURE_WIDTH } from '../../utils/cardGeometry.js'
import { canPreview, registerCardPreview } from './cardPreviewHub.js'
import { resolveCardPreview } from './resolvePreview.js'
import { drawRigPreview } from './rigPreviewCanvas.js'
import { cardEmptyHint } from '../../utils/cardEmptyHint.js'
import { useLightDeskOverview, useLightMirrorFrame } from '../../../project/nodes/light.mirror/lightMirrorStore.js'
import './cardPreview.css'

const RIG_PREVIEW_TYPES = new Set(['light.desk', 'light.apc40', 'light.cues', 'light.decode', 'light.lamp'])
const DESK_OVERVIEW_TYPES = new Set(['light.desk', 'light.apc40', 'light.cues'])

// The live picture on the card of a node that makes something visible — the
// cube itself, turning slowly, in its real size and colour, or live lighting
// beams/APC40 matrix/cue stack/stage plan for lighting rig nodes.
export default function CardPreview({ node, nodes, edges, top }) {
    const canvasRef = useRef(null)
    const handleRef = useRef(null)

    const needsLiveRig = useMemo(() => {
        if (!node) return false
        if (RIG_PREVIEW_TYPES.has(node.typeId)) return true
        if (node.typeId === 'geom.geo' && Array.isArray(nodes)) {
            return nodes.some((other) => other?.parentId === node.id && other.typeId === 'light.lamp')
        }
        return false
    }, [node, nodes])

    const needsLiveDesk = Boolean(node && DESK_OVERVIEW_TYPES.has(node.typeId))

    // Subscribe to live DMX / Desk frames ONLY for lighting nodes & rig containers.
    const liveFrame = useLightMirrorFrame(needsLiveRig)
    const liveDesk = useLightDeskOverview(needsLiveDesk)
    const liveRev = (needsLiveRig ? (liveFrame?.rev || 0) : 0) + (needsLiveDesk ? (liveDesk?.rev || 0) * 100000 : 0)

    const resolved = useMemo(
        () => resolveCardPreview(node, { nodes, edges, liveRev }),
        [node, nodes, edges, liveRev]
    )
    const isRig = resolved?.payload?.kind === 'rig'

    // Native 2D canvas draw for live lighting rig previews (zero WebGL overhead).
    useEffect(() => {
        if (!isRig || !canPreview()) return
        const ctx = canvasRef.current?.getContext?.('2d')
        if (!ctx) return
        drawRigPreview(ctx, resolved.payload)
    }, [isRig, resolved])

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
                width={TOP_PICTURE_WIDTH}
                height={TOP_PICTURE_HEIGHT}
                style={{ top }}
                data-preview-kind={resolved?.payload?.kind || undefined}
                aria-hidden="true"
            />
            {hint ? <span className="raw-card-empty-hint" style={{ top, width: TOP_PICTURE_WIDTH, height: TOP_PICTURE_HEIGHT }}>{hint}</span> : null}
        </>
    )
}
