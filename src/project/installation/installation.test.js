import { describe, expect, it } from 'vitest'
import { arePortsCompatible, createNode, getNodeInputs, getNodeOutputs } from '../nodeRegistry.js'
import { normalizeProjectEdge } from '../../shared/projectSchema.js'
import { forgetKind, getKind, kindsInGroup, registerKind, syncDocumentKinds } from './kinds.js'
import {
    MACHINE_TYPE, NETWORK_NODE_ID, buildThingPorts, deviceNodeValues, edgeInArrangement, installationCount,
    installationEyebrow, installationSyncOps, installationWireStatus, isNewThing, listArrangements, machineNodeId,
    machineWires, nextArrangementId
} from './installation.js'

// Made-up machines only (no real names): Machine A sees, Machine B shows.
const machineA = { id: 'machine-a', name: 'Machine A', devices: [
    { kind: 'camera', id: '/dev/v4l/by-id/cam-one', label: 'Camera one', width: 1920, height: 1080 },
    { kind: 'mic', id: 'mic-1', label: 'Mic in' },
    { kind: 'speaker', id: 'out-1', label: 'Speakers' },
    { kind: 'ndi', id: 'NDI one', label: 'Video from another app' }
] }
const machineB = { id: 'machine-b', name: 'Machine B', devices: [
    { kind: 'gpu', id: 'gpu0', label: 'Graphics card' },
    { kind: 'screen', id: 'HDMI-A-1', label: 'Screen one', width: 1920, height: 1080 }
] }

const applyOps = (nodes, ops) => {
    const out = new Map(nodes.map((node) => [node.id, node]))
    for (const op of ops) {
        if (op.type === 'createNode') out.set(op.payload.node.id, op.payload.node)
        if (op.type === 'updateNode') {
            const node = out.get(op.payload.nodeId)
            out.set(node.id, { ...node, ...(op.payload.patch.label ? { label: op.payload.patch.label } : {}), values: { ...node.values, ...op.payload.patch.values } })
        }
    }
    return [...out.values()]
}

describe('installation kinds', () => {
    it('knows devices only through kinds, the built-in ones included', () => {
        expect(getKind('camera')).toMatchObject({ group: 'sees', side: 'out', carries: 'picture' })
        expect(getKind('screen')).toMatchObject({ group: 'shows', side: 'in', carries: 'picture' })
        expect(getKind('made-up-unknown')).toBeNull()
        expect(registerKind({ label: '', group: 'sees', side: 'out' })).toBeNull()
        expect(registerKind({ label: 'X', group: 'nowhere', side: 'out' })).toBeNull()
    })

    it('a made-up kind registered by an add-on appears in its group, gets a port and wires', () => {
        const kind = registerKind({ id: 'glow-wall', label: 'Glow wall', group: 'shows', side: 'in', carries: 'picture', find: 'by address', source: 'test' })
        expect(kindsInGroup('shows').map((k) => k.id)).toContain('glow-wall')
        const rows = buildThingPorts([{ kind: 'glow-wall', id: 'wall-1', label: 'Glow wall' }])
        const port = rows.portDefs.find((p) => p.kind === 'glow-wall')
        expect(port).toMatchObject({ dir: 'in', type: 'picture', group: 'shows' })
        // Machine A's camera (picture, out) fits it; a sound out does not.
        expect(arePortsCompatible(getKind('camera').carries, port.type)).toBe(true)
        expect(arePortsCompatible(getKind('mic').carries, port.type)).toBe(false)
        // A brand-new carrier fits only itself.
        registerKind({ id: 'scent-out', label: 'Scent', group: 'senses', side: 'out', carries: 'scent' })
        expect(arePortsCompatible('scent', 'scent')).toBe(true)
        expect(arePortsCompatible('scent', 'picture')).toBe(false)
        forgetKind('glow-wall')
        forgetKind('scent-out')
        expect(getKind('glow-wall')).toBeNull()
    })

    it('a Kind node on the canvas is an add-on: registered while it is there, forgotten when it goes', () => {
        const node = { id: 'k1', typeId: 'machine.kind', values: { name: 'Fog ring', group: 'lights', side: 'in', fits: 'light', find: 'by address' } }
        expect(syncDocumentKinds([node])).toEqual(['addon-fog-ring'])
        expect(getKind('addon-fog-ring')).toMatchObject({ group: 'lights', side: 'in', carries: 'light', source: 'k1' })
        expect(syncDocumentKinds([])).toEqual([])
        expect(getKind('addon-fog-ring')).toBeNull()
    })
})

