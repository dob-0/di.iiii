import { getNodeType } from '../../../project/nodeRegistry.js'
import { createNodeGraphContext, evaluateNodeInputs, evaluateNodeOutput } from '../../../project/graph/nodeGraphRuntime.js'
import { wearConstructorGeometry } from '../../../project/graph/constructorGeometry.js'
import { isGeometryDescriptor } from '../../../project/graph/geometryDescriptor.js'
import { decodeApc40FromDesk, decodeCuesFromDesk } from '../../../project/nodes/light.mirror/lightMirrorModel.js'
import { cardPreviewKind } from './previewTypes.js'

// What a card's preview draws, as plain data: the node's RESOLVED values (a
// colour wired into the cube colours the preview too — the same
// evaluateNodeInputs the room uses) plus, for shape carriers, the geometry
// descriptor, plus for live rig nodes / lamp containers, their resolved live
// beam states. Pure: no three.js, so the "only redraw on change" rule is
// testable without WebGL.

const contextsByNodes = new WeakMap()
const EMPTY_EDGES = []

export const previewGraphContext = (nodes, edges) => {
    const nodeKey = Array.isArray(nodes) ? nodes : []
    const edgeKey = Array.isArray(edges) ? edges : EMPTY_EDGES
    let byEdges = contextsByNodes.get(nodeKey)
    if (!byEdges) {
        byEdges = new WeakMap()
        contextsByNodes.set(nodeKey, byEdges)
    }
    let context = byEdges.get(edgeKey)
    if (!context) {
        context = createNodeGraphContext({ nodes: nodeKey, edges: edgeKey }, { now: 0 })
        byEdges.set(edgeKey, context)
    }
    return context
}

export const previewFingerprint = (payload) => JSON.stringify(payload, (key, value) => {
    if (value && typeof value === 'object' && value.isTexture) return `texture:${value.uuid}`
    if (typeof value === 'function') return undefined
    return value
})

const shapeOf = (node, nodes, context) => {
    if (node.typeId === 'geom.constructor') return wearConstructorGeometry(node, nodes, context)
    const port = (getNodeType(node.typeId)?.outputs || []).find((entry) => entry.type === 'geometry')
    if (!port) return null
    const value = evaluateNodeOutput(node, port.id, context)
    return isGeometryDescriptor(value) ? value : null
}

const lampReadingOf = (lampNode, context) => {
    const vals = evaluateNodeInputs(lampNode, context)
    return {
        dimmer: Number(vals.dimmer ?? 0),
        color: String(vals.color || '#ffffff'),
        pan: Number(vals.pan ?? 0.5),
        tilt: Number(vals.tilt ?? 0.5),
        strobe: Number(vals.strobe ?? 0),
        zoom: Number(vals.zoom ?? 0.4),
    }
}

