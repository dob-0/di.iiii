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
const CHAR_WIDTH = 8.5  // 14 px mono (raw.css .raw-wire-status)
const PAD = 6
const CLEAR = 3
const SPOTS = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82]
// In a view that shows only part of a wire the label walks every point of
// the wire's shown part, from its middle out, and may stand beside it (a wire
// that runs down); at most VIEW_SPOTS of them are tried.
const VIEW_SPOTS = 120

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

// A wire that would pass under a card that is not its own end goes round it:
// out of its port, up (or down) to a lane clear of every card between its two
// ends, along the lane, and down into its port. Only the wires that need it.
const LANE_GAP = 24
const cubicPoints = (a, b, count = 48) => {
    const dx = wireDx(a, b)
    const out = []
    for (let i = 0; i <= count; i += 1) {
        const t = i / count
        const u = 1 - t
        out.push({
            x: u * u * u * a.x + 3 * u * u * t * (a.x + dx) + 3 * u * t * t * (b.x - dx) + t * t * t * b.x,
            y: u * u * u * a.y + 3 * u * u * t * a.y + 3 * u * t * t * b.y + t * t * t * b.y
        })
    }
    return out
}
/**
 * @param {{x,y}} from  @param {{x,y}} to
 * @param {Array<{x,y,w,h}>} boxes  cards, the wire's own two left out
 * @returns {{ d: string, points: Array<{x,y}>, routed: boolean }}
 */
// A wire to a card in the same column or to its left (a phone's one column,
// round 7a of #1430) that would pass under a card between its ends goes round
// by the gutters: out of its port to the right of the column, along it to the
// gap next to its end card, across that gap, down (or up) the left gutter and
// into its port. Square turns with a small radius, as a circuit drawing.
const GUTTER_IN = 14
const gutterRoute = (from, to, boxes, straight) => {
    const down = to.y > from.y
    const lo = Math.min(from.y, to.y)
    const hi = Math.max(from.y, to.y)
    const x1 = Math.min(from.x, to.x)
    const x2 = Math.max(from.x, to.x)
    const near = boxes.filter((box) => box.x < x2 + 40 && box.x + box.w > x1 - 40 && box.y < hi && box.y + box.h > lo)
    if (!near.length) return straight
    const right = Math.max(from.x, ...near.map((box) => box.x + box.w)) + LANE_GAP
    const left = Math.min(to.x, ...near.map((box) => box.x)) - GUTTER_IN
    const edges = down
        ? near.filter((box) => box.y + box.h < to.y).map((box) => box.y + box.h + LANE_GAP)
        : near.filter((box) => box.y > to.y).map((box) => box.y - LANE_GAP)
    if (!edges.length) return straight
    const lane = down ? Math.max(...edges) : Math.min(...edges)
    const s = down ? 1 : -1
    const r = 8
    const d = `M ${from.x} ${from.y} H ${right - r} Q ${right} ${from.y} ${right} ${from.y + s * r} V ${lane - s * r} Q ${right} ${lane} ${right - r} ${lane} H ${left + r} Q ${left} ${lane} ${left} ${lane + s * r} V ${to.y - s * r} Q ${left} ${to.y} ${left + r} ${to.y} H ${to.x}`
    const points = []
    const run = (a, b) => {
        const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 8))
        for (let i = 0; i <= steps; i += 1) points.push({ x: a.x + ((b.x - a.x) * i) / steps, y: a.y + ((b.y - a.y) * i) / steps })
    }
    run(from, { x: right, y: from.y })
    run({ x: right, y: from.y }, { x: right, y: lane })
    run({ x: right, y: lane }, { x: left, y: lane })
    run({ x: left, y: lane }, { x: left, y: to.y })
    run({ x: left, y: to.y }, to)
    return { d, points, routed: true }
}

