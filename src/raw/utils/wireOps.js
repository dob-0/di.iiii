import { bridgeFor, canWire, createEdge, createNode, getNodeInputs, getNodeOutputs, landingFirst, landingPort } from '../../project/nodeRegistry.js'
import { nextFree } from '../../project/nodes/light.engine/handDmx.js'
import { CARD_WIDTH, cardHeight, getCardBox } from './cardGeometry.js'

// What a wire a person draws does to the project, as one list of edits (so one undo takes it back). Pure.

// One wire per input: a second one used to draw and do nothing (the evaluator reads the first). A World's
// Objects is the one joint that takes many.
export const takesMany = (portId) => portId === 'objects'

const GAP = 60
const portType = (ports, id) => ports.find((port) => port.id === id)?.type || 'any'
const clear = (x, y, height, taken) => {
    const hit = () => taken.some((b) => x < b.x + b.width + 12 && x + CARD_WIDTH + 12 > b.x && y < b.y + b.height + 12 && y + height + 12 > b.y)
    for (let i = 0; i < 30 && hit(); i += 1) y += 40
    return { x, y }
}

/** A lamp or a block of channels starts on the first free address, never on top of another. */
export const nextAddress = (typeId, nodes) => {
    const key = { 'dmx.fixture': 'address', 'dmx.channels': 'start' }[typeId]
    const free = key ? nextFree(nodes) : 1
    return key && free <= 512 ? { [key]: free } : {}
}

/** The edits for a wire between two joints. A Number on a DMX input gets the node that turns it into DMX. */
export const wireOps = ({ nodes, edges, fromNodeId, fromPort, toNodeId, toPort, moving = null, extra = [], createdBy = null }) => {
    const all = [...nodes, ...extra]
    const from = all.find((n) => n.id === fromNodeId)
    const to = all.find((n) => n.id === toNodeId)
    // a card this level does not hold (a door's other side): the wire as it was drawn
    if (!from || !to) return [{ type: 'createEdge', payload: { edge: createEdge(fromNodeId, fromPort, toNodeId, toPort) } }]
    const same = edges.find((e) => e.fromNodeId === fromNodeId && e.fromPort === fromPort && e.toNodeId === toNodeId && e.toPort === toPort)
    if (same) return []
    const drop = edges.filter((e) => e.id === moving || (!takesMany(toPort) && e.toNodeId === toNodeId && e.toPort === toPort))
    const ops = [...new Set(drop.map((e) => e.id))].map((edgeId) => ({ type: 'deleteEdge', payload: { edgeId } }))
    const fromType = portType(getNodeOutputs(from, all), fromPort)
    const toType = portType(getNodeInputs(to, all), toPort)
    const bridge = bridgeFor(fromType, toType)
    // An Oscillator swings -1 to 1 and light goes 0 to 1: a fresh one is set to fill the lamp, on its own card, where it is seen.
    const v = from.values || {}
    if (from.typeId === 'signal.lfo' && fromPort === 'out' && (to.typeId.startsWith('dmx.') || bridge) && Number(v.amplitude ?? 1) === 1 && !Number(v.offset)
        && !edges.some((e) => e.fromNodeId === from.id || (e.toNodeId === from.id && ['amplitude', 'offset'].includes(e.toPort)))) {
        ops.push({ type: 'updateNode', payload: { nodeId: from.id, patch: { values: { amplitude: 0.5, offset: 0.5 } } } })
    }
    if (!bridge) return [...ops, { type: 'createEdge', payload: { edge: createEdge(fromNodeId, fromPort, toNodeId, toPort) } }]
    const height = cardHeight(createNode(bridge.typeId), all)
    const taken = all.filter((n) => (n.parentId || null) === (to.parentId || null)).map((n) => getCardBox(n, all))
    const room = makeRoom({ nodes: all, edges, edge: { fromNodeId, toNodeId }, height })
    const spot = room || clear((to.graphX || 0) - CARD_WIDTH - 60, to.graphY || 0, height, taken)
    const node = createNode(bridge.typeId, { values: nextAddress(bridge.typeId, all), graphX: spot.x, graphY: spot.y, parentId: to.parentId || null, createdBy })
    return [...ops,
        { type: 'createNode', payload: { node } },
        { type: 'createEdge', payload: { edge: createEdge(fromNodeId, fromPort, node.id, bridge.input) } },
        { type: 'createEdge', payload: { edge: createEdge(node.id, bridge.output, toNodeId, toPort) } },
        ...(room?.ops || [])]
}

/** Where a wire of this type can land on a node of this kind: straight, or through a bridge. */
export const wireLanding = (node, fromType) => {
    const ports = getNodeInputs(node)
    // the joint a node is for comes first, through a bridge too: a Number on DMX Out is light, not its Universe
    if (ports[0] && !landingFirst[node.typeId] && bridgeFor(fromType, ports[0].type)) return ports[0]
    return landingPort(node, fromType) || ports.find((port) => canWire(fromType, port.type)) || null
}

