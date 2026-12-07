import { PORT_TYPES, PORT_FITS } from '../nodeRegistry.js'

// What the installation panel knows about devices: KINDS, and nothing else.
//
// A kind is a small add-on: its name, the group it sits in on a machine's card
// (sees, hears, plays, shows, makes, controls, lights, senses), which side its
// port is on (out = it shares, in = it receives, none = it is there but carries
// nothing over a wire), what it carries, and how it is found. A device of a kind
// nobody registered is still drawn: under "Other", with its own name and a data
// port (unknownKind) — a new kind of device never waits for panel code.
//
// Two sources of kinds, never mixed by side effect:
// - the built-in kinds below (what a machine's di.iiii lists today), fixed at load;
// - a document's own add-ons: each `machine.kind` node ("+ a new kind").
//   documentKinds(nodes) reads them, createKindBook(addOns) gives one lookup per
//   document, so two editors open at once never see each other's add-ons and
//   nothing global changes while a canvas renders.
// docs/architecture/SPEC_machine_share.md.

export const THING_GROUPS = [
    { id: 'sees', label: 'Sees' },
    { id: 'hears', label: 'Hears' },
    { id: 'plays', label: 'Plays' },
    { id: 'shows', label: 'Shows' },
    { id: 'makes', label: 'Makes' },
    { id: 'controls', label: 'Controls' },
    { id: 'lights', label: 'Lights' },
    { id: 'senses', label: 'Senses' },
    // A kind the panel has never seen (no add-on, not built in) sits here.
    { id: 'other', label: 'Other' }
]
const GROUP_IDS = new Set(THING_GROUPS.map((group) => group.id))
const SIDES = new Set(['out', 'in', 'none'])
const SLUG = /^[a-z][a-z0-9-]{0,47}$/

// What travels on a wire. Each carrier is a port type, so the canvas's own
// wiring rules (arePortsCompatible) decide what fits. Registered once, at load.
// One colour for every carrier (the design's node green). Port types carry a
// hex colour (the SVG wire's stroke), not a CSS token.
const CARRIER_COLOR = '#4cc274'
const CARRIERS = {
    picture: { label: 'Picture', fits: ['texture'] },
    sound: { label: 'Sound' },
    midi: { label: 'MIDI' },
    input: { label: 'Keys and pointer' },
    data: { label: 'Data' },
    light: { label: 'Light' },
    motion: { label: 'Motion' }
}
for (const [id, { label, fits = [] }] of Object.entries(CARRIERS)) {
    if (!PORT_TYPES[id]) PORT_TYPES[id] = { label, color: CARRIER_COLOR }
    for (const other of fits) {
        PORT_FITS[id] = [...new Set([...(PORT_FITS[id] || []), other])]
        PORT_FITS[other] = [...new Set([...(PORT_FITS[other] || []), id])]
    }
}
// An add-on may name a carrier of its own ("scent"): it fits only itself
// (arePortsCompatible: same type). Never "any": that would wire to every port.
const NEVER_CARRIED = new Set(['any'])

export const slugOf = (text) => String(text || '').toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)

/**
 * A complete kind from an add-on, or null when it is incomplete (no name, an
 * unknown group or side). Pure: it stores nothing.
 * @param {{ id?: string, label: string, group: string, side: 'out'|'in'|'none',
 *   carries?: string, find?: string, network?: boolean, examples?: string, source?: string }} addOn
 */
export const makeKind = (addOn = {}) => {
    const label = String(addOn.label || '').trim().slice(0, 40)
    const id = addOn.id ? String(addOn.id) : slugOf(label)
    if (!label || !SLUG.test(id) || !GROUP_IDS.has(addOn.group) || !SIDES.has(addOn.side)) return null
    const wanted = slugOf(addOn.carries)
    const carries = addOn.side === 'none' ? null : (wanted && !NEVER_CARRIED.has(wanted) ? wanted : 'data')
    return {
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
}

/**
 * "How to find it" as a rule a machine's list can be checked against:
 * "<kind it lists as> <pattern>" ("usb 1209:*") or a lone pattern with a * or
 * a : in it ("*glow*"). The pattern is matched, case ignored, against the
 * thing's id and its name; * is any run of characters. Anything else ("by
 * address", nothing) is no rule: no machine looks for it.
 * @returns {{ kind: string|null, pattern: string, test: (device) => boolean } | null}
 */
export const parseFindRule = (text) => {
    const words = String(text || '').trim().split(/\s+/).filter(Boolean)
    if (!words.length) return null
    let kind = null
    let pattern = null
    // "<kind> <pattern>": the kind one a machine lists, or a pattern that says
    // it is one (a * or a :) — so plain words ("by address") are no rule.
    if (words.length === 2 && SLUG.test(words[0]) && (BUILT_IN_BY_ID.has(words[0]) || /[*:]/.test(words[1]))) [kind, pattern] = words
    else if (words.length === 1 && /[*:]/.test(words[0])) [pattern] = words
    if (!pattern) return null
    const source = pattern.toLowerCase().split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')
    const re = new RegExp(`^${source}$`)
    return {
        kind,
        pattern,
        test: (device) => Boolean(device) && (!kind || device.kind === kind)
            && [device.id, device.label].some((value) => value != null && re.test(String(value).toLowerCase()))
    }
}

// The kinds a machine's own di.iiii lists today (serverXR/src/machines/things.js)
// and the network things its scans find.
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
    { id: 'stream', label: 'Stream', group: 'sees', side: 'out', carries: 'picture', examples: 'stream', find: 'by address' },
    // The generic receiver: anything that takes data (a thing no kind knows, a
    // tool on another machine) is added by its address and wired from any data out.
    { id: 'data-in', label: 'Data in', group: 'controls', side: 'in', carries: 'data', examples: 'any receiver', find: 'by address' }
].map(makeKind)
const BUILT_IN_BY_ID = new Map(BUILT_IN.map((kind) => [kind.id, kind]))

