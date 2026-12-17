import { describeProjectLayers, openLayersFromCounts } from '../../project/layers.js'
import { projectDoors } from '../../project/doors.js'
import { buildPublicProjectPath, buildVanityProjectPath, buildAppSpacePath } from '../../utils/spaceRouting.js'
import { buildRawProjectPath, buildRawProjectsPath } from './rawRouting.js'
import { buildStudioHubPath, buildStudioProjectPath } from '../../studio/utils/studioRouting.js'
import { spaceAddressOf } from '../../utils/spaceAddress.js'
import { spaceWordFor } from '../../utils/oneNamePerSpace.js'
import { makeWireId } from './brickWorkspaceStore.js'

// LEVEL BRICKS, DRAWN NOT STORED.
//
// The same recursive di.iiii brick skeleton at every level:
//   Level 0 (di.iiii root /spaces) -> Space bricks
//   Level 1 (/{space})             -> Project / Show / Desk bricks + Loop bricks
//   Level 2+ (inside a project)    -> Nodes & nested container bricks
//
// Every brick carries: Identity, Live Insides preview, Input/Output Ports for
// multi-loop wiring, and Lens doors (shown in the focused Lens Dock when
// selected rather than stamped 4x on every idle card).

export const BRICK_CARD_WIDTH = 286
export const BRICK_CARD_HEIGHT = 168
const COLUMN_GAP = 96
const ROW_GAP = 42

// Distinct hues per brick role (aligned with di.iiii family tokens).
export const SPACE_BRICK_COLOR = '#5ce1e6'
export const SHOW_BRICK_COLOR = '#ff8a5c'
export const DESK_BRICK_COLOR = '#67e8a5'
export const PROJECT_BRICK_COLOR = '#e6b15c'
export const PAGE_BRICK_COLOR = '#7aa4f8'
export const LOOP_BRICK_COLOR = '#c8a2ff'

