import { getKind, THING_GROUPS, groupLabel } from './kinds.js'

// The installation on the canvas: every machine linked into the space is a
// node with everything it has, grouped by kind, each thing with a port (out on
// the right, in on the left). Wires are the canvas's own edges, so they are
// stored in the project, `di follow` carries them and opening the space puts
// them back. Nothing here names a device: it reads kinds (kinds.js).

export const MACHINE_TYPE = 'machine.node'
export const NETWORK_TYPE = 'network.found'
export const DEVICE_TYPE = 'machine.device'
export const KIND_TYPE = 'machine.kind'
export const INSTALLATION_TYPES = new Set([MACHINE_TYPE, NETWORK_TYPE, DEVICE_TYPE])
export const NETWORK_NODE_ID = 'network-found'
export const MACHINE_CARD_WIDTH = 300
// How long a machine that joined is marked "joined …".
export const JOINED_FOR_MS = 15 * 60 * 1000

// The line at the top of an installation canvas (the approved design's intro).
export const INSTALLATION_INTRO = 'Every machine that runs di is a node with everything it has. Plug something in and it appears; start di on another machine and its node appears. Wire any thing to any thing that fits.'
// The band a fit leaves free for it, in screen px (three 18 px lines + air).
export const INTRO_INSET = 76
export const isInstallationNode = (node) => INSTALLATION_TYPES.has(node?.typeId)
// Cards drawn as an installation card (rows under headings, the pink eyebrow):
// the installation's own nodes and a kind add-on.
export const isInstallationCardNode = (node) => isInstallationNode(node) || node?.typeId === KIND_TYPE

// A kind add-on's card says what it is: its name as the title, then one named
// row per setting with its value. Settings are typed in its sheet, not wired,
// so its rows carry no port dot.
const KIND_ROWS = [
    ['name', 'Name'],
    ['group', 'Group'],
    ['side', 'Side'],
    ['fits', 'Fits'],
    ['find', 'How to find it']
]
export const KIND_CARD_WIDTH = 260
export const kindCardRows = (node) => {
    if (node?.typeId !== KIND_TYPE) return null
    const values = node.values || {}
    return KIND_ROWS.map(([id, label], row) => {
        const value = String(values[id] ?? '').trim()
        const shown = id === 'group' && value ? groupLabel(value) : value
        return { id, dir: 'none', type: 'string', label, kind: null, group: null, detail: shown || '—', addedAt: 0, gone: false, row }
    })
}
export const installationTitle = (node) => (node?.typeId === KIND_TYPE ? String(node.values?.name || '').trim() || null : null)

// Wide enough for its longest row (label + detail at ~7.4 px a character, 13 px
// type), never narrower than the design's 300 or wider than 460.
export const cardWidthFor = (portDefs = []) => {
    const longest = portDefs.reduce((max, port) => Math.max(max, String(port.label || '').length + 6
        + (port.detail ? String(port.detail).length + 2 : 0)), 0)
    return Math.max(MACHINE_CARD_WIDTH, Math.min(460, Math.round(24 + longest * 7.4)))
}
export const machineNodeId = (machineId) => `machine-${String(machineId).replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 80)}`

const thingPortId = (kind, id) => `${kind}:${id}`.slice(0, 200)

const thingDetail = (device) => [
    Number.isFinite(device.width) && Number.isFinite(device.height) ? `${device.width}×${device.height}` : null,
    device.detail || null
].filter(Boolean).join(' · ')

