import { PORT_TYPES, PORT_FITS } from '../nodeRegistry.js'

// What the installation panel knows about devices: KINDS, and nothing else.
//
// A kind is a small add-on: its name, the group it sits in on a machine's card
// (sees, hears, plays, shows, makes, controls, lights, senses), which side its
// port is on (out = it shares, in = it receives, none = it is there but carries
// nothing over a wire), what it carries, and how it is found. The panel draws a
// thing only through its kind; a device of a kind nobody registered is not
// drawn. A new kind of device is one registerKind call — the built-in kinds
// below use the same door as a kind somebody adds on the canvas
// ("+ a new kind", the machine.kind node) — docs/architecture/SPEC_machine_share.md.

export const THING_GROUPS = [
    { id: 'sees', label: 'Sees' },
    { id: 'hears', label: 'Hears' },
    { id: 'plays', label: 'Plays' },
    { id: 'shows', label: 'Shows' },
    { id: 'makes', label: 'Makes' },
    { id: 'controls', label: 'Controls' },
    { id: 'lights', label: 'Lights' },
    { id: 'senses', label: 'Senses' }
]
const GROUP_IDS = new Set(THING_GROUPS.map((group) => group.id))
const SIDES = new Set(['out', 'in', 'none'])
const SLUG = /^[a-z][a-z0-9-]{0,47}$/

// What travels on a wire. Each carrier is a port type, so the canvas's own
// wiring rules (arePortsCompatible) decide what fits.
const CARRIERS = {
    picture: { label: 'Picture', color: '#4cc274', fits: ['texture'] },
    sound: { label: 'Sound', color: '#4cc274' },
    midi: { label: 'MIDI', color: '#4cc274' },
    input: { label: 'Keys and pointer', color: '#4cc274' },
    data: { label: 'Data', color: '#4cc274' },
    light: { label: 'Light', color: '#4cc274' },
    motion: { label: 'Motion', color: '#4cc274' }
}

export const slugOf = (text) => String(text || '').toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)

const registerCarrier = (id, { label, color, fits = [] } = {}) => {
    if (!PORT_TYPES[id]) PORT_TYPES[id] = { label: label || id, color: color || '#4cc274' }
    for (const other of fits) {
        PORT_FITS[id] = [...new Set([...(PORT_FITS[id] || []), other])]
        PORT_FITS[other] = [...new Set([...(PORT_FITS[other] || []), id])]
    }
}
for (const [id, carrier] of Object.entries(CARRIERS)) registerCarrier(id, carrier)

const kinds = new Map()
let version = 0

/**
 * Register a kind of thing (an add-on). Returns the stored kind, or null when
 * the add-on is incomplete (no name, an unknown group or side).
 * @param {{ id?: string, label: string, group: string, side: 'out'|'in'|'none',
 *   carries?: string, find?: string, network?: boolean, examples?: string, source?: string }} addOn
 */
export const registerKind = (addOn = {}) => {
    const label = String(addOn.label || '').trim().slice(0, 40)
    const id = addOn.id ? String(addOn.id) : slugOf(label)
    if (!label || !SLUG.test(id) || !GROUP_IDS.has(addOn.group) || !SIDES.has(addOn.side)) return null
    const carries = addOn.side === 'none' ? null : (slugOf(addOn.carries) || 'data')
    if (carries) registerCarrier(carries, CARRIERS[carries] || { label: addOn.carries })
    const kind = {
        id,
        label,
        group: addOn.group,
        side: addOn.side,
        carries,
        find: String(addOn.find || '').slice(0, 120),
        network: Boolean(addOn.network),
        examples: String(addOn.examples || label.toLowerCase()).slice(0, 40),
        source: addOn.source || 'built-in'
    }
    const before = kinds.get(id)
    if (!before || JSON.stringify(before) !== JSON.stringify(kind)) {
        kinds.set(id, kind)
        version += 1
    }
    return kind
}

export const forgetKind = (id) => {
    if (kinds.delete(id)) version += 1
}
export const getKind = (id) => kinds.get(id) || null
export const listKinds = () => [...kinds.values()]
export const kindsInGroup = (group) => listKinds().filter((kind) => kind.group === group)
export const kindsVersion = () => version
// A group's examples for the right-click menu ("camera · NDI · stream"), from
// the kinds registered in it: an add-on's kind shows up here too.
export const groupExamples = (group, max = 3) => [...new Set(kindsInGroup(group)
    .filter((kind) => kind.side !== 'none')
    .flatMap((kind) => kind.examples.split(' · ')))].slice(0, max).join(' · ')
