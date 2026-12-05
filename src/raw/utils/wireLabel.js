// Where a wire's status words go: beside the wire, never across it, never on a
// card, another wire or another label. Graph coordinates throughout.
//
// The wire is the canvas's cubic curve (buildWirePath). A label is a level box
// centred on a point of its wire and lifted just clear of the wire's highest
// point under it (or dropped below its lowest), so its own wire never runs
// through the words. Candidate points walk out from the middle; the first box
// that touches nothing wins. With no room for the reason, the state alone.

const LABEL_HEIGHT = 14
// 11px mono (raw.css .raw-wire-status): about 6.7px a character, plus air.
const CHAR_WIDTH = 6.7
const PAD = 6
const CLEAR = 3
const SPOTS = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82]

const wireDx = (from, to) => Math.max(30, Math.abs(to.x - from.x) * 0.4)

export const buildWirePath = (from, to) => {
    const dx = wireDx(from, to)
    return `M ${from.x} ${from.y} C ${from.x + dx} ${from.y}, ${to.x - dx} ${to.y}, ${to.x} ${to.y}`
}

export const wirePointAt = (from, to, t) => {
    const dx = wireDx(from, to)
    const u = 1 - t
    const a = u * u * u
    const b = 3 * u * u * t
    const c = 3 * u * t * t
    const d = t * t * t
    return {
        x: a * from.x + b * (from.x + dx) + c * (to.x - dx) + d * to.x,
        y: a * from.y + b * from.y + c * to.y + d * to.y
    }
}

export const sampleWire = (from, to, count = 96) => {
    const points = []
    for (let i = 0; i <= count; i += 1) points.push(wirePointAt(from, to, i / count))
    return points
}

const overlaps = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
const holds = (box, p) => p.x > box.x && p.x < box.x + box.w && p.y > box.y && p.y < box.y + box.h

export const labelWidth = (text) => Math.ceil(String(text).length * CHAR_WIDTH) + PAD * 2

/**
 * @param {{ from: {x,y}, to: {x,y}, texts: string[], boxes?: Array<{x,y,w,h}>,
 *   otherWires?: Array<Array<{x,y}>> }} args — texts in order of preference
 * @returns {{ x: number, y: number, text: string, box: {x,y,w,h}, free: boolean }}
 *   x, y = the box's centre (text-anchor middle, dominant-baseline central)
 */
export const placeWireLabel = ({ from, to, texts, boxes = [], otherWires = [] }) => {
    const own = sampleWire(from, to)
    const clear = (box) => !boxes.some((other) => overlaps(box, other))
        && !own.some((p) => holds(box, p))
        && !otherWires.some((points) => points.some((p) => holds(box, p)))
    const at = (t, text, side) => {
        const w = labelWidth(text)
        const centre = wirePointAt(from, to, t)
        const left = centre.x - w / 2
        const under = own.filter((p) => p.x >= left - 1 && p.x <= left + w + 1)
        const ys = under.length ? under.map((p) => p.y) : [centre.y]
        const y = side === 'above' ? Math.min(...ys) - CLEAR - LABEL_HEIGHT : Math.max(...ys) + CLEAR
        return { x: left, y, w, h: LABEL_HEIGHT }
    }
    for (const text of texts) {
        for (const t of SPOTS) {
            for (const side of ['above', 'below']) {
                const box = at(t, text, side)
                if (clear(box)) return { x: box.x + box.w / 2, y: box.y + box.h / 2, text, box, free: true }
            }
        }
    }
    const text = texts[texts.length - 1]
    const box = at(0.5, text, 'above')
    return { x: box.x + box.w / 2, y: box.y + box.h / 2, text, box, free: false }
}