// `own`: the wire's two end cards. A wire to a card left of (or under) its
// source curled back through its own cards (a phone's Machine A -> Machine B,
// round 7b of #1430, part 3): it goes round them by the gutters as well; only
// the few px at each port are its own to cross.
const NEAR_PORT = 24
export const routeWire = (from, to, boxes = [], own = []) => {
    const straight = { d: buildWirePath(from, to), points: sampleWire(from, to), routed: false }
    if (to.x - from.x < 120) {
        const nearPort = (p) => Math.hypot(p.x - from.x, p.y - from.y) < NEAR_PORT || Math.hypot(p.x - to.x, p.y - to.y) < NEAR_PORT
        const hits = straight.points.some((p) => boxes.some((box) => holds(box, p)) || (!nearPort(p) && own.some((box) => holds(box, p))))
        return hits ? gutterRoute(from, to, [...boxes, ...own], straight) : straight
    }
    const hit = straight.points.some((p) => boxes.some((box) => holds(box, p)))
    if (!hit) return straight
    const between = boxes.filter((box) => box.x < to.x - 20 && box.x + box.w > from.x + 20)
    const left = Math.min(...between.map((box) => box.x)) - LANE_GAP
    const right = Math.max(...between.map((box) => box.x + box.w)) + LANE_GAP
    const above = Math.min(...between.map((box) => box.y)) - LANE_GAP
    const below = Math.max(...between.map((box) => box.y + box.h)) + LANE_GAP
    const middle = (from.y + to.y) / 2
    const lane = Math.abs(middle - above) <= Math.abs(below - middle) ? above : below
    const w1 = { x: Math.max(from.x + 40, left), y: lane }
    const w2 = { x: Math.min(to.x - 40, right), y: lane }
    if (w2.x <= w1.x) return straight
    const d = `M ${from.x} ${from.y} C ${from.x + wireDx(from, w1)} ${from.y}, ${w1.x - wireDx(from, w1)} ${lane}, ${w1.x} ${lane} L ${w2.x} ${lane} C ${w2.x + wireDx(w2, to)} ${lane}, ${to.x - wireDx(w2, to)} ${to.y}, ${to.x} ${to.y}`
    const run = []
    for (let x = w1.x; x <= w2.x; x += 8) run.push({ x, y: lane })
    return { d, points: [...cubicPoints(from, w1), ...run, ...cubicPoints(w2, to)], routed: true, lane: { y: lane, x1: w1.x, x2: w2.x } }
}

/**
 * Wires that run side by side (round 6 of #1430: two wires routed round the
 * same card shared one lane and each printed "saved · not running yet", the two
 * labels stacked): routed wires on the same lane, their runs overlapping, with
 * the same status words, are one bundle and say it once.
 *
 * @param {Array<{ id, lane?: {y,x1,x2}, text: string }>} wires  `text`: the status words
 * @returns {Map<string, { lead: string, count: number }>} every wire in a bundle of 2 or more
 */
export const bundleWires = (wires) => {
    const groups = []
    for (const wire of wires) {
        if (!wire.lane || !wire.text) continue
        const group = groups.find((g) => g.text === wire.text && Math.abs(g.y - wire.lane.y) < 1
            && g.x1 < wire.lane.x2 && wire.lane.x1 < g.x2)
        if (group) {
            group.ids.push(wire.id)
            group.x1 = Math.min(group.x1, wire.lane.x1)
            group.x2 = Math.max(group.x2, wire.lane.x2)
        } else {
            groups.push({ text: wire.text, y: wire.lane.y, x1: wire.lane.x1, x2: wire.lane.x2, ids: [wire.id] })
        }
    }
    const out = new Map()
    for (const group of groups) {
        if (group.ids.length < 2) continue
        for (const id of group.ids) out.set(id, { lead: group.ids[0], count: group.ids.length })
    }
    return out
}

const overlaps = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
const holds = (box, p) => p.x > box.x && p.x < box.x + box.w && p.y > box.y && p.y < box.y + box.h

// A text may hold "\n": a label of two lines (round 7b of #1430, review #4 S4:
// "saved …" with ~340 px free between two cards, crossed by two other wires,
// where "saved ·" over "not running yet" fits whole).
export const labelLines = (text) => String(text).split('\n')
// The words whole, on one line or two: a shortened text ("saved …") is never
// shown (review #4 of #1430, S4); short of room the words stay back and the
// line says the state (round 7f: a phone showed "saved …").
export const isShortened = (text) => / …$/.test(String(text))
export const wholeTexts = (texts) => texts.filter((text) => !isShortened(text))
export const LINE_STEP = 16
export const labelWidth = (text) => Math.ceil(Math.max(...labelLines(text).map((line) => line.length)) * CHAR_WIDTH) + PAD * 2
const labelHeight = (text) => LABEL_HEIGHT + (labelLines(text).length - 1) * LINE_STEP

