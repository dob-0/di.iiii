import { getNodeType } from '../../../project/nodeRegistry.js'
import { LIVE_FACE_TYPES } from '../../../project/nodes/liveFaceTypes.js'

// WHICH cards carry a live preview, and how it is made. Pure — cardGeometry
// reads it to grow the card, so it must never pull in three.js or a renderer.
//
// The rule the owner asked for (2026-09-14, "in TouchDesigner you always see
// what you do"): a node that makes something VISIBLE shows it on its card.
// That is every `render: 'spatial-3d'` type plus every type with a geometry
// output, plus the live lighting rig nodes, sorted into four ways of drawing:
//
//   body  — the node's own room body (RawViewport's renderNodeBody) with its
//           resolved values: cube, sphere, plane, cylinder, cone, torus, line,
//           circle.
//   shape — the node has no body of its own but CARRIES a shape: the geometry
//           descriptor it outputs (Geo, Merge, Array, Transform) or wears
//           (Constructor), drawn through the same renderer the room uses for
//           a worn shape.
//   light — a lit reference sphere, lit by the node's real light.
//   rig   — live 2D canvas preview of stage lamps, DMX fixture decoders, and
//           the live lighting desk (and Geo containers holding stage lamps).

// Visible in the room, but not previewed on the card — each for a reason:
const NO_PREVIEW = new Set([
    // Nothing to see: a sound source.
    'media.audio',
    // A playing video element per card is exactly the cost the preview budget
    // exists to avoid, and it would start fetching media just to be looked at.
    'media.video',
    // The model's file lives in document.assets, which the graph surface is
    // not handed — every model card would be an empty black box. Add it when
    // the surface receives the asset map.
    'geom.model',
    // Controls, not things made: a camera gizmo and a desk shell.
    'world.camera',
    'universe.desk.3d',
])

const LIGHT_TYPES = new Set(['world.light', 'light.point', 'world.environment'])
// 2D faces drawn by rigPreviewCanvas.js. A room and a beat and a fader join
// the light parts (owner N10532: "there no preview that i can see they as
// nodes"): the room shows its lamps, the beat its four beats, the fader its level.
const RIG_TYPES = new Set(['light.desk', 'light.apc40', 'light.cues', 'light.decode', 'light.lamp', 'world.room', 'signal.beat', 'view.slider'])
// Spatial, but their room body is a placeholder (a floor tile, a wireframe
// box) — the thing worth seeing is the shape they hold.
const SHAPE_CARRIERS = new Set(['geom.geo', 'geom.constructor'])

// A flat face, not a render: the picture an Image card holds and the colour a
// Colour card holds, drawn straight on the card (CardFace.jsx). Before this the
// two cards had an empty body and the name was drawn huge over the port label.
// The picture grows the card like a preview; the colour is a band in the card's
// own port row, so a palette laid out at the card's plain height never overlaps.
const FACE_TYPES = { 'view.image': 'image', 'value.color': 'swatch' }
const GROWING_FACES = new Set(['image'])
export const cardFaceKind = (typeId) => FACE_TYPES[typeId] || null

// The face of ONE node: a Text card that holds a picture (values.picture, an
// asset id — a look card carries its look drawn on the room photo) shows it
// like an Image card, above its text. A text card without one keeps its text.
export const nodeFaceKind = (node) => {
    if (!node) return null
    if (node.typeId === 'view.text' && typeof node.values?.picture === 'string' && node.values.picture) return 'image'
    return cardFaceKind(node.typeId)
}

const kindCache = new Map()

export const cardPreviewKind = (typeId) => {
    if (!typeId) return null
    if (kindCache.has(typeId)) return kindCache.get(typeId)
    const type = getNodeType(typeId)
    let kind = null
    if (type && FACE_TYPES[typeId]) kind = GROWING_FACES.has(FACE_TYPES[typeId]) ? FACE_TYPES[typeId] : null
    else if (type && !NO_PREVIEW.has(typeId)) {
        if (LIVE_FACE_TYPES.has(typeId)) kind = 'engine'
        else if (RIG_TYPES.has(typeId)) kind = 'rig'
        else if (LIGHT_TYPES.has(typeId)) kind = 'light'
        else if (SHAPE_CARRIERS.has(typeId)) kind = 'shape'
        else if (type.render === 'spatial-3d') kind = 'body'
        else if ((type.outputs || []).some((port) => port.type === 'geometry')) kind = 'shape'
    }
    kindCache.set(typeId, kind)
    return kind
}

export const hasCardPreview = (typeId) => cardPreviewKind(typeId) !== null