describe('machine nodes', () => {
    it('groups every thing under its heading, each port on its own row', () => {
        const rows = buildThingPorts(machineA.devices, [], { now: 5 })
        expect(rows.headings.map((h) => h.label)).toEqual(['Sees', 'Hears', 'Plays'])
        expect(rows.portDefs.map((p) => [p.label, p.dir, p.row])).toEqual([
            ['Camera one', 'out', 1], ['Mic in', 'out', 3], ['Speakers', 'in', 5]
        ])
        expect(rows.portDefs[0].detail).toBe('1920×1080')
        // The network thing is not on the machine's card: it is on Found on the network.
        expect(rows.portDefs.some((p) => p.kind === 'ndi')).toBe(false)
        expect(rows.rowCount).toBe(6)
    })

    it('an unplugged thing keeps its port, marked gone, until it returns', () => {
        const first = buildThingPorts(machineA.devices, [], { now: 5 })
        const gone = buildThingPorts(machineA.devices.slice(1), first.portDefs, { now: 9 })
        expect(gone.portDefs.find((p) => p.label === 'Camera one')).toMatchObject({ gone: true, addedAt: 5 })
        const back = buildThingPorts(machineA.devices, gone.portDefs, { now: 12 })
        expect(back.portDefs.find((p) => p.label === 'Camera one')).toMatchObject({ gone: false })
    })

    it('a show canvas never grows machines; "Every machine" places them all, a later one is marked joined', () => {
        expect(installationSyncOps({ nodes: [], machines: [machineA], createNode })).toEqual([])
        const startOps = installationSyncOps({ nodes: [], machines: [machineA, machineB], createNode, start: true, now: 100 })
        let nodes = applyOps([], startOps)
        expect(nodes.map((n) => n.id).sort()).toEqual([NETWORK_NODE_ID, machineNodeId('machine-a'), machineNodeId('machine-b')].sort())
        const a = nodes.find((n) => n.id === machineNodeId('machine-a'))
        expect(a.typeId).toBe(MACHINE_TYPE)
        expect(getNodeOutputs(a).map((p) => p.label)).toEqual(['Camera one', 'Mic in'])
        expect(getNodeInputs(a).map((p) => p.label)).toEqual(['Speakers'])
        expect(installationEyebrow(a, 200)).toBe('machine')
        // Nothing is "new" on the first look.
        expect(a.values.portDefs.some((p) => isNewThing(p, 50))).toBe(false)
        // Nothing changed: no ops.
        expect(installationSyncOps({ nodes, machines: [machineA, machineB], createNode, now: 150 })).toEqual([])
        // Machine C joins.
        const machineC = { id: 'machine-c', name: 'Machine C', devices: [{ kind: 'camera', id: 'cam-c', label: 'Webcam' }] }
        nodes = applyOps(nodes, installationSyncOps({ nodes, machines: [machineA, machineB, machineC], createNode, now: 1000 }))
        const c = nodes.find((n) => n.id === machineNodeId('machine-c'))
        expect(installationEyebrow(c, 1000 + 60000)).toBe('machine · joined 1 min ago')
        expect(c.values.portDefs.every((p) => isNewThing(p, 500))).toBe(true)
        // Machine B leaves: its node stays, not linked.
        nodes = applyOps(nodes, installationSyncOps({ nodes, machines: [machineA, machineC], createNode, now: 2000 }))
        expect(installationEyebrow(nodes.find((n) => n.id === machineNodeId('machine-b')))).toBe('machine · not linked now')
        expect(installationCount(nodes)).toEqual({ machines: 3, things: 7 })
    })

    it('a device added by its address has its kind port and an Address input', () => {
        const values = deviceNodeValues('light-node', '10.0.0.9')
        const node = { id: 'd1', typeId: 'machine.device', label: 'Light node', values }
        expect(getNodeInputs(node).map((p) => p.id)).toEqual(['address', 'thing'])
        expect(installationEyebrow(node)).toBe('by address · 10.0.0.9')
    })
})

