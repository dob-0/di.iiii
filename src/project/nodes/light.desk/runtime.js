import { computeDeskOutputs } from '../light.mirror/lightMirrorModel.js'
import { getLightMirrorFrame } from '../light.mirror/lightMirrorStore.js'

const PORTS = new Set(['dmx', 'master', 'bpm', 'blackout', 'look', 'cue'])

export const computeOutput = (node, portId, { context } = {}) => {
    if (!PORTS.has(portId)) return undefined
    const live = context?.liveOutputs?.get?.(`${node.id}:${portId}`)
    if (live !== undefined) return live
    return computeDeskOutputs(getLightMirrorFrame())[portId]
}
