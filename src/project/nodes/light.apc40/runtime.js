import { computeApc40Outputs } from '../light.mirror/lightMirrorModel.js'
import { getLightMirrorSnapshot } from '../light.mirror/lightMirrorStore.js'

const PORTS = new Set(['slot', 'row', 'col', 'lookId', 'lookName', 'mapped'])

export const computeOutput = (node, portId, { context } = {}) => {
    if (!PORTS.has(portId)) return undefined
    const live = context?.liveOutputs?.get?.(`${node.id}:${portId}`)
    if (live !== undefined) return live
    return computeApc40Outputs(getLightMirrorSnapshot(), node.values)[portId]
}