export const formatRelativeUpdated = (ms, now = Date.now()) => {
    const value = Number(ms)
    if (!Number.isFinite(value) || value <= 0) return ''
    const diff = Math.max(0, now - value)
    if (diff < 60_000) return 'just now'
    if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`
    if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`
    if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)}d ago`
    return new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

export const pickLatestProjectId = (projects = [], { preferNodes = true } = {}) => {
    if (!Array.isArray(projects) || projects.length === 0) return null
    const pickFrom = (list) => {
        let best = null
        let bestTime = -1
        for (const project of list) {
            if (!project?.id) continue
            const t = Number(project.updatedAt) || 0
            if (!best || t > bestTime) {
                best = project
                bestTime = t
            }
        }
        return best?.id || null
    }
    if (preferNodes) {
        const nodeProjects = projects.filter((p) => modeOf(p) !== 'code')
        const found = pickFrom(nodeProjects)
        if (found) return found
    }
    return pickFrom(projects)
}

const publicHrefOf = (spaceId, project) => (
    project?.slug
        ? buildVanityProjectPath(spaceId, project.slug)
        : buildPublicProjectPath(spaceId, project.id)
)

const modeOf = (project) => {
    if (project?.mode) return project.mode
    if (project?.layers?.page) return 'code'
    return 'scene'
}

const classifyProjectBrick = (project) => {
    const mode = modeOf(project)
    if (mode === 'code') return { category: 'page', color: PAGE_BRICK_COLOR }
    const text = `${project?.id || ''} ${project?.title || ''}`.toLowerCase()
    if (text.includes('light desk') || text.includes('apc40') || text.includes('desk')) {
        return { category: 'desk', color: DESK_BRICK_COLOR }
    }
    if (text.includes('bcco') || text.includes('death bell') || text.includes('show') || text.includes('stage') || text.includes('rig')) {
        return { category: 'show', color: SHOW_BRICK_COLOR }
    }
    if (text.includes('studio') || text.includes('ponyo') || text.includes('loop') || text.includes('reika')) {
        return { category: 'loop', color: LOOP_BRICK_COLOR }
    }
    return { category: 'project', color: PROJECT_BRICK_COLOR }
}

const inferInsides = (project, extraInsides = null) => {
    if (Array.isArray(extraInsides) && extraInsides.length > 0) {
        return extraInsides.slice(0, 4)
    }
    const chips = []
    const counts = project?.layers && typeof project.layers === 'object' ? project.layers : null
    if (counts) {
        const nodesCount = Number(counts.nodes) || 0
        const wiresCount = Number(counts.wires ?? counts.edges) || 0
        const thingsCount = Number(counts.things ?? counts.objects) || 0
        if (nodesCount > 0) chips.push(`${nodesCount} ${nodesCount === 1 ? 'brick' : 'bricks'}`)
        if (wiresCount > 0) chips.push(`${wiresCount} ${wiresCount === 1 ? 'wire' : 'wires'}`)
        if (thingsCount > 0) chips.push(`${thingsCount} ${thingsCount === 1 ? '3D object' : '3D objects'}`)
        if (Number(counts.lamps) > 0) chips.push(`${counts.lamps} fixtures`)
        if (Number(counts.lightCues) > 0) chips.push(`${counts.lightCues} cues`)
        if (counts.page) chips.push('live page')
    }
    const lower = `${project?.id || ''} ${project?.title || ''}`.toLowerCase()
    if (lower.includes('bcco') || lower.includes('death bell')) {
        chips.unshift('FÖRM · TØTAL', 'FENIM0RE · KAMAVOSIAN')
    } else if (lower.includes('light desk')) {
        chips.unshift('37 looks · 1 page', 'Art-Net U2–U5')
    } else if (lower.includes('main stage') || lower.includes('33 fixture')) {
        chips.unshift('15× BAR1240', '18× MovingBar43')
    } else if (lower.includes('apc40')) {
        chips.unshift('4 bridges · hw:3,0', '164 MIDI maps')
    } else if (lower.includes('moodboard') || lower.includes('palette')) {
        chips.unshift('max 2 colours', 'flash ≤ 4/s')
    } else if (lower.includes('ponyo')) {
        chips.unshift('WHITE + CYAN', 'no green · ≤3/s')
    } else if (lower.includes('reika')) {
        chips.unshift('185 looks', '1-call rollback')
    }
    if (!chips.length) {
        const mode = modeOf(project)
        chips.push(mode === 'code' ? 'page brick' : 'inner canvas')
    }
    return chips.slice(0, 4)
}

export const projectBrickSummary = (project) => {
    const counts = project?.layers && typeof project.layers === 'object' ? project.layers : null
    if (counts) {
        const described = describeProjectLayers(counts)
        if (described) return described
    }
    const mode = modeOf(project)
    if (mode === 'code') return 'Page'
    if (mode === 'fixed-camera') return 'Scene · one view'
    return 'Scene'
}

export const projectBrickPrimaryHref = (project, { spaceId, canEdit = true } = {}) => {
    if (!project?.id || !spaceId) return '/'
    const mode = modeOf(project)
    if (mode === 'code' || !canEdit) return publicHrefOf(spaceId, project)
    return buildRawProjectPath(project.id, spaceId)
}

// Multi-loop lenses for one project brick, ordered Nodes-first so the brick's
// recursive inside sits first while Studio, Perform, and Projection stay one
// click away in the focused Lens Dock.
const LOOP_ORDER = ['raw', 'studio', 'perform', 'map', 'light']

export const projectBrickDoors = (
    project,
    { spaceId, isLocalInstall = false, canEdit = true, allTools = false } = {}
) => {
    if (!project?.id || !spaceId) return []
    const mode = modeOf(project)
    if (!canEdit) {
        return [{ key: 'open', label: 'Open', href: publicHrefOf(spaceId, project), clientSide: true }]
    }
    if (mode === 'code') {
        return [
            { key: 'open', label: 'Open page', href: publicHrefOf(spaceId, project), clientSide: true },
            { key: 'studio', label: 'Studio', href: buildStudioProjectPath(project.id, spaceId), clientSide: true }
        ]
    }
    const counts = project.layers && typeof project.layers === 'object' ? project.layers : null
    const rawDoors = projectDoors({
        space: spaceId,
        project: project.id,
        projectLabel: project.title,
        mode,
        layers: counts ? openLayersFromCounts(counts) : null,
        isLocalInstall,
        from: 'raw',
        allTools: true
    })
    const includeLight = allTools || Boolean(counts && (Number(counts.lamps) > 0 || Number(counts.lightCues) > 0))
    const byKey = new Map(rawDoors.map((d) => [d.key, d]))
    const ordered = []
    for (const key of LOOP_ORDER) {
        if (key === 'light' && !includeLight) continue
        const found = byKey.get(key)
        if (found) ordered.push({ ...found, clientSide: key === 'light' ? Boolean(found.clientSide) : true })
    }
    return ordered
}

const flowSlotForProject = (project) => {
    const t = `${project?.id || ''} ${project?.title || ''}`.toLowerCase()
    if (t.includes('moodboard') || t.includes('palette')) return { x: 0, y: 0 }
    if (t.includes('apc40')) return { x: 0, y: 214 }
    if (t.includes('reika')) return { x: 0, y: 428 }
    if (t.includes('bcco') || t.includes('death bell')) return { x: 416, y: 96 }
    if (t.includes('light desk')) return { x: 416, y: 318 }
    if (t.includes('ponyo') || t.includes('studio')) return { x: 832, y: 96 }
    if (t.includes('main stage') || t.includes('33 fixture')) return { x: 832, y: 318 }
    return null
}

const flowSlotForSpace = (space) => {
    const t = `${space?.id || ''} ${space?.label || ''}`.toLowerCase()
    if (t.includes('hayfilm')) return { x: 0, y: 0 }
    if (t.includes('reika')) return { x: 0, y: 220 }
    if (t.includes('bcco') || t.includes('death bell')) return { x: 416, y: 0 }
    if (t.includes('open')) return { x: 416, y: 220 }
    if (t.includes('ponyo') || t.includes('studio')) return { x: 832, y: 0 }
    if (t.includes('main')) return { x: 832, y: 220 }
    return null
}

export function buildProjectBrickCards(
    projects = [],
    {
        spaceId,
        doorId = null,
        isLocalInstall = false,
        canEdit = true,
        allTools = false,
        perRow = 3,
        positions = null,
        insidesById = null,
        statusById = null,
        now = Date.now()
    } = {}
) {
    if (!Array.isArray(projects) || !projects.length || !spaceId) return []
    const cols = Math.max(1, Math.min(perRow, projects.length))
    const flowCount = projects.filter((p) => flowSlotForProject(p)).length
    const useFlowLayout = flowCount >= 3
    let fallbackIdx = 0
    return projects.map((project, index) => {
        const col = index % cols
        const row = Math.floor(index / cols)
        const id = `project:${project.id}`
        const savedPos = positions?.[id]
        const flowPos = useFlowLayout ? flowSlotForProject(project) : null
        let defaultX = col * (BRICK_CARD_WIDTH + COLUMN_GAP)
        let defaultY = row * (BRICK_CARD_HEIGHT + ROW_GAP)
        if (useFlowLayout) {
            if (flowPos) {
                defaultX = flowPos.x
                defaultY = flowPos.y
            } else {
                defaultX = (fallbackIdx % 3) * (BRICK_CARD_WIDTH + COLUMN_GAP)
                defaultY = 610 + Math.floor(fallbackIdx / 3) * (BRICK_CARD_HEIGHT + ROW_GAP)
                fallbackIdx += 1
            }
        }
        const { category, color } = classifyProjectBrick(project)
        const isLive = category === 'desk' || category === 'show'
        return {
            id,
            brickKind: category === 'page' ? 'page' : 'project',
            entityId: project.id,
            projectId: project.id,
            label: project.title || project.id,
            category,
            isDoor: Boolean(doorId && project.id === doorId),
            isPrivate: project.visibility === 'private',
            summary: projectBrickSummary(project),
            insides: inferInsides(project, insidesById?.get?.(project.id)),
            status: statusById?.get?.(project.id) || (isLive ? { tone: 'live', text: 'LIVE' } : null),
            updatedLabel: formatRelativeUpdated(project.updatedAt, now),
            primaryHref: projectBrickPrimaryHref(project, { spaceId, canEdit }),
            doors: projectBrickDoors(project, { spaceId, isLocalInstall, canEdit, allTools }),
            familyColor: color,
            graphX: Number.isFinite(savedPos?.x) ? savedPos.x : defaultX,
            graphY: Number.isFinite(savedPos?.y) ? savedPos.y : defaultY,
            width: BRICK_CARD_WIDTH,
            height: BRICK_CARD_HEIGHT
        }
    })
}

export function buildSpaceBrickCards(
    spaces = [],
    {
        positions = null,
        perRow = 3,
        now = Date.now()
    } = {}
) {
    if (!Array.isArray(spaces) || !spaces.length) return []
    const cols = Math.max(1, Math.min(perRow, spaces.length))
    const useFlowLayout = spaces.filter((s) => flowSlotForSpace(s)).length >= 3
    let fallbackIdx = 0
    return spaces.map((space, index) => {
        const col = index % cols
        const row = Math.floor(index / cols)
        const id = `space:${space.id}`
        const savedPos = positions?.[id]
        const flowPos = useFlowLayout ? flowSlotForSpace(space) : null
        let defaultX = col * (BRICK_CARD_WIDTH + COLUMN_GAP)
        let defaultY = row * (BRICK_CARD_HEIGHT + ROW_GAP)
        if (useFlowLayout) {
            if (flowPos) {
                defaultX = flowPos.x
                defaultY = flowPos.y
            } else {
                defaultX = (fallbackIdx % 3) * (BRICK_CARD_WIDTH + COLUMN_GAP)
                defaultY = 440 + Math.floor(fallbackIdx / 3) * (BRICK_CARD_HEIGHT + ROW_GAP)
                fallbackIdx += 1
            }
        }
        const address = spaceAddressOf(space, space.id)
        const label = spaceWordFor(space?.label, address)
        const projectCount = Number(space?.projectCount) || 0
        const text = `${space.id} ${label}`.toLowerCase()
        const isShow = text.includes('bcco') || text.includes('hayfilm') || text.includes('reika')
        const isStudio = text.includes('ponyo') || text.includes('studio')
        const familyColor = isShow ? SHOW_BRICK_COLOR : isStudio ? LOOP_BRICK_COLOR : SPACE_BRICK_COLOR
        const insides = []
        if (projectCount > 0) insides.push(`${projectCount} inner ${projectCount === 1 ? 'brick' : 'bricks'}`)
        else insides.push('ready for bricks')
        if (space.publishedProjectId) insides.push('3D door')
        if (space.isPublic) insides.push('public')
        else insides.push('private')
        const spaceHref = buildAppSpacePath(address)
        return {
            id,
            brickKind: 'space',
            entityId: space.id,
            projectId: space.id,
            spaceId: space.id,
            label,
            category: isShow ? 'event space' : 'space',
            isDoor: Boolean(space.publishedProjectId),
            isPrivate: !space.isPublic,
            summary: projectCount > 0
                ? `${projectCount} ${projectCount === 1 ? 'brick' : 'bricks'} inside`
                : 'Empty space brick',
            insides,
            status: isShow ? { tone: 'live', text: 'ACTIVE' } : null,
            updatedLabel: formatRelativeUpdated(space.lastTouchedAt || space.updatedAt, now),
            primaryHref: spaceHref,
            doors: [
                { key: 'enter', label: 'Dive In', href: spaceHref, clientSide: true },
                { key: 'raw', label: 'Nodes', href: buildRawProjectsPath(space.id), clientSide: true },
                { key: 'studio', label: 'Studio', href: buildStudioHubPath(space.id), clientSide: true }
            ],
            familyColor,
            graphX: Number.isFinite(savedPos?.x) ? savedPos.x : defaultX,
            graphY: Number.isFinite(savedPos?.y) ? savedPos.y : defaultY,
            width: BRICK_CARD_WIDTH,
            height: BRICK_CARD_HEIGHT
        }
    })
}

export function buildLoopBrickCard(loop, { positions = null, index = 0 } = {}) {
    const id = loop.id.startsWith('loop:') ? loop.id : `loop:${loop.id}`
    const savedPos = positions?.[id]
    const defaultX = Number.isFinite(loop.graphX) ? loop.graphX : (index % 3) * (BRICK_CARD_WIDTH + COLUMN_GAP)
    const defaultY = Number.isFinite(loop.graphY) ? loop.graphY : 2 * (BRICK_CARD_HEIGHT + ROW_GAP)
    return {
        id,
        brickKind: 'loop',
        entityId: id,
        projectId: id,
        isLoop: true,
        label: loop.label || 'Loop Brick',
        category: loop.category || 'loop',
        summary: loop.summary || 'Multi-loop reference',
        insides: Array.isArray(loop.insides) && loop.insides.length ? loop.insides.slice(0, 4) : ['portal link'],
        status: loop.status || { tone: 'ok', text: 'LOOP' },
        updatedLabel: loop.updatedLabel || 'linked',
        primaryHref: loop.targetHref || '/spaces',
        doors: [
            { key: 'open', label: 'Follow Loop', href: loop.targetHref || '/spaces', clientSide: !String(loop.targetHref || '').startsWith('/light') }
        ],
        familyColor: loop.familyColor || LOOP_BRICK_COLOR,
        graphX: Number.isFinite(savedPos?.x) ? savedPos.x : defaultX,
        graphY: Number.isFinite(savedPos?.y) ? savedPos.y : defaultY,
        width: BRICK_CARD_WIDTH,
        height: BRICK_CARD_HEIGHT
    }
}

// Suggest clean initial wires on first open so related bricks immediately show
// how the multi-loop graph connects (users can drag new wires or click to remove).
export function inferDefaultBrickWires(cards = []) {
    if (!Array.isArray(cards) || cards.length < 2) return []
    const byText = (needle) => cards.find((c) => `${c.id} ${c.label}`.toLowerCase().includes(needle))
    const wires = []
    const link = (a, b, label = '') => {
        if (!a || !b || a.id === b.id) return
        const id = makeWireId(a.id, b.id)
        if (wires.some((w) => w.id === id)) return
        wires.push({ id, fromId: a.id, toId: b.id, label })
    }
    // Space level (Hayfilm show flow)
    const show = byText('bcco') || byText('death bell')
    const mood = byText('moodboard') || byText('palette') || byText('manifesto')
    const desk = byText('light desk')
    const rig = byText('main stage') || byText('33 fixture') || byText('rig')
    const apc = byText('apc40')
    const studio = byText('ponyo') || byText('studio')
    const reika = byText('reika')
    const hayfilm = byText('hayfilm')

    if (show && desk) link(show, desk, '37 cues')
    if (mood && show) link(mood, show, 'palette')
    if (apc && desk) link(apc, desk, 'MIDI')
    if (desk && rig) link(desk, rig, 'Art-Net U2–U5')
    if (show && studio) link(show, studio, 'sync')
    if (reika && show) link(reika, show, 'fallback')
    if (hayfilm && show && hayfilm.id !== show.id) link(hayfilm, show, 'event')
    if (hayfilm && studio && hayfilm.id !== studio.id) link(hayfilm, studio, 'stage 2')
    return wires
}
