import { PORT_TYPES, getNodeInputs, getNodeOperation, getNodeOperations, getNodeType } from '../nodeRegistry.js'

const portToInspectorField = (port, node = null) => {
    const label = port.zero ? `${port.label}, 0 = ${port.zero}` : port.label || port.id
    const path = [port.id]
    if (node?.typeId === 'view.image' && port.id === 'src') {
        return { label, path, type: 'asset', portType: 'texture', assetKind: 'image' }
    }
    // The file-backed nodes pick from the document's assets rather than
    // typing an id by hand. Kind-filtered so a sound never offers a mesh.
    const ASSET_PICKERS = { 'geom.model': 'model', 'media.video': 'video', 'media.audio': 'audio' }
    if (port.id === 'src' && ASSET_PICKERS[node?.typeId]) {
        return { label, path, type: 'asset', portType: 'string', assetKind: ASSET_PICKERS[node.typeId] }
    }
    // Laser File reads an ILDA (.ild) or an SVG: no media kind names both, so every asset is offered and
    // the node says what it made of the bytes on its Status port.
    if (port.id === 'src' && node?.typeId === 'laser.file') {
        return { label, path, type: 'asset', portType: 'string' }
    }
    // A doorway's `portType` decides what its socket on the container will
    // carry, so it must be CHOSEN from the real list rather than typed — a typo
    // yields a port type nothing is compatible with, and the only symptom is a
    // wire that refuses to connect for no visible reason.
    if (port.id === 'portType' && (node?.typeId === 'port.in' || node?.typeId === 'port.out')) {
        return {
            label,
            path,
            type: 'select',
            portType: 'string',
            options: Object.entries(PORT_TYPES).map(([value, meta]) => ({ value, label: meta.label }))
        }
    }
    // A port (or configInput) that declares its own `options` is a choice, not
    // a typed string — the doorway rule above, generalised so a node type can
    // say so in the registry instead of being special-cased here. DMX Out's
    // `rig` is the first: two rigs answer to the node and typing the word is
    // exactly how you get a node that silently does nothing.
    if (Array.isArray(port.options) && port.options.length) {
        return {
            label,
            path,
            type: 'select',
            portType: port.type || 'string',
            options: port.options.map((option) => (
                typeof option === 'string'
                    ? { value: option, label: option }
                    : { value: option.value, label: option.label || option.value }
            ))
        }
    }
    // An `any` joint a person also switches by hand (DMX Out's On).
    if (port.toggle) return { label, path, type: 'checkbox', portType: 'boolean' }
    // The choices live outside the registry: the looks of the show this di holds.
    if (port.optionsFrom) return { label, path, type: 'select', portType: port.type || 'string', optionsFrom: port.optionsFrom }
    // default '' = "nothing picked" is a real answer (Look Colour), so the box can go back to it
    if (port.type === 'color') return { label, path, type: 'color', portType: 'color', ...(port.default === '' ? { optional: true } : {}) }
    if (port.type === 'boolean') return { label, path, type: 'checkbox', portType: 'boolean' }
    if (port.type === 'number') return { label, path, type: 'number', min: port.min, max: port.max, step: port.step, portType: 'number', default: port.default }
    if (port.type === 'string') {
        const isMultiline = port.id === 'body' || port.id === 'text' || port.id === 'content'
        // `note` is a sentence the field must be read with — the first is a
        // licence line beside a Send Out's name (topOperators.js); `maxLength`
        // is the server's own limit, stated at the box rather than after it.
        return {
            label, path, type: isMultiline ? 'textarea' : 'text', portType: 'string',
            ...(port.note ? { note: port.note } : {}),
            ...(port.maxLength ? { maxLength: port.maxLength } : {})
        }
    }
    if (port.type === 'vec3') return { label, path, type: 'vec3', portType: 'vec3', default: port.default }
    if (port.type === 'geometry' || port.type === 'texture' || port.type === 'signal' || port.type === 'laser' || port.type === 'clock' || port.type === 'dmx' || port.type === 'light') {
        return { label, path, type: 'connection', portType: port.type }
    }
    return { label, path, type: 'text', portType: port.type || 'any' }
}

// Every node type — not just node.null — gets this section, so any brick can
// optionally be viewed/edited "as code" (product decision 2026-07-19). Stored
// under a reserved values.__code key so it never collides with node.null's
// real values.body (that stays load-bearing, read by getNodeInputs/
// getNodeOutputs) or any future type's own body-named port. Stays fully
// inert — nothing reads or executes values.__code anywhere; it's storage and
// display only.
//
// `component: 'values'` (section AND field) is required, not decorative: the
// inspector's values map only ever has one top-level `values` key for a
// node, so a section with its own distinct `id` (needed as a stable React
// key, and to render as its own labeled block) must explicitly route reads
// (section.component, the id-lookup fallback) and writes (field.component)
// back to that shared object — same pattern the World section already uses
// for its own fields.
const CODE_SECTION = {
    id: 'code',
    // The label says what the box actually does: nothing executes this yet.
    // Before, an editable "Code / Body" with no caveat was the whole
    // inspector for input-less nodes — the single most dishonest surface the
    // 2026-08-18 node truth audit found.
    label: 'Code — stored, not run',
    component: 'values',
    fields: [{ label: 'Body', path: ['__code'], type: 'textarea', portType: 'string', component: 'values' }]
}