/**
 * A kind for a device whose kind nobody registered: "Other", its own name. Its
 * machine may say, per thing, which side it is on and what it carries (the
 * hello's `side` and `carries`, kept by serverXR/src/machines/hub.js); when it
 * says nothing the port is a data port out. A receiving thing ("side": "in")
 * is a data in-port, so any data out (a USB device, the clipboard) wires to it.
 */
export const unknownKind = (id, device = null) => {
    const clean = SLUG.test(String(id || '')) ? String(id) : 'thing'
    const words = clean.replace(/-/g, ' ')
    const side = SIDES.has(device?.side) ? device.side : 'out'
    const wanted = slugOf(device?.carries)
    const carries = side === 'none' ? null : (wanted && !NEVER_CARRIED.has(wanted) && SLUG.test(wanted) ? wanted : 'data')
    return { id: clean, label: words.charAt(0).toUpperCase() + words.slice(1), group: 'other', side, carries, find: 'the machine lists it', network: false, examples: words, source: 'machine', unknown: true }
}

// Kinds somebody added on the canvas: each `machine.kind` node is one add-on.
// Pure: reads the nodes, stores nothing.
export const ADDON_PREFIX = 'addon-'
export const documentKinds = (nodes = []) => {
    const out = []
    for (const node of nodes) {
        if (node?.typeId !== 'machine.kind') continue
        const values = node.values || {}
        const label = String(values.name || '').trim()
        if (!label) continue
        const kind = makeKind({
            id: `${ADDON_PREFIX}${slugOf(label)}`,
            label,
            group: slugOf(values.group) || 'sees',
            side: slugOf(values.side) || 'out',
            carries: values.fits,
            find: values.find,
            source: node.id
        })
        if (kind && !out.some((other) => other.id === kind.id)) out.push({ ...kind, rule: parseFindRule(kind.find) })
    }
    return out
}

/**
 * One document's kinds: the built-in ones plus its own add-ons.
 * resolve(device) is the kind a listed device is drawn as: an add-on whose
 * "How to find it" rule matches it first (a USB board that is really a glow
 * wall), then its own kind, then "Other".
 */
export const createKindBook = (addOns = []) => {
    const byId = new Map(BUILT_IN_BY_ID)
    for (const kind of addOns) if (kind && !BUILT_IN_BY_ID.has(kind.id)) byId.set(kind.id, kind)
    const withRules = addOns.filter((kind) => kind?.rule)
    const get = (id) => byId.get(id) || null
    const list = () => [...byId.values()]
    const inGroup = (group) => list().filter((kind) => kind.group === group)
    return {
        get,
        list,
        inGroup,
        addOns: () => [...addOns],
        resolve: (device) => {
            const own = byId.get(device?.kind)
            const rule = withRules.find((kind) => kind.rule.test(device))
            // A matched add-on keeps where its thing was found (a network find
            // stays one) and says it matched (its row names the kind).
            if (rule) return { ...rule, network: Boolean(own?.network), matched: true }
            return own || unknownKind(device?.kind, device)
        },
        // A group's examples for the right-click menu ("camera · NDI · stream"),
        // from the kinds in it: an add-on's kind shows up here too.
        examples: (group, max = 3) => [...new Set(inGroup(group)
            .filter((kind) => kind.side !== 'none')
            .flatMap((kind) => kind.examples.split(' · ')))].slice(0, max).join(' · ')
    }
}
export const BUILT_IN_KINDS = createKindBook()
export const getKind = (id) => BUILT_IN_KINDS.get(id)
export const groupLabel = (id) => THING_GROUPS.find((group) => group.id === id)?.label || id
