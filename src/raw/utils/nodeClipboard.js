import { createEdge, createNode } from '../../project/nodeRegistry.js'
import { freeStart } from '../../project/nodes/light.engine/handDmx.js'

// Copy, cut, paste and duplicate of nodes: the cards that were picked, what stands inside them and the wires
// between them, as text. It pastes in another project, or can be kept as a file. Pure.
const KIND = 'di.iiii nodes'

const withInside = (nodes, ids) => {
    const all = new Set(ids)
    let grew = true
    while (grew) {
        grew = false
        for (const n of nodes) if (n.parentId && all.has(n.parentId) && !all.has(n.id)) { all.add(n.id); grew = true }
    }
    return all
}

export const copyNodes = ({ nodes, edges, ids }) => {
    const all = withInside(nodes, ids)
    const picked = nodes.filter((n) => all.has(n.id))
    if (!picked.length) return ''
    return JSON.stringify({
        kind: KIND,
        nodes: picked.map(({ id, typeId, label, values, graphX = 0, graphY = 0, parentId }) => ({ id, typeId, label, values, graphX, graphY, parentId: all.has(parentId) ? parentId : null })),
        edges: edges.filter((e) => all.has(e.fromNodeId) && all.has(e.toNodeId)).map(({ fromNodeId, fromPort, toNodeId, toPort }) => ({ fromNodeId, fromPort, toNodeId, toPort }))
    })
}

const read = (text) => {
    try {
        const data = JSON.parse(text)
        return data?.kind === KIND && Array.isArray(data.nodes) ? data : null
    } catch { return null }
}
export const isNodeText = (text) => String(text || '').includes(KIND) && Boolean(read(text))

const number = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0)

/** The edits that place a copy: { ops, ids } where ids are the new cards on this level. */
export const pasteNodes = ({ text, parentId = null, at = null, shift = 48, createdBy = null, nodes = [] }) => {
    const data = read(text)
    if (!data) return { ops: [], ids: [] }
    const top = data.nodes.filter((n) => n && !n.parentId)
    const left = Math.min(...top.map((n) => number(n.graphX)))
    const high = Math.min(...top.map((n) => number(n.graphY)))
    const dx = at ? at.x - left : shift
    const dy = at ? at.y - high : shift
    const made = new Map()
    const ops = []
    const there = [...nodes]
    // a parent before what stands inside it, so every parent exists when its child arrives
    const waiting = data.nodes.filter((n) => n && typeof n.id === 'string')
    for (let round = 0; round <= data.nodes.length && waiting.length; round += 1) {
        const i = waiting.findIndex((n) => !n.parentId || made.has(n.parentId))
        if (i < 0) break
        const [source] = waiting.splice(i, 1)
        const outer = !source.parentId
        const values = JSON.parse(JSON.stringify(source.values || {}))
        if (outer && !at && Array.isArray(values.position)) values.position = [values.position[0] + 0.6, values.position[1], values.position[2] + 0.6]
        // two lamps on one address move as one: a copy takes the next free channels, as a light desk does
        Object.assign(values, freeStart({ typeId: source.typeId, values }, there))
        const node = createNode(source.typeId, {
            label: source.label,
            parentId: outer ? parentId : made.get(source.parentId),
            graphX: number(source.graphX) + (outer ? dx : 0),
            graphY: number(source.graphY) + (outer ? dy : 0),
            values,
            createdBy
        })
        if (!node) continue
        made.set(source.id, node.id)
        there.push(node)
        ops.push({ type: 'createNode', payload: { node } })
    }
    for (const e of Array.isArray(data.edges) ? data.edges : []) {
        if (!made.has(e?.fromNodeId) || !made.has(e?.toNodeId)) continue
        // a door in a container is a joint named by the door's own id
        ops.push({ type: 'createEdge', payload: { edge: createEdge(made.get(e.fromNodeId), made.get(e.fromPort) || e.fromPort, made.get(e.toNodeId), made.get(e.toPort) || e.toPort) } })
    }
    return { ops, ids: top.map((n) => made.get(n.id)).filter(Boolean) }
}
