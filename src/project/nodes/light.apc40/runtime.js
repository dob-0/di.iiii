import { decodeApc40FromDesk } from '../light.mirror/lightMirrorModel.js'

const PORTS = new Set(['pad', 'page', 'look', 'maps'])

export const computeOutput = (node, portId, { input }) => {
    if (!PORTS.has(portId)) return undefined
    const desk = input('desk')
    const page = node?.values?.page ?? 0
    const decoded = decodeApc40FromDesk(desk, { page })
    return decoded[portId]
}