// An input port with a wire into it reads the wire, not the stored value —
// the sheet used to offer the box anyway and a typed value was silently
// ignored (festival-machine inventory 2026-09-06). `wired` lets the inspector
// show the field read-only and say why. A field's first path segment is the
// port id, and the edge's toPort is the same id.
const markWiredFields = (fields, wiredPortIds = []) => {
    if (!wiredPortIds.length) return fields
    const wired = new Set(wiredPortIds)
    return fields.map((field) => (wired.has(field.path?.[0]) ? { ...field, wired: true } : field))
}

export const deriveNodeInspectorSections = (node, { wiredPortIds = [] } = {}) => {
    if (!node) return []
    const typeId = node.typeId || node.definitionId
    const type = getNodeType(typeId)
    if (!type) return []

    if (type.isNull) {
        const dynamicPorts = (node.values?.portDefs || [])
            .filter((port) => port.dir === 'in')
            .map((port) => portToInspectorField(port, node))
            .filter(Boolean)

        return [
            {
                id: 'values',
                label: 'Node',
                fields: markWiredFields([
                    { label: 'Body', path: ['body'], type: 'textarea', portType: 'string' },
                    ...dynamicPorts
                ], wiredPortIds)
            },
            CODE_SECTION
        ]
    }

    // Some node types store real user-facing config in defaultValues that
    // isn't also a port (an OSC target IP/port, an RTMP destination, a
    // recording filename pattern) — those were never surfaced anywhere in
    // the inspector at all, unlike port-backed fields. configInputs
    // declares them in the same {id, type, label} shape as a port; they
    // read/write node.values[id] through the exact same path mechanism.
    // An operator family's operation is the first thing on the sheet, above
    // the ports — it decides what the ports mean, so reading it after them
    // would be reading the answer before the question. It is a parameter, not
    // a port: nothing can wire an operation, because a card whose identity
    // changed on a live wire could not be read off the canvas.
    const operations = getNodeOperations(typeId)
    const operationField = operations
        ? [{
            label: 'Operation',
            path: ['operation'],
            type: 'select',
            portType: 'string',
            options: operations.map(({ value, label }) => ({ value, label }))
        }]
        : []

    // The PORTS the operation actually presents, not the type's static shape:
    // Sin's second port is labelled Unused, Multiply's default is 1 and Add's
    // is 0. A port the operation does not read is dropped from the sheet — it
    // stays ON THE CARD, so a wire into it is never hidden, but offering an
    // editable box for a number nothing will read is the kind of dishonest
    // surface the 2026-08-18 node truth audit went looking for.
    // Doorway-promoted sockets are deliberately not here either: the sheet
    // edits a node's own values, and a promoted socket belongs to its door.
    const declaredInputs = (getNodeOperation(node)?.inputs || type.inputs || []).filter((port) => !port.unused)
    const fields = [...operationField, ...(type.instanceFields ? [...(type.configInputs || []), ...getNodeInputs(node)] : [...declaredInputs, ...(type.configInputs || [])])]
        .map((port) => (port.path ? port : portToInspectorField(port, node)))
        .filter(Boolean)

    // For value/source nodes with no inputs but an editable `value` field
    if (!fields.length && node.values !== undefined && 'value' in { ...type.defaultValues }) {
        const outType = type.outputs?.[0]?.type
        const fieldType = outType === 'color' ? 'color'
            : outType === 'number' ? 'number'
            : outType === 'vec3' ? 'vec3'
            : outType === 'boolean' ? 'checkbox'
            : 'text'
        fields.push({ label: type.label || 'Value', path: ['value'], type: fieldType, portType: outType || 'any' })
    }

    // The column's Settings: the operation (an operator family's first
    // thing, not a port) and the values typed into its inputs. "Ports" is the
    // section below it in the column, which says where each wire attaches and
    // what is in it now (audit 2026-10-05 §3.5; docs/ai/vocabulary.md: `port`
    // means where a wire attaches).
    const sections = fields.length
        ? [{ id: 'values', label: operations ? 'Operation and settings' : 'Settings', fields: markWiredFields(fields, wiredPortIds) }]
        : []
    // Only when there IS stored code. The section used to ship on every node —
    // a dead "Code — stored, not run" textarea under every Cube and Sphere,
    // which the UX audit named the one systemic clutter generator ("useless
    // infos", in the owner's words). A node.null keeps it unconditionally
    // above: code is that type's whole identity. Anything else earns the box
    // by actually carrying something in it.
    if (typeof node.values?.__code === 'string' && node.values.__code.trim()) {
        sections.push(CODE_SECTION)
    }
    return sections
}