/** A card put into a short wire stands between the two cards: what comes after moves right to make room. */
export const makeRoom = ({ nodes, edges, edge, height = 0 }) => {
    const from = nodes.find((n) => n.id === edge.fromNodeId)
    const to = nodes.find((n) => n.id === edge.toNodeId)
    if (!from || !to || (from.parentId || null) !== (to.parentId || null)) return null
    const a = getCardBox(from, nodes), b = getCardBox(to, nodes)
    if (b.x < a.x + a.width) return null
    const push = Math.max(0, a.x + a.width + CARD_WIDTH + GAP * 2 - b.x)
    const after = new Set([to.id])
    for (const id of after) for (const e of edges) if (e.fromNodeId === id && e.toNodeId !== from.id) after.add(e.toNodeId)
    const moved = push ? nodes.filter((n) => (n.parentId || null) === (to.parentId || null) && after.has(n.id) && (n.graphX || 0) >= b.x) : []
    const rest = nodes.filter((n) => (n.parentId || null) === (to.parentId || null) && !moved.includes(n)).map((n) => getCardBox(n, nodes))
    const spot = clear(a.x + a.width + Math.max(GAP, (b.x + push - a.x - a.width - CARD_WIDTH) / 2), Math.round((a.y + b.y) / 2), height, rest)
    return { ...spot, ops: moved.map((n) => ({ type: 'updateNode', payload: { nodeId: n.id, patch: { graphX: (n.graphX || 0) + push } } })) }
}

/** Can this node stand in the middle of this wire? { input, output } or null. */
export const fitsInWire = (node, fromType, toType) => {
    const input = landingPort(node, fromType)
    if (!input) return null
    const outs = getNodeOutputs(node)
    const output = outs.find((port) => port.type === toType) || outs.find((port) => canWire(port.type, toType) && !bridgeFor(port.type, toType))
    return output ? { input, output } : null
}

/** Puts a node into a wire: source, node, target. */
export const insertOps = ({ nodes, edges, edge, node, isNew = false, createdBy = null }) => {
    const from = nodes.find((n) => n.id === edge.fromNodeId)
    const to = nodes.find((n) => n.id === edge.toNodeId)
    if (!from || !to || node.id === from.id || node.id === to.id) return []
    const fit = fitsInWire(node, portType(getNodeOutputs(from, nodes), edge.fromPort), portType(getNodeInputs(to, nodes), edge.toPort))
    if (!fit) return []
    const extra = isNew ? [node] : []
    return [
        ...wireOps({ nodes, edges, extra, createdBy, fromNodeId: edge.fromNodeId, fromPort: edge.fromPort, toNodeId: node.id, toPort: fit.input.id, moving: edge.id }),
        { type: 'createEdge', payload: { edge: createEdge(node.id, fit.output.id, edge.toNodeId, edge.toPort) } }
    ]
}

/** Deleting a node in the middle of a chain joins what it stood between, when the two ends fit. */
export const healOps = ({ nodes, edges, node }) => {
    const ins = edges.filter((e) => e.toNodeId === node.id)
    const outs = edges.filter((e) => e.fromNodeId === node.id)
    if (!ins.length || !outs.length) return []
    const typeOf = (e) => { const from = nodes.find((n) => n.id === e.fromNodeId); return from ? portType(getNodeOutputs(from, nodes), e.fromPort) : null }
    return outs.flatMap((out) => {
        const to = nodes.find((n) => n.id === out.toNodeId)
        if (!to) return []
        const type = portType(getNodeInputs(to, nodes), out.toPort)
        const through = ins.find((e) => typeOf(e) === type)
        return through ? [{ type: 'createEdge', payload: { edge: createEdge(through.fromNodeId, through.fromPort, out.toNodeId, out.toPort) } }] : []
    })
}

/** The wire under a card's middle, if the card was dropped on one: { edge } or null. */
export const wireUnder = (box, wires) => {
    const cx = box.x + box.width / 2, cy = box.y + Math.min(box.height / 2, 60)
    let best = null, near = 40
    for (const w of wires) {
        const dx = Math.max(30, Math.abs(w.to.x - w.from.x) * 0.4)
        for (let i = 2; i <= 18; i += 1) {
            const t = i / 20, u = 1 - t
            const x = u * u * u * w.from.x + 3 * u * u * t * (w.from.x + dx) + 3 * u * t * t * (w.to.x - dx) + t * t * t * w.to.x
            const y = u * u * u * w.from.y + 3 * u * u * t * w.from.y + 3 * u * t * t * w.to.y + t * t * t * w.to.y
            const d = Math.hypot(x - cx, y - cy)
            if (d < near) { near = d; best = w }
        }
    }
    return best
}