export const groupLabel = (id) => THING_GROUPS.find((group) => group.id === id)?.label || id

// The kinds a machine's own di.iiii lists today (serverXR/src/machines/things.js)
// and the network things its scans find. Registered through the same door as an
// add-on; nothing below is read by the panel except through getKind.
const BUILT_IN = [
    { id: 'camera', label: 'Camera', group: 'sees', side: 'out', carries: 'picture', examples: 'camera', find: 'the machine lists it (video devices)' },
    { id: 'screen', label: 'Screen', group: 'shows', side: 'in', carries: 'picture', examples: 'screen · TV · projector', find: 'the machine lists its outputs' },
    { id: 'gpu', label: 'Graphics', group: 'makes', side: 'none', examples: 'graphics', find: 'the machine lists its graphics cards' },
    { id: 'mic', label: 'Sound in', group: 'hears', side: 'out', carries: 'sound', examples: 'mic · line', find: 'the machine lists its inputs' },
    { id: 'speaker', label: 'Sound out', group: 'plays', side: 'in', carries: 'sound', examples: 'speakers', find: 'the machine lists its outputs' },
    { id: 'midi-in', label: 'MIDI in', group: 'controls', side: 'out', carries: 'midi', examples: 'MIDI', find: 'the machine lists its MIDI ports' },
    { id: 'midi-out', label: 'MIDI out', group: 'controls', side: 'in', carries: 'midi', examples: 'MIDI', find: 'the machine lists its MIDI ports' },
    { id: 'keyboard', label: 'Keyboard', group: 'controls', side: 'out', carries: 'input', examples: 'keys', find: 'the machine lists its input devices' },
    { id: 'mouse', label: 'Mouse', group: 'controls', side: 'out', carries: 'input', examples: 'pointer', find: 'the machine lists its input devices' },
    { id: 'usb', label: 'USB device', group: 'controls', side: 'out', carries: 'data', examples: 'USB', find: 'the machine lists its USB devices' },
    { id: 'clipboard', label: 'Clipboard', group: 'makes', side: 'out', carries: 'data', examples: 'clipboard', find: 'the machine always has one' },
    { id: 'ndi', label: 'Video from another app', group: 'sees', side: 'out', carries: 'picture', network: true, examples: 'NDI', find: 'the network scan (NDI)' },
    { id: 'light-node', label: 'Light node', group: 'lights', side: 'in', carries: 'light', network: true, examples: 'Art-Net', find: 'by address (Art-Net)' },
    { id: 'laser', label: 'Laser', group: 'lights', side: 'in', carries: 'light', examples: 'laser', find: 'by address' },
    { id: 'motion', label: 'Motion sensor', group: 'senses', side: 'out', carries: 'motion', examples: 'motion', find: 'by address' },
    { id: 'stream', label: 'Stream', group: 'sees', side: 'out', carries: 'picture', examples: 'stream', find: 'by address' }
]
for (const kind of BUILT_IN) registerKind(kind)

// Kinds somebody added on the canvas: each `machine.kind` node is one add-on.
// Called with the project's nodes on every change; an add-on whose node is gone
// is forgotten again. Returns the ids registered from the document.
const fromDocument = new Set()
export const ADDON_PREFIX = 'addon-'
export const syncDocumentKinds = (nodes = []) => {
    const now = new Set()
    for (const node of nodes) {
        if (node?.typeId !== 'machine.kind') continue
        const values = node.values || {}
        const label = String(values.name || '').trim()
        if (!label) continue
        const kind = registerKind({
            id: `${ADDON_PREFIX}${slugOf(label)}`,
            label,
            group: slugOf(values.group) || 'sees',
            side: slugOf(values.side) || 'out',
            carries: values.fits,
            find: values.find,
            source: node.id
        })
        if (kind) now.add(kind.id)
    }
    for (const id of fromDocument) if (!now.has(id)) forgetKind(id)
    fromDocument.clear()
    for (const id of now) fromDocument.add(id)
    return [...now]
}
