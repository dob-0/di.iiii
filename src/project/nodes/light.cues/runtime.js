import { computeCuesOutputs } from '../light.mirror/lightMirrorModel.js'
import { getLightMirrorSnapshot } from '../light.mirror/lightMirrorStore.js'

const PORTS = new Set(['index', 'count', 'name', 'lookId', 'fade', 'running'])

export const computeOutput = (node, portId, { context } = {}) => {
    if (!PORTS.has(portId)) return undefined
    const live = context?.liveOutputs?.get?.(`${node.id}:${portId}`)
    if (live !== undefined) return live
    return computeCuesOutputs(getLightMirrorSnapshot(), node.values)[portId]
}
