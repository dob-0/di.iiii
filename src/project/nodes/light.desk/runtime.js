import { computeDeskOutputs } from '../light.mirror/lightMirrorModel.js'
import { getLightMirrorSnapshot } from '../light.mirror/lightMirrorStore.js'

const PORTS = new Set(['desk', 'show', 'lookId', 'lookName', 'master', 'bpm', 'blackout', 'artnetOk', 'packets'])

export const computeOutput = (node, portId, { context } = {}) => {
    if (!PORTS.has(portId)) return undefined
    const live = context?.liveOutputs?.get?.(`${node.id}:${portId}`)
    if (live !== undefined) return live
    return computeDeskOutputs(getLightMirrorSnapshot())[portId]
}
