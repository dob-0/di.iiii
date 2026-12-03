// Pages turn dark (owner N8337, 12-03: "the white backgrounds make them black and
// text's white"; N8344: "check all readble and visible ... max optmized and smart").
// The works are slides: photos and text on white paper. Here the paper turns black and
// neutral text turns white, while photos, dark panels and coloured text stay as they are.
//
// How: the page is cut into 4 px cells; a cell is paper when 3/4 of it is white. Cells of
// one kind that touch form regions. A big textured or coloured region with little white
// in it is a PHOTO; a big
// flat dark region is a PANEL (already dark): both are kept. Every other region is page
// (paper, text, logo strokes of any thickness) and flips: a neutral pixel's lightness is
// mirrored with its hue kept (white -> black, black -> white); a saturated pixel (a cyan
// heading) keeps its colour. A small white region inside a kept region (a highlight in a
// photo, white words on a dark panel) is kept too. A photo's edge cells flip only their
// pure-white pixels, so there is no white rim and no seam.
// No imports: this runs in a worker (darkPages.worker.js) and in tests.

export const CELL = 4
export const PHOTO_CELLS = 400 // 80 x 80 px and larger may be a photo or a panel
export const PANEL_CELLS = 2500 // a flat dark region this big is a panel, not a letter
export const SATURATED = 40 // hi - lo at or above this keeps its colour

const neighbours = (c, cw, cells) => {
    const x = c % cw
    return [x > 0 ? c - 1 : -1, x < cw - 1 ? c + 1 : -1, c - cw, c + cw].filter((n) => n >= 0 && n < cells)
}

// data: RGBA bytes (ImageData.data), changed in place. Returns how many pixels changed.
export const darkenPages = (data, width, height) => {
    const cw = Math.ceil(width / CELL)
    const ch = Math.ceil(height / CELL)
    const cells = cw * ch
    const paperN = new Uint16Array(cells)
    const totalN = new Uint16Array(cells)
    const lumSum = new Float32Array(cells)
    const chromaSum = new Float32Array(cells)
    for (let y = 0; y < height; y += 1) {
        const rowCell = ((y / CELL) | 0) * cw
        for (let x = 0; x < width; x += 1) {
            const k = (y * width + x) * 4
            const r = data[k]; const g = data[k + 1]; const b = data[k + 2]
            const hi = r > g ? (r > b ? r : b) : (g > b ? g : b)
            const lo = r < g ? (r < b ? r : b) : (g < b ? g : b)
            const c = rowCell + ((x / CELL) | 0)
            totalN[c] += 1
            if (lo > 200 && hi - lo < 30) paperN[c] += 1
            lumSum[c] += (hi + lo) / 2
            chromaSum[c] += hi - lo
        }
    }
    const paper = new Uint8Array(cells)
    for (let c = 0; c < cells; c += 1) paper[c] = paperN[c] * 4 >= totalN[c] * 3 ? 1 : 0

    // regions: 4-connected cells of the same kind
    const label = new Int32Array(cells).fill(-1)
    const stack = new Int32Array(cells)
    const regions = []
    for (let start = 0; start < cells; start += 1) {
        if (label[start] >= 0) continue
        const kind = paper[start]
        const id = regions.length
        const reg = { paper: kind, area: 0, x0: cw, y0: ch, x1: -1, y1: -1, lum: 0, lum2: 0, chroma: 0, white: 0, keep: false }
        let top = 0
        stack[top++] = start
        label[start] = id
        while (top > 0) {
            const c = stack[--top]
            const x = c % cw; const y = (c / cw) | 0
            const lum = lumSum[c] / totalN[c]
            reg.area += 1
            reg.lum += lum; reg.lum2 += lum * lum
            reg.chroma += chromaSum[c] / totalN[c]
            reg.white += paperN[c] / totalN[c]
            if (x < reg.x0) reg.x0 = x
            if (x > reg.x1) reg.x1 = x
            if (y < reg.y0) reg.y0 = y
            if (y > reg.y1) reg.y1 = y
            if (x > 0 && label[c - 1] < 0 && paper[c - 1] === kind) { label[c - 1] = id; stack[top++] = c - 1 }
            if (x < cw - 1 && label[c + 1] < 0 && paper[c + 1] === kind) { label[c + 1] = id; stack[top++] = c + 1 }
            if (y > 0 && label[c - cw] < 0 && paper[c - cw] === kind) { label[c - cw] = id; stack[top++] = c - cw }
            if (y < ch - 1 && label[c + cw] < 0 && paper[c + cw] === kind) { label[c + cw] = id; stack[top++] = c + cw }
        }
        regions.push(reg)
    }

    // kept non-paper regions: photos (textured or coloured) and big flat dark panels
    for (const reg of regions) {
        if (reg.paper || reg.area < PHOTO_CELLS) continue
        // text on paper keeps much white between its strokes; a photo has little
        if (reg.white / reg.area >= 0.15) continue
        const mean = reg.lum / reg.area
        const std = Math.sqrt(Math.max(0, reg.lum2 / reg.area - mean * mean))
        const chroma = reg.chroma / reg.area
        if (std > 12 || chroma > 25) reg.keep = true
        else if (reg.area >= PANEL_CELLS && mean < 90) reg.keep = true
    }
    // small white regions mostly bordered by kept regions are kept too
    const tally = new Map()
    for (let c = 0; c < cells; c += 1) {
        const reg = regions[label[c]]
        if (!reg.paper || reg.area >= cells * 0.02) continue
        const t = tally.get(label[c]) || [0, 0]
        for (const n of neighbours(c, cw, cells)) {
            const other = regions[label[n]]
            if (!other.paper) t[other.keep ? 0 : 1] += 1
        }
        tally.set(label[c], t)
    }
    for (const [id, [kept, flipped]] of tally) if (kept > flipped) regions[id].keep = true

    // per cell: 0 flip, 1 keep, 2 a kept photo's edge (only its pure white flips)
    const mode = new Uint8Array(cells)
    for (let c = 0; c < cells; c += 1) {
        const reg = regions[label[c]]
        if (!reg.keep) continue
        const border = !reg.paper && neighbours(c, cw, cells).some((n) => !regions[label[n]].keep)
        mode[c] = border ? 2 : 1
    }

    let changed = 0
    for (let y = 0; y < height; y += 1) {
        const rowCell = ((y / CELL) | 0) * cw
        for (let x = 0; x < width; x += 1) {
            const m = mode[rowCell + ((x / CELL) | 0)]
            if (m === 1) continue
            const k = (y * width + x) * 4
            const r = data[k]; const g = data[k + 1]; const b = data[k + 2]
            const hi = r > g ? (r > b ? r : b) : (g > b ? g : b)
            const lo = r < g ? (r < b ? r : b) : (g < b ? g : b)
            if (m === 2 && !(lo > 235 && hi - lo < 15)) continue
            if (hi - lo >= SATURATED) continue
            const shift = 255 - (hi + lo)
            data[k] = r + shift; data[k + 1] = g + shift; data[k + 2] = b + shift
            changed += 1
        }
    }
    return changed
}
