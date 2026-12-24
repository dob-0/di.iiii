import { createEdge, createNode, getNodeInputs, getNodeOutputs } from '../../project/nodeRegistry.js'
import { nextFree } from '../../project/nodes/light.engine/handDmx.js'

// Ready paths: real nodes, wired, placed from the add list ("example"). Each is what a person would build by hand,
// so it can be taken apart and changed. DMX Out stands off in all of them: nothing is sent by placing one.
// A card: [name, type, column, row, values, label]. A wire: [from, joint, to, joint].
const lamp = (name, column, row, values = {}, label = '') => [name, 'dmx.fixture', column, row, values, label]
const RECIPES = [
    {
        id: 'number-dmx', label: 'Example: numbers to DMX', hint: 'Number, Math, DMX Channels, DMX Out',
        cards: [['n', 'value.number', 0, 0, { value: 0.5 }], ['m', 'math.op', 1, 0, { operation: 'multiply', b: 1 }], ['c', 'dmx.channels', 2, 0], ['o', 'device.dmx.universe.out', 3, 0]],
        wires: [['n', 'out', 'm', 'a'], ['m', 'out', 'c', 'v1'], ['c', 'dmx', 'o', 'dmx']]
    },
    {
        id: 'breathing', label: 'Example: a lamp that breathes', hint: 'Oscillator, DMX Fixture, DMX Out',
        cards: [['w', 'signal.lfo', 0, 0, { frequency: 0.25, amplitude: 0.5, offset: 0.5 }], lamp('l', 1, 0, { colour: '#ff006e' }), ['o', 'device.dmx.universe.out', 2, 0], ['v', 'light.view', 2, 1]],
        wires: [['w', 'out', 'l', 'dimmer'], ['l', 'dmx', 'o', 'dmx'], ['l', 'dmx', 'v', 'dmx']]
    },
    {
        id: 'wave', label: 'Example: a wave over four lamps', hint: 'one Oscillator a lamp, each a quarter later',
        cards: [
            ...[0, 1, 2, 3].flatMap((i) => [
                [`w${i}`, 'signal.lfo', i, 0, { frequency: 0.5, phase: -i / 4, amplitude: 0.5, offset: 0.5 }],
                lamp(`l${i}`, i + 1, 1, { colour: i % 2 ? '#ffffff' : '#ff006e' }, `Lamp ${i + 1}`)
            ]),
            ['o', 'device.dmx.universe.out', 5, 1], ['v', 'light.view', 5, 0]
        ],
        wires: [
            ...[0, 1, 2, 3].flatMap((i) => [[`w${i}`, 'out', `l${i}`, 'dimmer'], ...(i ? [[`l${i - 1}`, 'dmx', `l${i}`, 'more']] : [])]),
            ['l3', 'dmx', 'o', 'dmx'], ['l3', 'dmx', 'v', 'dmx']
        ]
    },
    {
        id: 'knob', label: 'Example: a MIDI knob on a lamp', hint: 'MIDI Control, Lag, DMX Fixture: press Learn, turn a knob',
        cards: [['k', 'device.midi.control', 0, 0], ['g', 'signal.lag', 1, 0, { lag: 0.15 }], lamp('l', 2, 0), ['o', 'device.dmx.universe.out', 3, 0], ['v', 'light.view', 3, 1]],
        wires: [['k', 'value', 'g', 'in'], ['g', 'out', 'l', 'dimmer'], ['l', 'dmx', 'o', 'dmx'], ['l', 'dmx', 'v', 'dmx']]
    },
    {
        id: 'merge', label: 'Example: a desk and the graph together', hint: 'DMX In and a lamp, DMX Merge, DMX Out',
        cards: [['i', 'device.dmx.universe.in', 0, 0], lamp('l', 0, 1, { universe: 1 }), ['j', 'dmx.merge', 1, 0], ['o', 'device.dmx.universe.out', 2, 0, { universe: 1 }]],
        wires: [['i', 'dmx', 'j', 'a'], ['l', 'dmx', 'j', 'b'], ['j', 'dmx', 'o', 'dmx']]
    }
]
export const NODE_RECIPES = RECIPES.map(({ id, label, hint }) => ({ id, label, hint }))

/** The edits that place one: { ops, ids }. Lamps and channels start on the first free address of the project. */
export const recipeOps = ({ id, nodes = [], at = { x: 0, y: 0 }, parentId = null, createdBy = null }) => {
    const recipe = RECIPES.find((r) => r.id === id)
    if (!recipe) return { ops: [], ids: [] }
    const made = new Map()
    const all = [...nodes]
    for (const [name, typeId, column, row, values = {}, label = ''] of recipe.cards) {
        const key = { 'dmx.fixture': 'address', 'dmx.channels': 'start' }[typeId]
        const free = key ? nextFree(all, values.universe || 0) : 1
        const node = createNode(typeId, {
            values: { ...values, ...(key ? { [key]: free <= 480 ? free : 1 } : {}) },
            graphX: Math.round(at.x + column * 320), graphY: Math.round(at.y + row * 420), parentId, createdBy, ...(label ? { label } : {})
        })
        made.set(name, node)
        all.push(node)
    }
    return {
        ids: [...made.values()].map((n) => n.id),
        ops: [
            ...[...made.values()].map((node) => ({ type: 'createNode', payload: { node } })),
            ...recipe.wires.map(([from, out, to, into]) => ({ type: 'createEdge', payload: { edge: createEdge(made.get(from).id, out, made.get(to).id, into) } }))
        ]
    }
}
/** For the test: every wire of every example ends on a joint that exists. */
export const recipeFaults = () => RECIPES.flatMap((recipe) => {
    const { ops } = recipeOps({ id: recipe.id })
    const nodes = new Map(ops.filter((op) => op.type === 'createNode').map((op) => [op.payload.node.id, op.payload.node]))
    return ops.filter((op) => op.type === 'createEdge').map((op) => op.payload.edge)
        .filter((e) => !getNodeOutputs(nodes.get(e.fromNodeId)).some((p) => p.id === e.fromPort) || !getNodeInputs(nodes.get(e.toNodeId)).some((p) => p.id === e.toPort))
        .map((e) => `${recipe.id}: ${e.fromPort} > ${e.toPort}`)
})
