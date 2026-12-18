import { decodeCuesFromDesk } from '../light.mirror/lightMirrorModel.js'

const PORTS = new Set(['index', 'count', 'name', 'look', 'layer', 'progress'])

// 'cue:<n>' is the port for cue n of values.cuePorts: true while it is on air.
const CUE_PORT = /^cue:(\d+)$/

export const computeOutput = (node, portId, { input, context } = {}) => {
    const cuePort = CUE_PORT.exec(String(portId))
    if (!PORTS.has(portId) && !cuePort) return undefined
    const cacheKey = `${node.id}:__decoded`
    let decoded = context?.outputCache?.get?.(cacheKey)
    if (!decoded) {
        const desk = input('desk')
        decoded = decodeCuesFromDesk(desk)
        context?.outputCache?.set?.(cacheKey, decoded)
    }
    if (cuePort) return Number(decoded.activeIndex) === Number(cuePort[1])
    return decoded[portId]
}
