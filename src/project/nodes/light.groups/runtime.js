import { computeGroupsOutputs } from '../light.mirror/lightMirrorModel.js'
import { getLightMirrorSnapshot } from '../light.mirror/lightMirrorStore.js'

const PORTS = new Set(['fixtures', 'universes', 'artnetOk', 'packets', 'status'])

export const computeOutput = (node, portId, { context } = {}) => {
    if (!PORTS.has(portId)) return undefined
    const live = context?.liveOutputs?.get?.(`${node.id}:${portId}`)
    if (live !== undefined) return live
    return computeGroupsOutputs(getLightMirrorSnapshot(), node.values)[portId]
}
