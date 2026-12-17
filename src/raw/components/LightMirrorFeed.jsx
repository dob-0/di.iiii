import { useEffect, useMemo } from 'react'
import { computeDeskOutputs } from '../../project/nodes/light.mirror/lightMirrorModel.js'
import { useLightMirrorFrame } from '../../project/nodes/light.mirror/lightMirrorStore.js'

// Headless live DMX feed for `light.desk` (BeatFeed pattern).
// Polls /api/light-mirror/dmx (read-only) and pushes the live DMX bus + clock
// outputs onto liveOutputs so wired downstream nodes (light.decode -> light.lamp)
// drive di's real 3D Scene in real time.

export default function LightMirrorFeed({ node, onLiveOutput }) {
    const frame = useLightMirrorFrame(true)
    const outputs = useMemo(() => computeDeskOutputs(frame), [frame])

    useEffect(() => {
        if (!onLiveOutput) return
        for (const [portId, value] of Object.entries(outputs)) {
            onLiveOutput(node.id, portId, value)
        }
    }, [node.id, outputs, onLiveOutput])

    return null
}
