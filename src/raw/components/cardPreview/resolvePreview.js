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

// Share ONE NodeGraphContext (and its outputCache) across every CardPreview in
// the same (nodes, edges, cacheKey, liveOutputs) tick so 30+ lamp cards inside
// a truss evaluate the upstream light.desk & port.in doorways ONCE per tick.
export const previewGraphContext = (nodes, edges, cacheKey = '', liveOutputs = null) => {
    const nodeKey = Array.isArray(nodes) ? nodes : []
    const edgeKey = Array.isArray(edges) ? edges : EMPTY_EDGES
    let byEdges = contextsByNodes.get(nodeKey)
    if (!byEdges) {
        byEdges = new WeakMap()
        contextsByNodes.set(nodeKey, byEdges)
    }
    const existing = byEdges.get(edgeKey)
    if (existing && existing.cacheKey === cacheKey && existing.liveOutputs === liveOutputs) {
        return existing.context
    }
    const context = createNodeGraphContext(
        { nodes: nodeKey, edges: edgeKey },
        { now: 0, ...(liveOutputs ? { liveOutputs } : {}) }
    )
    byEdges.set(edgeKey, { cacheKey, liveOutputs, context })
    return context
}

export const previewFingerprint = (payload) => JSON.stringify(payload, (key, value) => {
    if (value && typeof value === 'object' && value.isTexture) return `texture:${value.uuid}`
    if (typeof value === 'function') return undefined
    if (key === 'liveRev' || key === 'liveKey') return undefined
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
        universe: Number(lampNode?.values?.universe || 0),
    }
}

// Compact rig-point summary for light.desk canvas & fast fingerprinting.
const summarizeDeskPoints = (dmxFrame, allNodes) => {
    if (!dmxFrame || !dmxFrame.universes) return null
    // Count active universes so fingerprint stays tiny & exact when DMX changes.
    const decNodes = allNodes.filter((n) => n?.typeId === 'light.decode')
    return {
        hasGraphRig: decNodes.length > 0,
        dmxRev: dmxFrame.rev || 0,
    }
}

// The lamps the desk card draws: this project's own patched Fixture Decode nodes, in patch order
// (universe, then address). Never a fixed rig from one venue (audit 12-21, N10948).
export const deskRigPoints = (allNodes) => (allNodes || [])
    .filter((n) => n?.typeId === 'light.decode'
        && n.values?.profile && Number(n.values?.universe) > 0 && Number(n.values?.address) > 0)
    .map((n) => ({ profile: String(n.values.profile), universe: Number(n.values.universe), address: Number(n.values.address) }))
    .sort((a, b) => (a.universe - b.universe) || (a.address - b.address))