const resolveRigPayload = (node, allNodes, edges, liveRev = 0) => {
    // Use a fresh context per live DMX revision so live DMX frames propagate cleanly through wires.
    const context = liveRev > 0
        ? createNodeGraphContext({ nodes: allNodes, edges }, { now: 0 })
        : previewGraphContext(allNodes, edges)

    if (node.typeId === 'light.desk') {
        const dmxFrame = evaluateNodeOutput(node, 'dmx', context)
        const deskBus = evaluateNodeOutput(node, 'desk', context)
        const master = evaluateNodeOutput(node, 'master', context)
        const blackout = evaluateNodeOutput(node, 'blackout', context)
        const bpm = evaluateNodeOutput(node, 'bpm', context)
        const look = evaluateNodeOutput(node, 'look', context)
        const cue = evaluateNodeOutput(node, 'cue', context)
        return {
            kind: 'rig',
            typeId: node.typeId,
            mode: 'desk',
            dmxFrame,
            deskBus,
            master,
            blackout,
            bpm,
            look,
            cue,
            liveRev,
        }
    }

    if (node.typeId === 'light.apc40') {
        const inputs = evaluateNodeInputs(node, context)
        const apc = decodeApc40FromDesk(inputs.desk, { page: node?.values?.page ?? 0 })
        return {
            kind: 'rig',
            typeId: node.typeId,
            mode: 'apc40',
            apc,
            midiInConnected: inputs.midi !== undefined && inputs.midi !== null,
            liveRev,
        }
    }

    if (node.typeId === 'light.cues') {
        const inputs = evaluateNodeInputs(node, context)
        const cues = decodeCuesFromDesk(inputs.desk)
        return {
            kind: 'rig',
            typeId: node.typeId,
            mode: 'cues',
            cues,
            beatPulse: Boolean(inputs.beat),
            liveRev,
        }
    }

    if (node.typeId === 'light.decode') {
        return {
            kind: 'rig',
            typeId: node.typeId,
            mode: 'lamp',
            fixture: {
                dimmer: Number(evaluateNodeOutput(node, 'dimmer', context) ?? 0),
                color: String(evaluateNodeOutput(node, 'color', context) || '#000000'),
                pan: Number(evaluateNodeOutput(node, 'pan', context) ?? 0.5),
                tilt: Number(evaluateNodeOutput(node, 'tilt', context) ?? 0.5),
                strobe: Number(evaluateNodeOutput(node, 'strobe', context) ?? 0),
                zoom: Number(evaluateNodeOutput(node, 'zoom', context) ?? 0.4),
            },
            liveRev,
        }
    }

    if (node.typeId === 'light.lamp') {
        return {
            kind: 'rig',
            typeId: node.typeId,
            mode: 'lamp',
            fixture: lampReadingOf(node, context),
            liveRev,
        }
    }

    // geom.geo container holding child light.lamp fixtures -> live group rig preview!
    if (node.typeId === 'geom.geo') {
        const childLamps = allNodes.filter((other) => other?.parentId === node.id && other.typeId === 'light.lamp')
        if (!childLamps.length) return null
        return {
            kind: 'rig',
            typeId: node.typeId,
            mode: 'group',
            fixtures: childLamps.map((lamp) => lampReadingOf(lamp, context)),
            liveRev,
        }
    }

    return null
}

/**
 * @param node    the card's node
 * @param nodes   EVERY node the surface knows (portScopeNodes when given)
 * @param edges   the wires the surface knows
 * @param liveRev live DMX frame revision (0 when static/offline)
 * @returns { payload, fingerprint, spin } or null for a type with no preview
 */
export const resolveCardPreview = (node, { nodes = [], edges = [], liveRev = 0 } = {}) => {
    const kind = cardPreviewKind(node?.typeId)
    if (!kind) return null
    const allNodes = Array.isArray(nodes) && nodes.some((other) => other?.id === node.id)
        ? nodes
        : [...(Array.isArray(nodes) ? nodes : []), node]

    if (kind === 'rig') {
        try {
            const payload = resolveRigPayload(node, allNodes, edges, liveRev)
            if (!payload) return null
            return { payload, fingerprint: previewFingerprint(payload), spin: false }
        } catch {
            return {
                payload: { kind: 'rig', typeId: node.typeId, mode: 'lamp', fixture: { dimmer: 0, color: '#000000' } },
                fingerprint: `rig-err:${node.id}`,
                spin: false,
            }
        }
    }

    let values = {}
    let descriptor = null
    try {
        const context = previewGraphContext(allNodes, edges)
        values = evaluateNodeInputs(node, context)
        if (kind === 'shape') descriptor = shapeOf(node, allNodes, context)
    } catch {
        values = { ...(node.values || {}) }
        descriptor = null
    }

    // A Geo container holding stage lamps (and no mesh shapes) previews its live lamps!
    if (kind === 'shape' && !descriptor && node.typeId === 'geom.geo') {
        try {
            const rigPayload = resolveRigPayload(node, allNodes, edges, liveRev)
            if (rigPayload) {
                return { payload: rigPayload, fingerprint: previewFingerprint(rigPayload), spin: false }
            }
        } catch {
            // Fall through to empty shape box
        }
    }

    const payload = {
        kind,
        typeId: node.typeId,
        parentId: node.parentId || null,
        values,
        descriptor
    }
    return {
        payload,
        fingerprint: previewFingerprint(payload),
        spin: kind !== 'light' && !(kind === 'shape' && !descriptor)
    }
}