/** The words in two lines, broken at the " · " nearest their middle; null when there is none. */
export const twoLines = (text) => {
    const marks = []
    for (let at = text.indexOf(' · '); at >= 0; at = text.indexOf(' · ', at + 1)) marks.push(at)
    if (!marks.length) return null
    const at = marks.reduce((best, mark) => (Math.abs(mark + 1.5 - text.length / 2) < Math.abs(best + 1.5 - text.length / 2) ? mark : best))
    return `${text.slice(0, at + 2)}\n${text.slice(at + 3)}`
}

/**
 * @param {{ from: {x,y}, to: {x,y}, texts: string[], boxes?: Array<{x,y,w,h}>,
 *   otherWires?: Array<Array<{x,y}>> }} args — texts in order of preference
 * @returns {{ x: number, y: number, text: string, box: {x,y,w,h}, free: boolean }}
 *   x, y = the box's centre (text-anchor middle, dominant-baseline central)
 */
// `view` (graph units `{x, y, w, h}`): the part of the canvas a screen shows.
// Given, the label is placed wholly inside it on the wire's shown part, else
// null (review #5 of #1430, S1e: a phone framed on one machine hid both
// "saved · not running yet", the only words for those wires' state).
export const placeWireLabel = ({ from, to, texts, boxes = [], otherWires = [], points = null, view = null }) => {
    // A routed wire hands its own points; the label walks along them.
    const own = points || sampleWire(from, to)
    const pointAt = (t) => (points ? points[Math.min(points.length - 1, Math.round(t * (points.length - 1)))] : wirePointAt(from, to, t))
    const clear = (box) => !boxes.some((other) => overlaps(box, other))
        && !own.some((p) => holds(box, p))
        && !otherWires.some((points) => points.some((p) => holds(box, p)))
    const at = (centre, text, side) => {
        const w = labelWidth(text)
        const h = labelHeight(text)
        if (side === 'left' || side === 'right') return { x: side === 'right' ? centre.x + CLEAR : centre.x - CLEAR - w, y: centre.y - h / 2, w, h }
        const left = centre.x - w / 2
        const under = own.filter((p) => p.x >= left - 1 && p.x <= left + w + 1)
        const ys = under.length ? under.map((p) => p.y) : [centre.y]
        const y = side === 'above' ? Math.min(...ys) - CLEAR - h : Math.max(...ys) + CLEAR
        return { x: left, y, w, h }
    }
    const inside = (box) => !view || (box.x >= view.x && box.y >= view.y && box.x + box.w <= view.x + view.w && box.y + box.h <= view.y + view.h)
    const dense = []
    if (view) {
        own.forEach((p, i) => {
            const next = own[i + 1]
            dense.push(p)
            if (!next) return
            const steps = Math.floor(Math.hypot(next.x - p.x, next.y - p.y) / 4)
            for (let k = 1; k < steps; k += 1) dense.push({ x: p.x + ((next.x - p.x) * k) / steps, y: p.y + ((next.y - p.y) * k) / steps })
        })
    }
    const shown = view ? dense.filter((p) => p.x >= view.x && p.x <= view.x + view.w && p.y >= view.y && p.y <= view.y + view.h) : []
    const middle = (shown.length - 1) / 2
    const outward = shown.map((p, i) => ({ p, i })).sort((a, b) => Math.abs(a.i - middle) - Math.abs(b.i - middle)).map(({ p }) => p)
    const step = Math.max(1, Math.ceil(outward.length / VIEW_SPOTS))
    const centres = view ? outward.filter((_, i) => i % step === 0) : SPOTS.map(pointAt)
    for (const text of texts) {
        for (const centre of centres) {
            for (const side of view ? ['above', 'below', 'right', 'left'] : ['above', 'below']) {
                const box = at(centre, text, side)
                if (inside(box) && clear(box)) return { x: box.x + box.w / 2, y: box.y + box.h / 2, text, lines: labelLines(text), box, free: true }
            }
        }
    }
    if (view) return null
    const text = texts[texts.length - 1]
    const box = at(pointAt(0.5), text, 'above')
    return { x: box.x + box.w / 2, y: box.y + box.h / 2, text, lines: labelLines(text), box, free: false }
}