const resolveRigPayload = (node, allNodes, edges, liveKey = '', liveOutputs = null) => {
    const context = previewGraphContext(allNodes, edges, String(liveKey || ''), liveOutputs)

    if (node.typeId === 'light.desk') {
        const dmxFrame = evaluateNodeOutput(node, 'dmx', context)
        const deskBus = evaluateNodeOutput(node, 'desk', context)
        const master = evaluateNodeOutput(node, 'master', context)
        const blackout = evaluateNodeOutput(node, 'blackout', context)
        const bpm = evaluateNodeOutput(node, 'bpm', context)
        const look = evaluateNodeOutput(node, 'look', context)
        const cue = evaluateNodeOutput(node, 'cue', context)
        const output = deskBus?.summary?.output || null
        const fx = deskBus?.summary?.fx || null
        return {
            kind: 'rig',
            typeId: node.typeId,
            mode: 'desk',
            dmxFrame,
            deskMeta: summarizeDeskPoints(dmxFrame, allNodes),
            rigPoints: deskRigPoints(allNodes),
            outputEnabled: Boolean(output?.enabled),
            outputConnected: Boolean(output?.connected),
            fxEnabled: Boolean(fx?.enabled),
            fxMode: String(fx?.mode || ''),
            master,
            blackout,
            bpm,
            look,
            cue,
        }
    }

    if (node.typeId === 'light.apc40') {
        const inputs = evaluateNodeInputs(node, context)
        const apc = decodeApc40FromDesk(inputs.desk, {
            page: node?.values?.page ?? 0,
            midiTrigger: inputs.midi,
        })
        return {
            kind: 'rig',
            typeId: node.typeId,
            mode: 'apc40',
            apc: {
                connected: apc.connected,
                pad: apc.pad,
                page: apc.page,
                totalPages: apc.totalPages,
                look: apc.look,
                maps: apc.maps,
                midiActive: apc.midiActive,
                counts: {
                    kn: Number(apc.counts?.kn) || 0,
                    grp: Number(apc.counts?.grp) || 0,
                    hit: Number(apc.counts?.hit) || 0,
                },
                activePad: apc.activePad ? { id: apc.activePad.id, slot: apc.activePad.slot } : null,
                activeLookId: apc.activeLookId,
                pagePads: apc.pagePads.map((p) => ({
                    row: p.row,
                    column: p.column,
                    id: p.id,
                    slot: p.slot,
                    brightness: p.brightness,
                })),
                blackout: apc.blackout,
            },
        }
    }

    if (node.typeId === 'light.cues') {
        const inputs = evaluateNodeInputs(node, context)
        const cues = decodeCuesFromDesk(inputs.desk)
        const list = Array.isArray(cues.list) ? cues.list : []
        const curIdx = Math.max(0, (cues.standbyIndex || 1) - 1)
        const start = Math.max(0, Math.min(Math.max(0, list.length - 4), curIdx - 1))
        const rows = list.slice(start, start + 4).map((c) => ({
            index: c.index,
            name: c.name,
            lookId: c.lookId,
            fade: c.fade,
        }))
        return {
            kind: 'rig',
            typeId: node.typeId,
            mode: 'cues',
            cues: {
                connected: cues.connected,
                index: cues.index,
                activeIndex: cues.activeIndex,
                standbyIndex: cues.standbyIndex,
                count: cues.count,
                look: cues.look,
                layer: cues.layer,
                status: cues.status,
                progress: cues.progress,
                running: cues.running,
                fading: cues.fading,
                fxEnabled: Boolean(cues.fx?.enabled),
                fxMode: String(cues.fx?.mode || ''),
                chaseEnabled: Boolean(cues.chase?.enabled),
                rows,
            },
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
        }
    }

    if (node.typeId === 'light.lamp') {
        return {
            kind: 'rig',
            typeId: node.typeId,
            mode: 'lamp',
            fixture: lampReadingOf(node, context),
        }
    }

    // geom.geo container holding child light.lamp fixtures -> live group rig preview!
    if (node.typeId === 'signal.beat') {
        const read = (port) => { try { return evaluateNodeOutput(node, port, context) } catch { return undefined } }
        const bpm = Number(read('bpm'))
        const beat = Number(read('beat'))
        return {
            kind: 'rig',
            typeId: node.typeId,
            mode: 'beat',
            // no tempo read and none set: null, drawn as a dash, never an invented 120
            bpm: Number.isFinite(bpm) && bpm > 0 ? Math.round(bpm) : (Number(node?.values?.bpm) > 0 ? Number(node.values.bpm) : null),
            beat: Number.isFinite(beat) ? Math.max(0, Math.floor(beat)) % 4 : 0,
        }
    }

    if (node.typeId === 'view.slider') {
        const vals = evaluateNodeInputs(node, context)
        const min = Number.isFinite(Number(vals.min)) ? Number(vals.min) : 0
        const max = Number.isFinite(Number(vals.max)) && Number(vals.max) !== min ? Number(vals.max) : min + 1
        let value = Number(liveOutputs?.get?.(`${node.id}:value`))
        if (!Number.isFinite(value)) { try { value = Number(evaluateNodeOutput(node, 'value', context)) } catch { value = NaN } }
        if (!Number.isFinite(value)) value = Number(node?.values?.value)
        if (!Number.isFinite(value)) value = min
        return {
            kind: 'rig',
            typeId: node.typeId,
            mode: 'fader',
            value,
            level: Math.min(1, Math.max(0, (value - min) / (max - min))),
        }
    }

    if (node.typeId === 'geom.geo' || node.typeId === 'world.room') {
        // The lamps a group or a room holds, and the fixture decoders (the
        // full map wires each fixture through a Decode: same reading, live).
        const children = allNodes.filter((other) => other?.parentId === node.id)
        const fixtures = []
        const universeSet = new Set()
        for (const child of children) {
            if (child.typeId === 'light.lamp') {
                fixtures.push(lampReadingOf(child, context))
            } else if (child.typeId === 'light.decode') {
                const out = (port, fallback) => { try { return evaluateNodeOutput(child, port, context) ?? fallback } catch { return fallback } }
                fixtures.push({
                    dimmer: Number(out('dimmer', 0)), color: String(out('color', '#000000') || '#000000'),
                    pan: Number(out('pan', 0.5)), tilt: Number(out('tilt', 0.5)),
                    strobe: Number(out('strobe', 0)), zoom: Number(out('zoom', 0.4)),
                })
            } else continue
            if (Number(child?.values?.universe)) universeSet.add(Number(child.values.universe))
        }
        if (fixtures.length) {
            return {
                kind: 'rig',
                typeId: node.typeId,
                mode: 'group',
                universes: [...universeSet].sort((a, b) => a - b).map((u) => `U${u}`).join('-'),
                fixtures,
            }
        }
        // No light inside: the group shows what it holds, small: its pictures,
        // colours and look cards (owner N10532, a mood board you can see).
        // Image cards first (a poster is the group's cover), then look pictures.
        const pictures = []
        const lookPictures = []
        const swatches = []
        for (const child of children) {
            if (child.typeId === 'view.image' && (child.values?.src || child.assetRef)) pictures.push(child.values?.src || child.assetRef)
            else if (child.typeId === 'view.text' && child.values?.picture) lookPictures.push(child.values.picture)
            else if (child.typeId === 'value.color' && typeof child.values?.value === 'string') swatches.push(child.values.value)
        }
        pictures.push(...lookPictures)
        if (!pictures.length && !swatches.length) return null
        return {
            kind: 'rig',
            typeId: node.typeId,
            mode: 'mosaic',
            pictures: pictures.slice(0, 12),
            swatches: swatches.slice(0, 12),
            counts: { pictures: pictures.length, colours: swatches.length, inside: children.length },
        }
    }

    return null
}

