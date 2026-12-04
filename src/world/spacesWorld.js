// The spaces world (?world=spaces; owner N8376 "one type where u enter the main landing page and u can walk
// with xr world (we can have per space what we have)", yes N8383). Pure parts: which spaces stand in the
// world, in what order, and where each one stands. The page is SpacesWorld.jsx.

// Walking speed, metres a second; eye height; how near a space must be to show its photos.
export const SPEED = 5.5
export const EYE = 1.6
export const NEAR = 11
export const START = [0, EYE, 7]
// One ring around the mark, at least RING metres out, wide enough that every stand has SLOT metres of it.
// (Two rings hid the outer stands behind the inner ones: fresh review 12-04, "pictures overlap, names cut".)
export const RING = 9
export const SLOT = 4.6

// Who stands in the world: every public space with a published project, the home (it IS the world) and
// sandboxes left out. The walk's order first (the works, as the start walk tells them), then the rest by name.
// stories: space id -> the project its photos come from, when that is not its published one (an existing
// space keeps its own published project; its photos stand in <space>-story beside it, owner N8385).
export function worldSpaces(spaces = [], order = [], stories = {}) {
    const rank = new Map(order.map((id, i) => [id, i]))
    return spaces
        .filter((space) => space && space.id !== 'main' && space.isPublic !== false && space.publishedProjectId && space.kind !== 'sandbox')
        .map((space) => ({ id: space.id, label: space.label || space.id, line: (space.blurb || '').trim(), picture: space.previewImageAssetId || null, project: space.publishedProjectId, photos: stories[space.id] || space.publishedProjectId, projects: space.projectCount ?? null }))
        .sort((a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9) || a.label.localeCompare(b.label))
}

// The ring's radius for n stands: nothing stands behind anything, seen from inside.
export const ringRadius = (n, slot = SLOT) => Math.max(RING, (n * slot) / (2 * Math.PI))

// Where n stands go: evenly round one ring, each stand facing the mark. ry turns a plane (which faces +z)
// towards the centre. The first stands straight ahead of the start, beyond the mark.
export function ringLayout(n, slot = SLOT) {
    const r = ringRadius(n, slot)
    return Array.from({ length: n }, (_, k) => {
        const a = Math.PI + (2 * Math.PI * k) / n
        const x = r * Math.sin(a), z = r * Math.cos(a)
        return { x, z, ry: Math.atan2(-x, -z), ring: 0 }
    })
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
