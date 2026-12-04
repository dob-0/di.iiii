// The new world (?world=new, 2026-12-02): what it shows and where each thing stands.
//
// Pure, so the shape of the world is testable without a canvas. Everything shown
// comes from the room's own document (space `main`) and the spaces list: the works
// are its image entities, the doors its portals, the words its text entities. No
// list of works is written here; a page added to the room appears in the world.
import { portalHref } from '../project/viewport/portalHref.js'

const searchOf = (win) => (win && win.location ? win.location.search : '')

// The switch. Without it the front page is exactly what it was.
export const worldIsNew = (win = typeof window !== 'undefined' ? window : null) =>
    new URLSearchParams(searchOf(win)).get('world') === 'new'

// ?world=start: the start walk (owner N8358, 12-03), the works taken apart into their photos.
// The 3D walk stays at ?world=new; the front page without a switch is unchanged.
export const worldIsStart = (win = typeof window !== 'undefined' ? window : null) =>
    new URLSearchParams(searchOf(win)).get('world') === 'start'

// ?world=spaces: one world you walk in, every space standing in it (owner N8376, yes N8383, 12-04).
export const worldIsSpaces = (win = typeof window !== 'undefined' ? window : null) =>
    new URLSearchParams(searchOf(win)).get('world') === 'spaces'

// Pages were imported as 1.webp .. 77.webp: their number is their order.
const numberIn = (name) => {
    const match = /(\d+)/.exec(String(name || ''))
    return match ? Number(match[1]) : Number.POSITIVE_INFINITY
}

export const DEFAULT_WORDS = { title: 'di.iiii', line: 'a link while it runs, a file when it ends' }

// assets: Map id -> { url, name } (buildAssetMap); spaces: the /api/spaces list.
// "Name skulpture (heart)" → "heart": only the work's own word, never a person's name
// from the file name (owner, N8330: "we dont need to mention name").
export const pieceTitle = (name) => {
    const match = /\(([^)]+)\)\s*$/.exec(String(name || ''))
    return match ? match[1].trim() : ''
}

export function worldFromDocument(doc, assets = new Map(), spaces = []) {
    const entities = Array.isArray(doc?.entities) ? doc.entities : []
    const works = entities
        .map((entity, docIndex) => ({ entity, docIndex }))
        .filter(({ entity }) => entity?.type === 'image' && entity.components?.media?.assetId)
        .map(({ entity, docIndex }) => {
            const asset = assets.get(entity.components.media.assetId) || null
            return {
                id: entity.id,
                assetId: entity.components.media.assetId,
                url: asset?.url || null,
                name: asset?.name || entity.name || '',
                order: numberIn(asset?.name),
                docIndex
            }
        })
        .filter((work) => work.url)
        .sort((a, b) => (a.order - b.order) || (a.docIndex - b.docIndex))
        .map(({ id, assetId, url, name }, index) => ({ id, assetId, url, name, index }))

    const spaceById = new Map((spaces || []).map((space) => [space.id, space]))
    const doors = entities
        .filter((entity) => entity?.type === 'portal' && entity.components?.reference?.spaceId)
        .map((entity) => {
            const ref = entity.components.reference
            const space = spaceById.get(ref.spaceId)
            return {
                id: entity.id,
                spaceId: ref.spaceId,
                label: space?.label || ref.label || entity.name || ref.spaceId,
                href: portalHref(ref.spaceId, ref.projectId, ref.anchor)
            }
        })
        .filter((door) => door.href)

    const texts = entities
        .filter((entity) => entity?.type === 'text' && String(entity.components?.text?.value || '').trim())
        .map((entity) => String(entity.components.text.value).replace(/\s*\n\s*/g, ' ').trim())
    const title = texts.find((value) => !/\s/.test(value)) || DEFAULT_WORDS.title
    const line = texts.find((value) => value !== title) || DEFAULT_WORDS.line

    // The room's 3D pieces (model entities). The same file placed twice is one piece.
    const seenAssets = new Set()
    const pieces = entities
        .filter((entity) => entity?.type === 'model' && entity.components?.media?.assetId)
        .filter((entity) => {
            const id = entity.components.media.assetId
            if (seenAssets.has(id)) return false
            seenAssets.add(id)
            return true
        })
        .map((entity) => {
            const asset = assets.get(entity.components.media.assetId) || null
            const fileName = String(asset?.name || '')
            const extension = (/\.([a-z0-9]+)$/i.exec(fileName)?.[1] || '').toLowerCase()
            return {
                id: entity.id,
                url: asset?.url || null,
                kind: extension,
                label: pieceTitle(fileName.replace(/\.[a-z0-9]+$/i, '').trim() || entity.name || ''),
                rotation: entity.components.transform?.rotation || [0, 0, 0]
            }
        })
        .filter((piece) => piece.url && piece.kind === 'stl')

    return { works, doors, pieces, words: { title, line } }
}

// ── Where things stand ─────────────────────────────────────────────────────
// One line forward (-z). The works stand on both sides of it, turned in toward
// the walker; the doors close the line in a row (two by two on a phone).
export const SPACING = 3.2
export const WORK_SIZE = 1.9
export const START_Z = 5
const FIRST_WORK_Z = -9
const SIDE_X = 2.2
const TURN = 0.5