/**
 * @param node        the card's node
 * @param nodes       EVERY node the surface knows (portScopeNodes when given)
 * @param edges       the wires the surface knows
 * @param liveRev     live revision/sync key (string or number)
 * @param liveOutputs optional liveOutputs Map from RawEditor (so slider drag updates live!)
 * @returns { payload, fingerprint, spin } or null for a type with no preview
 */
export const resolveCardPreview = (node, { nodes = [], edges = [], liveRev = '', liveOutputs = null } = {}) => {
    const kind = cardPreviewKind(node?.typeId)
    if (!kind || kind === 'image' || kind === 'swatch') return null
    const allNodes = Array.isArray(nodes) && nodes.some((other) => other?.id === node.id)
        ? nodes
        : [...(Array.isArray(nodes) ? nodes : []), node]

    if (kind === 'rig') {
        try {
            const payload = resolveRigPayload(node, allNodes, edges, liveRev, liveOutputs)
            if (!payload) return null
            // Exclude raw 512-byte DMX universe arrays from JSON.stringify; deskMeta.dmxRev tracks changes cleanly.
            const fpTarget = payload.mode === 'desk'
                ? { ...payload, dmxFrame: payload.dmxFrame ? { ok: true, rev: payload.dmxFrame.rev, blackout: payload.dmxFrame.blackout } : null }
                : payload
            return { payload, fingerprint: previewFingerprint(fpTarget), spin: false }
        } catch {
            return {
                payload: { kind: 'rig', typeId: node.typeId, mode: 'lamp', fixture: { dimmer: 0, color: '#000000' } },
                fingerprint: `rig-err:${node.id}`,
                spin: false,
            }
        }
    }

    let values
    let descriptor = null
    try {
        const context = previewGraphContext(allNodes, edges, '', liveOutputs)
        values = evaluateNodeInputs(node, context)
        if (kind === 'shape') descriptor = shapeOf(node, allNodes, context)
    } catch {
        values = { ...(node.values || {}) }
        descriptor = null
    }

    // A Geo container holding stage lamps (and no mesh shapes) previews its live lamps!
    if (kind === 'shape' && !descriptor && node.typeId === 'geom.geo') {
        try {
            const rigPayload = resolveRigPayload(node, allNodes, edges, liveRev, liveOutputs)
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
