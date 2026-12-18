import { decodeFixtureFromDmx } from '../light.mirror/lightMirrorModel.js'

const PORTS = new Set(['dimmer', 'color', 'pan', 'tilt', 'strobe', 'zoom'])

// Pure DMX fixture decoder: reads ONLY from its wired `dmx` and `trim` inputs.
// Unplugging `dmx` drops dimmer to 0 and colour to #000000 immediately.
// Caches the decoded fixture per evaluation context so reading all 6 output
// ports decodes the DMX channels once instead of 6×.
export const computeOutput = (node, portId, { input, context } = {}) => {
    if (!PORTS.has(portId)) return undefined
    const cacheKey = `${node.id}:__decoded`
    let decoded = context?.outputCache?.get?.(cacheKey)
    if (!decoded) {
        const dmxFrame = input('dmx')
        const trim = input('trim')
        decoded = decodeFixtureFromDmx(dmxFrame, {
            profile: node.values?.profile || 'MovingBar43',
            universe: node.values?.universe ?? 4,
            address: node.values?.address ?? 1,
            trim: trim === undefined ? 1 : trim,
        })
        context?.outputCache?.set?.(cacheKey, decoded)
    }
    return decoded[portId]
}
