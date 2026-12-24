import { LAMP_TYPES, MAX_CHANNELS, channelPorts, lampPorts } from './nodes/light.engine/handDmx.js'
import { generateId } from '../shared/projectSchema.js'
import { TOP_TYPE_IDS, buildTopNodeTypes } from './tops/topOperators.js'
import { VJ_DECK_TYPE, buildVjDeckNodeTypes } from './tops/vjDeck.js'
import { PROFILE_OPTIONS } from './nodes/light.mirror/lightMirrorModel.js'

// Palette provenance (SYSTEM rule 8: a quotation is named as one). Seven of the
// port, category and family colours below quote the Dracula theme's palette —
// #8be9fd cyan, #50fa7b green, #ffb86c orange, #ff79c6 pink, #bd93f9 purple,
// #ff5555 red, #f1fa8c yellow. Source: github.com/dracula/dracula-theme,
// MIT licence, © 2023 Dracula Theme; licence read 2026-10-21. The other values
// in these tables are not Dracula's. Values unchanged.

// --- Port Types ---
// Every connection wire carries one of these types.
// color is visual shorthand for the graph canvas.

export const PORT_TYPES = {
    number:   { label: 'Number',   color: '#a8d8ff' },
    vec3:     { label: 'Vector',   color: '#ffb86c' },
    color:    { label: 'Colour',    color: '#ff79c6' },
    boolean:  { label: 'Boolean',  color: '#50fa7b' },
    string:   { label: 'String',   color: '#f1fa8c' },
    geometry: { label: 'Geometry', color: '#bd93f9' },
    texture:  { label: 'Texture',  color: '#ff5555' },
    signal:   { label: 'Signal',   color: '#ffffff' },
    // Laser paths (frame v2, shared/laserFrame.cjs): what flows between laser nodes to Laser Out.
    laser:    { label: 'Laser',    color: '#39ff14' },
    // A clock (src/project/graph/beatClock.js): a Beat's tempo and phase, wired into an Oscillator.
    clock:    { label: 'Clock',    color: '#ffd166' },
    // One rig's worth of light (src/project/nodes/light.engine): what flows from Look to Patch.
    light:    { label: 'Light',    color: '#ff5fa2' },
    // Whole DMX universes, 512 channels each: Patch to DMX Universe Out, DMX Universe In to Room View.
    dmx:      { label: 'DMX',      color: '#ffb347' },
    any:      { label: 'Any',      color: '#888888' },
}

// --- Categories ---
// ONLY the colors are live. The palette groups by NODE_FAMILIES (the plain-word
// names a person reads: "bring in", "make", "the scene"), not by these — and no
// surface renders a `label` from this array. Left in place because
// getCategoryColor reads `color`; do not trust the labels, and do not add a
// user-visible one here. Checked 2026-08-19: zero consumers outside this file.

export const NODE_CATEGORIES = [
    { id: 'source',   label: 'Source',   color: '#5fa8ff' },
    { id: 'device',   label: 'Device',   color: '#50fa7b' },
    { id: 'stream',   label: 'Stream',   color: '#ffb86c' },
    { id: 'universe', label: 'Universe', color: '#bd93f9' },
    { id: 'geometry', label: 'Geometry', color: '#8be9fd' },
    { id: 'view',     label: 'View',     color: '#ff79c6' },
    { id: 'math',     label: 'Math',     color: '#f1fa8c' },
    { id: 'world',    label: 'World',    color: '#ff9e6d' },
    { id: 'agent',    label: 'Agent',    color: '#a8ff9e' },
    { id: 'custom',   label: 'Custom',   color: '#aaaaaa' },
]

export const getCategoryColor = (categoryId) =>
    NODE_CATEGORIES.find((c) => c.id === categoryId)?.color || '#aaaaaa'

// --- Families ---
// The artist-facing grouping (palette sections, card headers, outliner dots).
// Decided 2026-08-18 after the node truth audit: categories above group by
// where the code lives (value.number under "source", studio under
// "universe"), families group by what the artist is doing. Every type in
// NODE_TYPES must appear in FAMILY_BY_TYPE — nodeRegistry.test.js enforces
// both directions. Categories stay untouched underneath: search, surface
// filters and old documents keep working.

// Declaration order IS the palette's browse order. It leads with what a
// builder reaches for by the minute (make, numbers, the scene) and demotes
// session-setup hardware (bring in) — the audit's first-contact test opened
// the palette to Chat/Outliner/Webcam/MIDI with no scene atom in sight.
export const NODE_FAMILIES = [
    { id: 'make',     label: 'make',     color: '#8be9fd' },
    { id: 'numbers',  label: 'numbers',  color: '#f1fa8c' },
    { id: 'room',     label: 'the scene', color: '#bd93f9' },
    { id: 'watch',    label: 'watch',    color: '#ff79c6' },
    { id: 'bring-in', label: 'bring in', color: '#5fa8ff' },
    { id: 'send-out', label: 'send out', color: '#ffb86c' },
    { id: 'agents',   label: 'agents',   color: '#a8ff9e' },
    { id: 'picture',  label: 'pictures', color: '#50fa7b' },
]

export const FAMILY_BY_TYPE = {
    // bring in — cameras, microphones, sensors, input devices, and files.
    // A model/video/sound the person brings from their own disk belongs here,
    // with the other doors into the graph, not with the primitives Raw makes
    // out of nothing — that distinction is the whole point of the family.
    // Doorways belong with the rooms they make holes in.
    'port.in': 'room',
    'port.out': 'room',
    'geom.model': 'bring-in',
    'media.video': 'bring-in',
    'media.audio': 'bring-in',
    'source.webcam': 'bring-in',
    'source.mic': 'bring-in',
    'device.midi.in': 'bring-in',
    'device.midi.control': 'bring-in',
    'device.mesh.in': 'bring-in',
    'device.osc.in': 'bring-in',
    'device.dmx.in': 'bring-in',
    'device.dmx.universe.in': 'bring-in',
    'light.look': 'bring-in',
    'light.colour': 'make',
    'light.move': 'make',
    'light.strobe': 'make',
    'light.mix': 'make',
    'light.patch': 'make',
    'dmx.channels': 'make',
    'dmx.fixture': 'make',
    'dmx.merge': 'make',
    'light.view': 'watch',
    'device.dmx.universe.out': 'send-out',
    'light.desk': 'bring-in',
    'light.apc40': 'bring-in',
    'source.ar': 'bring-in',
    'source.insta360': 'bring-in',
    'source.stereo': 'bring-in',
    'source.realsense.d405': 'bring-in',
    'device.ptz.osc': 'bring-in',
    // make — things you conjure into the space
    'geom.cube': 'make',
    'laser.shape': 'make',
    'laser.trace': 'make',
    'laser.merge': 'make',
    // laser Phase 2 (a clock; numbers, beside Oscillator)
    'signal.beat': 'numbers',
    // music to wires: a baked beat analysis read at a time (beside Beat)
    'signal.beatgrid': 'numbers',
    'laser.file': 'bring-in',
    'laser.text': 'make',
    'geom.sphere': 'make',
    'geom.plane': 'make',
    'shape.merge': 'make',
    'geom.array': 'make',
    'geom.cylinder': 'make',
    'geom.cone': 'make',
    'geom.torus': 'make',
    'geom.line': 'make',
    'geom.circle': 'make',
    'geom.transform': 'make',
    'view.button': 'bring-in',
    'device.keyboard': 'bring-in',
    'view.slider': 'bring-in',
    'view.pad': 'bring-in',
    'device.visitor': 'bring-in',
    'device.tilt': 'bring-in',
    'geom.constructor': 'make',
    'view.text': 'make',
    'view.list': 'make',
    // Create sits with the things it makes, not with the panels it looks like.
    'view.library': 'make',
    'view.image': 'make',
    'view.qrcode': 'make',
    'view.browser': 'make',
    'node.null': 'make',
    // numbers — values, time, math: the stuff you shape and wire
    'value.number': 'numbers',
    'value.color': 'numbers',
    'value.vec3': 'numbers',
    'value.boolean': 'numbers',
    'value.string': 'numbers',
    'time': 'numbers',
    'math.op': 'numbers',
    'math.mix': 'numbers',
    'math.clamp': 'numbers',
    'logic.compare': 'numbers',
    'logic.route': 'numbers',
    'signal.lag': 'numbers',
    'value.noise': 'numbers',
    'math.range': 'numbers',
    'signal.lfo': 'numbers',
    'logic.combine': 'numbers',
    'math.extremes': 'numbers',
    'math.round': 'numbers',
    'signal.ease': 'numbers',
    'signal.counter': 'numbers',
    'signal.hold': 'numbers',
    'signal.delay': 'numbers',
    'signal.flash': 'numbers',
    'signal.timer': 'numbers',
    'signal.cue': 'numbers',
    'light.decode': 'numbers',
    'light.cues': 'numbers',
    'signal.trigger': 'numbers',
    'signal.speed': 'numbers',
    'logic.toggle': 'numbers',
    'vector.split': 'numbers',
    'vector.combine': 'numbers',
    'colour.split': 'numbers',
    'colour.combine': 'numbers',
    'vector.distance': 'numbers',
    'vector.dot': 'numbers',
    'vector.cross': 'numbers',
    'vector.direction': 'numbers',
    'vector.rotation': 'numbers',
    'vector.aim': 'numbers',
    'value.random': 'numbers',
    'colour.ramp': 'numbers',
    // the scene — light, sky, grid, scenes, desks, containers
    'world.light': 'room',
    'world.environment': 'room',
    'light.point': 'room',
    'light.lamp': 'room',
    'world.room': 'room',
    'world.camera': 'room',
    'world.background': 'room',
    'world.grid': 'room',
    'universe.world': 'room',
    'universe.space': 'room',
    'universe.desk.3d': 'room',
    'geom.geo': 'room',
    'universe.desk.2d': 'room',
    'universe.node0': 'room',
    'universe.activate': 'room',
    'universe.link': 'room',
    'studio': 'room',
    // watch — observe and inspect what is happening
    'view.outliner': 'watch',
    'view.inspector': 'watch',
    'view.timeline': 'watch',
    'view.director': 'watch',
    'stream.monitor': 'watch',
    'view.desk': 'watch',
    // send out — leave the browser: MIDI/OSC out, streams, recordings
    // Publish sits with the things that leave the browser: what this panel
    // changes is what a stranger receives, not what the graph makes.
    'view.publish': 'send-out',
    'device.dmx.out': 'send-out',
    'device.laser.out': 'send-out',
    'device.midi.out': 'send-out',
    'device.mesh.out': 'send-out',
    'device.osc.out': 'send-out',
    'stream.output': 'send-out',
    'stream.recorder': 'send-out',
    'stream.still': 'send-out',
    'stream.compositor': 'send-out',
    'stream.switcher': 'send-out',
    'stream.controller': 'send-out',
    // agents — language models and working sessions as nodes
    'agent': 'agents',
    'agent.keeper': 'agents',
    'work.agent': 'agents',
    'work.status': 'agents',
    // pictures — image operators on the GPU (src/project/tops), TouchDesigner's TOPs
    ...Object.fromEntries(TOP_TYPE_IDS.map((typeId) => [typeId, 'picture'])),
    [VJ_DECK_TYPE]: 'picture',
}

// What a card says about itself when it has no ports to draw.
//
// A card's body is nothing but port rows, so the dead-port rule has a side
// effect nobody designed: a node that correctly declares no ports gets a card
// that is visibly empty, and a list holding 23 rows looks identical to one
// holding none. This is the one line such a card can afford — the body is
// `max(inputs, outputs, 1)` rows tall, and that height is the geometry the
// wires are drawn from, so it must not grow.
//
// Returns null for types with nothing worth saying, which is most of them.
export const getNodeCardSummary = (node) => {
    if (!node) return null
    if (node.typeId === 'view.list') {
        const items = Array.isArray(node.values?.items) ? node.values.items : []
        const rows = items.filter((it) => String(it?.text || '').trim()).length
        const groups = Array.isArray(node.values?.groups) ? node.values.groups.length : 0
        if (!rows) return 'empty'
        return `${rows} row${rows === 1 ? '' : 's'} · ${groups} group${groups === 1 ? '' : 's'}`
    }
    return null
}

// What a card shows of its CONTENT, below its port rows (owner 2026-10-02:
// a List card read "7 rows · 3 groups" and a Text card read "Content" —
// you had to open every card to know what was in it). The lines sit under
// the ports, like a picture operator's picture, so no port moves and no wire
// lands anywhere new; cardGeometry.js adds their height to the card.
//
// One line per entry, each clipped to the card width, so the height is a
// pure function of the node and never of the font.
export const CARD_CONTENT_MAX_LINES = { 'view.list': 12, 'view.text': 6 }

// The one field a card shows and lets you edit in place (Enter or a
// double-click on its text). The side column keeps everything else. Both write
// node.values[key] — one value, no second copy (owner, 2026-10-05).
export const CARD_MAIN_FIELD = { 'view.text': { key: 'content', label: 'Content' } }
export const getCardMainField = (typeId) => CARD_MAIN_FIELD[typeId] || null

export const getNodeCardLines = (node, { unlimited = false } = {}) => {
    if (!node) return null
    if (node.typeId === 'view.list') {
        const max = unlimited ? Infinity : CARD_CONTENT_MAX_LINES['view.list']
        const items = (Array.isArray(node.values?.items) ? node.values.items : [])
            .filter((it) => String(it?.text || '').trim())
        if (!items.length) return null
        const declared = Array.isArray(node.values?.groups) && node.values.groups.length ? node.values.groups : ['List']
        // A row whose group was renamed away still exists — show it at the end
        // rather than lose it from the card.
        const orphans = items.filter((it) => !declared.includes(it.group))
        const sections = declared.map((group) => ({ group, rows: items.filter((it) => it.group === group) }))
        if (orphans.length) sections.push({ group: null, rows: orphans })
        const lines = []
        let shown = 0
        for (const { group, rows } of sections) {
            if (!rows.length) continue
            // A heading with no row under it reads as an empty group — only
            // start a section when at least one of its rows fits too.
            if (group !== null) {
                if (lines.length + 2 > max) break
                lines.push({ kind: 'group', text: group })
            }
            for (const row of rows) {
                if (lines.length >= max) break
                lines.push({ kind: 'row', text: String(row.text).trim() })
                shown += 1
            }
        }
        return { lines, more: items.length - shown }
    }
    if (node.typeId === 'view.text') {
        const max = unlimited ? Infinity : CARD_CONTENT_MAX_LINES['view.text']
        const text = String(node.values?.content ?? node.values?.text ?? '')
        const all = text.split('\n').map((line) => line.trim()).filter(Boolean)
        if (!all.length) return null
        return { lines: all.slice(0, max).map((line) => ({ kind: 'line', text: line })), more: Math.max(0, all.length - max) }
    }
    return null
}

// --- Operator families ---
//
// One node, a menu of operations — the TouchDesigner Math CHOP shape, asked
// for by name (2026-09-01): "there are math operator and all math things
// there, not one by one". A family lives here when its members share ONE
// port set and ONE output; the operation is a parameter, not a type.
//
// Two rules decided which of the eighteen math/logic types could join, and
// both are about not losing somebody's work:
//
//   1. A type with more than one OUTPUT is already a family. Extremes answers
//      Least and Greatest at once, Round answers three, Compare three, Logic
//      four — this codebase chose wire-first families where TD chose a menu
//      (see the 2026-08-20 "wire the question you mean" comments). One
//      operation can only answer one question, so folding those in would
//      silently drop a wire the day someone had two of them fed.
//   2. A type whose INPUTS differ in shape stays out. Mix takes three ports
//      of type `any`, Clamp three, Range five. Forcing them in puts ports on
//      the card that most operations ignore.
//
// The ports are STATIC per family — never hidden by operation. A wire to a
// port the registry does not declare collapses to the card's top-left corner
// (RawGraphSurface.jsx's `idx < 0` fallback), which is exactly the invisible
// wire a merge must not create. So an operation that reads only one of them
// says so in the other's LABEL instead: `Unused`, and marks it `unused` so the
// inspector stops offering a box for a number nothing will read.
//
// What DOES vary by operation: the port labels and the port defaults. The
// defaults are load-bearing, not cosmetic — a bare Multiply answered 1 and a
// bare Add answered 0 before the merge, and both still do.
const operationPort = (id, type, label, extra = {}) => ({ id, type, label, ...extra })

export const NODE_OPERATIONS = {
    'math.op': [
        { value: 'add',      label: 'Add',      inputs: [operationPort('a', 'number', 'A', { default: 0 }), operationPort('b', 'number', 'B', { default: 0 })] },
        { value: 'subtract', label: 'Subtract', inputs: [operationPort('a', 'number', 'A', { default: 0 }), operationPort('b', 'number', 'B', { default: 0 })] },
        { value: 'multiply', label: 'Multiply', inputs: [operationPort('a', 'number', 'A', { default: 1 }), operationPort('b', 'number', 'B', { default: 1 })] },
        { value: 'divide',   label: 'Divide',   inputs: [operationPort('a', 'number', 'A', { default: 0 }), operationPort('b', 'number', 'B', { default: 1 })] },
        { value: 'modulo',   label: 'Modulo',   inputs: [operationPort('a', 'number', 'A', { default: 0 }), operationPort('b', 'number', 'B', { default: 1 })] },
        { value: 'power',    label: 'Power',    inputs: [operationPort('a', 'number', 'Base', { default: 1 }), operationPort('b', 'number', 'Exponent', { default: 1 })] },
        { value: 'sin',      label: 'Sin',      inputs: [operationPort('a', 'number', 'Value', { default: 0 }), operationPort('b', 'number', 'Unused', { unused: true })] },
        { value: 'absolute', label: 'Absolute', inputs: [operationPort('a', 'number', 'Value', { default: 0 }), operationPort('b', 'number', 'Unused', { unused: true })] },
    ],
    'logic.route': [
        // Gate's Value carries NO default, exactly as logic.gate's did: a bare
        // or closed Gate is an unplugged wire, not a zero (PASS_THROUGH_PORTS).
        { value: 'gate',   label: 'Gate',   inputs: [operationPort('a', 'any', 'Value'), operationPort('b', 'any', 'Unused', { unused: true }), operationPort('pick', 'boolean', 'Open', { default: true })] },
        { value: 'switch', label: 'Switch', inputs: [operationPort('a', 'any', 'A', { default: 0 }), operationPort('b', 'any', 'B', { default: 0 }), operationPort('pick', 'boolean', 'Pick', { default: false })] },
    ],
}

export const getNodeOperations = (typeId) => NODE_OPERATIONS[typeId] || null

// The operation a node is set to, always a real menu entry — an unset or
// unknown `values.operation` reads as the first, which is the one the type's
// static `inputs` and `defaultValues` describe.
export const getNodeOperation = (node) => {
    const menu = NODE_OPERATIONS[node?.typeId]
    if (!menu) return null
    return menu.find((operation) => operation.value === node?.values?.operation) || menu[0]
}

// The card's face. A canvas where every card says "Math" is worse than
// thirteen types were, so the operation IS the name: created as it, renamed
// with it, and only left alone once a person has typed their own.
export const getNodeOperationLabel = (node) => getNodeOperation(node)?.label || null

// The `label` half of an inspector edit that changed the operation. Returns
// {} for every other edit and for a node whose name a person has typed —
// their name is theirs, and an operator that renamed "Speed × 2" to
// "Multiply" behind their back would be a small theft.
export const operationLabelPatch = (node, component, nextValues) => {
    if (component !== 'values') return {}
    const menu = NODE_OPERATIONS[node?.typeId]
    if (!menu) return {}
    const nextOperation = nextValues?.operation
    if (!nextOperation || nextOperation === node?.values?.operation) return {}
    if (!isAutoOperationLabel(node, node?.label)) return {}
    const label = menu.find((operation) => operation.value === nextOperation)?.label
    return label ? { label } : {}
}

export const isAutoOperationLabel = (node, label) => {
    const menu = NODE_OPERATIONS[node?.typeId]
    if (!menu) return false
    const type = getNodeType(node?.typeId)
    return label === type?.label || menu.some((operation) => operation.label === label)
}

// The title a card WEARS. Picked as "Math" in the palette, an operator card
// is stored (and was drawn) as "Add"; nothing said it was a Math. While the
// name is the automatic one the card reads "<palette name> · <Operation>"; a
// name a person typed reads alone. Nothing stored changes — this is only what
// is drawn. The operation shown is the menu's, not the stored label, so an old
// document whose label lags its operation still says what the card does.
export const getNodeCardTitle = (node) => {
    const type = getNodeType(node?.typeId)
    const operation = getNodeOperationLabel(node)
    if (!operation) return node?.label || type?.label || ''
    if (!isAutoOperationLabel(node, node?.label)) return node.label
    return `${type?.label || node.typeId} · ${operation}`
}

export const getNodeFamily = (typeId) => {
    const familyId = FAMILY_BY_TYPE[typeId]
    return NODE_FAMILIES.find((f) => f.id === familyId) || null
}

export const getFamilyColorForType = (typeId) => getNodeFamily(typeId)?.color || '#aaaaaa'

// --- Node Type Definitions ---
// This is the node language. Add a new entry here to add a new node type.
//
// render:
//   'spatial-3d' — appears as a 3D object in the world
//   'panel-2d'   — appears as a 2D panel floating in space
//   'hidden'     — no world presence, graph-only
//
// runtime:
//   'any'   — works in browser and local runtime
//   'web'   — browser only (WebXR, WebCamera, WebAudio APIs)
//   'local' — local runtime only (native drivers, USB, serial)
//
// singleton: dead metadata, not enforced anywhere (product decision
// 2026-07-19 — no node type is a singleton). Left as unused `false` on
// existing types rather than stripped everywhere; do not read it.
//
// authoringOnly: this type is placeable and editable but doesn't compute or
// render anything real yet (nodeGraphRuntime.js has no case for it, and it's
// not viewport-consumed) — cosmetic UI hint only (e.g. a palette tag), never
// gates creation.