// Rows of a card: a heading per group, then its things, in group order. Every
// port carries its own row so the wires land where the row is drawn
// (cardGeometry.js reads `row`, RawGraphSurface draws it).
export const layoutRows = (ports) => {
    const order = new Map(THING_GROUPS.map((group, index) => [group.id, index]))
    // A port with no group (a device's Address) comes first; an unknown group last.
    const rank = (port) => (port.group ? (order.get(port.group) ?? 99) : -1)
    const sorted = ports
        .map((port, index) => ({ port, index }))
        .sort((a, b) => (rank(a.port) - rank(b.port)) || (a.index - b.index))
        .map(({ port }) => port)
    const headings = []
    const out = []
    let row = 0
    let group = null
    for (const port of sorted) {
        if (port.group !== group) {
            group = port.group
            // A port with no group (a device's Address) sits under no heading.
            if (group) {
                headings.push({ row, label: groupLabel(group) })
                row += 1
            }
        }
        out.push({ ...port, row })
        row += 1
    }
    return { portDefs: out, headings, rowCount: row }
}

/**
 * The ports of a machine's card from what it lists now. A thing that was there
 * before and is gone now keeps its port, marked gone, so its wires stay (greyed)
 * until it returns.
 */
export const buildThingPorts = (devices = [], previous = [], { now = Date.now(), network = false } = {}) => {
    const before = new Map((previous || []).map((port) => [port.id, port]))
    const seen = new Set()
    const ports = []
    for (const device of devices || []) {
        const kind = getKind(device?.kind)
        if (!kind || kind.network !== network) continue
        const id = thingPortId(kind.id, device.id ?? device.label ?? '')
        if (seen.has(id)) continue
        seen.add(id)
        const old = before.get(id)
        ports.push({
            id,
            dir: kind.side,
            type: kind.carries || 'any',
            label: String(device.label || kind.label).slice(0, 60),
            kind: kind.id,
            group: kind.group,
            detail: thingDetail(device),
            addedAt: old && !old.gone ? old.addedAt : (old?.addedAt ?? now),
            gone: false
        })
    }
    for (const old of previous || []) {
        if (!seen.has(old.id)) ports.push({ ...old, gone: true })
    }
    return layoutRows(ports)
}

const sameRows = (a, b) => JSON.stringify(a?.portDefs || []) === JSON.stringify(b?.portDefs || [])
    && JSON.stringify(a?.headings || []) === JSON.stringify(b?.headings || [])

/**
 * The ops that bring the canvas in line with the machines this space can see.
 * Only on a canvas that already has the installation (one machine node made by
 * "Every machine in this space"): a show's canvas never grows machine nodes by
 * itself.
 * @returns {Array<object>} project ops (createNode / updateNode)
 */
export const installationSyncOps = ({ nodes = [], machines = [], now = Date.now(), place = null, createNode, start = false }) => {
    const byId = new Map(nodes.map((node) => [node.id, node]))
    const hasInstallation = nodes.some((node) => node.typeId === MACHINE_TYPE)
    if (!hasInstallation && !start) return []
    const ops = []
    const linked = new Set()
    let slot = 0
    const nextPlace = (rows, width) => (place ? place(slot++, { rows: rows.rowCount, width }) : { x: 40, y: 40 + 360 * slot++ })
    for (const machine of machines) {
        if (!machine?.id) continue
        const id = machineNodeId(machine.id)
        linked.add(id)
        const existing = byId.get(id)
        const rows = buildThingPorts(machine.devices, existing?.values?.portDefs, { now: existing || !start ? now : 0 })
        if (!existing) {
            const width = cardWidthFor(rows.portDefs)
            const at = nextPlace(rows, width)
            const node = createNode(MACHINE_TYPE, {
                id,
                label: machine.name || 'Machine',
                graphX: at.x,
                graphY: at.y,
                values: {
                    machineId: machine.id,
                    online: true,
                    joinedAt: start ? 0 : now,
                    cardSize: { w: width, h: 1 },
                    ...rows
                }
            })
            if (node) ops.push({ type: 'createNode', payload: { node: { ...node, id } } })
            continue
        }
        const patch = {}
        if (!sameRows(existing.values, rows)) {
            Object.assign(patch, rows)
            const width = cardWidthFor(rows.portDefs)
            if (width > (existing.values?.cardSize?.w || 0)) patch.cardSize = { w: width, h: 1 }
        }
        // A machine that comes back is a machine that joined.
        if (existing.values?.online === false) Object.assign(patch, { online: true, joinedAt: now })
        const label = machine.name && machine.name !== existing.label ? machine.name : undefined
        if (Object.keys(patch).length || label) {
            ops.push({ type: 'updateNode', payload: { nodeId: id, patch: { ...(label ? { label } : {}), values: patch } } })
        }
    }
    for (const node of nodes) {
        if (node.typeId !== MACHINE_TYPE || linked.has(node.id) || node.values?.online === false) continue
        ops.push({ type: 'updateNode', payload: { nodeId: node.id, patch: { values: { online: false } } } })
    }
    // Things on the network with no di on them (NDI streams, light nodes): one node.
    const found = []
    for (const machine of machines) {
        for (const device of machine?.devices || []) if (getKind(device?.kind)?.network) found.push(device)
    }
    const network = byId.get(NETWORK_NODE_ID)
    if (found.length || network) {
        const rows = buildThingPorts(found, network?.values?.portDefs, { now: network || !start ? now : 0, network: true })
        if (!network) {
            const at = nextPlace(rows, 260)
            const node = createNode(NETWORK_TYPE, {
                id: NETWORK_NODE_ID,
                label: 'Found on the network',
                graphX: at.x,
                graphY: at.y,
                values: { cardSize: { w: 260, h: 1 }, ...rows }
            })
            if (node) ops.push({ type: 'createNode', payload: { node: { ...node, id: NETWORK_NODE_ID } } })
        } else if (!sameRows(network.values, rows)) {
            ops.push({ type: 'updateNode', payload: { nodeId: NETWORK_NODE_ID, patch: { values: rows } } })
        }
    }
    return ops
}

