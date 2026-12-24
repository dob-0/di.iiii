import { getNodeInputDefault } from '../../project/graph/nodeGraphRuntime.js'
import { lightLookOptions } from '../../project/nodes/light.engine/lightEngineStore.js'

// What a port row on a card says beside its name: the number, colour, word or switch that is on it now, as the
// graph itself reads it. A port that carries nothing says nothing. Wires that carry a stream (light, DMX,
// picture, shape, laser) show it on the card itself.
const PLAIN = new Set(['number', 'boolean', 'string', 'color', 'any'])
const HEX = /^#[0-9a-f]{6}$/i

export const cardPortText = (node, port, value, { dir = 'in' } = {}) => {
    if (!PLAIN.has(port?.type) && !(dir === 'out' && port?.type === 'signal')) return null
    if (dir === 'in') {
        if (port.zero && !Number(value)) return { text: port.zero }
        // the colour itself says it; the number would push the joint's name off the card
        if (port.type === 'color' && HEX.test(value || '')) return { text: '', swatch: value }
        // an empty colour is a choice too: the look keeps the colour it was made with
        if (port.type === 'color' && value === '' && getNodeInputDefault(node, port.id) === '') return { text: 'as made' }
        // a look is saved by its id and read by its name
        if (port.optionsFrom === 'light-looks' && value) value = lightLookOptions().find((o) => o.value === value)?.label.replace(/^\d+ · /, '') || value
    }
    return say(value)
}

const say = (value) => {
    if (value === undefined || value === null || value === '') return null
    if (typeof value === 'number') return Number.isFinite(value) ? { text: Number.isInteger(value) ? String(value) : value.toFixed(2) } : null
    if (typeof value === 'boolean') return { text: value ? 'on' : 'off' }
    if (typeof value !== 'string') return null
    return HEX.test(value) ? { text: value, swatch: value } : { text: value.length > 14 ? `${value.slice(0, 13)}…` : value }
}
