// LAYERS — clips on top of clips, mixed (Emily, 2026-12-18: "option to layer
// visuals like one layer two layers and mix them").
//
// Resolume's model, kept small:
//   - Layer 1 is the clip the desk always had: `mapping.playing`. The beat
//     engine, cues and every older document keep reading that one field.
//   - `mapping.layers` are the layers ABOVE it, bottom to top (Layer 2, 3, 4).
//     Each plays one clip of the same bank, with its own opacity fader, blend
//     mode and bypass. Absent = no extra layers: older documents are unchanged.
//   - `mapping.layer1` holds Layer 1's own fader and bypass, written only when
//     they are not the defaults.
// A layer mixes over everything under it on every wall screen; a screen that
// plays its own clip (source kind `visual`) stays Layer 1 only.
//
// shared/projectSchema.cjs and src/shared/projectSchema.js normalise the same
// shape (normalizeMappingLayers); keep the three in step.

export const MAX_EXTRA_LAYERS = 3

export const LAYER_BLENDS = [
    { id: 'screen', label: 'Screen' },
    { id: 'add', label: 'Add' },
    { id: 'lighten', label: 'Lighten' },
    { id: 'normal', label: 'Normal' },
    { id: 'multiply', label: 'Multiply' },
    { id: 'difference', label: 'Difference' }
]
const BLEND_IDS = new Set(LAYER_BLENDS.map((blend) => blend.id))
export const DEFAULT_LAYER_BLEND = 'screen'

export const BASE_LAYER_ID = 'layer-1'

// CSS mix-blend-mode for a layer's blend. 'add' is plus-lighter, as for a
// surface's own blend in MapStage.jsx.
export const layerBlendCss = (blend) => {
    if (blend === 'add') return 'plus-lighter'
    return BLEND_IDS.has(blend) && blend !== 'normal' ? blend : 'normal'
}

const clamp01 = (value, fallback = 1) => {
    const number = Number(value)
    return Number.isFinite(number) ? Math.max(0, Math.min(1, number)) : fallback
}

export const extraLayersOf = (mapping) => (Array.isArray(mapping?.layers) ? mapping.layers : [])

// Layer 1 as the desk shows it: its clip is `playing`.
export const baseLayerOf = (mapping) => ({
    id: BASE_LAYER_ID,
    playing: mapping?.playing || '',
    opacity: clamp01(mapping?.layer1?.opacity, 1),
    bypass: mapping?.layer1?.bypass === true,
    blend: 'normal'
})

// Every layer, bottom (Layer 1) to top, each with its number.
export const allLayersOf = (mapping) => [baseLayerOf(mapping), ...extraLayersOf(mapping)]
    .map((layer, index) => ({ ...layer, number: index + 1 }))

// Whether anything about layers changes the picture: then the stage draws
// Layer 1 inside its own group and the layers over it.
export const layersInUse = (mapping) => {
    const base = baseLayerOf(mapping)
    return base.bypass || base.opacity < 1 || extraLayersOf(mapping).length > 0
}

// The `layer1` value to write: null when it is the default. Never undefined:
// an op travels as JSON, which drops an undefined key, and the old value stays.
export const layerOneValue = ({ opacity = 1, bypass = false } = {}) => {
    const out = {}
    const level = clamp01(opacity, 1)
    if (level < 1) out.opacity = level
    if (bypass === true) out.bypass = true
    return Object.keys(out).length ? out : null
}

let serial = 0
export const newLayerId = () => {
    serial += 1
    return `layer-${Date.now().toString(36)}-${serial}`
}

// A new empty layer on top. The bank stays as it is when it is full.
export const addLayer = (layers, id = newLayerId()) => {
    const list = Array.isArray(layers) ? layers : []
    if (list.length >= MAX_EXTRA_LAYERS) return list
    return [...list, { id, playing: '', opacity: 1, blend: DEFAULT_LAYER_BLEND }]
}

export const removeLayer = (layers, layerId) => (Array.isArray(layers) ? layers : []).filter((layer) => layer.id !== layerId)

export const patchLayer = (layers, layerId, patch) => (Array.isArray(layers) ? layers : []).map((layer) => {
    if (layer.id !== layerId) return layer
    const next = { ...layer, ...patch }
    if ('opacity' in patch) next.opacity = clamp01(patch.opacity, layer.opacity ?? 1)
    if ('blend' in patch && !BLEND_IDS.has(next.blend)) next.blend = DEFAULT_LAYER_BLEND
    if (next.bypass !== true) delete next.bypass
    return next
})

// Which layers a clip is playing on, by number (for the tile badges).
export const layerNumbersOf = (mapping, visualId) => allLayersOf(mapping)
    .filter((layer) => visualId && layer.playing === visualId)
    .map((layer) => layer.number)
