import { useEffect, useMemo } from 'react'
import { computeDeskOutputs } from '../../project/nodes/light.mirror/lightMirrorModel.js'
import { useLightDeskOverview, useLightMirrorFrame } from '../../project/nodes/light.mirror/lightMirrorStore.js'

// Headless live DMX + Desk feed for `light.desk` (BeatFeed pattern).
// Polls /api/light-mirror/dmx and /api/light-mirror/desk (strictly read-only)
// and pushes live outputs onto liveOutputs so wired downstream nodes
// (light.decode -> light.lamp, light.apc40, light.cues) update in real time.

export default function LightMirrorFeed({ node, onLiveOutput }) {
    const frame = useLightMirrorFrame(true)
    const desk = useLightDeskOverview(true)
    const outputs = useMemo(() => computeDeskOutputs(frame, desk), [frame, desk])

    useEffect(() => {
        if (!onLiveOutput) return
        for (const [portId, value] of Object.entries(outputs)) {
            onLiveOutput(node.id, portId, value)
        }
    }, [node.id, outputs, onLiveOutput])

    return null
}
