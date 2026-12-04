// The spaces world (?world=spaces; owner N8376 "one type where u enter the main landing page and u can walk
// with xr world (we can have per space what we have)", yes N8383). Pure parts: which spaces stand in the
// world, in what order, and where each one stands. The page is SpacesWorld.jsx.

// Walking speed, metres a second; eye height; how near a space must be to show its photos.
export const SPEED = 5.5
export const EYE = 1.6
export const NEAR = 11
export const START = [0, EYE, 7]
// Rings around the mark: the first at RING metres, then one every STEP; a stand needs SLOT metres of ring.
export const RING = 9
export const STEP = 7
export const SLOT = 5.6

// Who stands in the world: every public space with a published project, the home (it IS the world) and
// sandboxes left out. The walk's order first (the works, as the start walk tells them), then the rest by name.
export function worldSpaces(spaces = [], order = []) {
    const rank = new Map(order.map((id, i) => [id, i]))
    return spaces
        .filter((space) => space && space.id !== 'main' && space.isPublic !== false && space.publishedProjectId && space.kind !== 'sandbox')
        .map((space) => ({ id: space.id, label: space.label || space.id, line: (space.blurb || '').trim(), picture: space.previewImageAssetId || null, project: space.publishedProjectId, projects: space.projectCount ?? null }))
        .sort((a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9) || a.label.localeCompare(b.label))
}

// Where n stands go: rings around the mark, each ring filled before the next, each stand facing the mark.
// ry turns a plane (which faces +z) towards the centre.
export function ringLayout(n) {
    const out = []
    for (let ring = 0; out.length < n; ring++) {
        const r = RING + ring * STEP
        const room = Math.max(1, Math.floor((2 * Math.PI * r) / SLOT))
        const here = Math.min(room, n - out.length)
        // a ring that is not full spreads its stands evenly; odd rings turn half a slot so rings do not line up
        const turn = ring % 2 ? Math.PI / here : 0
        for (let k = 0; k < here; k++) {
            // the first stand straight ahead of the start, beyond the mark
            const a = Math.PI + turn + (2 * Math.PI * k) / here
            const x = r * Math.sin(a), z = r * Math.cos(a)
            out.push({ x, z, ry: Math.atan2(-x, -z), ring })
        }
    }
    return out
}

// Where the walker stops to look at a stand: dist metres in front of it, towards the mark, facing it.
export function viewPoint(place, dist = 4.6) {
    const len = Math.hypot(place.x, place.z) || 1
    const x = place.x - (place.x / len) * dist, z = place.z - (place.z / len) * dist
    return { x, z, yaw: Math.atan2(-(place.x - x), -(place.z - z)) }
}

// The shortest turn from one heading to another, so a glide never spins the long way round.
export function turnTo(from, to) {
    let d = (to - from) % (2 * Math.PI)
    if (d > Math.PI) d -= 2 * Math.PI
    if (d < -Math.PI) d += 2 * Math.PI
    return from + d
}

// The pictures of a space's published project, as many as fit under its stand.
export function projectPhotos(doc, urls, max = 6) {
    return (doc?.assets || [])
        .filter((asset) => /^image\//.test(asset.mimeType || '') || /\.(webp|jpe?g|png|avif)$/i.test(asset.name || ''))
        .slice(0, max)
        .map((asset) => ({ id: asset.id, url: urls.get(asset.id)?.url || asset.url }))
        .filter((photo) => photo.url)
}