export const NODE_TYPES = {
    // Image operators, built from their own table — see src/project/tops.
    ...buildTopNodeTypes(),
    // The VJ deck: clip layers that expand into picture operators — tops/vjDeck.js.
    ...buildVjDeckNodeTypes(),


    // -----------------------------------------------------------------------
    // SOURCES — produce values, no inputs
    // -----------------------------------------------------------------------

    'value.number': {
        id: 'value.number',
        label: 'Number',
        category: 'source',
        runtime: 'any',
        singleton: false,
        inputs: [],
        outputs: [
            { id: 'out', type: 'number', label: 'Value' },
        ],
        defaultValues: { value: 0 },
        render: 'hidden',
    },

    'value.color': {
        id: 'value.color',
        label: 'Colour',
        category: 'source',
        runtime: 'any',
        singleton: false,
        inputs: [],
        outputs: [
            { id: 'out', type: 'color', label: 'Colour' },
        ],
        defaultValues: { value: '#5fa8ff' },
        render: 'hidden',
    },

    'value.vec3': {
        id: 'value.vec3',
        label: 'Vector',
        category: 'source',
        runtime: 'any',
        singleton: false,
        inputs: [],
        outputs: [
            { id: 'out', type: 'vec3', label: 'Vector' },
        ],
        defaultValues: { value: [0, 0, 0] },
        render: 'hidden',
    },

    'value.boolean': {
        id: 'value.boolean',
        label: 'Boolean',
        category: 'source',
        runtime: 'any',
        singleton: false,
        inputs: [],
        outputs: [
            { id: 'out', type: 'boolean', label: 'Value' },
        ],
        defaultValues: { value: false },
        render: 'hidden',
    },

    'value.string': {
        id: 'value.string',
        label: 'String',
        category: 'source',
        runtime: 'any',
        singleton: false,
        inputs: [],
        outputs: [
            { id: 'out', type: 'string', label: 'Value' },
        ],
        defaultValues: { value: '' },
        render: 'hidden',
    },

    'time': {
        id: 'time',
        label: 'Time',
        category: 'source',
        runtime: 'any',
        inputs: [
            { id: 'bpm', type: 'number', label: 'BPM', default: 120 },
        ],
        outputs: [
            { id: 'elapsed', type: 'number', label: 'Elapsed (s)' },
            { id: 'sin',     type: 'number', label: 'Sin'         },
            { id: 'cos',     type: 'number', label: 'Cos'         },
            { id: 'beat',    type: 'signal', label: 'Beat'        },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    'source.ar': {
        id: 'source.ar',
        label: 'AR Camera',
        category: 'source',
        runtime: 'web',
        authoringOnly: true,
        inputs: [],
        outputs: [
            { id: 'frame',   type: 'texture', label: 'Frame'   },
            { id: 'pose',    type: 'vec3',    label: 'Pose'    },
            { id: 'anchors', type: 'any',     label: 'Anchors' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    'source.webcam': {
        id: 'source.webcam',
        label: 'Webcam',
        category: 'source',
        runtime: 'web',
        keywords: ['camera', 'cam', 'video', 'browser', 'getusermedia'],
        singleton: false,
        inputs: [],
        outputs: [
            { id: 'frame', type: 'texture', label: 'Frame' },
        ],
        defaultValues: {},
        // panel-2d, not hidden: getUserMedia's permission-denied and
        // no-camera-present are normal outcomes, not edge cases, so the node
        // needs a visible surface to show requesting/denied/unavailable state
        // instead of sitting blank (see docs/roadmaps/NODE_BACKLOG.md).
        render: 'panel-2d',
    },

    'source.mic': {
        id: 'source.mic',
        label: 'Microphone',
        category: 'source',
        runtime: 'web',
        singleton: false,
        inputs: [],
        outputs: [
            { id: 'volume',    type: 'number', label: 'Volume'    },
            { id: 'frequency', type: 'any',    label: 'Frequency' },
        ],
        defaultValues: {},
        // panel-2d, not hidden — same reasoning as source.webcam: permission
        // denial and no-microphone-present are normal outcomes that need a
        // visible surface, not a blank node.
        render: 'panel-2d',
    },

    'work.status': {
        id: 'work.status',
        label: 'Work Status',
        category: 'source',
        runtime: 'web',
        // serverXR serves its routes only to loopback on a non-production
        // server (devLocalGuard) — everywhere else the panel can only report
        // that. The palette shows this as a "local dev" tag.
        devLocalOnly: true,
        singleton: false,
        inputs: [],
        outputs: [
            { id: 'running', type: 'number',  label: 'Running Sessions' },
            { id: 'dirty',   type: 'boolean', label: 'Any Tree Dirty'   },
            { id: 'openPrs', type: 'number',  label: 'Open PRs'         },
            { id: 'summary', type: 'string',  label: 'Summary'          },
        ],
        defaultValues: {},
        // panel-2d: the readable surface is the point of the node, and its
        // data (sessions, worktrees, PRs, deploys) only exists server-side —
        // see serverXR/src/routes/workStatusRoutes.js, local-dev-only.
        render: 'panel-2d',
    },

    'work.agent': {
        id: 'work.agent',
        label: 'Agent Run',
        category: 'custom',
        runtime: 'web',
        // Same loopback-only gate as work.status (agentRunRoutes).
        devLocalOnly: true,
        singleton: false,
        inputs: [
            { id: 'prompt',  type: 'string', label: 'Prompt' },
            { id: 'trigger', type: 'signal', label: 'Trigger' },
        ],
        outputs: [
            { id: 'status',  type: 'string',  label: 'Status'  },
            { id: 'running', type: 'boolean', label: 'Running' },
            { id: 'result',  type: 'string',  label: 'Result'  },
        ],
        defaultValues: {},
        // panel-2d: launches a headless `claude -p` run and reports its
        // status/tail — see serverXR/src/routes/agentRunRoutes.js,
        // local-dev-only. `trigger` fires on value CHANGE, same contract as
        // time.beat, not on truthiness.
        render: 'panel-2d',
    },

    'source.insta360': {
        id: 'source.insta360',
        label: 'Insta360 Camera',
        category: 'source',
        runtime: 'any',
        authoringOnly: true,
        singleton: false,
        inputs: [],
        outputs: [
            { id: 'frame', type: 'texture', label: '360 Frame' },
        ],
        defaultValues: {
            hostHint: 'mac',
        },
        render: 'hidden',
    },

    'source.stereo': {
        id: 'source.stereo',
        label: 'Stereo Camera',
        category: 'source',
        runtime: 'local',
        authoringOnly: true,
        singleton: false,
        inputs: [],
        outputs: [
            { id: 'left',  type: 'texture', label: 'Left Frame'  },
            { id: 'right', type: 'texture', label: 'Right Frame' },
            { id: 'depth', type: 'texture', label: 'Depth'       },
        ],
        defaultValues: {
            hostHint: 'linux',
        },
        render: 'hidden',
    },

    'source.realsense.d405': {
        id: 'source.realsense.d405',
        label: 'RealSense D405',
        category: 'source',
        runtime: 'local',
        authoringOnly: true,
        singleton: false,
        inputs: [],
        outputs: [
            { id: 'rgb',        type: 'texture', label: 'RGB Frame'   },
            { id: 'depth',      type: 'texture', label: 'Depth Map'   },
            { id: 'pointCloud', type: 'any',     label: 'Point Cloud' },
        ],
        defaultValues: {
            hostHint: 'linux',
        },
        render: 'hidden',
    },

    // -----------------------------------------------------------------------
    // DEVICE — hardware endpoints
    // -----------------------------------------------------------------------

    'device.ptz.osc': {
        id: 'device.ptz.osc',
        label: 'PTZ Camera (OSC)',
        category: 'device',
        runtime: 'local',
        authoringOnly: true,
        singleton: false,
        inputs: [
            { id: 'pan',  type: 'number', label: 'Pan',  default: 0 },
            { id: 'tilt', type: 'number', label: 'Tilt', default: 0 },
            { id: 'zoom', type: 'number', label: 'Zoom', default: 1 },
        ],
        outputs: [
            { id: 'frame', type: 'texture', label: 'Frame' },
        ],
        defaultValues: {
            hostHint: 'windows',
            oscAddress: '/ptz',
        },
        // Config-only fields (not ports): stored in node.values same as any
        // port, but were never exposed as an inspector field before — see
        // docs/ai/known-fixes.md, audit finding #19.
        configInputs: [
            { id: 'oscAddress', type: 'string', label: 'OSC Address' },
        ],
        render: 'hidden',
    },

    'device.osc.in': {
        id: 'device.osc.in',
        label: 'OSC In',
        category: 'device',
        // The page cannot open a UDP socket: it asks this machine's di.iiii,
        // which listens for it (serverXR/src/osc, /osc/api/in). A hosted page
        // has no such server, and Status says so.
        runtime: 'local',
        singleton: false,
        keywords: ['osc', 'open sound control', 'udp', 'network', 'receive', 'touchdesigner', 'resolume', 'qlab', 'cardinal', 'vcv', 'console', 'show control'],
        inputs: [],
        outputs: [
            { id: 'address', type: 'string', label: 'Address' },
            // The first argument of the latest matching message: a number, a
            // word, true/false. What OSC calls an int and a float both arrive
            // here as a number.
            { id: 'value',   type: 'any',    label: 'Value'   },
            // A rising count of matching messages, the MIDI In idiom: a
            // consumer sees a message because the number changed.
            { id: 'signal',  type: 'signal', label: 'Signal'  },
            { id: 'status',  type: 'string', label: 'Status'  },
        ],
        // Port and Filter are config, not ports: a wire repointing the
        // listener mid-graph would open and close sockets at frame rate.
        defaultValues: {
            port: 8000,
            pattern: '',
        },
        configInputs: [
            { id: 'port', type: 'number', label: 'Listen Port' },
            { id: 'pattern', type: 'string', label: 'Address Filter' },
        ],
        // panel-2d for the capture-family reason: "no local bridge", "port
        // taken" and "nothing heard yet" are normal states that each need
        // somewhere to be said.
        render: 'panel-2d',
        defaultFrame: { width: 340, height: 300 },
    },

    'device.osc.out': {
        id: 'device.osc.out',
        label: 'OSC Out',
        category: 'device',
        runtime: 'local',
        singleton: false,
        keywords: ['osc', 'open sound control', 'udp', 'network', 'send', 'touchdesigner', 'resolume', 'qlab', 'cardinal', 'vcv', 'console', 'show control'],
        inputs: [
            { id: 'address', type: 'string', label: 'Address', default: '/control' },
            // A number, a word, true/false, or a list (each item one argument).
            { id: 'value',   type: 'any',    label: 'Value'                        },
            // `any`, the MIDI Out idiom: a Button, a Compare, a Toggle send the
            // message again; MIDI In's or OSC In's rising count re-sends.
            { id: 'trigger', type: 'any',    label: 'Trigger'                      },
        ],
        outputs: [
            { id: 'status', type: 'string', label: 'Status' },
        ],
        defaultValues: {
            targetHost: '127.0.0.1',
            targetPort: 9000,
            numbers: 'float',
        },
        configInputs: [
            { id: 'targetHost', type: 'string', label: 'Target Host' },
            { id: 'targetPort', type: 'number', label: 'Target Port' },
            {
                id: 'numbers',
                type: 'string',
                label: 'Numbers As',
                options: [
                    { value: 'float', label: 'Float (32-bit)' },
                    { value: 'int',   label: 'Whole number (int32)' },
                ],
            },
        ],
        render: 'panel-2d',
        defaultFrame: { width: 340, height: 300 },
    },

    // One knob, fader or pad: press Learn on the card, touch it, and it drives a wire (0..1, or Min..Max).
    'device.midi.control': {
        id: 'device.midi.control',
        label: 'MIDI Control',
        category: 'device',
        runtime: 'web',
        singleton: false,
        keywords: ['midi', 'knob', 'fader', 'pad', 'button', 'learn', 'map', 'controller', 'cc', 'note', 'apc'],
        inputs: [
            { id: 'min', type: 'number', label: 'Min', default: 0 },
            { id: 'max', type: 'number', label: 'Max', default: 1 },
            // A knob says nothing until it is moved; until then Value reads this.
            { id: 'start', type: 'number', label: 'At start', default: 0 },
        ],
        outputs: [
            { id: 'value', type: 'number', label: 'Value' },
            { id: 'on', type: 'boolean', label: 'On' },
            { id: 'count', type: 'signal', label: 'Count' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    'device.midi.in': {
        id: 'device.midi.in',
        label: 'MIDI In',
        category: 'device',
        // Web MIDI, not the local runtime: this is the one device family a page
        // can already reach, which makes it the cheapest proof of the provider
        // contract the bridge will later implement — see
        // docs/architecture/RAW_WORKSPACE.md §5.4.
        runtime: 'web',
        singleton: false,
        inputs: [],
        outputs: [
            { id: 'note',     type: 'number', label: 'Note'     },
            { id: 'velocity', type: 'number', label: 'Velocity' },
            { id: 'cc',       type: 'number', label: 'CC'       },
            { id: 'value',    type: 'number', label: 'Value'    },
            { id: 'trigger',  type: 'signal', label: 'Trigger'  },
            // 1 while any key is down; bend -1..1 with 0 at rest; pressure 0..1.
            { id: 'gate',     type: 'number', label: 'Gate'     },
            { id: 'bend',     type: 'number', label: 'Bend'     },
            { id: 'pressure', type: 'number', label: 'Pressure' },
            { id: 'program',  type: 'number', label: 'Program'  },
        ],
        // channel 0 = every channel. Defaulting to 1 silently dropped every
        // message from a controller set to any other channel.
        defaultValues: { deviceId: '', channel: 0 },
        configInputs: [
            { id: 'channel', type: 'number', label: 'Channel' },
        ],
        // panel-2d for the same reason as the capture family: denied permission,
        // no browser support and nothing-plugged-in are all ordinary outcomes
        // that need somewhere to be said.
        render: 'panel-2d',
        // 320x260 was too small twice over: the window's own four header buttons
        // wrapped onto a second row, and that pushed the channel select and the
        // last-message line below the fold. Matches the keeper's width so the
        // header fits on one line.
        defaultFrame: { width: 380, height: 340 },
    },

    'device.dmx.in': {
        id: 'device.dmx.in',
        label: 'Desk In',
        category: 'device',
        // Read from this di.iiii's lighting desk, which receives Art-Net and
        // sACN from a console (serverXR/src/lighting/dmxin.js); the page asks
        // it at /light/api/input/levels. Same reach as DMX Out.
        runtime: 'web',
        singleton: false,
        keywords: ['dmx', 'artnet', 'art-net', 'sacn', 'e1.31', 'console', 'desk', 'lighting desk', 'input', 'receive', 'fader', 'light', 'lights'],
        inputs: [
            // Universe 1 is the desk's U1 (Art-Net 0:0:0, sACN universe 1).
            { id: 'universe', type: 'number', label: 'Universe', default: 1 },
            { id: 'channel',  type: 'number', label: 'Channel',  default: 1 },
        ],
        outputs: [
            // 0..1, the LFO/Range convention DMX Out takes back. On loss of
            // signal it holds the last value it read; Status says so.
            { id: 'value',  type: 'number', label: 'Value'  },
            { id: 'status', type: 'string', label: 'Status' },
        ],
        defaultValues: {},
        render: 'panel-2d',
        defaultFrame: { width: 320, height: 260 },
    },

    // --- The light chain (src/project/nodes/light.engine): real light values, cooked 40 times a second.
    // Look -> Colour / Move / Strobe / Mix -> Patch -> DMX Universe Out; DMX Universe In -> Room View.
    'light.look': {
        id: 'light.look',
        label: 'Look',
        category: 'device',
        runtime: 'web',
        singleton: false,
        keywords: ['light', 'look', 'scene', 'chase', 'play', 'show', 'speed', 'lights'],
        inputs: [
            { id: 'look', type: 'string', label: 'Look', default: '', optionsFrom: 'light-looks' },
            // For a pad, a slider or a counter: 1 is the first look, 0 leaves the choice to Look.
            { id: 'number', type: 'number', label: 'Look number', default: 0 },
            { id: 'speed', type: 'number', label: 'Speed', default: 1 },
            { id: 'clock', type: 'clock', label: 'Clock' },
            { id: 'restart', type: 'signal', label: 'Restart' },
        ],
        outputs: [{ id: 'light', type: 'light', label: 'Light' }],
        defaultValues: {},
        render: 'hidden',
    },
    'light.colour': {
        id: 'light.colour',
        label: 'Look Colour',
        category: 'device',
        runtime: 'web',
        singleton: false,
        keywords: ['light', 'colour', 'color', 'tint', 'palette', 'white', 'lights'],
        inputs: [
            { id: 'light', type: 'light', label: 'Light' },
            // Empty = that part of the look stays as it was made.
            { id: 'colour', type: 'color', label: 'Colour', default: '' },
            { id: 'white', type: 'color', label: 'White', default: '' },
            { id: 'mix', type: 'number', label: 'Amount', default: 1 },
        ],
        outputs: [{ id: 'light', type: 'light', label: 'Out' }],
        defaultValues: {},
        render: 'hidden',
    },
    'light.move': {
        id: 'light.move',
        label: 'Look Movement',
        category: 'device',
        runtime: 'web',
        singleton: false,
        keywords: ['light', 'move', 'movement', 'pan', 'tilt', 'head', 'size', 'still'],
        inputs: [
            { id: 'light', type: 'light', label: 'Light' },
            // 0 = every head stands still at the middle of its own path, 1 = as made. Never more than made.
            { id: 'size', type: 'number', label: 'Size', default: 1 },
        ],
        outputs: [{ id: 'light', type: 'light', label: 'Out' }],
        defaultValues: {},
        render: 'hidden',
    },
    'light.strobe': {
        id: 'light.strobe',
        label: 'Look Strobe',
        category: 'device',
        runtime: 'web',
        singleton: false,
        keywords: ['light', 'strobe', 'flash', 'blink', 'shutter'],
        inputs: [
            { id: 'light', type: 'light', label: 'Light' },
            { id: 'on', type: 'any', label: 'On', toggle: true },
            { id: 'rate', type: 'number', label: 'Flashes a beat', default: 4 },
            { id: 'length', type: 'number', label: 'Length', default: 0.5 },
            { id: 'own', type: 'boolean', label: 'Keep own strobe', default: true },
            { id: 'clock', type: 'clock', label: 'Clock' },
        ],
        outputs: [{ id: 'light', type: 'light', label: 'Out' }],
        defaultValues: {},
        render: 'hidden',
    },
    'light.mix': {
        id: 'light.mix',
        label: 'Look Mix',
        category: 'device',
        runtime: 'web',
        singleton: false,
        keywords: ['light', 'mix', 'crossfade', 'fade', 'level', 'master', 'dimmer'],
        inputs: [
            { id: 'a', type: 'light', label: 'A' },
            { id: 'b', type: 'light', label: 'B' },
            { id: 'mix', type: 'number', label: 'Mix', default: 0 },
            { id: 'level', type: 'number', label: 'Level', default: 1 },
        ],
        outputs: [{ id: 'light', type: 'light', label: 'Out' }],
        defaultValues: {},
        render: 'hidden',
    },
    'light.patch': {
        id: 'light.patch',
        label: 'Patch',
        category: 'device',
        runtime: 'web',
        singleton: false,
        keywords: ['patch', 'dmx', 'address', 'universe', 'fixture', 'light', 'channels'],
        inputs: [{ id: 'light', type: 'light', label: 'Light' }],
        outputs: [{ id: 'dmx', type: 'dmx', label: 'DMX' }],
        defaultValues: {},
        render: 'hidden',
    },
    // DMX by hand (light.engine/handDmx.js): numbers to channels, a lamp by type and address, lines joined.
    'dmx.channels': {
        id: 'dmx.channels',
        label: 'DMX Channels',
        category: 'device',
        runtime: 'web',
        singleton: false,
        keywords: ['dmx', 'channel', 'channels', 'number', 'level', 'artnet', 'art-net', 'universe', 'fader', 'constant', 'value to dmx'],
        inputs: [
            // More channels: wire one DMX Channels into the next.
            { id: 'more', type: 'dmx', label: 'Add to' },
            { id: 'universe', type: 'number', label: 'Universe', default: 0, min: 0, max: 32767, step: 1 },
            { id: 'start', type: 'number', label: 'Start', default: 1, min: 1, max: 512, step: 1 },
        ],
        instanceInputs: (node) => channelPorts(node.values),
        instanceFields: true,
        outputs: [{ id: 'dmx', type: 'dmx', label: 'DMX' }],
        defaultValues: { count: 4, range: '1', bits: '8' },
        configInputs: [
            { id: 'count', type: 'number', label: 'How many', default: 4, min: 1, max: MAX_CHANNELS, step: 1 },
            { id: 'range', type: 'string', label: 'Numbers run', options: [{ value: '1', label: '0 to 1' }, { value: '255', label: '0 to 255' }] },
            { id: 'bits', type: 'string', label: 'Fineness', options: [{ value: '8', label: '8 bit, one channel' }, { value: '16', label: '16 bit, two channels' }] },
        ],
        render: 'hidden',
    },
    'dmx.fixture': {
        id: 'dmx.fixture',
        label: 'DMX Fixture',
        category: 'device',
        runtime: 'web',
        singleton: false,
        keywords: ['dmx', 'fixture', 'lamp', 'light', 'par', 'moving head', 'rgb', 'rgbw', 'dimmer', 'address', 'profile', 'patch'],
        inputs: [
            { id: 'more', type: 'dmx', label: 'Add to' },
            { id: 'universe', type: 'number', label: 'Universe', default: 0, min: 0, max: 32767, step: 1 },
            { id: 'address', type: 'number', label: 'Address', default: 1, min: 1, max: 512, step: 1 },
        ],
        instanceInputs: (node) => lampPorts(node.values),
        instanceFields: true,
        outputs: [{ id: 'dmx', type: 'dmx', label: 'DMX' }],
        defaultValues: { type: 'dimmer-rgbw', channels: 'dimmer, red, green, blue', copies: 1 },
        configInputs: [
            { id: 'type', type: 'string', label: 'Lamp', options: LAMP_TYPES.map(({ value, label }) => ({ value, label })) },
            { id: 'channels', type: 'string', label: 'My channel list', note: 'In the order of the manual, for example: dimmer, red, green, blue, -, shutter=255' },
            { id: 'copies', type: 'number', label: 'How many in a row', default: 1, min: 1, max: 512, step: 1 },
        ],
        render: 'hidden',
    },
    'dmx.merge': {
        id: 'dmx.merge',
        label: 'DMX Merge',
        category: 'device',
        runtime: 'web',
        singleton: false,
        keywords: ['dmx', 'merge', 'join', 'htp', 'ltp', 'priority', 'combine', 'universe'],
        inputs: ['a', 'b', 'c', 'd'].map((id) => ({ id, type: 'dmx', label: id.toUpperCase() })),
        outputs: [{ id: 'dmx', type: 'dmx', label: 'DMX' }],
        defaultValues: { mode: 'high' },
        configInputs: [
            { id: 'mode', type: 'string', label: 'Who wins', options: [
                { value: 'high', label: 'The highest level (HTP)' },
                { value: 'last', label: 'The last to change (LTP)' },
                { value: 'top', label: 'The lower input lies on top' },
            ] },
        ],
        render: 'hidden',
    },
    'light.view': {
        id: 'light.view',
        label: 'Room View',
        category: 'view',
        runtime: 'web',
        singleton: false,
        keywords: ['room', 'view', 'lights', 'visualizer', 'preview', 'rig', 'stage'],
        inputs: [{ id: 'dmx', type: 'dmx', label: 'DMX' }],
        outputs: [],
        defaultValues: {},
        render: 'hidden',
    },
    'device.dmx.universe.out': {
        id: 'device.dmx.universe.out',
        label: 'DMX Out',
        category: 'device',
        // Art-Net or sACN from the machine di runs on. The settings say where; whether this computer may reach
        // real lamps at all is a switch on the computer, never in the project (lightEngineRoutes.js).
        runtime: 'web',
        singleton: false,
        keywords: ['dmx', 'artnet', 'art-net', 'universe', 'out', 'send', 'lights', '512'],
        inputs: [
            { id: 'dmx', type: 'dmx', label: 'DMX' },
            { id: 'on', type: 'any', label: 'On', toggle: true },
            { id: 'blackout', type: 'any', label: 'Blackout', toggle: true },
            // 0 = every universe that comes in.
            { id: 'universe', type: 'number', label: 'Universe', zero: 'all', default: 0, min: 0, max: 32767, step: 1 },
        ],
        outputs: [],
        defaultValues: { by: 'test', to: '', rate: 40, stop: 'dark' },
        configInputs: [
            { id: 'by', type: 'string', label: 'Send by', options: [
                { value: 'test', label: 'Test line, this computer only' },
                { value: 'artnet', label: 'Art-Net' },
                { value: 'sacn', label: 'sACN (E1.31)' },
            ] },
            { id: 'to', type: 'string', label: 'To address', note: 'The number of your DMX box, for example 2.0.0.10. sACN may stay empty: it finds the box itself.' },
            { id: 'rate', type: 'number', label: 'Times a second', default: 40, min: 1, max: 40, step: 1 },
            { id: 'stop', type: 'string', label: 'When turned off', options: [{ value: 'dark', label: 'Light goes dark' }, { value: 'hold', label: 'Last light stays' }] },
            { id: 'network', type: 'string', label: 'Real lights', optionsFrom: 'dmx-network' },
        ],
        render: 'hidden',
    },
    'device.dmx.universe.in': {
        id: 'device.dmx.universe.in',
        label: 'DMX In',
        category: 'device',
        runtime: 'web',
        singleton: false,
        keywords: ['dmx', 'artnet', 'art-net', 'universe', 'in', 'receive', 'monitor', '512'],
        inputs: [{ id: 'universe', type: 'number', label: 'Universe', zero: 'all', default: 0 }],
        outputs: [{ id: 'dmx', type: 'dmx', label: 'DMX' }],
        defaultValues: {},
        render: 'hidden',
    },

    'device.mesh.in': {
        id: 'device.mesh.in',
        label: 'Mesh In',
        category: 'device',
        // A browser WebSocket to serverXR's mesh hub (src/raw/utils/meshClient.js):
        // every screen and phone in one group hears what the others publish.
        runtime: 'web',
        singleton: false,
        keywords: ['mesh', 'phone', 'phones', 'screens', 'sync', 'remote', 'wall', 'crowd', 'websocket', 'network', 'receive', 'listen'],
        inputs: [
            // Empty Group = this project's own group, so every screen that
            // opens the same project meets without anyone typing a name.
            { id: 'group',     type: 'string', label: 'Group',      default: '' },
            { id: 'channel',   type: 'string', label: 'Channel',    default: 'value' },
            // The checks the walls ran by hand. Each is off until set; a range
            // is on when Min < Max, so a fresh node's 0/0 admits everything.
            { id: 'min',       type: 'number', label: 'Min',        default: 0 },
            { id: 'max',       type: 'number', label: 'Max',        default: 0 },
            { id: 'allowed',   type: 'string', label: 'Allowed',    default: '' },
            { id: 'maxLength', type: 'number', label: 'Max Length', default: 0 },
        ],
        outputs: [
            { id: 'value',  type: 'any',    label: 'Value'  },
            { id: 'from',   type: 'string', label: 'From'   },
            { id: 'time',   type: 'number', label: 'Time'   },
            // A rising count, the MIDI In idiom: an event is the number changing.
            { id: 'signal', type: 'signal', label: 'Signal' },
            { id: 'up',     type: 'number', label: 'Up'     },
            { id: 'status', type: 'string', label: 'Status' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    'device.dmx.out': {
        id: 'device.dmx.out',
        label: 'Desk Out',
        category: 'device',
        runtime: 'web',
        singleton: false,
        keywords: ['dmx', 'artnet', 'art-net', 'light', 'lights', 'rig', 'lamp', 'fixture', 'vizzz', 'stage', 'desk', 'lighting desk', 'scene', 'blackout', 'fixtures'],
        inputs: [
            // Wires carry 0..1, the LFO/Range convention; the panel turns them
            // into DMX bytes. Value without a Channel is meaningless, so both
            // travel together.
            { id: 'master',   type: 'number', label: 'Master' },
            { id: 'channel',  type: 'number', label: 'Channel', default: 1 },
            { id: 'value',    type: 'number', label: 'Value' },
            // `any`, the MIDI Out idiom: a Button, a Compare, a Toggle are
            // exactly what should kill the lights.
            { id: 'blackout', type: 'any',    label: 'Blackout' },
            // Desk only: an id or the name written on the scene. A scene is a
            // whole look on a whole rig, so one word here does what a hundred
            // Channel/Value pairs could not.
            { id: 'scene',    type: 'string', label: 'Scene' },
        ],
        outputs: [
            { id: 'status', type: 'string', label: 'Status' },
        ],
        // Rig and Host are config, not ports — you set them once for the room
        // you are in, and nothing upstream should be able to repoint the rig
        // mid-graph (the keeper's endpoint rationale).
        //
        // 'desk' is the default: the graph is a project, and this di.iiii's own
        // lighting desk (/light) is where that project's rig, scenes and FX
        // live. A saved graph with no `rig` at all keeps its old behaviour —
        // the panel reads a node that names a host as 'vizzz'.
        defaultValues: { rig: 'desk', host: '' },
        configInputs: [
            {
                id: 'rig',
                type: 'string',
                label: 'Rig',
                options: [
                    { value: 'desk',  label: 'The lighting desk' },
                    { value: 'vizzz', label: 'A vizzz node on the network' },
                ],
            },
            { id: 'host', type: 'string', label: 'Host' },
        ],
        // panel-2d for the capture-family reason: "no rig named", "the rig
        // isn't answering" and "the desk's output is off" are all normal states
        // of this node, and each needs somewhere to be said.
        render: 'panel-2d',
        defaultFrame: { width: 340, height: 330 },
    },

    'device.laser.out': {
        id: 'device.laser.out',
        label: 'Laser Out',
        category: 'device',
        runtime: 'web',
        singleton: false,
        keywords: ['laser', 'lasers', 'lasercube', 'cube', 'beam', 'show', 'ilda', 'stage', 'blackout', 'preview'],
        inputs: [
            // Laser paths (frame v2) or a legacy frame, from Laser, Laser Trace
            // or Laser Merge; the panel orders and resamples them to the budget,
            // draws them and sends them on change.
            { id: 'frame',    type: 'laser',  label: 'Frame' },
            // 'all' or one cube's id, as the server names them. Used only
            // while IP is empty (the old way, one setup for all cubes).
            { id: 'cube',     type: 'string', label: 'Cube', default: 'all' },
            // The TouchDesigner way (2026-10-14): this Out's own cube, by
            // its address. Find cubes fills it (and values.serial, the box
            // it expects); typing it by hand works the same.
            { id: 'ip',       type: 'string', label: 'IP',   default: '' },
            // `any`, the DMX Out idiom: a Button, a Compare, a Toggle.
            { id: 'blackout', type: 'any',    label: 'Blackout' },
            // Points per frame, a plain number so an Oscillator, a slider or MIDI
            // can drive it; 0 = auto (sized from the drawn length). Clamped to the
            // frame cap and to what the cube can draw in 67 ms (#931); the panel
            // shows the value in effect.
            { id: 'budget',   type: 'number', label: 'Budget',  default: 1000 },
        ],
        outputs: [
            { id: 'status', type: 'string', label: 'Status' },
        ],
        defaultValues: {},
        // panel-2d: the preview of the shape is the point, and "disarmed" and
        // "no server" are normal states that each need somewhere to be said.
        render: 'panel-2d',
        defaultFrame: { width: 340, height: 360 },
    },

    'device.midi.out': {
        id: 'device.midi.out',
        label: 'MIDI Out',
        category: 'device',
        runtime: 'web',
        singleton: false,
        keywords: ['midi', 'out', 'send', 'note', 'cc', 'controller', 'synth', 'lighting'],
        inputs: [
            { id: 'note',     type: 'number', label: 'Note',     default: 60 },
            { id: 'velocity', type: 'number', label: 'Velocity', default: 100 },
            { id: 'cc',       type: 'number', label: 'CC',       default: 1 },
            { id: 'value',    type: 'number', label: 'Value',    default: 0 },
            // `any`, not `signal`: a Button, a Compare, a Toggle are exactly
            // what should hold a note — and MIDI In's rising count re-strikes.
            { id: 'trigger',  type: 'any',    label: 'Trigger' },
            { id: 'channel',  type: 'number', label: 'Channel',  default: 1 },
            // Empty = every instrument plugged in.
            { id: 'device',   type: 'string', label: 'Device',   default: '', optionsFrom: 'midi-outs' },
        ],
        outputs: [
            { id: 'status', type: 'string', label: 'Status' },
        ],
        defaultValues: {
            channel: 1,
        },
        render: 'hidden',
    },

    'device.mesh.out': {
        id: 'device.mesh.out',
        label: 'Mesh Out',
        category: 'device',
        runtime: 'web',
        singleton: false,
        keywords: ['mesh', 'phone', 'phones', 'screens', 'sync', 'remote', 'wall', 'crowd', 'websocket', 'network', 'send', 'publish'],
        inputs: [
            { id: 'group',    type: 'string', label: 'Group',    default: '' },
            { id: 'channel',  type: 'string', label: 'Channel',  default: 'value' },
            { id: 'value',    type: 'any',    label: 'Value' },
            // ms between sends; the latest value wins. 200 is the 5 Hz the
            // hand-built phone pages settled on; under 50 is raised to 50.
            { id: 'interval', type: 'number', label: 'Interval', default: 200 },
        ],
        outputs: [
            { id: 'up',     type: 'number', label: 'Up'     },
            { id: 'status', type: 'string', label: 'Status' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    // -----------------------------------------------------------------------
    // STREAM — composition, monitoring, output
    // -----------------------------------------------------------------------

    'stream.compositor': {
        id: 'stream.compositor',
        label: 'Stream Compositor',
        category: 'stream',
        runtime: 'any',
        authoringOnly: true,
        singleton: false,
        inputs: [
            { id: 'primary', type: 'texture', label: 'Primary Source' },
            { id: 'altA',    type: 'texture', label: 'Alt A'           },
            { id: 'altB',    type: 'texture', label: 'Alt B'           },
            { id: 'depth',   type: 'texture', label: 'Depth Mask'      },
            { id: 'mix',     type: 'number',  label: 'Mix', default: 0 },
        ],
        outputs: [
            { id: 'program', type: 'texture', label: 'Program Out' },
        ],
        defaultValues: {
            hostHint: 'linux',
        },
        render: 'hidden',
    },

    'stream.switcher': {
        id: 'stream.switcher',
        label: 'Stream Switcher',
        category: 'stream',
        runtime: 'any',
        authoringOnly: true,
        singleton: false,
        inputs: [
            { id: 'a',      type: 'texture', label: 'A'                   },
            { id: 'b',      type: 'texture', label: 'B'                   },
            { id: 'c',      type: 'texture', label: 'C'                   },
            { id: 'd',      type: 'texture', label: 'D'                   },
            { id: 'select', type: 'number',  label: 'Select (0-3)', default: 0 },
        ],
        outputs: [
            { id: 'out', type: 'texture', label: 'Program' },
        ],
        defaultValues: {
            hostHint: 'linux',
        },
        render: 'hidden',
    },

    'stream.output': {
        id: 'stream.output',
        label: 'Stream Output',
        category: 'stream',
        runtime: 'local',
        authoringOnly: true,
        singleton: false,
        inputs: [
            { id: 'video', type: 'texture', label: 'Video In' },
            { id: 'audio', type: 'any',     label: 'Audio In' },
        ],
        outputs: [
            { id: 'status', type: 'string', label: 'Status' },
        ],
        defaultValues: {
            hostHint: 'windows',
            target: 'rtmp://localhost/live/main',
        },
        configInputs: [
            { id: 'target', type: 'string', label: 'Target URL' },
        ],
        render: 'hidden',
    },

    // Recorder and Still keep what the show looked like (NODE_BACKLOG.md §3,
    // "the exception worth pulling forward"). The browser does the work —
    // MediaRecorder and a canvas — so both live in their windows
    // (RecorderPanelWindow, StillPanelWindow); the runtimes only read the
    // windows' report back through context.liveOutputs. What they make lands
    // as a project file named after its source and the moment it was taken.
    'stream.recorder': {
        id: 'stream.recorder',
        label: 'Recorder',
        category: 'stream',
        runtime: 'web',
        singleton: false,
        keywords: ['record', 'recording', 'video', 'webm', 'capture', 'reel', 'documentation', 'film'],
        inputs: [
            // A Scene's Picture, a Picture Out, a camera's Frame.
            { id: 'video', type: 'texture', label: 'Picture' },
            // A sound as a MediaStream (or anything carrying one); without
            // it the file is picture only, and the window says so.
            { id: 'audio', type: 'any',     label: 'Sound'   },
            { id: 'start', type: 'signal',  label: 'Start'   },
            { id: 'stop',  type: 'signal',  label: 'Stop'    },
        ],
        outputs: [
            { id: 'recording', type: 'boolean', label: 'Recording' },
            { id: 'seconds',   type: 'number',  label: 'Seconds'   },
            { id: 'status',    type: 'string',  label: 'Status'    },
            { id: 'file',      type: 'string',  label: 'File'      },
        ],
        defaultValues: {},
        render: 'panel-2d',
        defaultFrame: { width: 320, height: 300 },
    },

    'stream.still': {
        id: 'stream.still',
        label: 'Still',
        category: 'stream',
        runtime: 'web',
        singleton: false,
        keywords: ['still', 'snapshot', 'screenshot', 'png', 'photo', 'frame', 'grab', 'documentation'],
        inputs: [
            { id: 'picture', type: 'texture', label: 'Picture' },
            { id: 'take',    type: 'signal',  label: 'Take'    },
        ],
        outputs: [
            { id: 'status', type: 'string', label: 'Status' },
            { id: 'file',   type: 'string', label: 'File'   },
        ],
        defaultValues: {},
        render: 'panel-2d',
        defaultFrame: { width: 300, height: 280 },
    },

    'view.desk': {
        id: 'view.desk',
        label: 'Desk',
        category: 'view',
        runtime: 'web',
        singleton: false,
        // Every machine linked into this space and what it has — cameras,
        // microphones, speakers, screens — with a button that places the
        // operator for a device, already set to run on its machine.
        keywords: ['desk', 'machines', 'devices', 'cameras', 'screens', 'projector', 'network', 'computers'],
        inputs: [],
        outputs: [],
        defaultValues: {},
        render: 'panel-2d',
    },

    // Real read-only Light Desk DMX bus (owner N10194): reads live /light/api/dmx
    // and /light/api/clock (never /api/state or /api/looks, never writes) and feeds
    // real DMX frames into downstream Fixture Decode -> Lamp nodes.
    'light.desk': {
        id: 'light.desk',
        label: 'Light Desk',
        category: 'device',
        runtime: 'web',
        singleton: false,
        keywords: ['light', 'lighting', 'desk', 'dmx', 'show', 'visual', 'bpm', 'master', 'blackout', 'live'],
        inputs: [],
        outputs: [
            { id: 'dmx',      type: 'any',     label: 'DMX'      },
            { id: 'desk',     type: 'any',     label: 'Desk'     },
            { id: 'master',   type: 'number',  label: 'Master'   },
            { id: 'bpm',      type: 'number',  label: 'BPM'      },
            { id: 'blackout', type: 'boolean', label: 'Blackout' },
            { id: 'look',     type: 'string',  label: 'Look'     },
            { id: 'cue',      type: 'number',  label: 'Cue'      },
        ],
        defaultValues: {
            source: 'local',
            mode: 'visual',
        },
        configInputs: [
            {
                id: 'source',
                type: 'string',
                label: 'Desk',
                options: [
                    { value: 'local', label: 'This machine (live desk)' },
                ],
            },
            {
                id: 'mode',
                type: 'string',
                label: 'Mode',
                options: [
                    { value: 'visual', label: 'Visual only (no DMX out)' },
                ],
            },
        ],
        render: 'hidden',
    },

    // Real DMX fixture decoder: extracts live dimmer, colour, pan, tilt, strobe
    // and zoom for one patched fixture from its wired `dmx` bus. Unplugging `dmx`
    // drops the fixture to dark immediately (no hidden store bypass).
    'light.decode': {
        id: 'light.decode',
        label: 'Fixture Decode',
        category: 'signal',
        runtime: 'any',
        singleton: false,
        keywords: ['dmx', 'fixture', 'decode', 'lamp', 'moving head', 'bar', 'dimmer', 'color', 'pan', 'tilt', 'strobe'],
        inputs: [
            { id: 'dmx',  type: 'any',    label: 'DMX'         },
            { id: 'trim', type: 'number', label: 'Dimmer', default: 1 },
        ],
        outputs: [
            { id: 'dimmer', type: 'number', label: 'Dimmer' },
            { id: 'color',  type: 'color',  label: 'Colour' },
            { id: 'pan',    type: 'number', label: 'Pan'    },
            { id: 'tilt',   type: 'number', label: 'Tilt'   },
            { id: 'strobe', type: 'number', label: 'Strobe' },
            { id: 'zoom',   type: 'number', label: 'Zoom'   },
        ],
        defaultValues: {
            profile: 'MovingBar43',
            universe: 4,
            address: 1,
            trim: 1,
        },
        configInputs: [
            {
                id: 'profile',
                type: 'string',
                label: 'Profile',
                options: PROFILE_OPTIONS,
            },
            { id: 'universe', type: 'number', label: 'Universe', min: 1, max: 16, step: 1 },
            { id: 'address',  type: 'number', label: 'Address',  min: 1, max: 512, step: 1 },
        ],
        render: 'hidden',
    },

    // Live read-only APC40 MIDI pad matrix & control map mirror: wired from
    // Light Desk (`desk`) and optionally Web MIDI (`midi`). Unplugging `desk`
    // drops offline immediately.
    'light.apc40': {
        id: 'light.apc40',
        label: 'APC40 MIDI',
        category: 'device',
        runtime: 'any',
        singleton: false,
        keywords: ['midi', 'apc40', 'akai', 'pads', 'faders', 'knobs', 'controller', 'light', 'lighting', 'desk'],
        inputs: [
            { id: 'desk', type: 'any', label: 'Desk' },
            { id: 'midi', type: 'any', label: 'MIDI In' },
        ],
        outputs: [
            { id: 'pad',        type: 'number',  label: 'Pad'      },
            { id: 'page',       type: 'number',  label: 'Page'     },
            { id: 'look',       type: 'string',  label: 'Look'     },
            { id: 'maps',       type: 'number',  label: 'Maps'     },
            { id: 'midiActive', type: 'boolean', label: 'MIDI Act' },
        ],
        defaultValues: {
            page: 0,
        },
        configInputs: [
            {
                id: 'page',
                type: 'number',
                label: 'Page',
                options: [
                    { value: 0, label: 'Auto (active pad)' },
                    { value: 1, label: 'Page 1 (pads 1–40)' },
                    { value: 2, label: 'Page 2 (pads 41–56)' },
                ],
            },
        ],
        render: 'hidden',
    },

    // Live read-only Cue Stack & On-Air Layer mirror: wired from Light Desk
    // (`desk`). Unplugging `desk` drops offline immediately.
    'light.cues': {
        id: 'light.cues',
        label: 'Cue Stack',
        category: 'signal',
        runtime: 'any',
        singleton: false,
        keywords: ['cue', 'cues', 'stack', 'layer', 'onair', 'look', 'show', 'light', 'lighting', 'desk'],
        inputs: [
            { id: 'desk', type: 'any', label: 'Desk' },
        ],
        outputs: [
            { id: 'index',    type: 'number', label: 'Cue #'    },
            { id: 'count',    type: 'number', label: 'Total'    },
            { id: 'name',     type: 'string', label: 'Cue'      },
            { id: 'look',     type: 'string', label: 'Look'     },
            { id: 'layer',    type: 'string', label: 'Layer'    },
            { id: 'progress', type: 'number', label: 'Progress' },
        ],
        // One read-only port per cue in values.cuePorts ([{ index, label }]):
        // true while that cue is the one on air. It only marks; nothing here
        // ever sends to the desk.
        instanceOutputs: (node) => (Array.isArray(node.values?.cuePorts) ? node.values.cuePorts : [])
            .filter((cue) => Number.isInteger(cue?.index) && cue.index > 0)
            .map((cue) => ({ id: `cue:${cue.index}`, type: 'boolean', label: String(cue.label || `Cue ${cue.index}`) })),
        defaultValues: {},
        render: 'hidden',
    },

    'stream.monitor': {
        id: 'stream.monitor',
        label: 'Monitor',
        category: 'stream',
        runtime: 'any',
        singleton: false,
        // TouchDesigner's viewer, as a window: wire any texture into Source
        // and watch it live while you keep wiring. Implemented 2026-08-20 —
        // it was declared as "Program Monitor" with position/width/height
        // ports no runtime carried; those fell to the dead-port rule and the
        // label to one-word vocabulary.
        inputs: [
            { id: 'src',   type: 'texture', label: 'Source'                    },
            { id: 'title', type: 'string',  label: 'Title', default: 'Monitor' },
        ],
        outputs: [],
        defaultValues: {},
        render: 'panel-2d',
    },

    'stream.controller': {
        id: 'stream.controller',
        label: 'Operator Controller',
        category: 'stream',
        runtime: 'any',
        authoringOnly: true,
        singleton: false,
        inputs: [
            { id: 'title',    type: 'string', label: 'Title',    default: 'Operator Desk' },
            { id: 'position', type: 'vec3',   label: 'Position', default: [0, 1.5, 0]      },
            { id: 'width',    type: 'number', label: 'Width',    default: 420               },
            { id: 'height',   type: 'number', label: 'Height',   default: 300               },
        ],
        outputs: [
            { id: 'mix',  type: 'number', label: 'Mix'  },
            { id: 'cutA', type: 'signal', label: 'Cut A' },
            { id: 'cutB', type: 'signal', label: 'Cut B' },
        ],
        defaultValues: {
            hostHint: 'mobile',
            title: 'Operator Desk',
        },
        render: 'panel-2d',
    },

    // -----------------------------------------------------------------------
    // UNIVERSE — recursive desk and routing primitives
    // -----------------------------------------------------------------------

    'universe.node0': {
        id: 'universe.node0',
        label: 'Node 0',
        category: 'universe',
        runtime: 'any',
        authoringOnly: true,
        // Ordinary node, not a singleton (product decision 2026-07-17) — a plain
        // top-level "root dir" entry, placeable multiple times like any other type.
        inputs: [
            { id: 'title',       type: 'string',  label: 'Title',       default: 'Node 0' },
            { id: 'description', type: 'string',  label: 'Description', default: 'The first node in this space' },
            { id: 'active',      type: 'boolean', label: 'Active',      default: true },
        ],
        outputs: [
            { id: 'spaceId',  type: 'string', label: 'Space ID' },
            { id: 'state',    type: 'any',    label: 'Root State' },
            { id: 'signal',   type: 'signal', label: 'Changed' },
        ],
        defaultValues: {
            title: 'Node 0',
            description: 'The first node in this space',
            active: true,
            hostHint: 'any',
        },
        render: 'hidden',
    },

    'universe.world': {
        id: 'universe.world',
        label: 'Scene',
        category: 'universe',
        runtime: 'any',
        // Free-form, not a singleton (product decision 2026-07-19) — any number
        // of World nodes can exist in one scope. Which one is "active" for a
        // scope is a hierarchy-as-connection pick (workspaceState.
        // liveWorldNodeIdByScope / activeNodeIdByTypeScope), not a schema-level
        // restriction — see src/shared/projectSchema.js.
        inputs: [
            { id: 'title',    type: 'string',  label: 'Title',    default: 'Scene'    },
            { id: 'bgColor',  type: 'color',   label: 'Sky',      default: '#0a0e16'  },
            // Owner 2026-10-02: "a scene can have inputs — objects, other
            // info". What is wired here stands on the Scene's stage
            // (RawViewport's sceneObjects); info arrives through Title, which
            // a Text or List OUT now feeds. One wire: many objects come
            // through Merge. docs/raw/2026-10-02-nodes-audit.md.
            { id: 'objects',  type: 'geometry', label: 'Objects' },
        ],
        // A CONTAINER OUTPUTS ITS OWN SETTINGS, NEVER ITS CONTENTS.
        //
        // Before this every container declared zero outputs, so a press-and-pull
        // on a World card silently DRAGGED THE CARD — nearestOutputPort had an
        // empty list to iterate and the press fell through to the drag branch.
        // That is "can't connect", at the data layer.
        //
        // Nothing about a child leaks through the boundary here. Reaching inside
        // is port promotion — sentinel nodes placed in the container, one per
        // exterior port — and is deliberately a separate thing. Assuming wires
        // pass through a container automatically is the single most common
        // container mistake in every node tool surveyed (TouchDesigner, Max,
        // LabVIEW, ComfyUI), so the line is drawn hard and visibly.
        //
        // The ids match the input ids on purpose: the card then reads row for
        // row as a pass-through table. Safe because inputs and outputs are
        // separate keyspaces in the runtime and edgesByTarget only ever keys
        // inputs, and a self-wire is impossible because resolveWireDrop skips
        // the source node.
        //
        // Picture is not a child leaking out: it is the Scene itself, seen —
        // TouchDesigner's Render TOP, objects in, an image out (owner
        // 2026-10-02, docs/raw/2026-10-02-nodes-audit.md). It is live only
        // while the live Scene's window draws it (ScenePictureFeed.jsx).
        outputs: [
            { id: 'title',   type: 'string',  label: 'Title'   },
            { id: 'bgColor', type: 'color',   label: 'Sky'     },
            { id: 'picture', type: 'texture', label: 'Picture' },
        ],
        defaultValues: {
            title: 'Scene',
            bgColor: '#0a0e16',
            hostHint: 'any',
        },
        render: 'panel-2d',
    },

    'universe.space': {
        id: 'universe.space',
        label: 'Kiosk',
        category: 'universe',
        runtime: 'any',
        // Not authoringOnly: showChrome is consumed for real (RawEditor's
        // chromeVisible walks to the nearest ancestor of this type) — the
        // flag sat here misclassifying a working node until the 2026-08-18
        // node truth audit.
        singleton: false,
        inputs: [
            // Per-universe chrome control (product decision 2026-07-17): lets
            // one universe be a normal authoring space (full topbar) and
            // another a chromeless embed/kiosk view, without a global toggle.
            // RawEditor walks up from the current scope to the nearest
            // ancestor universe.space node and reads this; Esc always pops
            // back up a scope regardless (unrelated to this flag).
            { id: 'showChrome', type: 'boolean', label: 'Show the toolbar', default: true },
        ],
        // NO outputs, and this is a decision rather than an oversight. Its one
        // setting is showChrome, read by RawEditor's chrome walk and by nothing
        // else; there is no input anywhere in the registry that a chrome boolean
        // could drive to a result you could see. A port here would be the exact
        // dead-wire disease this stage exists to avoid — it would draw, persist,
        // survive a reload and carry nothing.
        outputs: [],
        defaultValues: {
            hostHint: 'any',
        },
        render: 'hidden',
    },

    'universe.desk.2d': {
        id: 'universe.desk.2d',
        label: '2D Desk',
        category: 'universe',
        runtime: 'any',
        authoringOnly: true,
        singleton: false,
        inputs: [
            { id: 'title',    type: 'string', label: 'Title', default: '2D Desk'   },
            { id: 'theme',    type: 'string', label: 'Theme', default: 'dark-grid'  },
            { id: 'position', type: 'vec3',   label: 'Position', default: [0, 1.5, 0] },
            { id: 'width',    type: 'number', label: 'Width', default: 520          },
            { id: 'height',   type: 'number', label: 'Height', default: 340         },
        ],
        outputs: [
            { id: 'state',   type: 'any',    label: 'Desk State' },
            { id: 'control', type: 'any',    label: 'Control Out' },
            { id: 'signal',  type: 'signal', label: 'Changed'     },
        ],
        defaultValues: {
            hostHint: 'any',
            theme: 'dark-grid',
        },
        render: 'panel-2d',
    },

    // RETIRED FROM THE PALETTE (2026-08-20, the container story): its role —
    // "a place in the scene that renders its children" — is exactly what Geo
    // is, and two containers with one job was the zoo the owner called a
    // mess. Existing desks keep working: the shell body still draws, children
    // still render inside, doors still work. It is simply never offered again.
    'universe.desk.3d': {
        id: 'universe.desk.3d',
        label: '3D Desk',
        category: 'universe',
        runtime: 'any',
        paletteHidden: true,
        singleton: false,
        inputs: [
            { id: 'position',    type: 'vec3',   label: 'Position', default: [0, 0, 0]  },
            { id: 'rotation',    type: 'vec3',   label: 'Rotation', default: [0, 0, 0]  },
            { id: 'scale',       type: 'vec3',   label: 'Scale', default: [2, 2, 2]     },
            { id: 'gridVisible', type: 'boolean', label: 'Grid Visible', default: true   },
            { id: 'bgColor',     type: 'color',  label: 'Background', default: '#0a0e16' },
        ],
        // Its own placement, readable from outside, so something that is NOT in
        // the desk can follow the desk — a light aimed at it, a second desk
        // mirroring it. Things INSIDE the desk already move with it through the
        // scene graph (RawViewport renders children inside the parent's group),
        // so this is for everything else.
        //
        // gridVisible and bgColor are deliberately NOT echoed back out: no input
        // anywhere in the registry could consume them to a visible result, and a
        // port that draws a wire and changes nothing is worse than no port.
        outputs: [
            { id: 'position', type: 'vec3', label: 'Position' },
            { id: 'rotation', type: 'vec3', label: 'Rotation' },
            { id: 'scale',    type: 'vec3', label: 'Scale'    },
        ],
        defaultValues: {
            hostHint: 'any',
            gridVisible: true,
            bgColor: '#0a0e16',
        },
        render: 'spatial-3d',
    },

    'universe.activate': {
        id: 'universe.activate',
        label: 'Activate Node',
        category: 'universe',
        runtime: 'any',
        authoringOnly: true,
        singleton: false,
        inputs: [
            { id: 'target',  type: 'string', label: 'Target ID', default: '' },
            { id: 'trigger', type: 'signal', label: 'Trigger'                 },
        ],
        outputs: [
            { id: 'active', type: 'string', label: 'Active ID' },
            { id: 'signal', type: 'signal', label: 'Activated' },
        ],
        defaultValues: {
            hostHint: 'any',
        },
        render: 'hidden',
    },

    'universe.link': {
        id: 'universe.link',
        label: 'Kiosk Link',
        category: 'universe',
        runtime: 'any',
        authoringOnly: true,
        singleton: false,
        inputs: [
            { id: 'from', type: 'string', label: 'From Kiosk', default: '' },
            { id: 'to',   type: 'string', label: 'To Kiosk',   default: '' },
        ],
        outputs: [
            { id: 'route',  type: 'string', label: 'Route'  },
            { id: 'signal', type: 'signal', label: 'Linked' },
        ],
        defaultValues: {
            hostHint: 'any',
        },
        render: 'hidden',
    },

    // -----------------------------------------------------------------------
    // GEOMETRY — 3D objects placed in world space
    // -----------------------------------------------------------------------

    'geom.cube': {
        id: 'geom.cube',
        label: 'Cube',
        category: 'geometry',
        runtime: 'any',
        singleton: false,
        inputs: [
            { id: 'color',    type: 'color',  label: 'Colour',    default: '#5fa8ff'  },
            { id: 'size',     type: 'vec3',   label: 'Size',     default: [1, 1, 1]  },
            // Appearance (2026-08-20, material pass 1). Defaults mirror a bare
            // meshStandardMaterial, so documents that predate these ports
            // render pixel-identical.
            { id: 'roughness', type: 'number', label: 'Roughness', default: 1         },
            { id: 'metalness', type: 'number', label: 'Metalness', default: 0         },
            { id: 'emissive',  type: 'color',  label: 'Emission',  default: '#000000' },
            { id: 'opacity',   type: 'number', label: 'Opacity',   default: 1         },
            { id: 'position', type: 'vec3',   label: 'Position', default: [0, 0.5, 0] },
            { id: 'rotation', type: 'vec3',   label: 'Rotation', default: [0, 0, 0]  },
        ],
        outputs: [
            { id: 'bounds',   type: 'vec3',     label: 'Bounds'   },
            // The shape itself, as a value. What makes a Cube more than a
            // thing standing in the room: wired into a Merge or a
            // Constructor's Out door, the cube IS data — the first carrier of
            // the `geometry` port type since it was declared.
            { id: 'geometry', type: 'geometry', label: 'Geometry' },
        ],
        defaultValues: {},
        render: 'spatial-3d',
    },

    'geom.sphere': {
        id: 'geom.sphere',
        label: 'Sphere',
        category: 'geometry',
        runtime: 'any',
        singleton: false,
        inputs: [
            { id: 'color',    type: 'color',  label: 'Colour',    default: '#5fa8ff'   },
            { id: 'radius',   type: 'number', label: 'Radius',   default: 0.5         },
            // Appearance (2026-08-20, material pass 1). Defaults mirror a bare
            // meshStandardMaterial, so documents that predate these ports
            // render pixel-identical.
            { id: 'roughness', type: 'number', label: 'Roughness', default: 1         },
            { id: 'metalness', type: 'number', label: 'Metalness', default: 0         },
            { id: 'emissive',  type: 'color',  label: 'Emission',  default: '#000000' },
            { id: 'opacity',   type: 'number', label: 'Opacity',   default: 1         },
            { id: 'position', type: 'vec3',   label: 'Position', default: [0, 0.5, 0] },
            { id: 'rotation', type: 'vec3',   label: 'Rotation', default: [0, 0, 0]   },
        ],
        outputs: [
            { id: 'geometry', type: 'geometry', label: 'Geometry' },
        ],
        defaultValues: {},
        render: 'spatial-3d',
    },

    'geom.plane': {
        id: 'geom.plane',
        label: 'Plane',
        category: 'geometry',
        runtime: 'any',
        singleton: false,
        inputs: [
            { id: 'color',      type: 'color',   label: 'Colour',       default: '#ffffff' },
            { id: 'width',      type: 'number',  label: 'Width',       default: 2         },
            { id: 'height',     type: 'number',  label: 'Height',      default: 2         },
            { id: 'textureUrl', type: 'string',  label: 'Texture URL', default: ''        },
            // A live texture (e.g. source.webcam.frame) wired in here wins over
            // textureUrl — see renderNodeBody's geom.plane case. Distinct from
            // textureUrl because a MediaStream-backed texture isn't a loadable
            // URL, and 'texture'/'string' ports aren't wire-compatible.
            { id: 'texture',    type: 'texture', label: 'Texture'                         },
            // Appearance (2026-08-20, material pass 1). Defaults mirror a bare
            // meshStandardMaterial, so documents that predate these ports
            // render pixel-identical.
            { id: 'roughness', type: 'number', label: 'Roughness', default: 1         },
            { id: 'metalness', type: 'number', label: 'Metalness', default: 0         },
            { id: 'emissive',  type: 'color',  label: 'Emission',  default: '#000000' },
            { id: 'opacity',   type: 'number', label: 'Opacity',   default: 1         },
            { id: 'position',   type: 'vec3',    label: 'Position',    default: [0, 0, 0] },
            { id: 'rotation',   type: 'vec3',    label: 'Rotation',    default: [0, 0, 0] },
        ],
        outputs: [
            { id: 'geometry', type: 'geometry', label: 'Geometry' },
        ],
        defaultValues: {},
        render: 'spatial-3d',
    },

    // -----------------------------------------------------------------------
    // THE CONSTRUCTOR — a node made of nodes
    //
    // The owner's sentence, made a palette entry: "we all have as a
    // constructor". A container that WEARS whatever shape the nodes inside it
    // build: enter it, place shapes, wire them (through Merge if there are
    // several) into an Out door, walk out — and the Constructor stands in the
    // room being that shape. Its inside is its definition; its outside is the
    // result. The inside is a workshop, not a room: the parts standing in it
    // are not drawn as objects, only what reaches a door is drawn — the same
    // split TouchDesigner makes between a COMP's network and its output, and
    // the reason building a snowman does not show three loose spheres AND the
    // snowman.
    //
    // Deliberately a NEW type rather than a change to 3D Desk: the desk shows
    // its contents, the constructor shows its result, and one container doing
    // both depending on wiring would be a surface nobody could predict.
    // -----------------------------------------------------------------------

    'shape.merge': {
        id: 'shape.merge',
        label: 'Merge',
        category: 'geometry',
        runtime: 'any',
        singleton: false,
        keywords: ['merge', 'combine', 'together', 'join', 'group', 'shape', 'geometry'],
        // Two, chained for more — the same convention every math node here
        // uses, and an input can carry a group that is itself a merge.
        inputs: [
            { id: 'a', type: 'geometry', label: 'A' },
            { id: 'b', type: 'geometry', label: 'B' },
        ],
        outputs: [
            { id: 'out', type: 'geometry', label: 'Out' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    // -----------------------------------------------------------------------
    // THE GEO — TouchDesigner's Geometry COMP, by the owner's own word: "it's
    // a clear geo you can enter and in it collect what you need — object,
    // light... and so on." A container that IS simply a place: it arrives
    // empty but never reads as void (a faint floor tile marks its footprint),
    // everything spatial placed inside renders inside it and travels with it,
    // and it adds NOTHING of its own — no shell box like the desk, no
    // descriptor plumbing like the constructor. The plainest container there
    // is, and deliberately so: the zoo of containers each doing something
    // clever is what read as mess.
    // -----------------------------------------------------------------------

    'geom.geo': {
        id: 'geom.geo',
        label: 'Geo',
        category: 'geometry',
        runtime: 'any',
        singleton: false,
        keywords: ['geo', 'geometry', 'container', 'group', 'place', 'collect', 'comp', 'scene', 'assemble'],
        inputs: [
            { id: 'position', type: 'vec3', label: 'Position', default: [0, 0, 0] },
            { id: 'rotation', type: 'vec3', label: 'Rotation', default: [0, 0, 0] },
            { id: 'scale',    type: 'vec3', label: 'Scale',    default: [1, 1, 1] },
        ],
        // The Geo gives out what it collects — every spatial child's shape as
        // one group, carried with the Geo's own transform — so geos CONNECT:
        // Geo → Merge → another container composes collected geometry exactly
        // like primitives do, and a Geo standing inside a Geo answers
        // recursively (geometry inside geometry; owner, 2026-08-20).
        outputs: [
            { id: 'geometry', type: 'geometry', label: 'Geometry' },
        ],
        defaultValues: {},
        render: 'spatial-3d',
    },

    'geom.constructor': {
        id: 'geom.constructor',
        label: 'Constructor',
        category: 'geometry',
        runtime: 'any',
        singleton: false,
        keywords: ['constructor', 'build', 'built', 'own', 'shape', 'graph', 'assemble', 'compose', 'make'],
        inputs: [
            { id: 'position', type: 'vec3', label: 'Position', default: [0, 0, 0] },
            { id: 'rotation', type: 'vec3', label: 'Rotation', default: [0, 0, 0] },
            { id: 'scale',    type: 'vec3', label: 'Scale',    default: [1, 1, 1] },
        ],
        // No declared outputs: everything it gives leaves through the doors
        // standing inside it, which is the whole idea.
        outputs: [],
        defaultValues: {},
        render: 'spatial-3d',
    },

    // -----------------------------------------------------------------------
    // DOORWAYS — a hole in a container's wall
    //
    // Put one INSIDE a container and a socket appears on that container's outer
    // face. This is the answer to "I want to build a world but can't connect
    // anything to it", and it is the mechanism TouchDesigner, Blender, Max,
    // Unreal and Houdini all arrived at separately.
    //
    // NOTHING HERE CROSSES A SCOPE BOUNDARY, which is what makes it safe: the
    // wire outside joins two siblings in the parent scope, the wire inside joins
    // two siblings within the container. RawEditor's both-endpoints-in-scope
    // edge filter stays exactly as written, and the runtime needs no notion of
    // scope at all.
    // -----------------------------------------------------------------------

    'port.in': {
        id: 'port.in',
        label: 'In',
        category: 'universe',
        runtime: 'any',
        singleton: false,
        keywords: ['in', 'input', 'door', 'doorway', 'port', 'socket', 'expose', 'promote', 'inlet'],
        // No inputs: what comes IN comes from the container's outer face, not
        // from a wire on this card.
        inputs: [
            // Used when the container's socket is unwired. Without it an unwired
            // door hands its container a port carrying undefined, and the node
            // downstream quietly falls back to its own local value — which looks
            // exactly like a door that works.
            { id: 'fallback', type: 'any', label: 'If unwired', default: null },
        ],
        outputs: [
            { id: 'value', type: 'any', label: 'Value' },
        ],
        // Not ports: the door's own identity, edited on the card rather than
        // wired. Its `label` names the socket on the container's face and can
        // change freely — the socket's identity is this node's id, so renaming
        // never touches a wire.
        configInputs: [
            { id: 'label',    type: 'string', label: 'Port name' },
            { id: 'portType', type: 'string', label: 'Carries' },
        ],
        defaultValues: { label: 'In', portType: 'any', fallback: null },
        render: 'hidden',
    },

    'port.out': {
        id: 'port.out',
        label: 'Out',
        category: 'universe',
        runtime: 'any',
        singleton: false,
        keywords: ['out', 'output', 'door', 'doorway', 'port', 'socket', 'expose', 'promote', 'outlet'],
        inputs: [
            { id: 'value', type: 'any', label: 'Value', default: null },
        ],
        // No outputs: what goes OUT leaves through the container's outer face.
        outputs: [],
        configInputs: [
            { id: 'label',    type: 'string', label: 'Port name' },
            { id: 'portType', type: 'string', label: 'Carries' },
        ],
        defaultValues: { label: 'Out', portType: 'any' },
        render: 'hidden',
    },

    // -----------------------------------------------------------------------
    // MEDIA — a file the person brought in, placed in space
    //
    // `src` carries an assetId string, not the bytes: the same convention
    // view.image already uses. It is typed `string` (not `texture`, which
    // means a live THREE.Texture on geom.plane) so the inspector's asset
    // picker and a wired value.string both work, and so a webcam frame can
    // never be silently accepted where a file is meant.
    // -----------------------------------------------------------------------

    'geom.model': {
        id: 'geom.model',
        label: 'Model',
        category: 'geometry',
        runtime: 'any',
        singleton: false,
        // Searched terms, from a real palette test: every one of these
        // returned "no match" before this node existed.
        keywords: ['model', 'glb', 'gltf', 'obj', 'stl', 'fbx', 'mesh', 'import', 'file', 'asset', '3d', 'scan'],
        inputs: [
            { id: 'src',            type: 'string',  label: 'Model',      default: ''        },
            { id: 'position',       type: 'vec3',    label: 'Position',   default: [0, 0, 0] },
            { id: 'rotation',       type: 'vec3',    label: 'Rotation',   default: [0, 0, 0] },
            { id: 'scale',          type: 'vec3',    label: 'Scale',      default: [1, 1, 1] },
            { id: 'playAnimations', type: 'boolean', label: 'Play',       default: true      },
            { id: 'animationSpeed', type: 'number',  label: 'Speed',      default: 1, step: 0.1 },
            { id: 'animationClip',  type: 'string',  label: 'Clip',       default: ''        },
        ],
        // No `bounds` output on purpose: a model's size is unknown until the
        // file has loaded, so a port promising it would read as live and be
        // empty. geom.cube can promise bounds because its size IS its input.
        outputs: [],
        defaultValues: {},
        render: 'spatial-3d',
    },

    'media.video': {
        id: 'media.video',
        label: 'Video',
        category: 'geometry',
        runtime: 'any',
        singleton: false,
        keywords: ['video', 'movie', 'footage', 'mp4', 'webm', 'mov', 'clip', 'import', 'file', 'asset', 'play'],
        inputs: [
            { id: 'src',      type: 'string',  label: 'Video',    default: ''        },
            { id: 'position', type: 'vec3',    label: 'Position', default: [0, 0, 0] },
            { id: 'rotation', type: 'vec3',    label: 'Rotation', default: [0, 0, 0] },
            { id: 'scale',    type: 'vec3',    label: 'Scale',    default: [1, 1, 1] },
            { id: 'muted',    type: 'boolean', label: 'Muted',    default: true      },
            { id: 'volume',   type: 'number',  label: 'Volume',   default: 1, min: 0, max: 1, step: 0.05 },
            { id: 'loop',     type: 'boolean', label: 'Loop',     default: true      },
        ],
        outputs: [
            // The playing picture as a wire value (the webcam idiom): live in
            // the window that renders the video, so a Monitor can watch it
            // and a material can wear it.
            { id: 'frame', type: 'texture', label: 'Frame' },
        ],
        defaultValues: {},
        render: 'spatial-3d',
    },

    'media.audio': {
        id: 'media.audio',
        label: 'Sound',
        category: 'geometry',
        runtime: 'any',
        singleton: false,
        keywords: ['sound', 'audio', 'music', 'mp3', 'wav', 'ogg', 'speaker', 'import', 'file', 'asset', 'play'],
        inputs: [
            { id: 'src',      type: 'string',  label: 'Sound',    default: ''        },
            { id: 'position', type: 'vec3',    label: 'Position', default: [0, 0, 0] },
            { id: 'volume',   type: 'number',  label: 'Volume',   default: 1, min: 0, max: 1, step: 0.05 },
            { id: 'distance', type: 'number',  label: 'Distance', default: 10, min: 0, step: 1 },
            { id: 'loop',     type: 'boolean', label: 'Loop',     default: true      },
            { id: 'autoplay', type: 'boolean', label: 'Autoplay', default: true      },
        ],
        outputs: [
            // The playing sound as numbers (0..1), published silently by the
            // editor's SoundAnalysisFeed — the scene's Sound object owns
            // being HEARD. Analysis follows the editor's own playback.
            { id: 'volume', type: 'number', label: 'Volume' },
            { id: 'low',    type: 'number', label: 'Low'    },
            { id: 'mid',    type: 'number', label: 'Mid'    },
            { id: 'high',   type: 'number', label: 'High'   },
        ],
        defaultValues: {},
        render: 'spatial-3d',
    },

    // -----------------------------------------------------------------------
    // VIEW — 2D panels placed in space (mixed reality layer)
    // -----------------------------------------------------------------------

    'view.text': {
        id: 'view.text',
        label: 'Text',
        category: 'view',
        runtime: 'any',
        singleton: false,
        inputs: [
            { id: 'content', type: 'string', label: 'Content', default: 'Hello' },
        ],
        // A look card (values.cueInput true) grows one more input, 'On air',
        // that a Cue Stack's port for its cue wires into. Plain notes keep the
        // one row they always had.
        instanceInputs: (node) => (node.values?.cueInput === true
            ? [{ id: 'cue', type: 'boolean', label: 'On air', default: false }]
            : []),
        // What it says, so a note can feed a Scene's title, a Plane, another
        // Text. Owner 2026-10-02: "a Text has an OUT we can connect to
        // something" (docs/raw/2026-10-02-nodes-audit.md).
        // Labelled like the input it passes on, so the card reads one row,
        // "Content", with a joint on each side — not two parameters.
        outputs: [
            { id: 'text', type: 'string', label: 'Content' },
        ],
        defaultValues: {},
        render: 'panel-2d',
    },

    'view.browser': {
        id: 'view.browser',
        label: 'Browser',
        category: 'view',
        runtime: 'any',
        singleton: false,
        inputs: [
            { id: 'url', type: 'string', label: 'URL', default: 'https://example.com' },
        ],
        outputs: [],
        defaultValues: {},
        render: 'panel-2d',
    },

    'view.director': {
        id: 'view.director',
        label: 'Director',
        category: 'view',
        runtime: 'any',
        singleton: false,
        inputs: [],
        outputs: [],
        // The edit list itself is NOT stored here — its rows carry component
        // references that cannot survive JSON. See DirectorPanelWindow.jsx.
        defaultValues: {
            piece: 'algovrithm',
        },
        // A timeline is read left-to-right across its whole duration; the
        // generic panel card crops it into uselessness.
        defaultFrame: { width: 1080, height: 640 },
        render: 'panel-2d',
    },

    'view.timeline': {
        id: 'view.timeline',
        label: 'Timeline',
        category: 'view',
        runtime: 'any',
        singleton: false,
        // Inputs still stripped per the dead-port rule; the OUTPUTS became
        // real with the transport (2026-08-20): playhead/playing derive from
        // the document clock in the colocated runtime, so every window and
        // /out agree about where the show stands.
        inputs: [],
        outputs: [
            { id: 'playhead', type: 'number',  label: 'Playhead' },
            { id: 'playing',  type: 'boolean', label: 'Playing'  },
        ],
        // Clips are integer frames throughout — see src/project/timeline/
        // timelineCore.js for why seconds are not stored anywhere.
        defaultValues: {
            fps: 60,
            clips: [],
            // The transport. playheadFrame is where the paused head stands;
            // playing + playFromFrame + playStartClockMs derive the moving
            // head from the document clock (see the colocated runtime).
            playing: false,
            playheadFrame: 0,
            playFromFrame: 0,
            playStartClockMs: 0,
        },
        defaultFrame: { width: 900, height: 260 },
        render: 'panel-2d',
    },

    'view.list': {
        id: 'view.list',
        label: 'List',
        category: 'view',
        runtime: 'any',
        singleton: false,
        // No inputs: the rows are typed by people. Two outputs since
        // 2026-10-02 (docs/raw/2026-10-02-nodes-audit.md: a List was a dead
        // end). Both have consumers, so the dead-port rule holds: every string
        // input (Text, Plane, a Scene's title) reads `text`, every number
        // input reads `count`. view.list/runtime.js says what they carry.
        inputs: [],
        outputs: [
            { id: 'text',  type: 'string', label: 'Rows'  },
            { id: 'count', type: 'number', label: 'Count' },
        ],
        // `groups` are plain strings and the rows carry their group by name,
        // so the headings are editable without a migration. The defaults are
        // deliberately generic: the grouping is the thinking, and fixing the
        // vocabulary here would make the node good for one list only.
        defaultValues: {
            groups: ['To do'],
            items: [],
        },
        defaultFrame: { width: 660, height: 560 },
        render: 'panel-2d',
    },

    'view.image': {
        id: 'view.image',
        label: 'Image',
        category: 'view',
        runtime: 'any',
        singleton: false,
        inputs: [
            { id: 'src', type: 'texture', label: 'Source' },
        ],
        outputs: [],
        defaultValues: {},
        render: 'panel-2d',
    },

    // A live code for the address phones should open (ISO/IEC 18004, through
    // uqr). Text left empty encodes this
    // tier's own address, so moving a project to another tier cannot leave a
    // dead code on the wall. Its picture is a texture wire, like Webcam's
    // Frame: a plane, an Image panel or Picture Out shows it.
    'view.qrcode': {
        id: 'view.qrcode',
        label: 'QR Code',
        category: 'view',
        runtime: 'any',
        singleton: false,
        keywords: ['qr', 'qrcode', 'code', 'scan', 'phone', 'join', 'address', 'link', 'url', 'barcode'],
        inputs: [
            // Empty: this tier's own address (diiPageOrigin, else the origin).
            { id: 'text',  type: 'string', label: 'Text', default: '' },
            // How much of the code may be covered or worn and still read:
            // about 7, 15, 25 and 30 per cent.
            { id: 'level', type: 'string', label: 'Correction', default: 'M', options: [
                { value: 'L', label: 'L · 7%' },
                { value: 'M', label: 'M · 15%' },
                { value: 'Q', label: 'Q · 25%' },
                { value: 'H', label: 'H · 30%' },
            ] },
        ],
        outputs: [
            { id: 'picture', type: 'texture', label: 'Picture' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    // The two panels below finally implement type ids that RawEditor and
    // BetaEditor have carried default window frames for since the lanes were
    // written (WINDOW_DEFAULT_POSITIONS) without the types ever existing — the
    // intent was declared and left unbuilt. They are the first pieces of
    // Studio's own chrome to become nodes rather than hardcoded panels.
    //
    // Both are content-less by design: a panel node receives only `node` and
    // `values`, but the editor dispatches its body from inside RawEditor, where
    // the selection, document and callbacks already live. That is the seam that
    // makes UI-as-node possible at all without threading twenty props through
    // the graph.

    'view.outliner': {
        id: 'view.outliner',
        label: 'Outliner',
        category: 'view',
        runtime: 'any',
        singleton: false,
        inputs: [
            { id: 'title', type: 'string', label: 'Title', default: 'Outliner' },
        ],
        outputs: [],
        defaultValues: {},
        render: 'panel-2d',
    },

    // Studio's Create window, as a node — the verb the other two were missing.
    // An Outliner lists what exists and an Inspector edits what is selected;
    // without this one, a visitor who enters the Studio node can look at an
    // empty scene and change nothing about it. What it offers comes from
    // entityPalette.js, shared with Studio's own Create window and Quick
    // Insert, so the three lists cannot drift.
    'view.library': {
        id: 'view.library',
        label: 'Create',
        category: 'view',
        keywords: ['create', 'add', 'library', 'shape', 'primitive', 'light', 'cube', 'box'],
        runtime: 'any',
        singleton: false,
        // Implemented, but not OFFERED in the node editor: every button in
        // this window creates an OBJECT (document.entities) — a thing with no
        // card, no ports, no outliner row, which the node vocabulary cannot
        // describe. Objects belong to Studio; existing documents with a
        // Create window still render it (the window branch stays).
        paletteHidden: true,
        inputs: [
            { id: 'title', type: 'string', label: 'Title', default: 'Create' },
        ],
        outputs: [],
        defaultValues: {},
        render: 'panel-2d',
    },

    // What a visitor to the public page gets. Everything the panel changes is
    // a document op (presentationState / publishState), so it works for any
    // session that can edit this project — a workshop participant holding a
    // redeemed invite included. The space-level switches (make public, set
    // live project) are owner-or-admin and 403 for exactly that person, so
    // the panel reports the space as a sentence rather than offering buttons
    // that always fail. No output port: nothing in the graph consumes publish
    // state, and a port with no consumer draws, persists and carries nothing.
    'view.publish': {
        id: 'view.publish',
        label: 'Public page',
        category: 'view',
        keywords: ['publish', 'public', 'share', 'live', 'visitor', 'audience', 'link', 'page'],
        runtime: 'any',
        singleton: false,
        inputs: [
            { id: 'title', type: 'string', label: 'Title', default: 'Public page' },
        ],
        outputs: [],
        defaultValues: {},
        render: 'panel-2d',
    },

    'view.inspector': {
        id: 'view.inspector',
        label: 'Inspector',
        category: 'view',
        runtime: 'any',
        singleton: false,
        inputs: [
            { id: 'title', type: 'string', label: 'Title', default: 'Inspector' },
        ],
        outputs: [],
        defaultValues: {},
        render: 'panel-2d',
    },

    // Chat with Claude, as a node. The panel talks to serverXR's AI proxy,
    // which uses the account's own connected key (aiConnectionStore) — the
    // browser never holds the key. The transcript lives server-side in
    // ai_chats/ai_messages, NOT in node.values: the op-log is not a chat log.
    // Only the server chat id is persisted on the node, so reopening the
    // project reopens the same conversation.
    'agent': {
        id: 'agent',
        label: 'Agent',
        // Moved out of 'view' when the Agent category arrived with agent.keeper:
        // a node called Agent filed under View reads as a filing mistake, and
        // the two belong side by side — this one talks to a hosted model through
        // the server, the keeper talks to one you name.
        category: 'agent',
        // what people actually type in the palette for this node
        keywords: ['claude', 'chat', 'ai', 'assistant'],
        runtime: 'any',
        singleton: false,
        inputs: [
            { id: 'title', type: 'string', label: 'Title', default: 'Agent' },
        ],
        outputs: [],
        defaultValues: { chatId: null },
        render: 'panel-2d',
    },

    // -----------------------------------------------------------------------
    // STUDIO — the editor itself, as one node you can enter
    // -----------------------------------------------------------------------

    // One palette entry. Placing it gives you a card like any other; entering
    // it reveals the subgraph it is assembled from. This is the TouchDesigner
    // COMP / Nuke Group shape, and it is the same mechanism a user would use to
    // build their own palette item — which is the point of doing it this way
    // rather than special-casing Studio.
    //
    // `render: 'hidden'` is load-bearing and NOT a placeholder: RawEditor's
    // graphCardNodes explicitly drops every `render === 'panel-2d'` node from
    // the canvas (they exist only as floating windows), so a panel-2d Studio
    // node would be invisible on the graph and could never be entered. A
    // container has to be a card.
    'studio': {
        id: 'studio',
        label: 'Studio',
        category: 'universe',
        runtime: 'any',
        singleton: false,
        inputs: [
            { id: 'title', type: 'string', label: 'Title', default: 'Studio' },
        ],
        // Its own title, and nothing else. The old comment here said outputs
        // were impossible because computeNodeOutput had no case for anything
        // outside value.*/math.*/time — true then, and the fix was to add the
        // case, not to leave the card unwireable. `state`/`signal` are still
        // refused for the original reason: nothing computes them.
        //
        // What is NOT here, deliberately: anything about the Studio's contents.
        // A container outputs its own settings, never what is inside it.
        outputs: [
            { id: 'title', type: 'string', label: 'Title' },
        ],
        defaultValues: { title: 'Studio' },
        render: 'hidden',
    },

    // -----------------------------------------------------------------------
    // MATH — transform values, connect anywhere
    // -----------------------------------------------------------------------

    // The math family, merged 2026-09-01. Eight operations that all take two
    // numbers and answer one — Add, Subtract, Multiply, Divide, Modulo, Power,
    // Sin, Absolute — behind one card with an operation menu, the way a TD
    // Math CHOP works. Extremes, Round, Mix, Clamp and Range stayed out; the
    // two rules are stated at NODE_OPERATIONS.
    //
    // `inputs` here is the STATIC shape: ids and types only, no defaults. The
    // defaults are per-operation (NODE_OPERATIONS) and reach every reader
    // through getNodeInputs, so that switching the menu switches what a bare
    // port answers — and so createNode seeds nothing that would then override
    // the operation a person picks next.
    'math.op': {
        id: 'math.op',
        label: 'Math',
        category: 'math',
        runtime: 'any',
        singleton: false,
        keywords: [
            'math', 'operator', 'add', 'plus', 'sum', 'subtract', 'minus', 'difference',
            'multiply', 'times', 'product', 'divide', 'ratio', 'modulo', 'mod', 'remainder',
            'power', 'pow', 'exponent', 'sin', 'sine', 'absolute', 'abs', 'magnitude',
        ],
        inputs: [
            { id: 'a', type: 'number', label: 'A' },
            { id: 'b', type: 'number', label: 'B' },
        ],
        outputs: [
            { id: 'out', type: 'number', label: 'Result' },
        ],
        defaultValues: { operation: 'add' },
        render: 'hidden',
    },

    'math.mix': {
        id: 'math.mix',
        label: 'Mix',
        category: 'math',
        runtime: 'any',
        singleton: false,
        inputs: [
            // Defaults so an unwired Mix answers 0 like every other math node
            // rather than undefined — it was the one placeable output in the
            // registry that produced nothing at rest (2026-08-18 port audit).
            { id: 'a', type: 'any',    label: 'A',      default: 0   },
            { id: 'b', type: 'any',    label: 'B',      default: 0   },
            { id: 't', type: 'number', label: 'Factor', default: 0.5 },
        ],
        outputs: [
            { id: 'out', type: 'any', label: 'Result' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    'math.clamp': {
        id: 'math.clamp',
        label: 'Clamp',
        category: 'math',
        runtime: 'any',
        singleton: false,
        inputs: [
            { id: 'in',  type: 'number', label: 'Value', default: 0 },
            { id: 'min', type: 'number', label: 'Min',   default: 0 },
            { id: 'max', type: 'number', label: 'Max',   default: 1 },
        ],
        outputs: [
            { id: 'out', type: 'number', label: 'Result' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    // The logic trio (show operators, 2026-08-20). Wire-first where TD uses a
    // menu: Compare answers with three boolean outputs instead of an operation
    // dropdown — you wire the question you mean.
    'logic.compare': {
        id: 'logic.compare',
        label: 'Compare',
        category: 'logic',
        runtime: 'any',
        singleton: false,
        inputs: [
            { id: 'a', type: 'number', label: 'A', default: 0 },
            { id: 'b', type: 'number', label: 'B', default: 0 },
        ],
        outputs: [
            { id: 'less',    type: 'boolean', label: 'Less'    },
            { id: 'equal',   type: 'boolean', label: 'Equal'   },
            { id: 'greater', type: 'boolean', label: 'Greater' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    // Gate and Switch, merged 2026-09-01 — the two logic types that were one
    // operation each. Both answer "which value speaks"; only the number of
    // candidates differs, so they are one operator with a menu.
    //
    // Compare, Logic and Toggle stayed out: the first two already answer
    // several questions at once through several outputs (rule 1 at
    // NODE_OPERATIONS), and Toggle is a latch with memory between passes —
    // not an operation on the values in front of it.
    'logic.route': {
        id: 'logic.route',
        label: 'Route',
        category: 'logic',
        runtime: 'any',
        singleton: false,
        keywords: ['route', 'gate', 'switch', 'open', 'closed', 'pick', 'choose', 'pass', 'select'],
        inputs: [
            { id: 'a',    type: 'any',     label: 'Value' },
            { id: 'b',    type: 'any',     label: 'Unused' },
            { id: 'pick', type: 'boolean', label: 'Open'  },
        ],
        outputs: [
            { id: 'out', type: 'any', label: 'Result' },
        ],
        defaultValues: { operation: 'gate' },
        render: 'hidden',
    },

    // Motion operators (show operators, 2026-08-20). Lag is the one node
    // whose state lives between passes (context.frameMemory); Noise is pure —
    // deterministic in the document clock, so every window sees one wander.
    'signal.lag': {
        id: 'signal.lag',
        label: 'Lag',
        category: 'signal',
        runtime: 'any',
        singleton: false,
        inputs: [
            { id: 'in',  type: 'number', label: 'Value',   default: 0   },
            { id: 'lag', type: 'number', label: 'Lag (s)', default: 0.5 },
        ],
        outputs: [
            { id: 'out', type: 'number', label: 'Result' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    'value.noise': {
        id: 'value.noise',
        label: 'Noise',
        category: 'value',
        runtime: 'any',
        singleton: false,
        inputs: [
            { id: 'speed',   type: 'number', label: 'Speed',   default: 1 },
            { id: 'variant', type: 'number', label: 'Variant', default: 0 },
        ],
        outputs: [
            { id: 'out', type: 'number', label: 'Result' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    'value.random': {
        id: 'value.random',
        label: 'Random',
        category: 'value',
        runtime: 'any',
        singleton: false,
        keywords: ['random', 'chance', 'draw', 'pick', 'variant', 'scatter'],
        inputs: [
            { id: 'least',    type: 'number', label: 'Least',    default: 0 },
            { id: 'greatest', type: 'number', label: 'Greatest', default: 1 },
            { id: 'variant',  type: 'number', label: 'Variant',  default: 0 },
        ],
        outputs: [
            { id: 'out', type: 'number', label: 'Result' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    'geom.array': {
        id: 'geom.array',
        label: 'Array',
        category: 'geometry',
        runtime: 'any',
        singleton: false,
        keywords: ['array', 'repeat', 'copies', 'row', 'grid', 'duplicate', 'pattern'],
        inputs: [
            // No default on geometry: an Array repeats what arrives, and a
            // bare Array honestly carries nothing (PASS_THROUGH_PORTS).
            { id: 'geometry', type: 'geometry', label: 'Geometry'                    },
            { id: 'count',    type: 'number',   label: 'Count',  default: 3          },
            { id: 'offset',   type: 'vec3',     label: 'Offset', default: [1.5, 0, 0] },
        ],
        outputs: [
            { id: 'out', type: 'geometry', label: 'Out' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    // The numbers wave (TD audit, 2026-08-20). All pure, all wire-first —
    // where TD offers a menu these offer one output per meaning.
    'math.range': {
        id: 'math.range',
        label: 'Range',
        category: 'math',
        runtime: 'any',
        singleton: false,
        keywords: ['range', 'remap', 'map', 'rescale', 'normalise', 'span'],
        inputs: [
            { id: 'in',     type: 'number', label: 'Value',     default: 0 },
            { id: 'inMin',  type: 'number', label: 'From Low',  default: 0 },
            { id: 'inMax',  type: 'number', label: 'From High', default: 1 },
            { id: 'outMin', type: 'number', label: 'To Low',    default: 0 },
            { id: 'outMax', type: 'number', label: 'To High',   default: 1 },
        ],
        outputs: [
            { id: 'out', type: 'number', label: 'Result' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    'laser.shape': {
        id: 'laser.shape',
        label: 'Laser',
        category: 'geometry',
        runtime: 'any',
        singleton: false,
        keywords: ['laser', 'shape', 'circle', 'line', 'square', 'triangle', 'star', 'wave', 'fan', 'spiral', 'galaxy', 'sunflower', 'noisy', 'grid', 'arc', 'cross', 'bars', 'rings', 'corners', 'chevron', 'glint', 'sparkle', 'twinkle', 'lines', 'spots', 'wobble', 'planets', 'pendulum', 'bounce', 'radar', 'constellation', 'clock', 'horizon', 'morse', 'lissajous', 'helix', 'tunnel', 'echo', 'sides', 'count', 'rain', 'cube', 'dust', 'heartbeat', 'cardiogram', 'point', 'weave', 'venn', 'lava', 'magma', 'eruption', 'volcano', 'bubble', 'crack', 'drip', 'strands', 'contour', 'draw', 'blade', 'coil', 'down', 'vortex', 'phyllotaxis', 'phyllolines', 'crossgrid', 'phyllochaos', 'horse', 'gallop', 'animation', 'rainbow', 'scenes', 'beam', 'draw', 'frame', 'lasercube'],
        inputs: [
            // One of: circle, line, square, triangle, star, wave, fan, spiral, galaxy, sunflower, noisy, grid, arc, cross,
            // bars, rings, corners, chevron, glint, sparkle, twinkle, lines, spots, wobble, and the scenes planets, pendulum, bounce,
            // radar, constellation, clock, horizon, morse — or a comma list of them that plays in turn every
            // `cycle` seconds (shared/laserShapes.cjs).
            { id: 'shape',    type: 'string', label: 'Shape',    default: 'circle' },
            { id: 'size',     type: 'number', label: 'Size',     default: 0.5 },
            // Where the shape sits up the cube's field, -1..1. 0.5 keeps a size-0.5 shape wholly in
            // the upper half — the server blanks every point below the cube's own aim (the keep-in
            // zone, serverXR/src/laser), so a shape at 0 loses its lower half.
            { id: 'height',   type: 'number', label: 'Height',   default: 0.5 },
            // Turns, not degrees: 0.25 is a quarter turn, the Oscillator's unit.
            { id: 'rotation', type: 'number', label: 'Rotation', default: 0 },
            { id: 'spin',     type: 'number', label: 'Spin',     default: 0 },
            { id: 'colour',   type: 'color',  label: 'Colour',   default: '#00ff40' },
            // Brightness 0..1 — Sound's volume wired here makes the shape breathe.
            { id: 'level',    type: 'number', label: 'Level',    default: 1 },
            { id: 'points',   type: 'number', label: 'Points',   default: 120 },
            // Galaxy's spirals, noisy's rings, the bars, rings, sparkle stars, lines, spots, or a scene's pendulums, dots or
            // places; 0 is the shape's own number.
            { id: 'copies',   type: 'number', label: 'Copies',   default: 0 },
            // The hue runs along the path and drifts with time (TouchDesigner's COLORS ramp).
            { id: 'rainbow',  type: 'boolean', label: 'Rainbow', default: false },
            // Seconds each shape of a comma list plays; 0 plays the first only.
            { id: 'cycle',    type: 'number', label: 'Cycle',    default: 0 },
        ],
        outputs: [
            { id: 'frame', type: 'laser', label: 'Frame' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    // Geometry -> laser paths (design 2026-10-14 §2.2): what the viewport shows is what the laser draws.
    'laser.trace': {
        id: 'laser.trace',
        label: 'Laser Trace',
        category: 'geometry',
        runtime: 'any',
        singleton: false,
        keywords: ['laser', 'trace', 'outline', 'edges', 'wireframe', 'points', 'geometry', 'shape', 'draw', 'lasercube', 'sop'],
        inputs: [
            { id: 'geometry', type: 'geometry', label: 'Geometry' },
            { id: 'mode',     type: 'string',   label: 'Draw',     default: 'outline', options: [
                { value: 'outline',   label: 'Outline' },
                { value: 'edges',     label: 'Edges' },
                { value: 'wireframe', label: 'Wireframe' },
                { value: 'points',    label: 'Points' },
            ] },
            { id: 'view',     type: 'string',   label: 'View',     default: 'front', options: [
                { value: 'front', label: 'Front' },
                { value: 'point', label: 'From a point' },
            ] },
            // Front view: field units per metre; 0 fits the shape into 80 % of the field.
            { id: 'size',     type: 'number',   label: 'Size',     default: 0 },
            // Point view: where the laser stands and what it aims at, in metres.
            { id: 'position', type: 'vec3',     label: 'Position', default: [0, 0, 6] },
            { id: 'aim',      type: 'vec3',     label: 'Aim',      default: [0, 0, 0] },
            // Edges: the crease angle in degrees over which an edge is drawn.
            { id: 'angle',    type: 'number',   label: 'Angle',    default: 30 },
            // Unwired, each piece keeps its own colour; wired, one colour for all.
            { id: 'colour',   type: 'color',    label: 'Colour' },
            { id: 'level',    type: 'number',   label: 'Level',    default: 1 },
        ],
        outputs: [
            { id: 'frame',  type: 'laser',  label: 'Frame' },
            { id: 'status', type: 'string', label: 'Status' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    // Two laser path sets in, one out (TD Merge); chain for more.
    'laser.merge': {
        id: 'laser.merge',
        label: 'Laser Merge',
        category: 'geometry',
        runtime: 'any',
        singleton: false,
        keywords: ['laser', 'merge', 'combine', 'join', 'paths', 'lasercube'],
        inputs: [
            { id: 'a', type: 'laser', label: 'A' },
            { id: 'b', type: 'laser', label: 'B' },
        ],
        outputs: [
            { id: 'frame', type: 'laser', label: 'Frame' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    // laser Phase 2 — a clock (TD Beat CHOP). The first Beat set to Master is
    // the project's master clock; every other Beat is an extra clock an
    // Oscillator can pick by wire. Tempo from the Light desk is optional.
    'signal.beat': {
        id: 'signal.beat',
        label: 'Beat',
        category: 'signal',
        runtime: 'any',
        singleton: false,
        keywords: ['beat', 'clock', 'bpm', 'tempo', 'tap', 'bar', 'ramp', 'pulse', 'master', 'sync', 'music', 'light'],
        inputs: [
            { id: 'bpm',    type: 'number', label: 'BPM',    default: 120 },
            // Ramp, Pulse and Count run over this many beats (fractions allowed).
            { id: 'period', type: 'number', label: 'Period', default: 1 },
            { id: 'tap',    type: 'signal', label: 'Tap'   },
            { id: 'reset',  type: 'signal', label: 'Reset' },
        ],
        outputs: [
            { id: 'clock',   type: 'clock',   label: 'Clock'    },
            { id: 'ramp',    type: 'number',  label: 'Ramp'     },
            { id: 'pulse',   type: 'boolean', label: 'Pulse'    },
            { id: 'count',   type: 'number',  label: 'Count'    },
            { id: 'beat',    type: 'number',  label: 'Beat'     },
            { id: 'bar',     type: 'number',  label: 'Bar'      },
            { id: 'rampBar', type: 'number',  label: 'Ramp bar' },
            { id: 'bpm',     type: 'number',  label: 'BPM'      },
            { id: 'status',  type: 'string',  label: 'Status'   },
        ],
        // Beat 0 on the document clock; a tap or Reset moves it (BeatFeed).
        defaultValues: { epoch: 0, role: 'master', source: 'own' },
        // Settings, not ports: which clock leads the project, and whether the
        // Light desk is asked at all, are read from node.values (the master
        // lookup and RawEditor's desk poll), so a wire into them would
        // silently do nothing. DMX Out's Rig is the same case.
        configInputs: [
            { id: 'role',   type: 'string', label: 'Clock', options: [
                { value: 'master', label: 'Master' },
                { value: 'extra',  label: 'Extra' },
            ] },
            { id: 'source', type: 'string', label: 'Tempo from', options: [
                { value: 'own',   label: 'This node' },
                { value: 'light', label: 'Light desk' },
            ] },
        ],
        render: 'hidden',
    },

    // Laser Phase 9 (design 2026-10-14 §5): a file and a string as laser paths. Pure functions of the
    // bytes and the text (nodes/laser.file, nodes/laser.text).
    // An ILDA file (formats 0/1/4/5) or SVG path data -> laser paths. `src` is an assetId, as Model's.
    'laser.file': {
        id: 'laser.file',
        label: 'Laser File',
        category: 'geometry',
        runtime: 'any',
        singleton: false,
        keywords: ['laser', 'file', 'ilda', 'ild', 'svg', 'path', 'import', 'drawing', 'logo', 'asset', 'lasercube'],
        inputs: [
            { id: 'src',       type: 'string', label: 'File',      default: '' },
            // Which frame of an ILDA file (from 0, wraps); with Speed above 0 it plays from here.
            { id: 'frame',     type: 'number', label: 'Frame',     default: 0, step: 1 },
            // Frames a second; 0 holds the chosen frame.
            { id: 'fps',       type: 'number', label: 'Speed',     default: 0, step: 1 },
            // 1 = as the ILDA file says, or an SVG fitted into 80 % of the field.
            { id: 'size',      type: 'number', label: 'Size',      default: 1 },
            // Added to y; the server blanks everything below the cube's own aim (keep-in zone).
            { id: 'height',    type: 'number', label: 'Height',    default: 0 },
            // Unwired, the file's own colours; wired, one colour for all.
            { id: 'colour',    type: 'color',  label: 'Colour' },
            { id: 'level',     type: 'number', label: 'Level',     default: 1 },
            // The largest distance from an SVG curve to its chords, in field units (the field is 2 wide).
            { id: 'tolerance', type: 'number', label: 'Tolerance', default: 0.002, step: 0.001 },
        ],
        outputs: [
            { id: 'frame',  type: 'laser',  label: 'Frame' },
            { id: 'frames', type: 'number', label: 'Frames' },
            { id: 'status', type: 'string', label: 'Status' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    // A string -> single-stroke Hershey text (Roman Simplex, ASCII 32-126) as laser paths.
    'laser.text': {
        id: 'laser.text',
        label: 'Laser Text',
        category: 'geometry',
        runtime: 'any',
        singleton: false,
        keywords: ['laser', 'text', 'word', 'letters', 'type', 'font', 'hershey', 'write', 'lasercube'],
        inputs: [
            { id: 'text',   type: 'string', label: 'Text',   default: 'di' },
            // A capital's height in field units (the field is 2 tall); brought down if the text would not fit.
            { id: 'size',   type: 'number', label: 'Size',   default: 0.2 },
            // Where the text's middle sits up the field; 0.5 keeps it above the keep-in zone, as Laser does.
            { id: 'height', type: 'number', label: 'Height', default: 0.5 },
            { id: 'colour', type: 'color',  label: 'Colour', default: '#00ff40' },
            { id: 'level',  type: 'number', label: 'Level',  default: 1 },
        ],
        outputs: [
            { id: 'frame',  type: 'laser',  label: 'Frame' },
            { id: 'status', type: 'string', label: 'Status' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    // Music to wires (owner 2026-10-21): beats, bars and three bands read
    // from a BAKED analysis at a time in the track, never a live analyser, so
    // a piece built on it can be seeked. Format and bake method:
    // docs/ai/decisions/2026-10-21-beat-bake-method.md.
    'signal.beatgrid': {
        id: 'signal.beatgrid',
        label: 'Beat Grid',
        category: 'signal',
        runtime: 'any',
        singleton: false,
        keywords: ['beat', 'grid', 'music', 'song', 'track', 'bar', 'downbeat', 'bands', 'bass', 'low', 'mid', 'high', 'analysis', 'seek', 'tempo', 'bpm'],
        inputs: [
            // The baked analysis as JSON text (paste it, or wire a Text in).
            { id: 'analysis', type: 'string', label: 'Analysis', default: '' },
            // Seconds into the track. Unwired: the document clock.
            { id: 'time',     type: 'number', label: 'Time' },
        ],
        outputs: [
            { id: 'beat',   type: 'number',  label: 'Beat'   },
            { id: 'phase',  type: 'number',  label: 'Phase'  },
            { id: 'age',    type: 'number',  label: 'Age'    },
            { id: 'bar',    type: 'number',  label: 'Bar'    },
            { id: 'count',  type: 'number',  label: 'Count'  },
            { id: 'pulse',  type: 'boolean', label: 'Pulse'  },
            { id: 'strong', type: 'boolean', label: 'Strong' },
            { id: 'low',    type: 'number',  label: 'Low'    },
            { id: 'mid',    type: 'number',  label: 'Mid'    },
            { id: 'high',   type: 'number',  label: 'High'   },
            { id: 'bpm',    type: 'number',  label: 'BPM'    },
            { id: 'clock',  type: 'clock',   label: 'Clock'  },
            { id: 'status', type: 'string',  label: 'Status' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    'signal.lfo': {
        id: 'signal.lfo',
        label: 'Oscillator',
        category: 'signal',
        runtime: 'any',
        singleton: false,
        keywords: ['lfo', 'oscillator', 'wave', 'sine', 'square', 'triangle', 'saw', 'pulse', 'cycle'],
        inputs: [
            { id: 'frequency', type: 'number', label: 'Frequency', default: 1 },
            { id: 'phase',     type: 'number', label: 'Phase',     default: 0 },
            // laser Phase 2 — appended, so an old document's ports keep their places.
            // Each default leaves the four old outputs exactly as they were.
            { id: 'wave',      type: 'string', label: 'Wave',      default: 'sine', options: [
                { value: 'sine',     label: 'Sine' },
                { value: 'triangle', label: 'Triangle' },
                { value: 'ramp',     label: 'Ramp' },
                { value: 'square',   label: 'Square' },
                { value: 'pulse',    label: 'Pulse' },
                { value: 'glide',    label: 'Random glide' },
                { value: 'hold',     label: 'Sample & hold' },
            ] },
            { id: 'amplitude', type: 'number', label: 'Amplitude', default: 1 },
            { id: 'offset',    type: 'number', label: 'Offset',    default: 0 },
            { id: 'bias',      type: 'number', label: 'Bias',      default: 0 },
            // 0: the cycle is Frequency in Hz. Above 0: one cycle lasts this many beats (¼ … 64) of the Clock.
            { id: 'beats',     type: 'number', label: 'Beats',     default: 0 },
            // Unwired: the project's master clock.
            { id: 'clock',     type: 'clock',  label: 'Clock' },
            { id: 'reset',     type: 'signal', label: 'Reset' },
        ],
        outputs: [
            { id: 'sine',     type: 'number', label: 'Sine'     },
            { id: 'square',   type: 'number', label: 'Square'   },
            { id: 'triangle', type: 'number', label: 'Triangle' },
            { id: 'saw',      type: 'number', label: 'Saw'      },
            { id: 'out',      type: 'number', label: 'Out'      },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    'logic.combine': {
        id: 'logic.combine',
        label: 'Logic',
        category: 'logic',
        runtime: 'any',
        singleton: false,
        keywords: ['logic', 'and', 'or', 'xor', 'nor', 'boolean', 'combine'],
        inputs: [
            { id: 'a', type: 'boolean', label: 'A', default: false },
            { id: 'b', type: 'boolean', label: 'B', default: false },
        ],
        outputs: [
            { id: 'both',    type: 'boolean', label: 'Both'    },
            { id: 'either',  type: 'boolean', label: 'Either'  },
            { id: 'one',     type: 'boolean', label: 'One'     },
            { id: 'neither', type: 'boolean', label: 'Neither' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    'math.extremes': {
        id: 'math.extremes',
        label: 'Extremes',
        category: 'math',
        runtime: 'any',
        singleton: false,
        keywords: ['min', 'max', 'least', 'greatest', 'smallest', 'largest', 'extremes'],
        inputs: [
            { id: 'a', type: 'number', label: 'A', default: 0 },
            { id: 'b', type: 'number', label: 'B', default: 0 },
        ],
        outputs: [
            { id: 'least',    type: 'number', label: 'Least'    },
            { id: 'greatest', type: 'number', label: 'Greatest' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    'math.round': {
        id: 'math.round',
        label: 'Round',
        category: 'math',
        runtime: 'any',
        singleton: false,
        keywords: ['round', 'floor', 'ceil', 'ceiling', 'integer', 'quantise', 'snap'],
        inputs: [
            { id: 'in', type: 'number', label: 'Value', default: 0 },
        ],
        outputs: [
            { id: 'round',   type: 'number', label: 'Nearest' },
            { id: 'floor',   type: 'number', label: 'Floor'   },
            { id: 'ceiling', type: 'number', label: 'Ceiling' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    'signal.ease': {
        id: 'signal.ease',
        label: 'Ease',
        category: 'signal',
        runtime: 'any',
        singleton: false,
        keywords: ['ease', 'easing', 'tween', 'smooth', 'smoothstep', 'bounce', 'curve', 'motion'],
        inputs: [
            { id: 'in', type: 'number', label: 'Progress', default: 0 },
        ],
        outputs: [
            { id: 'smooth',  type: 'number', label: 'Smooth'   },
            { id: 'easeIn',  type: 'number', label: 'Ease In'  },
            { id: 'easeOut', type: 'number', label: 'Ease Out' },
            { id: 'bounce',  type: 'number', label: 'Bounce'   },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    // The state wave (TD audit, 2026-08-20). Every one remembers through
    // context.frameMemory — per window, never React state — and reacts to
    // RISING EDGES, so a held button is one event, not sixty a second.
    'signal.counter': {
        id: 'signal.counter',
        label: 'Counter',
        category: 'signal',
        runtime: 'any',
        singleton: false,
        keywords: ['count', 'counter', 'increment', 'cue', 'index', 'step', 'tally'],
        inputs: [
            { id: 'count', type: 'boolean', label: 'Count', default: false },
            { id: 'reset', type: 'boolean', label: 'Reset', default: false },
            { id: 'step',  type: 'number',  label: 'Step',  default: 1     },
        ],
        outputs: [
            { id: 'out', type: 'number', label: 'Total' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    'signal.hold': {
        id: 'signal.hold',
        label: 'Hold',
        category: 'signal',
        runtime: 'any',
        singleton: false,
        keywords: ['hold', 'sample', 'freeze', 'latch', 'capture', 'snapshot'],
        inputs: [
            { id: 'value',  type: 'number',  label: 'Value',  default: 0     },
            { id: 'sample', type: 'boolean', label: 'Sample', default: false },
        ],
        outputs: [
            { id: 'out', type: 'number', label: 'Held' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    'signal.delay': {
        id: 'signal.delay',
        label: 'Delay',
        category: 'signal',
        runtime: 'any',
        singleton: false,
        keywords: ['delay', 'echo', 'lateness', 'shift', 'time', 'offset'],
        inputs: [
            { id: 'value', type: 'number', label: 'Value',     default: 0   },
            { id: 'delay', type: 'number', label: 'Delay (s)', default: 0.5 },
        ],
        outputs: [
            { id: 'out', type: 'number', label: 'Later' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    // WCAG 2.2 SC 2.3.1, three flashes or below: sits between any value and a
    // Lamp, DMX Out, a Laser Out level or a picture's brightness. The rule
    // (count, threshold, window, limit) is src/project/nodes/flashRule.js, the
    // same file the offline checks count with. No input turns it off: Limit
    // can only be stricter than three; empty, 0 or not a number reads three.
    'signal.flash': {
        id: 'signal.flash',
        label: 'Flash Guard',
        category: 'signal',
        runtime: 'any',
        singleton: false,
        keywords: ['flash', 'strobe', 'wcag', 'epilepsy', 'photosensitive', 'seizure', 'limit', 'safety', 'light', 'lamp', 'dmx', 'brightness'],
        inputs: [
            { id: 'value', type: 'number', label: 'Value', default: 0 },
            // What "full" is on this wire: 1 for the 0..1 convention, 255 for bytes.
            { id: 'full',  type: 'number', label: 'Full',  default: 1 },
            { id: 'limit', type: 'number', label: 'Limit', default: 3 },
        ],
        outputs: [
            { id: 'out',     type: 'number',  label: 'Guarded' },
            { id: 'rate',    type: 'number',  label: 'Rate'    },
            { id: 'limited', type: 'boolean', label: 'Limited' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    'signal.timer': {
        id: 'signal.timer',
        label: 'Timer',
        category: 'signal',
        runtime: 'any',
        singleton: false,
        keywords: ['timer', 'stopwatch', 'countdown', 'cue', 'duration', 'progress'],
        inputs: [
            { id: 'start',  type: 'boolean', label: 'Start',      default: false },
            { id: 'length', type: 'number',  label: 'Length (s)', default: 5     },
        ],
        outputs: [
            { id: 'elapsed',  type: 'number',  label: 'Elapsed (s)' },
            { id: 'progress', type: 'number',  label: 'Progress'    },
            { id: 'done',     type: 'boolean', label: 'Done'        },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    // The project's cue list (mappingState.cues) as wires — the list the desk's
    // cue runner and the Perform windows play. Where it is comes from the
    // shared cue clock (shared/cueClock.cjs), so the node, the desk and the
    // show's clock agree. Go and Back take a Button's presses, a Keyboard or a
    // beat; Jump a cue index; Loop, unwired, is the document's own switch.
    'signal.cue': {
        id: 'signal.cue',
        label: 'Cue',
        category: 'signal',
        runtime: 'any',
        singleton: false,
        keywords: ['cue', 'cue list', 'show', 'go', 'back', 'scene', 'look', 'fade', 'hold', 'running order'],
        inputs: [
            { id: 'go',   type: 'any',     label: 'Go'   },
            { id: 'back', type: 'any',     label: 'Back' },
            { id: 'jump', type: 'number',  label: 'Jump' },
            { id: 'loop', type: 'boolean', label: 'Loop' },
        ],
        outputs: [
            { id: 'index',    type: 'number',  label: 'Index'    },
            { id: 'name',     type: 'string',  label: 'Name'     },
            { id: 'look',     type: 'string',  label: 'Look'     },
            { id: 'progress', type: 'number',  label: 'Progress' },
            { id: 'fading',   type: 'boolean', label: 'Fading'   },
            { id: 'fired',    type: 'signal',  label: 'Fired'    },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    'signal.trigger': {
        id: 'signal.trigger',
        label: 'Trigger',
        category: 'signal',
        runtime: 'any',
        singleton: false,
        keywords: ['trigger', 'envelope', 'pulse', 'attack', 'release', 'fire', 'bang', 'hit'],
        inputs: [
            { id: 'fire',    type: 'boolean', label: 'Fire',        default: false },
            { id: 'attack',  type: 'number',  label: 'Attack (s)',  default: 0.1   },
            { id: 'hold',    type: 'number',  label: 'Hold (s)',    default: 0.2   },
            { id: 'release', type: 'number',  label: 'Release (s)', default: 0.5   },
        ],
        outputs: [
            { id: 'out', type: 'number', label: 'Envelope' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    'signal.speed': {
        id: 'signal.speed',
        label: 'Speed',
        category: 'signal',
        runtime: 'any',
        singleton: false,
        keywords: ['speed', 'accumulate', 'integrate', 'travel', 'spin', 'drive'],
        inputs: [
            { id: 'rate',  type: 'number',  label: 'Rate',  default: 0     },
            { id: 'reset', type: 'boolean', label: 'Reset', default: false },
        ],
        outputs: [
            { id: 'out', type: 'number', label: 'Travel' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    'logic.toggle': {
        id: 'logic.toggle',
        label: 'Toggle',
        category: 'logic',
        runtime: 'any',
        singleton: false,
        keywords: ['toggle', 'latch', 'flip', 'switch', 'on', 'off', 'state'],
        inputs: [
            { id: 'flip',  type: 'boolean', label: 'Flip',  default: false },
            { id: 'reset', type: 'boolean', label: 'Reset', default: false },
        ],
        outputs: [
            { id: 'out', type: 'boolean', label: 'On' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    // The vector/colour wave (TD audit, 2026-08-20). Pure taps and joins for
    // the two compound wire types — both alphabets, wire the reading you mean.
    'vector.split': {
        id: 'vector.split',
        label: 'Split',
        category: 'vector',
        runtime: 'any',
        singleton: false,
        keywords: ['split', 'xyz', 'axis', 'component', 'unpack', 'vector'],
        inputs: [
            { id: 'vector', type: 'vec3', label: 'Vector', default: [0, 0, 0] },
        ],
        outputs: [
            { id: 'x', type: 'number', label: 'X' },
            { id: 'y', type: 'number', label: 'Y' },
            { id: 'z', type: 'number', label: 'Z' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    'vector.combine': {
        id: 'vector.combine',
        label: 'Combine',
        category: 'vector',
        runtime: 'any',
        singleton: false,
        keywords: ['combine', 'xyz', 'pack', 'build', 'vector', 'compose'],
        inputs: [
            { id: 'x', type: 'number', label: 'X', default: 0 },
            { id: 'y', type: 'number', label: 'Y', default: 0 },
            { id: 'z', type: 'number', label: 'Z', default: 0 },
        ],
        outputs: [
            { id: 'out', type: 'vec3', label: 'Vector' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    'colour.split': {
        id: 'colour.split',
        label: 'Channels',
        category: 'colour',
        runtime: 'any',
        singleton: false,
        keywords: ['channels', 'rgb', 'hsl', 'hue', 'saturation', 'lightness', 'red', 'green', 'blue', 'split'],
        inputs: [
            { id: 'colour', type: 'color', label: 'Colour', default: '#5fa8ff' },
        ],
        outputs: [
            { id: 'red',        type: 'number', label: 'Red'        },
            { id: 'green',      type: 'number', label: 'Green'      },
            { id: 'blue',       type: 'number', label: 'Blue'       },
            { id: 'hue',        type: 'number', label: 'Hue'        },
            { id: 'saturation', type: 'number', label: 'Saturation' },
            { id: 'lightness',  type: 'number', label: 'Lightness'  },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    'colour.combine': {
        id: 'colour.combine',
        label: 'Compose',
        category: 'colour',
        runtime: 'any',
        singleton: false,
        keywords: ['compose', 'rgb', 'build', 'colour', 'combine', 'mix'],
        inputs: [
            { id: 'red',   type: 'number', label: 'Red',   default: 0 },
            { id: 'green', type: 'number', label: 'Green', default: 0 },
            { id: 'blue',  type: 'number', label: 'Blue',  default: 0 },
        ],
        outputs: [
            { id: 'out', type: 'color', label: 'Colour' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    'vector.distance': {
        id: 'vector.distance',
        label: 'Distance',
        category: 'vector',
        runtime: 'any',
        singleton: false,
        keywords: ['distance', 'length', 'proximity', 'near', 'far', 'apart', 'magnitude'],
        inputs: [
            { id: 'a', type: 'vec3', label: 'A', default: [0, 0, 0] },
            { id: 'b', type: 'vec3', label: 'B', default: [0, 0, 0] },
        ],
        outputs: [
            { id: 'distance', type: 'number', label: 'Distance' },
            { id: 'length',   type: 'number', label: 'Length'   },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    'vector.dot': {
        id: 'vector.dot',
        label: 'Dot',
        category: 'vector',
        runtime: 'any',
        singleton: false,
        keywords: ['dot', 'product', 'facing', 'angle', 'alignment', 'agree', 'towards'],
        inputs: [
            { id: 'a', type: 'vec3', label: 'A', default: [0, 0, 0] },
            { id: 'b', type: 'vec3', label: 'B', default: [0, 0, 0] },
        ],
        outputs: [
            { id: 'dot',   type: 'number', label: 'Dot'   },
            { id: 'angle', type: 'number', label: 'Angle' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    'vector.cross': {
        id: 'vector.cross',
        label: 'Cross',
        category: 'vector',
        runtime: 'any',
        singleton: false,
        keywords: ['cross', 'product', 'perpendicular', 'normal', 'sideways'],
        inputs: [
            { id: 'a', type: 'vec3', label: 'A', default: [0, 0, 0] },
            { id: 'b', type: 'vec3', label: 'B', default: [0, 0, 0] },
        ],
        outputs: [
            { id: 'out', type: 'vec3', label: 'Result' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    'vector.direction': {
        id: 'vector.direction',
        label: 'Direction',
        category: 'vector',
        runtime: 'any',
        singleton: false,
        keywords: ['direction', 'normalise', 'normalize', 'unit', 'heading', 'way'],
        inputs: [
            { id: 'vector', type: 'vec3', label: 'Vector', default: [0, 0, 0] },
        ],
        outputs: [
            { id: 'out', type: 'vec3', label: 'Result' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    'vector.rotation': {
        id: 'vector.rotation',
        label: 'Rotation',
        category: 'vector',
        runtime: 'any',
        singleton: false,
        keywords: ['rotation', 'rotate', 'spin', 'orbit', 'axis', 'turn', 'revolve'],
        inputs: [
            { id: 'vector', type: 'vec3',   label: 'Vector', default: [0, 0, 0] },
            { id: 'axis',   type: 'vec3',   label: 'Axis',   default: [0, 1, 0] },
            { id: 'angle',  type: 'number', label: 'Angle',  default: 0 },
        ],
        outputs: [
            { id: 'out', type: 'vec3', label: 'Result' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    'vector.aim': {
        id: 'vector.aim',
        label: 'Aim',
        category: 'vector',
        runtime: 'any',
        singleton: false,
        keywords: ['aim', 'face', 'look', 'lookat', 'towards', 'point at', 'orient'],
        inputs: [
            { id: 'from', type: 'vec3', label: 'From', default: [0, 0, 0] },
            { id: 'to',   type: 'vec3', label: 'To',   default: [0, 0, 0] },
        ],
        outputs: [
            { id: 'out', type: 'vec3', label: 'Rotation' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    'colour.ramp': {
        id: 'colour.ramp',
        label: 'Ramp',
        category: 'colour',
        runtime: 'any',
        singleton: false,
        keywords: ['ramp', 'gradient', 'palette', 'lookup', 'journey', 'blend', 'stops'],
        inputs: [
            { id: 'position', type: 'number', label: 'Position', default: 0         },
            { id: 'a',        type: 'color',  label: 'A',        default: '#000000' },
            { id: 'b',        type: 'color',  label: 'B',        default: '#5fa8ff' },
            { id: 'c',        type: 'color',  label: 'C',        default: '#ffffff' },
        ],
        outputs: [
            { id: 'out', type: 'color', label: 'Colour' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    // The geometry wave (TD audit, 2026-08-20): three primitives the entity
    // system always had, finally spoken as nodes — plus Transform, Array's
    // sibling for a single re-framed copy.
    'geom.cylinder': {
        id: 'geom.cylinder',
        label: 'Cylinder',
        category: 'geometry',
        runtime: 'any',
        singleton: false,
        keywords: ['cylinder', 'tube', 'column', 'pillar', 'drum'],
        inputs: [
            { id: 'color',    type: 'color',  label: 'Colour',   default: '#5fa8ff'   },
            { id: 'radius',   type: 'number', label: 'Radius',   default: 0.5         },
            { id: 'height',   type: 'number', label: 'Height',   default: 1.5         },
            { id: 'roughness', type: 'number', label: 'Roughness', default: 1         },
            { id: 'metalness', type: 'number', label: 'Metalness', default: 0         },
            { id: 'emissive',  type: 'color',  label: 'Emission',  default: '#000000' },
            { id: 'opacity',   type: 'number', label: 'Opacity',   default: 1         },
            { id: 'position', type: 'vec3',   label: 'Position', default: [0, 0.75, 0] },
            { id: 'rotation', type: 'vec3',   label: 'Rotation', default: [0, 0, 0]   },
        ],
        outputs: [
            { id: 'geometry', type: 'geometry', label: 'Geometry' },
        ],
        defaultValues: {},
        render: 'spatial-3d',
    },

    'geom.cone': {
        id: 'geom.cone',
        label: 'Cone',
        category: 'geometry',
        runtime: 'any',
        singleton: false,
        keywords: ['cone', 'spike', 'funnel', 'point'],
        inputs: [
            { id: 'color',    type: 'color',  label: 'Colour',   default: '#5fa8ff'   },
            { id: 'radius',   type: 'number', label: 'Radius',   default: 0.5         },
            { id: 'height',   type: 'number', label: 'Height',   default: 1.5         },
            { id: 'roughness', type: 'number', label: 'Roughness', default: 1         },
            { id: 'metalness', type: 'number', label: 'Metalness', default: 0         },
            { id: 'emissive',  type: 'color',  label: 'Emission',  default: '#000000' },
            { id: 'opacity',   type: 'number', label: 'Opacity',   default: 1         },
            { id: 'position', type: 'vec3',   label: 'Position', default: [0, 0.75, 0] },
            { id: 'rotation', type: 'vec3',   label: 'Rotation', default: [0, 0, 0]   },
        ],
        outputs: [
            { id: 'geometry', type: 'geometry', label: 'Geometry' },
        ],
        defaultValues: {},
        render: 'spatial-3d',
    },

    'geom.torus': {
        id: 'geom.torus',
        label: 'Torus',
        category: 'geometry',
        runtime: 'any',
        singleton: false,
        keywords: ['torus', 'ring', 'donut', 'hoop', 'loop'],
        inputs: [
            { id: 'color',    type: 'color',  label: 'Colour',   default: '#5fa8ff'  },
            { id: 'radius',   type: 'number', label: 'Radius',   default: 0.5        },
            { id: 'tube',     type: 'number', label: 'Tube',     default: 0.18       },
            { id: 'roughness', type: 'number', label: 'Roughness', default: 1         },
            { id: 'metalness', type: 'number', label: 'Metalness', default: 0         },
            { id: 'emissive',  type: 'color',  label: 'Emission',  default: '#000000' },
            { id: 'opacity',   type: 'number', label: 'Opacity',   default: 1         },
            { id: 'position', type: 'vec3',   label: 'Position', default: [0, 0.5, 0] },
            { id: 'rotation', type: 'vec3',   label: 'Rotation', default: [0, 0, 0]  },
        ],
        outputs: [
            { id: 'geometry', type: 'geometry', label: 'Geometry' },
        ],
        defaultValues: {},
        render: 'spatial-3d',
    },

    'geom.line': {
        id: 'geom.line',
        label: 'Line',
        category: 'geometry',
        runtime: 'any',
        singleton: false,
        keywords: ['line', 'stroke', 'segment', 'edge', 'beam', 'ray', 'between'],
        inputs: [
            { id: 'from',      type: 'vec3',   label: 'From',      default: [0, 0, 0] },
            { id: 'to',        type: 'vec3',   label: 'To',        default: [0, 1.5, 0] },
            { id: 'thickness', type: 'number', label: 'Thickness', default: 0.02 },
            { id: 'color',     type: 'color',  label: 'Colour',    default: '#5fa8ff' },
            { id: 'emissive',  type: 'color',  label: 'Emission',  default: '#000000' },
            { id: 'opacity',   type: 'number', label: 'Opacity',   default: 1 },
        ],
        outputs: [
            { id: 'geometry', type: 'geometry', label: 'Geometry' },
        ],
        defaultValues: {},
        render: 'spatial-3d',
    },

    'geom.circle': {
        id: 'geom.circle',
        label: 'Circle',
        category: 'geometry',
        runtime: 'any',
        singleton: false,
        keywords: ['circle', 'disc', 'round', 'ring', 'mark', 'spot'],
        inputs: [
            { id: 'color',     type: 'color',  label: 'Colour',    default: '#5fa8ff' },
            { id: 'radius',    type: 'number', label: 'Radius',    default: 0.5 },
            { id: 'roughness', type: 'number', label: 'Roughness', default: 1 },
            { id: 'metalness', type: 'number', label: 'Metalness', default: 0 },
            { id: 'emissive',  type: 'color',  label: 'Emission',  default: '#000000' },
            { id: 'opacity',   type: 'number', label: 'Opacity',   default: 1 },
            { id: 'position',  type: 'vec3',   label: 'Position',  default: [0, 0.5, 0] },
            { id: 'rotation',  type: 'vec3',   label: 'Rotation',  default: [0, 0, 0] },
        ],
        outputs: [
            { id: 'geometry', type: 'geometry', label: 'Geometry' },
        ],
        defaultValues: {},
        render: 'spatial-3d',
    },

    'geom.transform': {
        id: 'geom.transform',
        label: 'Transform',
        category: 'geometry',
        runtime: 'any',
        singleton: false,
        keywords: ['transform', 'move', 'rotate', 'scale', 'reframe', 'offset', 'place'],
        inputs: [
            // No default on geometry: a Transform re-frames what arrives, and
            // a bare Transform honestly carries nothing (PASS_THROUGH_PORTS).
            { id: 'geometry', type: 'geometry', label: 'Geometry'                    },
            { id: 'position', type: 'vec3',     label: 'Position', default: [0, 0, 0] },
            { id: 'rotation', type: 'vec3',     label: 'Rotation', default: [0, 0, 0] },
            { id: 'scale',    type: 'vec3',     label: 'Scale',    default: [1, 1, 1] },
        ],
        outputs: [
            { id: 'out', type: 'geometry', label: 'Out' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    // The operator's hands (TD audit, 2026-08-20): the desk's Go button and
    // a chosen key — the two ways a human fires a cue without leaving the
    // canvas.
    'view.button': {
        id: 'view.button',
        label: 'Button',
        category: 'view',
        runtime: 'any',
        singleton: false,
        keywords: ['button', 'go', 'press', 'fire', 'cue', 'bang', 'push'],
        inputs: [
            { id: 'title', type: 'string', label: 'Title', default: 'Go' },
        ],
        outputs: [
            { id: 'presses', type: 'number',  label: 'Presses' },
            { id: 'pressed', type: 'boolean', label: 'Pressed' },
        ],
        defaultValues: {
            presses: 0,
        },
        defaultFrame: { width: 220, height: 160 },
        render: 'panel-2d',
    },

    'device.keyboard': {
        id: 'device.keyboard',
        label: 'Keyboard',
        category: 'device',
        runtime: 'any',
        singleton: false,
        keywords: ['keyboard', 'key', 'spacebar', 'shortcut', 'press', 'go'],
        inputs: [
            { id: 'key', type: 'string', label: 'Key', default: 'Space' },
        ],
        outputs: [
            { id: 'pressed', type: 'boolean', label: 'Pressed' },
            { id: 'count',   type: 'number',  label: 'Count'   },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    // The continuous hands (works audit, 2026-10-21): a fader and a
    // two-axis pad, sized for a thumb. Button's split: the authored value
    // (node.values, written through an op on release) is what every window
    // agrees on; while THIS window's finger is down, Value follows the
    // finger through the live side channel and Held is true.
    'view.slider': {
        id: 'view.slider',
        label: 'Slider',
        category: 'view',
        runtime: 'any',
        singleton: false,
        keywords: ['slider', 'fader', 'level', 'dimmer', 'knob', 'range', 'touch', 'phone', 'remote'],
        inputs: [
            { id: 'title', type: 'string', label: 'Title', default: 'Level' },
            { id: 'min',   type: 'number', label: 'Min',   default: 0 },
            { id: 'max',   type: 'number', label: 'Max',   default: 1 },
            { id: 'direction', type: 'string', label: 'Direction', default: 'vertical', options: [
                { value: 'vertical',   label: 'Vertical' },
                { value: 'horizontal', label: 'Horizontal' },
            ] },
        ],
        outputs: [
            { id: 'value', type: 'number',  label: 'Value' },
            { id: 'held',  type: 'boolean', label: 'Held'  },
        ],
        defaultValues: {
            value: 0,
        },
        defaultFrame: { width: 160, height: 320 },
        render: 'panel-2d',
    },

    'view.pad': {
        id: 'view.pad',
        label: 'Pad',
        category: 'view',
        runtime: 'any',
        singleton: false,
        keywords: ['pad', 'joystick', 'stick', 'xy', 'twist', 'steer', 'touch', 'phone', 'remote'],
        inputs: [
            { id: 'title',  type: 'string',  label: 'Title',       default: 'Pad' },
            // On: letting go returns X and Y to the centre (a stick).
            // Off: the pad keeps where the finger left it (a position).
            { id: 'spring', type: 'boolean', label: 'Spring back', default: true },
        ],
        outputs: [
            { id: 'x',    type: 'number',  label: 'X'    },
            { id: 'y',    type: 'number',  label: 'Y'    },
            { id: 'held', type: 'boolean', label: 'Held' },
        ],
        defaultValues: {
            x: 0,
            y: 0,
        },
        defaultFrame: { width: 300, height: 340 },
        render: 'panel-2d',
    },

    // What the person's phone or screen is, as wires — the facts every work
    // used to re-derive by hand (halve the particles on a phone, slow down
    // for reduced motion, lay out for portrait, speak their language). Name,
    // Hue and Id are kept in THIS browser; where storage refuses they last
    // the visit. The browser is read by VisitorFeed, not by the runtime.
    'device.visitor': {
        id: 'device.visitor',
        label: 'Visitor',
        category: 'device',
        runtime: 'any',
        keywords: ['visitor', 'device', 'phone', 'mobile', 'screen', 'reduced motion', 'portrait', 'language', 'embed', 'name', 'presence'],
        inputs: [
            { id: 'newName', type: 'string', label: 'New name' },
        ],
        outputs: [
            { id: 'phone',         type: 'boolean', label: 'Phone'          },
            { id: 'reducedMotion', type: 'boolean', label: 'Reduced motion' },
            { id: 'portrait',      type: 'boolean', label: 'Portrait'       },
            { id: 'width',         type: 'number',  label: 'Width'          },
            { id: 'height',        type: 'number',  label: 'Height'         },
            { id: 'language',      type: 'string',  label: 'Language'       },
            { id: 'embedded',      type: 'boolean', label: 'Embedded'       },
            { id: 'name',          type: 'string',  label: 'Name'           },
            { id: 'hue',           type: 'number',  label: 'Hue'            },
            { id: 'visitorId',     type: 'string',  label: 'Id'             },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    // How the phone is tipped: deviceorientation's beta and gamma as x and y
    // in -1..1, level being however it was held when the first reading came.
    // iOS asks permission, and only inside a tap — TiltFeed asks on the
    // person's first tap anywhere on the page.
    'device.tilt': {
        id: 'device.tilt',
        label: 'Tilt',
        category: 'device',
        runtime: 'any',
        keywords: ['tilt', 'gyro', 'orientation', 'accelerometer', 'phone', 'lean', 'deviceorientation'],
        inputs: [
            { id: 'range', type: 'number', label: 'Range', default: 30 },
        ],
        outputs: [
            { id: 'x',    type: 'number',  label: 'X'    },
            { id: 'y',    type: 'number',  label: 'Y'    },
            { id: 'live', type: 'boolean', label: 'Live' },
        ],
        defaultValues: {},
        render: 'hidden',
    },

    // -----------------------------------------------------------------------
    // WORLD — nodes that define the space itself
    // -----------------------------------------------------------------------

    // RETIRED FROM THE PALETTE (2026-08-20, the Light split): one node was
    // two things — per-scope ambient/directional settings AND a placeable
    // lamp, deciding which by whether it had a parent. New documents use
    // `world.environment` (the settings) and `light.point` (the lamp). This
    // type keeps BOTH behaviours untouched so every existing document renders
    // exactly as it did; it is simply never offered again.
    'world.light': {
        id: 'world.light',
        label: 'Light',
        category: 'world',
        runtime: 'any',
        paletteHidden: true,
        inputs: [
            { id: 'ambientColor',           type: 'color',  label: 'Ambient Colour',     default: '#ffffff'  },
            { id: 'ambientIntensity',        type: 'number', label: 'Ambient Intensity', default: 0.8        },
            { id: 'directionalColor',        type: 'color',  label: 'Sun Colour',         default: '#fff7ea'  },
            { id: 'directionalIntensity',    type: 'number', label: 'Sun Intensity',      default: 1.05       },
            { id: 'directionalPosition',     type: 'vec3',   label: 'Sun Position',       default: [8, 12, 4] },
            { id: 'color',     type: 'color',  label: 'Colour',    default: '#ffe9c4'  },
            { id: 'intensity', type: 'number', label: 'Intensity', default: 6          },
            { id: 'position',  type: 'vec3',   label: 'Position',  default: [0, 1.6, 0] },
        ],
        outputs: [],
        defaultValues: {},
        render: 'spatial-3d',
    },

    // The scene's lighting SETTINGS, and only that: ambient wash + one sun.
    // TD's Environment Light, Blender's World + Sun. One per scope does the
    // work; the ● toggle picks the active one when several stand together.
    'world.environment': {
        id: 'world.environment',
        label: 'Environment',
        category: 'world',
        runtime: 'any',
        keywords: ['environment', 'lighting', 'ambient', 'sun', 'mood', 'wash', 'daylight'],
        inputs: [
            { id: 'ambientColor',        type: 'color',  label: 'Ambient Colour',    default: '#ffffff'  },
            { id: 'ambientIntensity',    type: 'number', label: 'Ambient Intensity', default: 0.8        },
            { id: 'directionalColor',    type: 'color',  label: 'Sun Colour',        default: '#fff7ea'  },
            { id: 'directionalIntensity', type: 'number', label: 'Sun Intensity',     default: 1.05       },
            { id: 'directionalPosition', type: 'vec3',   label: 'Sun Position',      default: [8, 12, 4] },
        ],
        outputs: [],
        defaultValues: {},
        render: 'hidden',
    },

    // The lamp, and only that: a real point light standing where you put it —
    // root or inside any container, no dual identity, no disappearing act.
    'light.point': {
        id: 'light.point',
        label: 'Light',
        category: 'world',
        runtime: 'any',
        keywords: ['light', 'lamp', 'point', 'glow', 'practical'],
        inputs: [
            { id: 'color',     type: 'color',  label: 'Colour',    default: '#ffe9c4'   },
            { id: 'intensity', type: 'number', label: 'Intensity', default: 6           },
            { id: 'position',  type: 'vec3',   label: 'Position',  default: [0, 1.6, 0] },
        ],
        outputs: [],
        defaultValues: {},
        render: 'spatial-3d',
    },

    // A stage lamp (docs/ai/vocabulary.md: a stage fixture), patch, picture and
    // DMX in one: its type and mode come from the fixture library
    // (src/rigbuild/types/library/), its bytes from shared/lampDmx.cjs — the
    // ones the lighting desk sends for the same lamp — and it stands in the
    // scene with a body and a beam that stops at the first surface it meets
    // (SpotLightObject's reach probe). Strobe and Zoom have no default: an
    // unwired one leaves its channel where the chart rests it.
    'light.lamp': {
        id: 'light.lamp',
        label: 'Lamp',
        category: 'world',
        runtime: 'any',
        keywords: ['lamp', 'fixture', 'stage', 'moving head', 'par', 'beam', 'spot', 'dmx', 'patch', 'rig', 'pan', 'tilt', 'dimmer'],
        inputs: [
            { id: 'dimmer',   type: 'number', label: 'Dimmer', default: 1 },
            { id: 'color',    type: 'color',  label: 'Colour', default: '#ffffff' },
            { id: 'pan',      type: 'number', label: 'Pan',    default: 0.5 },
            { id: 'tilt',     type: 'number', label: 'Tilt',   default: 0.5 },
            { id: 'strobe',   type: 'number', label: 'Strobe' },
            { id: 'zoom',     type: 'number', label: 'Zoom' },
            { id: 'position', type: 'vec3',   label: 'Position', default: [0, 3, 0] },
        ],
        outputs: [
            { id: 'dmx',   type: 'any',    label: 'DMX' },
            { id: 'patch', type: 'string', label: 'Patch' },
        ],
        // Type, mode, universe and address are set once for the rig, like
        // DMX Out's Rig: nothing upstream should re-patch a lamp mid-graph.
        // An empty mode is the type's default mode.
        defaultValues: { type: '', mode: '', universe: 1, address: 1 },
        configInputs: [
            { id: 'type',     type: 'string', label: 'Type' },
            { id: 'mode',     type: 'string', label: 'Mode' },
            { id: 'universe', type: 'number', label: 'Universe' },
            { id: 'address',  type: 'number', label: 'Address' },
            // How the lamp HANGS, set by hand (his N10269/N10301: "fix the 3d"
            // himself): its rest aim, as the Studio's spot aim — pan round the
            // vertical, tilt from straight down (0) to straight up (180) — over
            // the node's own rotation, the same one the room turns it by.
            { id: 'aimPan',   path: ['rotation'], type: 'spotAim', axis: 'pan',  label: 'Hangs: pan',  min: -180, max: 180, step: 1, unit: '°' },
            { id: 'aimTilt',  path: ['rotation'], type: 'spotAim', axis: 'tilt', label: 'Hangs: tilt', min: 0,    max: 180, step: 1, unit: '°' },
            // A lamp the fixture library has no file for (a venue's own bar)
            // still draws at its real size: Body (W × H × D, metres) and its
            // Cells, light sources spread along the long side, each a beam that
            // reaches Throw metres. Empty = the type's own body, one spot.
            { id: 'bodySize', type: 'vec3',   label: 'Body (m)' },
            { id: 'cells',    type: 'number', label: 'Cells' },
            { id: 'beamDeg',  type: 'number', label: 'Beam (°)' },
            { id: 'throw',    type: 'number', label: 'Throw (m)' },
        ],
        render: 'spatial-3d',
    },

    // A ROOM: a real venue's shell (walls, beam, curtain, pipes) drawn from
    // data, and the place its lamps stand in — Space > Show > Room > lamps,
    // the recursive brick of the di-core blueprint. Every part is a named box
    // in `room.parts` (room frame metres, x right, y to the stage, z up, floor
    // z = -1), so a fact fixed in the venue's data is fixed in the room.
    'world.room': {
        id: 'world.room',
        label: 'Room',
        category: 'world',
        runtime: 'any',
        singleton: false,
        keywords: ['room', 'venue', 'stage', 'hall', 'walls', 'place', 'rig', 'world'],
        inputs: [
            { id: 'position', type: 'vec3', label: 'Position', default: [0, 0, 0] },
            { id: 'rotation', type: 'vec3', label: 'Rotation', default: [0, 0, 0] },
            { id: 'scale',    type: 'vec3', label: 'Scale',    default: [1, 1, 1] },
        ],
        outputs: [],
        defaultValues: { room: { parts: [] } },
        render: 'spatial-3d',
    },

    'world.camera': {
        id: 'world.camera',
        label: 'Camera',
        category: 'world',
        runtime: 'any',
        inputs: [
            // Defaults are byte-identical to the room's built-in view, so a
            // Camera marked as the eye before being moved holds the shot the
            // room already had.
            { id: 'position', type: 'vec3',   label: 'Position', default: [0, 2.4, 6.5] },
            { id: 'lookAt',   type: 'vec3',   label: 'Look At',  default: [0, 0.75, 0]  },
            { id: 'fov',      type: 'number', label: 'FOV',      default: 50            },
        ],
        outputs: [],
        defaultValues: {},
        // spatial so it can stand somewhere and be carried by a container.
        // The ● toggle marks the eye per scope — EXPLICIT-ONLY, unlike
        // Light/Background/Grid's first-created fallback: an active camera
        // hijacks the view, so placing one must never steal the shot
        // (RawViewport.pickAuthoredCameraNode). The marked camera draws no
        // body; unmarked cameras draw a small housing marker.
        render: 'spatial-3d',
    },

    'world.background': {
        id: 'world.background',
        label: 'Background',
        category: 'world',
        runtime: 'any',
        inputs: [
            { id: 'color', type: 'color', label: 'Colour' },
        ],
        defaultValues: { color: '#0a0e16' },
        outputs: [],
        render: 'hidden',
    },

    'world.grid': {
        id: 'world.grid',
        label: 'Grid',
        category: 'world',
        runtime: 'any',
        inputs: [
            { id: 'visible', type: 'boolean', label: 'Visible', default: true     },
            { id: 'size',    type: 'number',  label: 'Size',    default: 24       },
            { id: 'color',   type: 'color',   label: 'Colour',   default: '#333333'},
        ],
        outputs: [],
        defaultValues: {},
        render: 'hidden',
    },

    // --- Agent ---------------------------------------------------------------

    'agent.keeper': {
        id: 'agent.keeper',
        label: 'Keeper',
        category: 'agent',
        // "Keeper" is the rite's word for it, not the one anyone searches with.
        // Without these, typing "local llm", "llama" or "openai" in the palette
        // found nothing and the node might as well not exist. Same words as the
        // keeper-node article's tags (src/wiki/wikiContent.js).
        keywords: ['local', 'llm', 'llama', 'llama.cpp', 'ollama', 'openai', 'model', 'ai', 'offline', 'keeper'],
        runtime: 'web',
        singleton: false,
        inputs: [
            { id: 'prompt', type: 'string', label: 'Prompt', default: '' },
        ],
        outputs: [
            { id: 'reply', type: 'string',  label: 'Reply' },
            { id: 'busy',  type: 'boolean', label: 'Busy'  },
        ],
        // Endpoint-shaped, not account-shaped: you name a URL and a model, so
        // nothing runs as anyone. At a festival that URL is a GPU box on the
        // same table and there is no internet — see docs/architecture/RAW_WORKSPACE.md.
        defaultValues: { endpoint: '', model: '', system: '' },
        // Config, not ports — you set these once for the room you are in, and
        // nothing upstream should be able to repoint the keeper mid-graph.
        // Without these the panel told you to "set an endpoint in the inspector"
        // and the inspector had no such field.
        configInputs: [
            { id: 'endpoint', type: 'string', label: 'Endpoint' },
            { id: 'model',    type: 'string', label: 'Model'    },
            { id: 'system',   type: 'string', label: 'System'   },
        ],
        // panel-2d for the same reason as the capture family: "no endpoint set"
        // and "the box isn't answering" are the normal states of this node, and
        // both need somewhere to be said.
        render: 'panel-2d',
        // The default 360x280 clipped the Ask button below the fold on a fresh
        // node — the panel carries setup text, a prompt box, an action row and a
        // reply, where the capture panels carry one video element.
        defaultFrame: { width: 380, height: 440 },
    },

    // -----------------------------------------------------------------------
    // CUSTOM — the null node, the extensibility primitive
    //
    // Start blank. Write code, define ports, embed sub-nodes, or layer
    // anything you want inside. The null node is how you write new node types
    // without leaving the graph.
    // -----------------------------------------------------------------------

    'node.null': {
        id: 'node.null',
        label: 'Null',
        category: 'custom',
        runtime: 'any',
        singleton: false,
        isNull: true,
        inputs: [],   // user-defined at instance level via portDefs
        outputs: [],  // user-defined at instance level via portDefs
        defaultValues: {
            body: '',       // code, config, or sub-graph definition
            portDefs: [],   // [{ dir: 'in'|'out', id, type, label, default? }]
        },
        render: 'hidden',
    },
}

// --- API ---

export const getNodeType = (typeId) => NODE_TYPES[typeId] || null

export const getPortType = (typeId) => PORT_TYPES[typeId] || PORT_TYPES.any

// Two ports are compatible if their types can be connected.
// 'any' connects to anything. color <-> vec3 are interchangeable.
export const arePortsCompatible = (fromType, toType) => {
    if (fromType === 'any' || toType === 'any') return true
    if (fromType === toType) return true
    const colorVec = (fromType === 'color' && toType === 'vec3') || (fromType === 'vec3' && toType === 'color')
    // One number fills all three (evaluateNodeInput converts at the link, as
    // Blender does): a Number into a Cube's Size makes it uniformly that big.
    // The audit's first wire a person tries; it was refused (2026-10-02).
    const numberToVec = fromType === 'number' && toType === 'vec3'
    return colorVec || numberToVec
}

// Two joints that do not fit, but one node between them makes them fit: a Number dropped on a DMX input is a
// DMX Channels. The wire puts that node there itself (RawEditor handleCreateEdge).
const BRIDGES = {
    'number>dmx': { typeId: 'dmx.channels', input: 'v1', output: 'dmx' },
    'color>dmx': { typeId: 'dmx.fixture', input: 'colour', output: 'dmx' },
    'light>dmx': { typeId: 'light.patch', input: 'light', output: 'dmx' },
}
export const bridgeFor = (fromType, toType) => (arePortsCompatible(fromType, toType) ? null : BRIDGES[`${fromType}>${toType}`] || null)
export const canWire = (fromType, toType) => arePortsCompatible(fromType, toType) || Boolean(BRIDGES[`${fromType}>${toType}`])

/** Where a wire of this type lands on a fresh node: the same type first, then anything it fits. */
export const landingPort = (node, fromType) => {
    const ports = getNodeInputs(node).filter((port) => arePortsCompatible(fromType, port.type))
    const first = landingFirst[node?.typeId]
    return ports.find((port) => port.id === first) || ports.find((port) => port.type === fromType) || ports[0] || null
}
// A number means the level, not the universe.
export const landingFirst = { 'dmx.channels': 'v1', 'dmx.fixture': 'dimmer' }

// Create a node instance from a type ID.
// The returned object is what gets stored in the document.
export const createNode = (typeId, options = {}) => {
    const type = getNodeType(typeId)
    if (!type) return null

    const defaultValues = {}
    for (const port of (type.inputs || [])) {
        if (port.default !== undefined) defaultValues[port.id] = port.default
    }
    Object.assign(defaultValues, type.defaultValues || {})
    const values = { ...defaultValues, ...(options.values || {}) }

    return {
        id:        options.id    || generateId('node'),
        typeId,
        // An operator family is born wearing its operation's name, not the
        // family's: place Math and the card says Add, because a canvas of
        // cards all reading "Math" would be worse than the thirteen types
        // this replaced.
        label:     options.label || getNodeOperationLabel({ typeId, values }) || type.label,
        values,
        graphX:    options.graphX    ?? 0,
        graphY:    options.graphY    ?? 0,
        runtimeId: options.runtimeId || null,
        parentId:  options.parentId  || null,
        // Same contract as createEntityOfType's: handed in by the caller so
        // this stays pure, and absent means unowned.
        createdBy: options.createdBy || null,
    }
}

// Create an edge between two node ports.
export const createEdge = (fromNodeId, fromPort, toNodeId, toPort, options = {}) => ({
    id:         options.id || generateId('edge'),
    fromNodeId,
    fromPort,
    toNodeId,
    toPort,
})

// List node types, optionally filtered by category, runtime context, or search query.
// Node types that are DECLARED here but have nothing behind them: no case in
// nodeGraphRuntime.js, no renderer, no capability code. Audited 2026-07-30 —
// `getUserMedia`, `requestMIDIAccess` and `RTCPeerConnection` appear zero times
// in src/, so nothing in the capture/device/streaming families can possibly
// function. Placing one used to yield either silence or, for panel-2d types, a
// generic text box that looked like a deliberate feature.
//
// They stay declared on purpose: each definition is the port contract to build
// against. They are withheld from the palette so the editor stops advertising
// work that does not exist. **Implementing one means deleting its line here** —
// that is the whole workflow. Backlog and order: docs/roadmaps/NODE_BACKLOG.md.
//
// Existing documents are untouched: nodes already placed still load and render.
// This gates creation, not existing content.
export const UNIMPLEMENTED_NODE_TYPES = new Set([
    // capture — no getUserMedia anywhere
    'source.ar',
    'source.insta360',
    'source.stereo',
    'source.realsense.d405',
    // devices — device.midi.in came off this list on 2026-08-08, device.midi.out
    // on 2026-08-21 (Web MIDI), device.osc.in and device.osc.out on 2026-10-21
    // (UDP through this machine's di.iiii, serverXR/src/osc). The PTZ camera
    // still has no video path behind its Frame.
    'device.ptz.osc',
    // streaming — no compositor, no transport
    'stream.compositor',
    'stream.switcher',
    'stream.output',
    'stream.controller',
    // structure — zero consumers outside this file
    'universe.node0',
    'universe.desk.2d',
    'universe.activate',
    'universe.link',
    'node.null'
])

// Nodes that are MEANT to hold other nodes. Not a capability — `parentId` lets
// any node hold any other, and that is deliberate (product decision
// 2026-07-19) — but an intention: these are the ones whose whole point is
// having an inside.
// THE INTERIOR-RENDERING RULE, in one place (the code lives in RawViewport's
// childMap): Geo and 3D Desk DRAW their children in the room — a place shows
// what stands in it. Scene (universe.world) and Constructor SUPPRESS them —
// a Scene is its own stage seen through its window, and a Constructor's
// inside is a workshop whose only public face is what reaches its doors.
// Kiosk, Studio and the code containers never stand in the room at all
// (render 'hidden'), so the rule does not touch them.
export const CONTAINER_TYPE_IDS = new Set([
    'universe.world',
    'universe.space',
    'universe.desk.3d',
    'geom.geo',
    'world.room',
    'universe.node0',
    'studio',
    'node.null',
    // The first container whose inside DEFINES its outside — see its
    // registry entry. The long-term intention stated below (this set
    // shrinking as nodes become graphs) starts here.
    'geom.constructor'
])

// …and everything else, which is made of CODE: a case in a JavaScript switch,
// not a graph of other nodes. Going inside a Cube shows an empty canvas — not
// because you have not built it yet, but because there is nothing there to
// build, and today there is no way for there to be.
//
// Derived rather than listed so it cannot rot as types are added. Stated at all
// so the UI can say WHICH of those two facts an empty canvas is: an empty room,
// or a thing that has no room. Showing one blank screen for both is what makes
// entering a node feel broken.
//
// The long-term intention is for this set to shrink: a cube defined by its own
// interior graph is the "everything is a constructor" direction. The first
// step exists — `geom.constructor` wears the geometry its doors carry, and the
// `geometry` port type finally has carriers — but the built-in Cube is still a
// case in a switch; REDEFINING the built-ins as constructor graphs is the part
// still ahead.
export const isNodeMadeOfCode = (typeId) => Boolean(NODE_TYPES[typeId]) && !CONTAINER_TYPE_IDS.has(typeId)

export const isNodeTypeImplemented = (typeId) => !UNIMPLEMENTED_NODE_TYPES.has(typeId)

// What other node tools call the same thing, so a person who knows one finds it here.
const OTHER_NAMES = {
    'value.number': 'constant slider fader float',
    'math.op': 'gain multiply add subtract maths',
    'math.range': 'remap scale math gain offset',
    'signal.lfo': 'lfo sine wave pulse square saw oscillator',
    'signal.lag': 'filter smooth slew',
    'node.null': 'null base through',
    'geom.geo': 'base container group comp subpatch',
    'view.text': 'comment note annotate',
    'dmx.channels': 'constant shuffle dmx to channels',
    'dmx.merge': 'priority htp ltp',
}

/** Can this node be stepped over: an input that is the same kind as an output, or a DMX Out (it goes quiet). */
export const bypassPort = (node, portId) => {
    const type = getNodeOutputs(node).find((port) => port.id === portId)?.type
    return type ? getNodeInputs(node).find((port) => port.type === type)?.id || null : null
}
export const canBypass = (node) => node?.typeId === 'device.dmx.universe.out' || getNodeOutputs(node).some((port) => bypassPort(node, port.id))

export const listNodeTypes = ({ category = 'all', query = '', runtime = 'any', includeUnimplemented = false } = {}) => {
    const q = String(query || '').trim().toLowerCase()
    return Object.values(NODE_TYPES).filter(type => {
        if (!includeUnimplemented && !isNodeTypeImplemented(type.id)) return false
        // paletteHidden = implemented but not offered here (a different class
        // from the shells: the code works, the palette just does not sell it).
        if (!includeUnimplemented && type.paletteHidden) return false
        if (category !== 'all' && type.category !== category) return false
        if (runtime !== 'any' && type.runtime !== 'any' && type.runtime !== runtime) return false
        if (!q) return true
        // word by word, so "dmx out" and "out dmx" both find it
        const text = `${type.label} ${type.id} ${type.category} ${(type.keywords || []).join(' ')} ${OTHER_NAMES[type.id] || ''}`.toLowerCase()
        return q.split(/\s+/).every((word) => text.includes(word))
    })
}

// Resolve the effective value of an input port on a node, following edges.
// nodes is a map { [id]: nodeInstance }. edges is an array of edge objects.
// Returns the connected output value if wired, otherwise the node's local value or port default.
// Get all input port definitions for a node, merging type-level and instance-level (null node) ports.
// DOORWAYS — how a container gets ports it did not declare.
//
// Place a `port.in` or `port.out` node INSIDE a container and a matching socket
// appears on that container's outer face. One interior node, one exterior port:
// the mechanism every mature node tool converged on independently (TouchDesigner
// In/Out operators, Blender's Group Input/Output, Max's inlet/outlet, Unreal's
// tunnel nodes, Houdini's subnet inputs).
//
// THE SOCKET'S IDENTITY IS THE DOORWAY NODE'S OWN id, never its label. That one
// choice removes three defects at once: renaming a door cannot break its wire,
// two people adding doors at once cannot collide on a name, and deleting a door
// and adding another cannot resurrect the old wire onto new plumbing.
//
// Order is DOCUMENT order, never graphX. Dragging a card commits an op per
// animation frame, so position-ordering would re-index a container's face while
// someone drags an unrelated node inside it, detaching every wire outside it in
// a scope nobody is looking at. Honest limit: after reconciliation, document
// order is server-sequence order, so a door created optimistically can change
// row on sync. Identity is stable; row is not.
export const DOORWAY_IN_TYPE_ID = 'port.in'
export const DOORWAY_OUT_TYPE_ID = 'port.out'
export const isDoorwayType = (typeId) => typeId === DOORWAY_IN_TYPE_ID || typeId === DOORWAY_OUT_TYPE_ID

const doorwaySocket = (doorNode) => ({
    id: doorNode.id,
    type: doorNode.values?.portType || 'any',
    label: doorNode.values?.label || doorNode.label || 'Door',
    // Load-bearing: without a default, an unwired door hands its container a
    // socket that draws, persists, survives a reload and carries undefined —
    // the exact forbidden shape, three clicks in.
    default: doorNode.values?.fallback ?? null
})

const doorwaysInside = (node, scopeNodes, typeId) => {
    if (!node?.id || !Array.isArray(scopeNodes)) return null
    const doors = scopeNodes.filter((other) => other?.typeId === typeId && other.parentId === node.id)
    return doors.length ? doors.map(doorwaySocket) : null
}

// Ports a kind grows from one node's OWN values (a Cue Stack's port per cue, a
// Text card's 'cue' input when it is a look card). Cached per values object, so
// the hot path hands back the same array until the values change.
const instanceInputsCache = new WeakMap()
const instanceOutputsCache = new WeakMap()
const withInstancePorts = (node, declared, grow, cache) => {
    const values = node?.values
    if (typeof grow !== 'function' || !values || typeof values !== 'object') return declared
    const hit = cache.get(values)
    if (hit && hit.declared === declared) return hit.ports
    const extra = grow(node) || []
    const ports = extra.length ? [...declared, ...extra] : declared
    cache.set(values, { declared, ports })
    return ports
}

export const getNodeInputs = (node, scopeNodes = null) => {
    const type = getNodeType(node?.typeId)
    if (!type) return []
    // node.null's dynamic ports come first and RETURN — so a null node cannot
    // grow doors. Stated out loud rather than silently true: every node in
    // production today is a node.null.
    if (type.isNull) return (node.values?.portDefs || []).filter(p => p.dir === 'in')
    // An operator family's port LABELS and DEFAULTS follow the operation the
    // node is set to; the ids never do, so a wire lands in the same place
    // whatever the menu says. Each operation's array is built once at module
    // load, so this stays a lookup on a hot path.
    const base = getNodeOperation(node)?.inputs || type.inputs || []
    const declared = withInstancePorts(node, base, type.instanceInputs, instanceInputsCache)
    const promoted = doorwaysInside(node, scopeNodes, DOORWAY_IN_TYPE_ID)
    // Guarded, not spread unconditionally: an unguarded `[...declared]` turns a
    // shared reference into a fresh array on every call, on a hot path, with
    // nothing throwing to say so.
    return promoted ? [...declared, ...promoted] : declared
}

// Get all output port definitions for a node, merging type-level and instance-level (null node) ports.
export const getNodeOutputs = (node, scopeNodes = null) => {
    const type = getNodeType(node?.typeId)
    if (!type) return []
    if (type.isNull) return (node.values?.portDefs || []).filter(p => p.dir === 'out')
    const declared = withInstancePorts(node, type.outputs || [], type.instanceOutputs, instanceOutputsCache)
    const promoted = doorwaysInside(node, scopeNodes, DOORWAY_OUT_TYPE_ID)
    return promoted ? [...declared, ...promoted] : declared
}
