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
        const patched = Boolean(node.values?.profile) && Number(node.values?.universe) > 0 && Number(node.values?.address) > 0
        decoded = patched
            ? decodeFixtureFromDmx(dmxFrame, {
                profile: node.values.profile,
                universe: node.values.universe,
                address: node.values.address,
                trim: trim === undefined ? 1 : trim,
            })
            : decodeFixtureFromDmx(null) // not patched yet: dark, never a guessed fixture
        context?.outputCache?.set?.(cacheKey, decoded)
    }
    return decoded[portId]
}