// A phone's narrow view: smaller works, close to the line and nearly facing the
// walker, so a work is whole on the screen while it is lit (it fades as it passes).
const PHONE_SIDE_X = 0.56
const PHONE_TURN = 0.22
export const PHONE_WORK_SIZE = 1.0

export const workPose = (index, compact = false) => {
    const side = index % 2 === 0 ? -1 : 1
    const rotationY = side * (compact ? PHONE_TURN : TURN) * -1
    return {
        size: compact ? PHONE_WORK_SIZE : WORK_SIZE,
        position: [side * (compact ? PHONE_SIDE_X : SIDE_X), compact ? 1.25 : 1.3, FIRST_WORK_Z - index * SPACING],
        rotationY,
        // the way the picture faces: its plane's +z turned by rotationY
        normal: [Math.sin(rotationY), 0, Math.cos(rotationY)]
    }
}

export const doorsZ = (workCount) => FIRST_WORK_Z - Math.max(0, workCount - 1) * SPACING - 8

export const doorLayout = (count, phone = false) => {
    const cols = phone ? Math.min(2, Math.max(1, count)) : Math.max(1, count)
    const width = phone ? 1.0 : 1.3
    const height = phone ? 1.6 : 2.2
    const gapX = phone ? 0.3 : 0.9
    const gapY = 0.55
    const rows = Math.ceil(count / cols)
    const doors = []
    for (let i = 0; i < count; i += 1) {
        const col = i % cols
        const row = Math.floor(i / cols)
        const x = (col - (cols - 1) / 2) * (width + gapX)
        const y = height / 2 + 0.45 + (rows - 1 - row) * (height + gapY)
        doors.push({ position: [x, y, 0] })
    }
    return {
        doors,
        width,
        height,
        span: cols * width + (cols - 1) * gapX,
        tall: rows * height + (rows - 1) * gapY
    }
}

// How far back the walker stands so the whole row of doors fits the screen.
export const doorViewDistance = (layout, fovDeg, aspect) => {
    const t = Math.tan((fovDeg * Math.PI) / 360)
    const forWidth = (layout.span / 2 + 0.35) / (t * aspect)
    const forHeight = (layout.tall / 2 + 0.45) / t
    return Math.max(4.5, forWidth, forHeight)
}

// How far in front of a work the camera stops to look at it.
export const focusDistance = (fovDeg, aspect, size = WORK_SIZE) => {
    const t = Math.tan((fovDeg * Math.PI) / 360)
    return Math.max(size / 0.74 / (2 * t), size / 0.88 / (2 * t * aspect))
}

// The walk: scroll 0 stands before the words, scroll 1 before the doors.
export const journeyEndZ = (workCount, viewDistance) => doorsZ(workCount) + viewDistance

// The room's 3D piece (the heart) is the LAST thing on the walk (owner N8336, 12-03:
// "make hearth the last one not he 1st"): one spacing after the last work, and the
// doors far enough beyond it that the walker always passes it before the door view.
export const walkEnds = (workCount, hasPiece, viewDistance) => {
    if (!hasPiece) {
        const zDoors = doorsZ(workCount)
        return { pieceZ: null, zDoors, endZ: zDoors + viewDistance }
    }
    const pieceZ = FIRST_WORK_Z - workCount * SPACING
    const zDoors = pieceZ - Math.max(8, viewDistance + 2)
    return { pieceZ, zDoors, endZ: zDoors + viewDistance }
}

// Which work is nearest ahead of a walker standing at z.
// A work is lit (full colour) only while it is whole on the screen. The walk's
// index puts the current work 2.9 to 6.1 m ahead; the lit one is chosen further
// ahead, from the first distance at which the whole work fits the view's width.
const INDEX_NEAR = 4.5 - SPACING / 2
export const wholeFrom = (fovDeg, aspect, compact = false) => {
    const pose = workPose(0, compact)
    const half = pose.size / 2
    const lateral = Math.abs(pose.position[0]) + half * Math.cos(pose.rotationY)
    const t = Math.tan((fovDeg * Math.PI) / 360) * aspect
    return lateral / t + half * Math.abs(Math.sin(pose.rotationY))
}
export const litShift = (fovDeg, aspect, compact = false) => Math.max(0, wholeFrom(fovDeg, aspect, compact) - INDEX_NEAR + 0.1)

export const workIndexAt = (z, workCount) => {
    if (!workCount) return 0
    const ahead = z - 4.5
    const index = Math.round((FIRST_WORK_Z - ahead) / SPACING)
    return Math.min(workCount - 1, Math.max(0, index))
}

// The scroll offset whose walker stands in front of work i.
export const offsetForWork = (index, workCount, endZ) => {
    const z = workPose(index).position[2] + 4.5
    const span = START_Z - endZ
    return span > 0 ? Math.min(1, Math.max(0, (START_Z - z) / span)) : 0
}

export const pad2 = (n) => String(n).padStart(2, '0')

