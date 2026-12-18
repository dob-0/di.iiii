import { decodeCuesFromDesk } from '../light.mirror/lightMirrorModel.js'

const PORTS = new Set(['index', 'count', 'name', 'look', 'layer', 'progress'])

export const computeOutput = (node, portId, { input, context } = {}) => {
    if (!PORTS.has(portId)) return undefined
    const cacheKey = `${node.id}:__decoded`
    let decoded = context?.outputCache?.get?.(cacheKey)
    if (!decoded) {
        const desk = input('desk')
        decoded = decodeCuesFromDesk(desk)
        context?.outputCache?.set?.(cacheKey, decoded)
    }
    return decoded[portId]
}
