import { describe, expect, it } from 'vitest'
import { canBypass, createEdge, createNode, listNodeTypes } from '../../project/nodeRegistry.js'
import { evaluateNodeInput, evaluateNodeOutput } from '../../project/graph/nodeGraphRuntime.js'
import { healOps, insertOps, makeRoom, wireLanding, wireOps } from './wireOps.js'
import { NODE_RECIPES, recipeFaults, recipeOps } from './nodeRecipes.js'
import { copyNodes, isNodeText, pasteNodes } from './nodeClipboard.js'

const node = (typeId, id, graphX = 0, values = {}) => createNode(typeId, { id, graphX, graphY: 0, values })
const kinds = (ops) => ops.map((op) => op.type)
const wires = (ops) => ops.filter((op) => op.type === 'createEdge').map(({ payload: { edge } }) => `${edge.fromPort}>${edge.toPort}`)

describe('a wire drawn by hand', () => {
    const number = node('value.number', 'n'), out = node('device.dmx.universe.out', 'o', 900), lamp = node('dmx.fixture', 'l', 500), lfo = node('signal.lfo', 'w')
    it('a Number on DMX Out gets the channels between them', () => {
        expect(wireLanding(out, 'number').id).toBe('dmx')
        const ops = wireOps({ nodes: [number, out], edges: [], fromNodeId: 'n', fromPort: 'out', toNodeId: 'o', toPort: 'dmx' })
        expect(kinds(ops)).toEqual(['createNode', 'createEdge', 'createEdge'])
        expect(ops[0].payload.node.typeId).toBe('dmx.channels')
        expect(wires(ops)).toEqual(['out>v1', 'dmx>dmx'])
    })
    it('a Number on a lamp is its dimmer', () => expect(wireLanding(lamp, 'number').id).toBe('dimmer'))
    it('the next channels start after the lamp that is there', () => {
        const ops = wireOps({ nodes: [number, out, lamp], edges: [], fromNodeId: 'n', fromPort: 'out', toNodeId: 'o', toPort: 'dmx' })
        expect(ops[0].payload.node.values.start).toBeGreaterThan(1)
    })
    it('a fresh Oscillator is set to fill the light, one a person set is left alone', () => {
        const draw = (from) => wireOps({ nodes: [from, lamp], edges: [], fromNodeId: 'w', fromPort: 'out', toNodeId: 'l', toPort: 'dimmer' })
        expect(draw(lfo)[0].payload.patch.values).toEqual({ amplitude: 0.5, offset: 0.5 })
        expect(kinds(draw(node('signal.lfo', 'w', 0, { amplitude: 0.3 })))).toEqual(['createEdge'])
    })
    it('replaces the wire an input had, and draws the same wire once', () => {
        const math = node('math.op', 'm', 400), had = createEdge('w', 'out', 'm', 'a')
        const args = { nodes: [number, lfo, math], fromNodeId: 'n', fromPort: 'out', toNodeId: 'm', toPort: 'a' }
        expect(kinds(wireOps({ ...args, edges: [had] }))).toEqual(['deleteEdge', 'createEdge'])
        expect(wireOps({ ...args, edges: [createEdge('n', 'out', 'm', 'a')] })).toEqual([])
    })
})

describe('a node in the middle of a wire', () => {
    const a = node('value.number', 'a'), b = node('math.op', 'b', 320), c = node('math.op', 'c', 640), lag = node('signal.lag', 'x')
    const ab = createEdge('a', 'out', 'b', 'a'), bc = createEdge('b', 'out', 'c', 'a')
    it('goes in, makes room for itself, and comes out again', () => {
        const nodes = [a, b, c], edges = [ab, bc]
        expect(wires(insertOps({ nodes, edges, edge: ab, node: lag, isNew: true }))).toEqual(['out>in', 'out>a'])
        const room = makeRoom({ nodes, edges, edge: ab })
        const moved = Object.fromEntries(room.ops.map((op) => [op.payload.nodeId, op.payload.patch.graphX]))
        expect(Object.keys(moved)).toEqual(['b', 'c'])
        expect(moved.c - moved.b).toBe(320)
        expect(room.x).toBeGreaterThan(0)
        expect(moved.b).toBeGreaterThan(room.x)
        expect(wires(healOps({ nodes, edges, node: b }))).toEqual(['out>a'])
    })
    it('bypassed, it gives what comes in', () => {
        const run = (bypassed) => {
            const list = [{ ...a, values: { value: 3 } }, { ...b, values: { ...b.values, b: 4, bypassed } }]
            return evaluateNodeOutput(list[1], 'out', { nodes: list, edges: [ab], nodesById: new Map(list.map((n) => [n.id, n])), edgesByInput: new Map([['b:a', ab]]), clock: { elapsedSeconds: 0 } })
        }
        expect(canBypass(b)).toBe(true)
        expect(run(false)).toBe(7)
        expect(run(true)).toBe(3)
    })
})

