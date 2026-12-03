// The start walk (?world=start, owner N8345/N8350/N8358, 12-03): the room's slide pages taken
// apart into their photos, one work in focus at a time, its words set as type beside them.
// Pure, so the walk's shape is testable without a browser.
//
// Where the photos are on each page: pageCuts.json, written once by scripts/world/cut_pages.py.
// Which page starts which work and its words: startWorks.json, read from the slides by eye.

// Each photo stands a little deeper or nearer than its neighbours; drawn bigger by the same
// amount, it lands exactly in its place when the work is in focus.
const DEPTHS = [0, -160, -80, -220, -40, -120]
export const MAX_PHOTOS = 6

// world: worldFromDocument(...). cuts: { assetId: [[x0, y0, x1, y1], ...] } in parts of a page.
// list: startWorks.json's works. A page with no cuts entry (added after the cut ran) shows whole;
// a page whose entry is empty (only words) shows nothing, its words are in the caption.
export function startWorks(world, cuts = {}, list = []) {
    const starts = new Map(list.map((work) => [work.page, work]))
    const works = []
    for (const page of world?.works || []) {
        const start = starts.get(page.assetId)
        if (start) works.push({ title: start.title, kind: start.kind, line: start.line, source: start.source, photos: [] })
        const work = works[works.length - 1]
        if (!work) continue // pages before the first work: the studio's own pages, not works
        const boxes = Object.prototype.hasOwnProperty.call(cuts, page.assetId) ? cuts[page.assetId] : [[0, 0, 1, 1]]
        for (const box of boxes) work.photos.push({ key: `${page.id}:${box.join(',')}`, url: page.url, assetId: page.assetId, box })
    }
    return works
        .filter((work) => work.photos.length)
        .map((work, index) => ({
            ...work,
            index,
            photos: work.photos.map((photo, j) => ({ ...photo, depth: DEPTHS[j % DEPTHS.length] }))
        }))
}

