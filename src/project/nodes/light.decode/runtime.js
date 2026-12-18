import { decodeFixtureFromDmx } from '../light.mirror/lightMirrorModel.js'

const PORTS = new Set(['dimmer', 'color', 'pan', 'tilt', 'strobe', 'zoom'])

// Pure DMX fixture decoder: reads ONLY from its wired `dmx` and `trim` inputs.
// Unplugging `dmx` drops dimmer to 0 and colour to #000000 immediately.
export const computeOutput = (node, portId, { input } = {}) => {
    if (!PORTS.has(portId)) return undefined
    const dmxFrame = input('dmx')
    const trim = input('trim')
    const decoded = decodeFixtureFromDmx(dmxFrame, {
        profile: node.values?.profile || 'MovingBar43',
        universe: node.values?.universe ?? 4,
        address: node.values?.address ?? 1,
        trim: trim === undefined ? 1 : trim,
    })
    return decoded[portId]
}
