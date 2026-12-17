import { decodeCuesFromDesk } from '../light.mirror/lightMirrorModel.js'

const PORTS = new Set(['index', 'count', 'name', 'look', 'layer', 'progress'])

export const computeOutput = (node, portId, { input }) => {
    if (!PORTS.has(portId)) return undefined
    const desk = input('desk')
    const decoded = decodeCuesFromDesk(desk)
    return decoded[portId]
}