describe('copy and paste', () => {
    it('brings the nodes and the wires between them, with new names underneath', () => {
        const nodes = [node('value.number', 'a', 10, { value: 7 }), node('math.op', 'b', 320), node('math.op', 'c', 640)]
        const edges = [createEdge('a', 'out', 'b', 'a'), createEdge('b', 'out', 'c', 'a')]
        const text = copyNodes({ nodes, edges, ids: ['a', 'b'] })
        expect(isNodeText(text)).toBe(true)
        const { ops, ids } = pasteNodes({ text })
        expect(kinds(ops)).toEqual(['createNode', 'createNode', 'createEdge'])
        expect(ids).toHaveLength(2)
        expect(ids).not.toContain('a')
        expect(ops[0].payload.node.values.value).toBe(7)
        expect(ops[2].payload.edge.fromNodeId).toBe(ids[0])
    })
    it('other text is not nodes', () => {
        expect(isNodeText('hello')).toBe(false)
        expect(pasteNodes({ text: 'hello' }).ids).toEqual([])
    })
})

it('the add list knows the words of other tools', () => {
    const first = (query) => listNodeTypes({ query }).map((type) => type.id)
    expect(first('constant')).toContain('value.number')
    expect(first('lfo')).toContain('signal.lfo')
    expect(first('art-net')).toContain('device.dmx.universe.out')
    expect(first('dmx out')[0]).toBe('device.dmx.universe.out')
})

describe('the ready examples', () => {
    it('every wire ends on a joint that is there', () => expect(recipeFaults()).toEqual([]))
    it('none of them sends by being placed, and lamps take free addresses', () => {
        for (const { id } of NODE_RECIPES) {
            const made = recipeOps({ id }).ops.filter((op) => op.type === 'createNode').map((op) => op.payload.node)
            for (const n of made.filter((one) => one.typeId === 'device.dmx.universe.out')) expect(Boolean(n.values.on)).toBe(false)
        }
        const lamps = recipeOps({ id: 'wave' }).ops.map((op) => op.payload.node).filter((n) => n?.typeId === 'dmx.fixture')
        expect(lamps.map((n) => n.values.address)).toEqual([1, 6, 11, 16])
    })
})

describe('a copied lamp', () => {
    const lamp = createNode('dmx.fixture', { values: { address: 5, copies: 1 } })
    const copy = (nodes) => pasteNodes({ text: copyNodes({ nodes: [lamp], edges: [], ids: [lamp.id] }), nodes }).ops[0].payload.node.values.address
    it('takes the next free address beside the first, and keeps its own in another project', () => {
        expect(copy([lamp])).toBeGreaterThan(5)
        expect(copy([])).toBe(5)
        const two = pasteNodes({ text: copyNodes({ nodes: [lamp, { ...lamp, id: 'b', values: { ...lamp.values, address: 40 } }], edges: [], ids: [lamp.id, 'b'] }), nodes: [lamp] }).ops.map((o) => o.payload.node.values.address)
        expect(new Set(two).size).toBe(2)
    })
})

describe('undoing a first typed value', () => {
    it('gives the port its own start value back', () => {
        const node = createNode('dmx.fixture', {})
        expect(evaluateNodeInput({ ...node, values: { ...node.values, address: null } }, 'address', {})).toBe(1)
    })
})
