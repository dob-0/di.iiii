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
    // On air = this cue's LOOK is the one the desk shows now, by look id: stable when cues are
    // reordered, and true for a look fired by hand (APC40) too, not only by the running stack.
    if (cuePort) {
        const port = (Array.isArray(node.values?.cuePorts) ? node.values.cuePorts : []).find((c) => String(c?.index) === cuePort[1])
        return Boolean(port?.lookId && decoded.connected && decoded.look === String(port.lookId))
    }
    return decoded[portId]
}
