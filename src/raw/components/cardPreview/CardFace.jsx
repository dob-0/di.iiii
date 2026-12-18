import { TOP_PICTURE_HEIGHT, TOP_PICTURE_WIDTH } from '../../utils/cardGeometry.js'
import { nodeFaceKind } from './previewTypes.js'
import './cardPreview.css'

// The face of a card whose node HOLDS something flat: an Image card shows its
// picture, a Colour card its colour. Same slot and size as the live previews
// (below the ports), so no port or wire moves. Only real data: the picture is
// the project's own asset (document.assets), the colour is the node's value or
// what is wired into it; nothing there = one muted line saying so.
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i

export const cardFaceColour = (node, liveOutputs = null) => {
    const live = liveOutputs?.get?.(`${node?.id}:out`)
    const value = typeof live === 'string' ? live : node?.values?.value
    return typeof value === 'string' && HEX.test(value.trim()) ? value.trim() : null
}

export const cardFaceImageUrl = (node, assetMap = null) => {
    const id = node?.values?.src || node?.assetRef || node?.values?.picture || null
    if (!id) return null
    const asset = assetMap?.get?.(id)
    return (asset?.url || '').trim() || null
}

export default function CardFace({ node, top, width = TOP_PICTURE_WIDTH, height = TOP_PICTURE_HEIGHT, assetMap = null, liveOutputs = null }) {
    const kind = nodeFaceKind(node)
    const box = { top, width, height }
    if (kind === 'swatch') {
        const colour = cardFaceColour(node, liveOutputs)
        if (!colour) return <span className="raw-card-face raw-card-face--swatch is-empty" style={box} data-face="swatch">no colour</span>
        return (
            <span className="raw-card-face raw-card-face--swatch" style={{ ...box, background: colour }} data-face="swatch">
                <span className="raw-card-face-value">{colour}</span>
            </span>
        )
    }
    if (kind === 'image') {
        const url = cardFaceImageUrl(node, assetMap)
        if (!url) return <span className="raw-card-empty-hint" style={box}>No picture yet</span>
        // contain, never crop: a poster or a stage plot is read whole
        return (
            <img className="raw-card-face raw-card-face--image" style={box} src={url} alt="" loading="lazy" decoding="async" draggable={false} data-face="image" />
        )
    }
    return null
}
