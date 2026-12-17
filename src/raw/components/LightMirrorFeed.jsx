import { useEffect, useMemo } from 'react'
import {
    computeApc40Outputs,
    computeCuesOutputs,
    computeDeskOutputs,
    computeGroupsOutputs,
} from '../../project/nodes/light.mirror/lightMirrorModel.js'
import { useLightMirrorSnapshot } from '../../project/nodes/light.mirror/lightMirrorStore.js'

// Headless feed for the 4 read-only Visual Light-Desk nodes (N10194).
// Mirrors the BeatFeed pattern: polls the safe whitelisted /api/light-mirror/snapshot
// proxy and publishes every live output port into liveOutputs so downstream wires
// and the Inspector show real live values. Strictly read-only (zero writes).

export default function LightMirrorFeed({ node, onLiveOutput }) {
    const pollMs = node.typeId === 'light.desk' ? (node.values?.pollMs ?? 1000) : 1000
    const snapshot = useLightMirrorSnapshot(pollMs, true)

    const outputs = useMemo(() => {
        if (node.typeId === 'light.desk') return computeDeskOutputs(snapshot)
        if (node.typeId === 'light.apc40') return computeApc40Outputs(snapshot, node.values)
        if (node.typeId === 'light.cues') return computeCuesOutputs(snapshot, node.values)
        if (node.typeId === 'light.groups') return computeGroupsOutputs(snapshot, node.values)
        return null
    }, [node.typeId, node.values, snapshot])

    useEffect(() => {
        if (!outputs || !onLiveOutput) return
        for (const [portId, value] of Object.entries(outputs)) {
            onLiveOutput(node.id, portId, value)
        }
    }, [node.id, outputs, onLiveOutput])

    return null
}