// A device node added by hand (by kind, or by its address): one port, its kind's.
export const deviceNodeValues = (kindId, address = '') => {
    const kind = getKind(kindId)
    if (!kind) return null
    const port = { id: 'thing', dir: kind.side, type: kind.carries || 'any', label: kind.label, kind: kind.id, group: kind.group, detail: '', addedAt: 0, gone: false }
    // Its address is typed (or wired) into its one input that is not a thing.
    const where = { id: 'address', dir: 'in', type: 'string', label: 'Address', group: null, detail: '', addedAt: 0, gone: false, default: '' }
    const rows = layoutRows([where, port])
    return { kind: kind.id, address, cardSize: { w: 260, h: 1 }, ...rows }
}

const ago = (ms) => {
    const minutes = Math.max(0, Math.round(ms / 60000))
    return minutes < 1 ? 'just now' : `${minutes} min ago`
}

// The pink line above a card's name.
export const installationEyebrow = (node, now = Date.now()) => {
    if (node?.typeId === NETWORK_TYPE) return 'network · no di on it'
    if (node?.typeId === DEVICE_TYPE) {
        const address = String(node.values?.address || '').trim()
        return address ? `by address · ${address}` : 'by address · type its address'
    }
    if (node?.typeId === KIND_TYPE) return String(node.values?.name || '').trim() ? 'kind add-on' : 'kind add-on · type its name'
    if (node?.typeId !== MACHINE_TYPE) return null
    if (node.values?.online === false) return 'machine · not linked now'
    const joinedAt = Number(node.values?.joinedAt) || 0
    if (joinedAt && now - joinedAt < JOINED_FOR_MS) return `machine · joined ${ago(now - joinedAt)}`
    return 'machine'
}
export const isJoinedRecently = (node, now = Date.now()) => node?.typeId === MACHINE_TYPE
    && node.values?.online !== false
    && Number(node.values?.joinedAt) > 0
    && now - Number(node.values.joinedAt) < JOINED_FOR_MS

// "new": plugged in since you last looked at this canvas.
export const isNewThing = (port, lookedAt) => !port?.gone && Number(port?.addedAt) > 0 && Number(port.addedAt) > lookedAt

const portOf = (node, portId) => (node?.values?.portDefs || []).find((port) => port.id === portId) || null

