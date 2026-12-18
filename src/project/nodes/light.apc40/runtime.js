import { decodeApc40FromDesk } from '../light.mirror/lightMirrorModel.js'

const PORTS = new Set(['pad', 'page', 'look', 'maps', 'midiActive'])

export const computeOutput = (node, portId, { input, context } = {}) => {
    if (!PORTS.has(portId)) return undefined
    const cacheKey = `${node.id}:__decoded`
    let decoded = context?.outputCache?.get?.(cacheKey)
    if (!decoded) {
        const desk = input('desk')
        const midiTrigger = input('midi')
        const page = node?.values?.page ?? 0
        decoded = decodeApc40FromDesk(desk, { page, midiTrigger })
        context?.outputCache?.set?.(cacheKey, decoded)
    }
    return decoded[portId]
}
