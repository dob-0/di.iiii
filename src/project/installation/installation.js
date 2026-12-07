import { ADDON_PREFIX, BUILT_IN_KINDS, THING_GROUPS, groupLabel, parseFindRule, slugOf } from './kinds.js'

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
// A machine away for less than this and back (a reloaded page, a writer
// hand-over) did not join: it keeps its joined time (S6 of #1430).
export const REJOIN_AFTER_MS = 2 * 60 * 1000

// The line at the top of an installation canvas (the approved design's intro).
export const INSTALLATION_INTRO = 'Every machine that runs di is a node with everything it has. Plug something in and it appears; start di on another machine and its node appears. Wire any thing to any thing that fits.'
// The band a fit leaves free for it, in screen px: the intro ends at 8 + three
// 18 px lines = 62, and the fit adds its own 24 px pad (openingView.js
// OPENING_PAD), so 54 starts the cards 16 px under the text. It was 76: 38 px
// of empty band, and the laptop fit at 97 % (11.8 px text, round 3c of #1430).
export const INTRO_INSET = 54
export const isInstallationNode = (node) => INSTALLATION_TYPES.has(node?.typeId)
// Cards drawn as an installation card (rows under headings, the pink eyebrow):
// the installation's own nodes and a kind add-on.
// A picture operator on a canvas that holds an installation is a "visual"
// (the approved design): its ports in the installation's words.
const VISUAL_PORT_WORDS = { a: 'picture in', sound: 'reacts to sound', out: 'out' }
export const VISUAL_EYEBROW = 'visual'
// A visual's ports that are stored but not run yet: the card says so on the port.
export const VISUAL_STORED_ONLY = new Set(['sound'])
export const visualPorts = (ports = []) => ports.map((port) => (VISUAL_PORT_WORDS[port.id] ? { ...port, label: VISUAL_PORT_WORDS[port.id] } : port))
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
// How many things on the canvas a kind add-on's rule found, by its id.
export const foundByKind = (nodes = []) => {
    const count = new Map()
    for (const node of nodes) {
        for (const port of node?.values?.portDefs || []) {
            if (port.kind && !port.gone) count.set(port.kind, (count.get(port.kind) || 0) + 1)
        }
    }
    return count
}
// "How to find it", as the card says it: a rule a machine's list is checked
// against and what it found, or plainly that nothing looks for it.
export const findRowText = (find, found = 0) => {
    const rule = parseFindRule(find)
    if (!rule) return `${String(find || '').trim() || 'not set'} · no machine looks for it yet`
    return `${rule.kind ? `${rule.kind} ` : ''}${rule.pattern} · ${found ? `${found} found` : 'none found yet'}`
}
export const kindCardRows = (node, found = null) => {
    if (node?.typeId !== KIND_TYPE) return null
    const values = node.values || {}
    const addOnId = `${ADDON_PREFIX}${slugOf(values.name)}`
    return KIND_ROWS.map(([id, label], row) => {
        const value = String(values[id] ?? '').trim()
        const shown = id === 'group' && value ? groupLabel(value)
            : id === 'find' ? findRowText(value, found?.get?.(addOnId) || 0)
                : value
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

// A thing's port id is the thing as its machine lists it: the kind the machine
// lists it as and its id there (`usb:1209:0001`; a MIDI port is listed twice,
// in and out, with one id, so the id alone is not enough). Never the kind it is
// DRAWN as: a kind add-on that matches it, or its new name, would change the id
// and cut every wire on it (X1 of the second review of #1430). For a thing an
// add-on does not match this is the id it always had, so stored wires stay.
const listedKind = (device) => (/^[a-z][a-z0-9-]{0,47}$/.test(String(device?.kind || '')) ? String(device.kind) : 'thing')
const thingPortId = (kind, id) => `${kind}:${id}`.slice(0, 200)
// The device id a stored port names: its own field, or (a port stored before
// 2026-12-06) what follows its kind in its id.
const portDeviceId = (port) => (port?.deviceId != null ? String(port.deviceId)
    : port?.kind && String(port.id).startsWith(`${port.kind}:`) ? String(port.id).slice(port.kind.length + 1) : null)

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
    const rank = (port) => (port.fold ? 1000 : port.group ? (order.get(port.group) ?? 99) : -1)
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
export const buildThingPorts = (devices = [], previous = [], { now = Date.now(), network = false, kinds = BUILT_IN_KINDS, wired = null, renamed = null } = {}) => {
    const before = new Map((previous || []).map((port) => [port.id, port]))
    // Ports stored under an add-on's id (`addon-glow-wall:1209:0001`, before
    // 2026-12-06), by the device id they name: moved to the thing's own id.
    const legacy = new Map()
    for (const port of previous || []) {
        if (port?.deviceKind || !String(port?.kind || '').startsWith(ADDON_PREFIX)) continue
        const deviceId = portDeviceId(port)
        if (deviceId != null && !legacy.has(deviceId)) legacy.set(deviceId, port)
    }
    const moved = new Set()
    const seen = new Set()
    const ports = []
    // A page reads a camera, mic or speaker under an id its own browser makes
    // up (enumerateDevices ids are salted per browser profile): the same camera
    // read by another page, once that page writes the machines, came back under
    // another id, "new", and its old port went grey with its wires (S6 of #1430:
    // the pictures changed with which page was elected). A thing no port has by
    // its id is the not-listed-now port of the same kind and name: it keeps that
    // port, its time and its wires.
    const listedIds = new Set((devices || []).filter(Boolean).map((device) => thingPortId(listedKind(device), String(device.id ?? device.label ?? ''))))
    const sameThing = (deviceKind, label) => (previous || []).find((port) => port && !port.gone && !listedIds.has(port.id) && !moved.has(port.id)
        && port.deviceKind === deviceKind && port.label === label)
    for (const device of devices || []) {
        if (!device) continue
        // Every listed thing is drawn: a kind nobody registered sits under "Other".
        const kind = kinds.resolve(device)
        if (kind.network !== network) continue
        const deviceKind = listedKind(device)
        const deviceId = String(device.id ?? device.label ?? '')
        let id = thingPortId(deviceKind, deviceId)
        if (seen.has(id)) continue
        const twin = before.has(id) ? null : sameThing(deviceKind, String(device.label || kind.label).slice(0, 60))
        if (twin) {
            moved.add(twin.id)
            id = twin.id
        }
        seen.add(id)
        let old = before.get(id)
        const stored = legacy.get(deviceId)
        if (!old && stored && stored.id !== id && !moved.has(stored.id)) {
            old = stored
            moved.add(stored.id)
            renamed?.set(stored.id, id)
        }
        ports.push({
            id,
            dir: kind.side,
            type: kind.carries || 'any',
            label: String(device.label || kind.label).slice(0, 60),
            kind: kind.id,
            group: kind.group,
            deviceKind,
            deviceId: twin ? twin.deviceId : deviceId,
            // A thing an add-on matched names that kind: "Demo LED board · Glow wall".
            detail: [kind.matched ? kind.label : null, thingDetail(device) || null].filter(Boolean).join(' · '),
            // Plugged back in after it was gone: new again.
            addedAt: old && !old.gone ? old.addedAt : now,
            gone: false
        })
    }
    // A thing that is gone keeps its port while a wire holds it (greyed until it
    // returns); with no wire it goes, so cards do not grow without end.
    for (const old of previous || []) {
        if (!seen.has(old.id) && !moved.has(old.id) && (!wired || wired.has(old.id))) ports.push({ ...old, gone: true })
    }
    return layoutRows(ports)
}

/**
 * A long card folds: its wired and new things, then the first others up to
 * `max`, and one "N more" row that opens it ("show fewer" folds it again).
 * Drawing only: the document keeps every row.
 */
export const FOLD_AFTER = 6
export const FOLD_ROW_ID = 'fold'
export const foldThings = (node, wiredIds = new Set(), { open = false, max = FOLD_AFTER, lookedAt = 0 } = {}) => {
    if (node?.typeId !== MACHINE_TYPE) return node
    const things = node.values?.portDefs || []
    if (things.length <= max + 2) return node
    const fold = (label, shown) => {
        const row = { id: FOLD_ROW_ID, dir: 'none', type: 'string', label, kind: null, group: null, detail: '', addedAt: 0, gone: false, fold: true }
        return { ...node, values: { ...node.values, ...layoutRows([...shown, row]) } }
    }
    if (open) return fold('show fewer', things)
    const keep = new Set(things.filter((port) => wiredIds.has(port.id) || isNewThing(port, lookedAt)).map((port) => port.id))
    for (const port of things) {
        if (keep.size >= max) break
        keep.add(port.id)
    }
    const shown = things.filter((port) => keep.has(port.id))
    if (shown.length === things.length) return node
    return fold(`${things.length - shown.length} more`, shown)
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
export const installationSyncOps = ({ nodes = [], machines = [], edges = null, kinds = BUILT_IN_KINDS, now = Date.now(), place = null, createNode, start = false, relocateNetwork = false }) => {
    const byId = new Map(nodes.map((node) => [node.id, node]))
    // The ports each node has a wire on (null = not known: keep every gone port).
    const wiredOf = (nodeId) => (edges ? new Set(edges.flatMap((edge) => [
        edge.fromNodeId === nodeId ? edge.fromPort : null,
        edge.toNodeId === nodeId ? edge.toPort : null
    ]).filter(Boolean)) : null)
    const hasInstallation = nodes.some((node) => node.typeId === MACHINE_TYPE)
    if (!hasInstallation && !start) return []
    const ops = []
    const edgeOps = []
    // A wire stored on a port id that moved (portDeviceId above) follows it.
    const moveWires = (nodeId, renamed) => {
        if (!renamed.size || !edges) return
        for (const edge of edges) {
            const patch = {}
            if (edge.fromNodeId === nodeId && renamed.has(edge.fromPort)) patch.fromPort = renamed.get(edge.fromPort)
            if (edge.toNodeId === nodeId && renamed.has(edge.toPort)) patch.toPort = renamed.get(edge.toPort)
            if (Object.keys(patch).length) edgeOps.push({ type: 'updateEdge', payload: { edgeId: edge.id, patch } })
        }
    }
    const linked = new Set()
    let slot = 0
    // `probe`: the card as it will be drawn, so the place knows its height.
    const nextPlace = (rows, width, typeId = MACHINE_TYPE) => (place
        ? place(slot++, { rows: rows.rowCount, width, probe: { typeId, values: { cardSize: { w: width, h: 1 }, ...rows } } })
        : { x: 40, y: 40 + 360 * slot++ })
    for (const machine of machines) {
        if (!machine?.id) continue
        const id = machineNodeId(machine.id)
        linked.add(id)
        const existing = byId.get(id)
        const renamed = new Map()
        const rows = buildThingPorts(machine.devices, existing?.values?.portDefs, { now: existing || !start ? now : 0, kinds, wired: wiredOf(id), renamed })
        moveWires(id, renamed)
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
                    // Placed by di: it flows with the screen until a person moves it.
                    autoPlaced: true,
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
        // A machine that comes back is a machine that joined, unless it was
        // only away for a moment (REJOIN_AFTER_MS).
        if (existing.values?.online === false) {
            const brief = now - (Number(existing.values?.offlineAt) || 0) < REJOIN_AFTER_MS
            Object.assign(patch, { online: true, joinedAt: brief ? (Number(existing.values?.joinedAt) || 0) : now })
        }
        const label = machine.name && machine.name !== existing.label ? machine.name : undefined
        if (Object.keys(patch).length || label) {
            ops.push({ type: 'updateNode', payload: { nodeId: id, patch: { ...(label ? { label } : {}), values: patch } } })
        }
    }
    for (const node of nodes) {
        if (node.typeId !== MACHINE_TYPE || linked.has(node.id) || node.values?.online === false) continue
        ops.push({ type: 'updateNode', payload: { nodeId: node.id, patch: { values: { online: false, offlineAt: now } } } })
    }
    // Things on the network with no di on them (NDI streams, light nodes): one node.
    const found = []
    for (const machine of machines) {
        for (const device of machine?.devices || []) if (device && kinds.resolve(device).network) found.push(device)
    }
    const network = byId.get(NETWORK_NODE_ID)
    if (found.length || network) {
        const renamed = new Map()
        const rows = buildThingPorts(found, network?.values?.portDefs, { now: network || !start ? now : 0, network: true, kinds, wired: wiredOf(NETWORK_NODE_ID), renamed })
        moveWires(NETWORK_NODE_ID, renamed)
        if (!network) {
            const at = nextPlace(rows, 260, NETWORK_TYPE)
            const node = createNode(NETWORK_TYPE, {
                id: NETWORK_NODE_ID,
                label: 'Found on the network',
                graphX: at.x,
                graphY: at.y,
                values: { autoPlaced: true, cardSize: { w: 260, h: 1 }, ...rows }
            })
            if (node) ops.push({ type: 'createNode', payload: { node: { ...node, id: NETWORK_NODE_ID } } })
        } else {
            // Machines first in reading order: a machine that joins takes the
            // network node's slot and the node di placed moves to the next one
            // (round 5 of #1430). One a person moved stays.
            const patch = {}
            if (relocateNetwork && network.values?.autoPlaced) {
                const at = nextPlace(rows, network.values?.cardSize?.w || 260, NETWORK_TYPE)
                if (at.x !== network.graphX || at.y !== network.graphY) Object.assign(patch, { graphX: at.x, graphY: at.y })
            }
            if (!sameRows(network.values, rows)) patch.values = rows
            if (Object.keys(patch).length) ops.push({ type: 'updateNode', payload: { nodeId: NETWORK_NODE_ID, patch } })
        }
    }
    // Ports first, then the wires that follow them.
    return [...ops, ...edgeOps]
}

// A device node added by hand (by kind, or by its address): one port, its kind's.
export const deviceNodeValues = (kindId, address = '', kinds = BUILT_IN_KINDS) => {
    const kind = kinds.get(kindId)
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
export const installationEyebrow = (node, now = Date.now(), notAnswering = null) => {
    if (node?.typeId === NETWORK_TYPE) return 'network · no di on it'
    if (node?.typeId === DEVICE_TYPE) {
        const address = String(node.values?.address || '').trim()
        // Saved with the space; no machine looks for an address yet (said, not hidden).
        return address ? `by address · ${address} · not looked for yet` : 'by address · type its address'
    }
    if (node?.typeId === KIND_TYPE) return String(node.values?.name || '').trim() ? 'kind add-on' : 'kind add-on · type its name'
    if (node?.typeId !== MACHINE_TYPE) return null
    // The sync light's rule first (answering.js, round 7h of #1430): the card
    // says "not answering" at the moment the light does, and keeps saying it
    // while the light does, after the presence let go of the machine too.
    if (notAnswering?.has?.(node.values?.machineId)) return 'machine · not answering'
    if (node.values?.online === false) return 'machine · not linked now'
    const joinedAt = Number(node.values?.joinedAt) || 0
    if (joinedAt && now - joinedAt < JOINED_FOR_MS) return `machine · joined ${ago(now - joinedAt)}`
    return 'machine'
}
export const isJoinedRecently = (node, now = Date.now(), notAnswering = null) => node?.typeId === MACHINE_TYPE
    && node.values?.online !== false
    && !notAnswering?.has?.(node.values?.machineId)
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
    // Nothing runs a wire until a machine reports it: say what is true.
    return { state: 'saved', reason: 'not running yet', gone: false }
}

/**
 * Who writes the machines into the shared document: ONE page, so pages on
 * several machines never race (online flags flipping, a node made twice,
 * clocks that disagree). Every page with the installation open says so in its
 * presence (`marker` in its projects); the one with the smallest peer id is the
 * writer. A page the server does not list yet is not the writer.
 *
 * Only LIVE pages are in the election: a page that was reloaded or closed stays
 * listed by the server for up to 30 s (hub PEER_TTL_MS), and while its id sorted
 * first nobody wrote (round 3b of #1430). A page beats every 5 s; one not heard
 * for PEER_LIVE_MS (two beats and a margin) is out. Times are the server's own
 * `seenAt` (one clock), measured against the freshest peer in the same answer.
 */
export const PEER_LIVE_MS = 12_000
export const installationMarker = (projectId) => `installation:${projectId || 'local'}`
export const isInstallationWriter = (peers = [], selfPeerId, marker) => {
    const listed = (peers || []).filter((peer) => peer?.peerId && Array.isArray(peer.projects) && peer.projects.includes(marker))
    const newest = Math.max(0, ...listed.map((peer) => (Number.isFinite(peer.seenAt) ? peer.seenAt : 0)))
    const open = listed.filter((peer) => !Number.isFinite(peer.seenAt) || newest - peer.seenAt <= PEER_LIVE_MS)
    if (!selfPeerId || !open.some((peer) => peer.peerId === selfPeerId)) return false
    return open.map((peer) => peer.peerId).sort()[0] === selfPeerId
}

// The installation's right-click entries belong on a canvas that holds the
// installation, or an empty one where it can start; never on a show's canvas.
export const showsInstallationMenu = (nodes = []) => nodes.some(isInstallationNode) || nodes.every(isInstallationCardNode)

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
// `notAnswering`: machine ids the sync light says are not answering (one rule,
// answering.js): not counted, so the count agrees with the light and the card.
export const installationCount = (nodes = [], selfMachineId = null, notAnswering = null) => {
    // Machines linked now. `others`: all but this one, the number the SHARED
    // badge counts (the machines linked to this one), so the two agree (N6).
    const machines = nodes.filter((node) => node.typeId === MACHINE_TYPE && node.values?.online !== false && !notAnswering?.has?.(node.values?.machineId))
    const self = selfMachineId ? machines.some((node) => node.id === machineNodeId(selfMachineId)) : false
    const things = nodes
        .filter(isInstallationNode)
        .reduce((sum, node) => sum + (node.values?.portDefs || []).filter((port) => !port.gone && port.kind).length, 0)
    return { machines: machines.length, others: machines.length - (self ? 1 : 0), self, things }
}
// The top bar's words for it: "this + 2 machines" when this machine is one.
// One wording at every width (review #3 of #1430, N6): every machine on the
// canvas, this one included; the tooltip says how many are linked (the SHARED
// WITH light's number: the machines linked to this one, round 5 of #1430).
export const installationCountText = ({ machines }) => `${machines} machine${machines === 1 ? '' : 's'}`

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
    // The thing as its machine listed it, never the kind the panel draws it as.
    const end = (node, port) => ({ machine: node.values.machineId, kind: port.deviceKind || port.kind, id: portDeviceId(port) ?? port.id })
    return [{ id: edge.id, arrangement: edge.arrangement || FIRST_ARRANGEMENT, from: end(from, a), to: end(to, b) }]
})