/**
 * What a wire is doing, for wires that touch the installation; null otherwise.
 * live / starting / failed + the reason. A machine reports a wire it runs in its
 * own node's values.wires[edgeId] = { state, reason }.
 */
export const installationWireStatus = (edge, nodesById) => {
    const from = nodesById.get(edge.fromNodeId)
    const to = nodesById.get(edge.toNodeId)
    if (!isInstallationNode(from) && !isInstallationNode(to)) return null
    for (const [node, portId] of [[from, edge.fromPort], [to, edge.toPort]]) {
        if (!isInstallationNode(node)) continue
        const port = portOf(node, portId)
        if (port && !port.kind) continue
        if (!port) return { state: 'failed', reason: `${node.label} has no such thing now`, gone: true }
        if (port.gone) return { state: 'failed', reason: `${port.label} is unplugged`, gone: true }
        if (node.typeId === MACHINE_TYPE && node.values?.online === false) {
            return { state: 'failed', reason: `${node.label} is not linked`, gone: true }
        }
    }
    const reported = from?.values?.wires?.[edge.id] || to?.values?.wires?.[edge.id]
    if (reported?.state === 'live' || reported?.state === 'failed' || reported?.state === 'starting') {
        return { state: reported.state, reason: String(reported.reason || ''), gone: false }
    }
    const runner = [from, to].find((node) => node?.typeId === MACHINE_TYPE)
    return { state: 'starting', reason: runner ? `waiting for ${runner.label}` : 'waiting', gone: false }
}

// Arrangements: one canvas, several ways of wiring it. A wire that touches the
// installation belongs to one arrangement (edge.arrangement; '' is the first);
// every other wire is in all of them.
export const FIRST_ARRANGEMENT = ''
export const arrangementName = (id, index) => id || `Arrangement ${index + 1}`
export const listArrangements = (edges = [], extra = []) => {
    const ids = [FIRST_ARRANGEMENT]
    for (const edge of edges) if (edge.arrangement && !ids.includes(edge.arrangement)) ids.push(edge.arrangement)
    for (const id of extra) if (id && !ids.includes(id)) ids.push(id)
    return ids
}
export const nextArrangementId = (ids) => {
    let n = ids.length + 1
    while (ids.includes(`Arrangement ${n}`)) n += 1
    return `Arrangement ${n}`
}
export const edgeInArrangement = (edge, nodesById, active = FIRST_ARRANGEMENT) => {
    if (edge.arrangement) return edge.arrangement === active
    const touches = isInstallationNode(nodesById.get(edge.fromNodeId)) || isInstallationNode(nodesById.get(edge.toNodeId))
    return !touches || active === FIRST_ARRANGEMENT
}

// "3 machines · 15 things" for the top bar.
export const installationCount = (nodes = []) => {
    const machines = nodes.filter((node) => node.typeId === MACHINE_TYPE)
    const things = nodes
        .filter(isInstallationNode)
        .reduce((sum, node) => sum + (node.values?.portDefs || []).filter((port) => !port.gone && port.kind).length, 0)
    return { machines: machines.length, things }
}

/**
 * Wires between two machines' things, in the shape each machine's serverXR runs
 * its half of (serverXR/src/machines/wires.js): { from: {machine, kind, id}, to: … }.
 */
export const machineWires = (edges = [], nodesById) => edges.flatMap((edge) => {
    const from = nodesById.get(edge.fromNodeId)
    const to = nodesById.get(edge.toNodeId)
    if (from?.typeId !== MACHINE_TYPE || to?.typeId !== MACHINE_TYPE) return []
    const a = portOf(from, edge.fromPort)
    const b = portOf(to, edge.toPort)
    if (!a || !b) return []
    const end = (node, port) => ({ machine: node.values.machineId, kind: port.kind, id: port.id.slice(port.kind.length + 1) })
    return [{ id: edge.id, arrangement: edge.arrangement || FIRST_ARRANGEMENT, from: end(from, a), to: end(to, b) }]
})
