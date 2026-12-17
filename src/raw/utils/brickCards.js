import { describeProjectLayers, openLayersFromCounts } from '../../project/layers.js'
import { projectDoors } from '../../project/doors.js'
import { buildPublicProjectPath, buildVanityProjectPath } from '../../utils/spaceRouting.js'
import { buildRawProjectPath } from './rawRouting.js'
import { buildStudioProjectPath } from '../../studio/utils/studioRouting.js'

// LEVEL CARDS, DRAWN NOT STORED.
//
// A space's projects rendered on the SAME RawGraphSurface canvas as nodes — one
// level at a time, by reference, with zero SQLite schema changes. Entering a
// project brick opens its inside; each brick also keeps its multi-loop doors
// (Nodes, Studio, Perform, Projection) so no tool traps the work in one view.

export const BRICK_CARD_WIDTH = 276
export const BRICK_CARD_HEIGHT = 140
const COLUMN_GAP = 32
const ROW_GAP = 28

// Distinct from interaction cyan (--di-cyan) and object purple (#c8a2ff).
export const PROJECT_BRICK_COLOR = '#e6b15c'
export const PAGE_BRICK_COLOR = '#7aa4f8'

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

// Multi-loop openers for one project brick, ordered Nodes-first so the brick's
// recursive inside sits first while Studio, Perform, and Projection stay one
// click away. Built from projectDoors (one source of truth for addresses).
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
    // Always offer the four core creative loops (Nodes, Studio, Perform,
    // Projection) on a project brick so the multi-loop skeleton stays visible;
    // Light appears when the project has lamps or All tools is enabled.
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

export function buildProjectBrickCards(
    projects = [],
    {
        spaceId,
        doorId = null,
        isLocalInstall = false,
        canEdit = true,
        allTools = false,
        perRow = 4,
        now = Date.now()
    } = {}
) {
    if (!Array.isArray(projects) || !projects.length || !spaceId) return []
    const cols = Math.max(1, Math.min(perRow, projects.length))
    return projects.map((project, index) => {
        const col = index % cols
        const row = Math.floor(index / cols)
        const mode = modeOf(project)
        const isPage = mode === 'code'
        return {
            id: `project:${project.id}`,
            brickKind: 'project',
            projectId: project.id,
            label: project.title || project.id,
            category: isPage ? 'page' : 'project',
            isDoor: Boolean(doorId && project.id === doorId),
            isPrivate: project.visibility === 'private',
            summary: projectBrickSummary(project),
            updatedLabel: formatRelativeUpdated(project.updatedAt, now),
            primaryHref: projectBrickPrimaryHref(project, { spaceId, canEdit }),
            doors: projectBrickDoors(project, { spaceId, isLocalInstall, canEdit, allTools }),
            familyColor: isPage ? PAGE_BRICK_COLOR : PROJECT_BRICK_COLOR,
            graphX: col * (BRICK_CARD_WIDTH + COLUMN_GAP),
            graphY: row * (BRICK_CARD_HEIGHT + ROW_GAP),
            width: BRICK_CARD_WIDTH,
            height: BRICK_CARD_HEIGHT
        }
    })
}
