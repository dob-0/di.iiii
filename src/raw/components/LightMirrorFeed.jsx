import { useEffect, useMemo, useRef } from 'react'
import { computeDeskBus, computeDmxBus, computeDeskOutputs } from '../../project/nodes/light.mirror/lightMirrorModel.js'
import { useLightDeskOverview, useLightMirrorFrame } from '../../project/nodes/light.mirror/lightMirrorStore.js'

const ALL_PORTS = ['dmx', 'desk', 'master', 'bpm', 'blackout', 'look', 'cue']

// Headless live DMX + Desk feed for `light.desk` (BeatFeed pattern).
// Polls /api/light-mirror/dmx and /api/light-mirror/desk (strictly read-only)
// and pushes ONLY changed live outputs onto liveOutputs, cleaning up on unmount.

export default function LightMirrorFeed({ node, onLiveOutput }) {
    const frame = useLightMirrorFrame(true)
    const desk = useLightDeskOverview(true)

    const dmxBus = useMemo(() => computeDmxBus(frame), [frame])
    const deskBus = useMemo(() => computeDeskBus(desk, frame), [desk, frame?.ok, frame?.blackout, frame?.lookId])
    const scalars = useMemo(() => {
        const out = computeDeskOutputs(frame, desk)
        return {
            master: out.master,
            bpm: out.bpm,
            blackout: out.blackout,
            look: out.look,
            cue: out.cue,
        }
    }, [frame, desk])

    const lastSentRef = useRef({})

    useEffect(() => {
        if (!onLiveOutput) return
        const next = { dmx: dmxBus, desk: deskBus, ...scalars }
        const prev = lastSentRef.current
        for (const portId of ALL_PORTS) {
            if (prev[portId] !== next[portId]) {
                prev[portId] = next[portId]
                onLiveOutput(node.id, portId, next[portId])
            }
        }
    }, [node.id, dmxBus, deskBus, scalars, onLiveOutput])

    useEffect(() => () => {
        lastSentRef.current = {}
        if (!onLiveOutput) return
        for (const portId of ALL_PORTS) {
            onLiveOutput(node.id, portId, null)
        }
    }, [node.id, onLiveOutput])

    return null
}