// A story and a space are one thing (owner N8371/N8372, 12-04): each work is a space (storySpaces.json,
// written by scripts/world/works-to-spaces.mjs). The space gives the work its name and line (so changing them in
// the spaces page changes the walk), its own copy of the photos, and the way in when the space is public.
// links: [{ title, space, project?, pages? }]. spaces: the spaces this visitor can see. hrefOf(spaceId) -> address.
export function linkSpaces(works, links = [], spaces = [], hrefOf = (id) => `/${id}`) {
    const byTitle = new Map(links.map((link) => [link.title, link]))
    const byId = new Map((spaces || []).map((space) => [space.id, space]))
    return works.map((work) => {
        const link = byTitle.get(work.title)
        const space = link && byId.get(link.space)
        if (!space) return work
        const photos = link.project
            ? work.photos.map((photo) => {
                const id = link.pages?.[photo.assetId]
                return id ? { ...photo, url: photo.url.replace(/\/api\/projects\/[^/]+\/assets\/[^/?#]+/, `/api/projects/${link.project}/assets/${id}`) } : photo
            })
            : work.photos
        return { ...work, title: space.label || work.title, line: space.blurb || work.line, space: space.id, href: space.isPublic === false ? null : hrefOf(space.id), photos }
    })
}

// The photos a work shows at its stop: the biggest ones, kept in page order. The rest are a
// click away, in the photo view.
export function shownPhotos(photos, area) {
    if (photos.length <= MAX_PHOTOS) return photos
    const keep = new Set([...photos].sort((a, b) => area(b) - area(a)).slice(0, MAX_PHOTOS))
    return photos.filter((photo) => keep.has(photo))
}

// Every way to cut a row of n photos into `rows` rows, in order.
function splits(n, rows) {
    if (rows === 1) return [[n]]
    const out = []
    for (let first = 1; first <= n - rows + 1; first += 1) {
        for (const rest of splits(n - first, rows - 1)) out.push([first, ...rest])
    }
    return out
}

// Justified rows inside a frame: every row fills the same width, the arrangement chosen is the
// one that shows the photos biggest, and no photo is drawn larger than its own pixels. An
// arrangement where a photo would come out smaller than minSide on a side (a sliver that reads
// as a mistake) is taken only when every arrangement has one.
// photos: [{ ratio, pixels }] (pixels = the photo's own width in image pixels).
// Returns { width, height, items: [{ x, y, w, h }] } in CSS pixels from the group's top left.
export function justify(photos, frame, gap = 16, maxRows = 3, minSide = 0) {
    const n = photos.length
    if (!n) return { width: 0, height: 0, items: [] }
    let best = null
    let fallback = null
    for (let rows = 1; rows <= Math.min(n, maxRows); rows += 1) {
        for (const counts of splits(n, rows)) {
            let at = 0
            const laid = counts.map((count) => {
                const row = photos.slice(at, at + count).map((photo, j) => ({ ...photo, index: at + j }))
                at += count
                const sum = row.reduce((total, photo) => total + photo.ratio, 0)
                return { row, h: (frame.w - gap * (count - 1)) / sum }
            })
            const gaps = gap * (rows - 1)
            let k = Math.min(1, (frame.h - gaps) / laid.reduce((total, r) => total + r.h, 0))
            for (const { row, h } of laid) for (const photo of row) k = Math.min(k, photo.pixels / (photo.ratio * h))
            if (!(k > 0)) continue
            const area = laid.reduce((total, { row, h }) => total + row.reduce((t, photo) => t + photo.ratio * (h * k) ** 2, 0), 0)
            const smallest = Math.min(...laid.map(({ row, h }) => Math.min(h * k, ...row.map((photo) => photo.ratio * h * k))))
            const option = { area, laid, k, gaps }
            if (smallest < minSide) {
                if (!fallback || area > fallback.area * 1.02) fallback = option
            } else if (!best || area > best.area * 1.02) best = option
        }
    }
    best = best || fallback
    // Shrunk by k, every row keeps its gaps and fills the same width k * frame.w, so the rows' edges line up.
    const { laid, k, gaps } = best
    const width = k * frame.w
    const rows = laid.map(({ row }) => ({ row, h: (width - gap * (row.length - 1)) / row.reduce((total, photo) => total + photo.ratio, 0) }))
    const height = rows.reduce((total, r) => total + r.h, 0) + gaps
    const items = new Array(n)
    let y = 0
    for (const r of rows) {
        let x = 0
        for (const photo of r.row) {
            const w = photo.ratio * r.h
            items[photo.index] = { x, y, w, h: r.h }
            x += w + gap
        }
        y += r.h + gap
    }
    return { width, height, items }
}

// The frame a work's photos get and where its caption goes, for a screen W x H.
export const CAPTION_ROOM = 200 // what the caption takes under the photos on a phone
export const DESK_EDGE = 84 // the header's and the foot's band on a desk, kept clear of photos
export const PHONE = 700 // below this width (the same as start.css) the words go under the photos
export function stage(W, H) {
    const phone = W < PHONE
    const margin = Math.min(72, Math.max(20, W * 0.04))
    const caption = phone ? W - 2 * margin : Math.min(520, Math.max(240, W * 0.24))
    const gutter = phone ? 0 : Math.max(32, W * 0.04)
    const frame = phone
        ? { w: W - 2 * margin, h: H - 76 - 56 - CAPTION_ROOM - 24 }
        : { w: W - 2 * margin - caption - gutter, h: H - 2 * DESK_EDGE } // all the height between the header and the foot
    return { phone, margin, caption, gutter, frame, gap: phone ? 8 : 16, maxRows: phone ? MAX_PHOTOS : 3, minSide: Math.max(48, 0.08 * frame.w) }
}

// Where the group stands. Desk: words and photos are one block, the words' foot on the photos' foot,
// one gutter between them. A block that fills the room sits on the margins; a narrower one (tall
// photos, or photos held to their own pixels on a big screen) is centred, so what is left over is
// shared equally at both sides instead of piling up on one. Phone: photos above the words, centred.
// Returns the photos' top left and the caption's place.
export function place(W, H, s, group) {
    if (s.phone) {
        const top = Math.max(76, 76 + (H - 76 - 56 - (group.height + 24 + CAPTION_ROOM)) / 2)
        return { left: (W - group.width) / 2, top, caption: { left: s.margin, top: top + group.height + 24 } }
    }
    const block = s.caption + s.gutter + group.width
    const left = Math.max(s.margin, (W - block) / 2)
    const top = (H - group.height) / 2
    return { left: left + s.caption + s.gutter, top, caption: { left, bottom: H - (top + group.height) } }
}

// The page's pixels a cut covers, and how wide it is in them.
export const cutSize = (box, page) => {
    const w = (box[2] - box[0]) * page.w
    const h = (box[3] - box[1]) * page.h
    return { ratio: w / h, pixels: w }
}