describe('wires', () => {
    const nodes = applyOps([], installationSyncOps({ nodes: [], machines: [machineA, machineB], createNode, start: true, now: 1 }))
    const byId = new Map(nodes.map((n) => [n.id, n]))
    const a = byId.get(machineNodeId('machine-a'))
    const b = byId.get(machineNodeId('machine-b'))
    const cam = a.values.portDefs.find((p) => p.kind === 'camera')
    const screen = b.values.portDefs.find((p) => p.kind === 'screen')
    const edge = { id: 'e1', fromNodeId: a.id, fromPort: cam.id, toNodeId: b.id, toPort: screen.id }

    it('is stored in the project with its arrangement', () => {
        expect(normalizeProjectEdge({ ...edge, arrangement: 'Arrangement 2' })).toMatchObject({ arrangement: 'Arrangement 2' })
        expect(normalizeProjectEdge(edge)).not.toHaveProperty('arrangement')
    })

    it('shows in its own arrangement only; other wires show in every one', () => {
        const tagged = { ...edge, arrangement: 'Arrangement 2' }
        expect(edgeInArrangement(edge, byId, '')).toBe(true)
        expect(edgeInArrangement(edge, byId, 'Arrangement 2')).toBe(false)
        expect(edgeInArrangement(tagged, byId, 'Arrangement 2')).toBe(true)
        const plain = { id: 'p', fromNodeId: 'x', fromPort: 'out', toNodeId: 'y', toPort: 'in' }
        expect(edgeInArrangement(plain, byId, 'Arrangement 2')).toBe(true)
        const ids = listArrangements([tagged])
        expect(ids).toEqual(['', 'Arrangement 2'])
        expect(nextArrangementId(ids)).toBe('Arrangement 3')
    })

    it('says its status: starting, live as the machine reports, failed with the reason', () => {
        expect(installationWireStatus(edge, byId)).toMatchObject({ state: 'starting', reason: 'waiting for Machine A' })
        const live = new Map(byId)
        live.set(b.id, { ...b, values: { ...b.values, wires: { e1: { state: 'live', reason: '30 fps' } } } })
        expect(installationWireStatus(edge, live)).toMatchObject({ state: 'live', reason: '30 fps' })
        const unplugged = new Map(byId)
        unplugged.set(a.id, { ...a, values: { ...a.values, portDefs: a.values.portDefs.map((p) => (p.id === cam.id ? { ...p, gone: true } : p)) } })
        expect(installationWireStatus(edge, unplugged)).toMatchObject({ state: 'failed', reason: 'Camera one is unplugged', gone: true })
        expect(installationWireStatus({ id: 'p', fromNodeId: 'x', toNodeId: 'y' }, byId)).toBeNull()
    })

    it('hands each machine its wire in the shape it runs (serverXR/src/machines/wires.js)', () => {
        expect(machineWires([edge], byId)).toEqual([{
            id: 'e1', arrangement: '',
            from: { machine: 'machine-a', kind: 'camera', id: '/dev/v4l/by-id/cam-one' },
            to: { machine: 'machine-b', kind: 'screen', id: 'HDMI-A-1' }
        }])
    })
})
