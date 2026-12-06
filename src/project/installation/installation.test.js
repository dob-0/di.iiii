import { describe, expect, it } from 'vitest'
import { arePortsCompatible, createNode, getNodeInputs, getNodeOutputs } from '../nodeRegistry.js'
import { normalizeProjectEdge } from '../../shared/projectSchema.js'
import { createKindBook, documentKinds, getKind, makeKind, parseFindRule } from './kinds.js'
import {
    MACHINE_TYPE, NETWORK_NODE_ID, buildThingPorts, deviceNodeValues, edgeInArrangement, installationCount,
    installationEyebrow, installationSyncOps, installationWireStatus, isNewThing, listArrangements, machineNodeId,
    machineWires, nextArrangementId, foundByKind, kindCardRows, isInstallationWriter, installationMarker, showsInstallationMenu, foldThings,
    PEER_LIVE_MS, installationCountText, REJOIN_AFTER_MS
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
        expect(makeKind({ label: '', group: 'sees', side: 'out' })).toBeNull()
        expect(makeKind({ label: 'X', group: 'nowhere', side: 'out' })).toBeNull()
    })

    it('a kind nobody registered is drawn under "Other", with its own name and a port (never dropped)', () => {
        const rows = buildThingPorts([{ kind: 'dmx-dongle', id: 'dongle-1', label: 'Demo DMX dongle' }], [], { now: 5 })
        expect(rows.headings.map((h) => h.label)).toEqual(['Other'])
        expect(rows.portDefs).toHaveLength(1)
        expect(rows.portDefs[0]).toMatchObject({ label: 'Demo DMX dongle', kind: 'dmx-dongle', group: 'other', dir: 'out', type: 'data' })
        // ...and it reaches the machine's node through the same sync.
        const ops = installationSyncOps({ nodes: [], machines: [{ id: 'm-x', name: 'Machine X', devices: [{ kind: 'tablet', id: 't1', label: 'Demo tablet' }] }], start: true, createNode: (typeId, init) => ({ ...init, typeId }) })
        expect(ops[0].payload.node.values.portDefs.map((p) => p.label)).toEqual(['Demo tablet'])
    })

    it('a made-up kind added by an add-on appears in its group, gets a port and wires; never "any"', () => {
        const kinds = createKindBook(documentKinds([{ id: 'k0', typeId: 'machine.kind', values: { name: 'Glow wall', group: 'shows', side: 'in', fits: 'picture' } }]))
        expect(kinds.inGroup('shows').map((k) => k.id)).toContain('addon-glow-wall')
        const rows = buildThingPorts([{ kind: 'addon-glow-wall', id: 'wall-1', label: 'Glow wall' }], [], { kinds })
        const port = rows.portDefs.find((p) => p.kind === 'addon-glow-wall')
        expect(port).toMatchObject({ dir: 'in', type: 'picture', group: 'shows' })
        // Machine A's camera (picture, out) fits it; a sound out does not.
        expect(arePortsCompatible(getKind('camera').carries, port.type)).toBe(true)
        expect(arePortsCompatible(getKind('mic').carries, port.type)).toBe(false)
        // A brand-new carrier fits only itself; "any" is never a carrier.
        expect(makeKind({ label: 'Scent', group: 'senses', side: 'out', carries: 'scent' }).carries).toBe('scent')
        expect(arePortsCompatible('scent', 'picture')).toBe(false)
        expect(makeKind({ label: 'All', group: 'senses', side: 'out', carries: 'any' }).carries).toBe('data')
    })

    it('each document has its own add-ons; reading them changes nothing global', () => {
        const node = { id: 'k1', typeId: 'machine.kind', values: { name: 'Fog ring', group: 'lights', side: 'in', fits: 'light', find: 'by address' } }
        const one = createKindBook(documentKinds([node]))
        const two = createKindBook(documentKinds([]))
        expect(one.get('addon-fog-ring')).toMatchObject({ group: 'lights', side: 'in', carries: 'light', source: 'k1' })
        expect(two.get('addon-fog-ring')).toBeNull()
        expect(getKind('addon-fog-ring')).toBeNull()
    })

    it('"How to find it" is a rule a machine’s list is checked against: a matching thing is drawn as the add-on', () => {
        expect(parseFindRule('by address')).toBeNull()
        expect(parseFindRule('')).toBeNull()
        const rule = parseFindRule('usb 1209:*')
        expect(rule).toMatchObject({ kind: 'usb', pattern: '1209:*' })
        expect(rule.test({ kind: 'usb', id: '1209:0001', label: 'Demo LED board' })).toBe(true)
        expect(rule.test({ kind: 'usb', id: '1234:0001', label: 'Demo key' })).toBe(false)
        expect(rule.test({ kind: 'camera', id: '1209:0001' })).toBe(false)
        const kindNode = { id: 'k2', typeId: 'machine.kind', values: { name: 'Glow wall', group: 'shows', side: 'in', fits: 'picture', find: 'usb 1209:*' } }
        const kinds = createKindBook(documentKinds([kindNode]))
        const machine = { id: 'm-c', name: 'Machine C', devices: [{ kind: 'usb', id: '1209:0001', label: 'Demo LED board' }, { kind: 'usb', id: '1234:0001', label: 'Demo key' }] }
        const ops = installationSyncOps({ nodes: [], machines: [machine], kinds, start: true, createNode: (typeId, init) => ({ ...init, typeId }) })
        const ports = ops[0].payload.node.values.portDefs
        expect(ports.map((p) => [p.label, p.kind, p.dir, p.type])).toEqual([
            ['Demo LED board', 'addon-glow-wall', 'in', 'picture'],
            ['Demo key', 'usb', 'out', 'data']
        ])
        // The kind card says what its rule found, or plainly that nothing looks.
        const card = (find, nodes) => kindCardRows({ ...kindNode, values: { ...kindNode.values, find } }, foundByKind(nodes)).find((row) => row.id === 'find').detail
        expect(card('usb 1209:*', [{ values: { portDefs: ports } }])).toBe('usb 1209:* · 1 found')
        expect(card('usb 9999:*', [])).toBe('usb 9999:* · none found yet')
        expect(card('by address', [])).toBe('by address · no machine looks for it yet')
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
        // The count is of machines linked now (it agrees with the shared badge).
        expect(installationCount(nodes)).toMatchObject({ machines: 2, things: 7 })
    })

    it('a device added by its address has its kind port and an Address input', () => {
        const values = deviceNodeValues('light-node', '10.0.0.9')
        const node = { id: 'd1', typeId: 'machine.device', label: 'Light node', values }
        expect(getNodeInputs(node).map((p) => p.id)).toEqual(['address', 'thing'])
        expect(installationEyebrow(node)).toBe('by address · 10.0.0.9 · not looked for yet')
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
        // Nothing runs it yet: it says so, never "starting" forever.
        expect(installationWireStatus(edge, byId)).toMatchObject({ state: 'saved', reason: 'not running yet' })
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

describe('one writer, its own canvas, honest rows', () => {
    it('only the page with the smallest peer id among those with the installation open writes', () => {
        const marker = installationMarker('p1')
        const peers = [
            { peerId: 'tab-b', projects: [marker] },
            { peerId: 'tab-a', projects: [marker] },
            { peerId: 'tab-0', projects: ['another-project'] },
            { peerId: 'machine-c-tab', projects: null }
        ]
        expect(isInstallationWriter(peers, 'tab-a', marker)).toBe(true)
        expect(isInstallationWriter(peers, 'tab-b', marker)).toBe(false)
        // Not listed by the server yet: not the writer (it may not know the others).
        expect(isInstallationWriter(peers, 'tab-new', marker)).toBe(false)
        expect(isInstallationWriter([], 'tab-a', marker)).toBe(false)
    })

    it('the right-click entries are on an installation canvas or an empty one, never a show desk', () => {
        expect(showsInstallationMenu([])).toBe(true)
        expect(showsInstallationMenu([{ typeId: 'machine.node' }, { typeId: 'top.level' }])).toBe(true)
        expect(showsInstallationMenu([{ typeId: 'machine.kind' }])).toBe(true)
        expect(showsInstallationMenu([{ typeId: 'top.level' }, { typeId: 'view.desk' }])).toBe(false)
    })

    it('a thing plugged back in is new again; a gone thing with no wire leaves the card', () => {
        const first = buildThingPorts([{ kind: 'camera', id: 'cam', label: 'Webcam' }, { kind: 'mic', id: 'mic', label: 'Mic' }], [], { now: 10 })
        const unplugged = buildThingPorts([], first.portDefs, { now: 20, wired: new Set(['camera:cam']) })
        expect(unplugged.portDefs.map((p) => [p.id, p.gone])).toEqual([['camera:cam', true]])
        const back = buildThingPorts([{ kind: 'camera', id: 'cam', label: 'Webcam' }], unplugged.portDefs, { now: 30 })
        expect(back.portDefs[0]).toMatchObject({ gone: false, addedAt: 30 })
    })
})

describe('a long card folds', () => {
    it('shows 6 (wired ones always) and "N more"; open shows all and "show fewer"', () => {
        const devices = Array.from({ length: 18 }, (_, i) => ({ kind: 'usb', id: `demo-${i}`, label: `Demo thing ${i}` }))
        const node = { id: 'machine-a', typeId: MACHINE_TYPE, values: buildThingPorts(devices, [], { now: 1 }) }
        const folded = foldThings(node, new Set(['usb:demo-17']), { lookedAt: 5 })
        const labels = folded.values.portDefs.map((p) => p.label)
        expect(labels).toHaveLength(7)
        expect(labels).toContain('Demo thing 17')
        expect(labels[labels.length - 1]).toBe('12 more')
        const open = foldThings(node, new Set(), { open: true, lookedAt: 5 })
        expect(open.values.portDefs).toHaveLength(19)
        expect(open.values.portDefs[18].label).toBe('show fewer')
        expect(foldThings({ ...node, values: buildThingPorts(devices.slice(0, 8), [], { now: 1 }) }, new Set(), { lookedAt: 5 })).toEqual({ ...node, values: buildThingPorts(devices.slice(0, 8), [], { now: 1 }) })
    })
})

describe('a thing keeps its port whatever kind it is drawn as (X1 of review 1430b)', () => {
    const board = { kind: 'usb', id: '1209:0001', label: 'Demo LED board' }
    const machineC = { id: 'm-c', name: 'Machine C', devices: [board, { kind: 'usb', id: '1234:0001', label: 'Demo key' }] }
    const kindNode = (name) => ({ id: 'k9', typeId: 'machine.kind', values: { name, group: 'shows', side: 'in', fits: 'data', find: 'usb 1209:*' } })
    const bookOf = (name) => createKindBook(name ? documentKinds([kindNode(name)]) : [])
    const sync = (nodes, kinds, edges = []) => installationSyncOps({ nodes, machines: [machineC], edges, kinds, start: !nodes.length, now: 7, createNode })
    const boardPort = (nodes) => nodes.find((n) => n.id === machineNodeId('m-c')).values.portDefs.find((p) => p.label === 'Demo LED board')

    it('the port id is the thing as its machine lists it: adding or renaming a kind add-on never changes it', () => {
        let nodes = applyOps([], sync([], bookOf(null)))
        const before = boardPort(nodes)
        expect(before).toMatchObject({ id: 'usb:1209:0001', kind: 'usb', deviceKind: 'usb', deviceId: '1209:0001' })
        const edge = { id: 'w1', fromNodeId: 'other', fromPort: 'out', toNodeId: machineNodeId('m-c'), toPort: before.id }
        nodes = applyOps(nodes, sync(nodes, bookOf('Glow wall'), [edge]))
        expect(boardPort(nodes)).toMatchObject({ id: before.id, kind: 'addon-glow-wall', dir: 'in', gone: false })
        nodes = applyOps(nodes, sync(nodes, bookOf('Light wall'), [edge]))
        expect(boardPort(nodes)).toMatchObject({ id: before.id, kind: 'addon-light-wall' })
        // No second, gone copy of the board, and the wire is not "no such thing".
        expect(nodes.find((n) => n.id === machineNodeId('m-c')).values.portDefs.filter((p) => p.deviceId === '1209:0001')).toHaveLength(1)
        expect(installationWireStatus(edge, new Map(nodes.map((n) => [n.id, n])))).toMatchObject({ state: 'saved' })
    })

    it('a matched row shows its kind as detail ("Demo LED board · Glow wall")', () => {
        const nodes = applyOps([], sync([], bookOf('Glow wall')))
        const port = boardPort(nodes)
        expect(`${port.label} · ${port.detail}`).toBe('Demo LED board · Glow wall')
        // A thing drawn as its own kind gets no such word.
        expect(nodes[0].values.portDefs.find((p) => p.label === 'Demo key').detail).toBe('')
    })

    it('a wire stored on an old "<add-on>:<device>" port id is moved to the new id (updateEdge), no gone port left', () => {
        const old = { id: 'addon-glow-wall:1209:0001', dir: 'in', type: 'data', label: 'Demo LED board', kind: 'addon-glow-wall', group: 'shows', detail: '', addedAt: 3, gone: false, row: 1 }
        const stored = { id: machineNodeId('m-c'), typeId: MACHINE_TYPE, label: 'Machine C', values: { machineId: 'm-c', online: true, portDefs: [old], headings: [] } }
        const edge = { id: 'w2', fromNodeId: 'other', fromPort: 'out', toNodeId: stored.id, toPort: old.id }
        const ops = sync([stored], bookOf('Light wall'), [edge])
        expect(ops).toContainEqual({ type: 'updateEdge', payload: { edgeId: 'w2', patch: { toPort: 'usb:1209:0001' } } })
        const ports = applyOps([stored], ops)[0].values.portDefs
        expect(ports.filter((p) => p.gone)).toEqual([])
        expect(ports.find((p) => p.id === 'usb:1209:0001')).toMatchObject({ addedAt: 3 })
    })

    it('a machine runs its wire as the thing it listed, whatever kind the panel draws it as', () => {
        const nodes = applyOps([], sync([], bookOf('Glow wall')))
        const byId = new Map(nodes.map((n) => [n.id, n]))
        const c = byId.get(machineNodeId('m-c'))
        const key = c.values.portDefs.find((p) => p.label === 'Demo key')
        const wire = { id: 'w3', fromNodeId: c.id, fromPort: key.id, toNodeId: c.id, toPort: boardPort(nodes).id }
        expect(machineWires([wire], byId)[0]).toMatchObject({ from: { kind: 'usb', id: '1234:0001' }, to: { kind: 'usb', id: '1209:0001' } })
    })
})

describe('a thing of a kind no code knows can be wired (X2 of review 1430b)', () => {
    it('its machine says side and carrier per thing; data and out when it says nothing', () => {
        const rows = buildThingPorts([
            { kind: 'glow-ring', id: 'r1', label: 'Demo ring', side: 'in', carries: 'light' },
            { kind: 'odd-box', id: 'b1', label: 'Demo box', side: 'in' },
            { kind: 'odd-box', id: 'b2', label: 'Demo box two', side: 'sideways', carries: 'any' }
        ], [])
        expect(rows.portDefs.map((p) => [p.label, p.dir, p.type, p.group])).toEqual([
            ['Demo ring', 'in', 'light', 'other'], ['Demo box', 'in', 'data', 'other'], ['Demo box two', 'out', 'data', 'other']
        ])
        // A receiving thing nobody registered takes a data wire from a USB device.
        expect(arePortsCompatible(getKind('usb').carries, rows.portDefs[1].type)).toBe(true)
    })

    it('a data wire may end on a generic in-port: "Data in", by kind or by address', () => {
        expect(getKind('data-in')).toMatchObject({ side: 'in', carries: 'data', group: 'controls' })
        const values = deviceNodeValues('data-in', '10.0.0.7')
        const node = { id: 'd9', typeId: 'machine.device', label: 'Data in', values }
        expect(getNodeInputs(node).map((p) => [p.id, p.type])).toEqual([['address', 'string'], ['thing', 'data']])
        const unknownOut = buildThingPorts([{ kind: 'odd-box', id: 'b3', label: 'Demo box' }], []).portDefs[0]
        expect(arePortsCompatible(unknownOut.type, 'data')).toBe(true)
    })
})

describe('round 3b of #1430', () => {
    it('a page that stopped beating is out of the writer election (the reload gap)', () => {
        const marker = installationMarker('p1')
        const at = 1_000_000
        // The page before the reload: smallest id, last heard 20 s ago. The new page beats now.
        const peers = [
            { peerId: 'tab-a-old', projects: [marker], seenAt: at - 20_000 },
            { peerId: 'tab-b-new', projects: [marker], seenAt: at }
        ]
        expect(isInstallationWriter(peers, 'tab-b-new', marker)).toBe(true)
        expect(isInstallationWriter(peers, 'tab-a-old', marker)).toBe(false)
        // Within two beats it is still live and still writes: one writer, never two.
        const fresh = [{ ...peers[0], seenAt: at - PEER_LIVE_MS + 1 }, peers[1]]
        expect(isInstallationWriter(fresh, 'tab-a-old', marker)).toBe(true)
        expect(isInstallationWriter(fresh, 'tab-b-new', marker)).toBe(false)
    })
    it('the machine count says this machine and the others, the number the SHARED badge counts', () => {
        const nodes = ['a', 'b', 'c'].map((id) => ({ id: `machine-${id}`, typeId: 'machine.node', values: { online: true, portDefs: [] } }))
        const totals = installationCount(nodes, 'a')
        expect(totals).toMatchObject({ machines: 3, others: 2, self: true })
        expect(installationCountText(totals)).toBe('3 machines')
        expect(installationCountText(installationCount(nodes, 'zzz'))).toBe('3 machines')
    })
})

// S6 of #1430: the pictures changed with which page wrote the machines. A
// camera read by another browser comes under another id (enumerateDevices ids
// are salted per profile); it is the same camera, not a new one.
describe("the same thing read by another page", () => {
    it("keeps its port, its time and its wire, and is not new", () => {
        const first = buildThingPorts([{ kind: "camera", id: "page-one-id", label: "Camera 1" }, { kind: "mic", id: "m1", label: "Microphone 1" }], [], { now: 5 })
        const cam = first.portDefs.find((port) => port.deviceKind === "camera")
        const again = buildThingPorts([{ kind: "camera", id: "page-two-id", label: "Camera 1" }, { kind: "mic", id: "m2", label: "Microphone 1" }], first.portDefs, { now: 99, wired: new Set([cam.id]) })
        const line = again.portDefs.map((port) => `${port.label}:${port.id === cam.id || port.deviceKind === "mic" ? "same" : "other"}:${port.addedAt}:${port.gone ? "gone" : "here"}`).join(" ")
        expect(line).toBe("Camera 1:same:5:here Microphone 1:same:5:here")
    })
    it("two cameras of one name stay two", () => {
        const first = buildThingPorts([{ kind: "camera", id: "a", label: "USB Camera" }, { kind: "camera", id: "b", label: "USB Camera" }], [], { now: 5 })
        const again = buildThingPorts([{ kind: "camera", id: "c", label: "USB Camera" }, { kind: "camera", id: "d", label: "USB Camera" }], first.portDefs, { now: 99 })
        expect(again.portDefs.map((port) => `${port.id}:${port.addedAt}`)).toEqual(first.portDefs.map((port) => `${port.id}:5`))
    })
})

// S6 of #1430: a machine away for a moment (a reloaded page, a writer
// hand-over) did not join; one away for longer did.
describe("a machine away for a moment", () => {
    const make = (typeId, init) => ({ ...init, typeId })
    const startNodes = () => applyOps([], installationSyncOps({ nodes: [], machines: [machineA, machineB], createNode: make, start: true, now: 100 }))
    const awayAndBack = (gone) => {
        let nodes = startNodes()
        nodes = applyOps(nodes, installationSyncOps({ nodes, machines: [machineA], createNode: make, now: 1000 }))
        const away = nodes.find((n) => n.id === machineNodeId("machine-b"))
        nodes = applyOps(nodes, installationSyncOps({ nodes, machines: [machineA, machineB], createNode: make, now: 1000 + gone }))
        const back = nodes.find((n) => n.id === machineNodeId("machine-b"))
        return `${away.values.online}:${away.values.offlineAt} -> ${back.values.online}:${back.values.joinedAt}`
    }
    it("keeps its joined time when back within REJOIN_AFTER_MS", () => {
        expect(awayAndBack(5000)).toBe("false:1000 -> true:0")
    })
    it("joined again when away longer", () => {
        expect(awayAndBack(REJOIN_AFTER_MS + 1)).toBe(`false:1000 -> true:${1000 + REJOIN_AFTER_MS + 1}`)
    })
})
