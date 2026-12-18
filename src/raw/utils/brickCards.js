import { describeProjectLayers, openLayersFromCounts } from '../../project/layers.js'
import { projectDoors } from '../../project/doors.js'
import { buildPublicProjectPath, buildVanityProjectPath, buildAppSpacePath } from '../../utils/spaceRouting.js'
import { buildRawProjectPath, buildRawProjectsPath } from './rawRouting.js'
import { buildStudioHubPath, buildStudioProjectPath } from '../../studio/utils/studioRouting.js'
import { spaceAddressOf } from '../../utils/spaceAddress.js'
import { spaceWordFor } from '../../utils/oneNamePerSpace.js'
import { buildSpaceFacePath } from '../../works/segments.js'
import { getServerSpaceAssetUrl } from '../../services/serverSpaces.js'

// LEVEL BRICKS, DRAWN NOT STORED.
//
// One recursive di.iiii brick skeleton at every scale:
//   Level 0 (di.iiii root /spaces) -> Space bricks (with fractal mini-maps)
//   Level 1 (/{space})             -> Project / Show / Desk / Loop bricks
//   Level 2+ (inside a brick)      -> Inner nodes & nested subgraphs
//
// Uses the exact same visual grammar as RawEditor cards:
//   header -> named in/out port row (7px square pins) -> visual insides
//   (colour swatch strip, fractal mini-graph, native section lines) -> footer.

export const BRICK_CARD_WIDTH = 276
export const BRICK_CARD_HEIGHT = 204
const COLUMN_GAP = 108
const ROW_GAP = 36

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
    // Only general words, never a venue, show or person's name (private names never in tools).
    if (text.includes('show') || text.includes('stage') || text.includes('rig')) {
        return { category: 'show', color: SHOW_BRICK_COLOR }
    }
    if (text.includes('loop')) {
        return { category: 'loop', color: LOOP_BRICK_COLOR }
    }
    return { category: 'project', color: PROJECT_BRICK_COLOR }
}

// What a project brick says about its inside: only what the projects list
// really carries (layer counts). No drawn mini-graph, no swatches, no text
// chosen by matching names: those were made up (physics first; his N10462
// "the right wiring not the fake one").
const enrichProjectVisuals = (project) => {
    const counts = project?.layers && typeof project.layers === 'object' ? project.layers : null
    const nodesCount = Number(counts?.nodes) || 0
    const wiresCount = Number(counts?.wires ?? counts?.edges) || 0

    return {
        inPortLabel: 'in',
        outPortLabel: 'out',
        isLive: false,
        swatches: null,
        miniGraph: null,
        sections: [
            {
                heading: modeOf(project) === 'code' ? 'PAGE' : 'INSIDE',
                text: nodesCount > 0
                    ? `${nodesCount} ${nodesCount === 1 ? 'brick' : 'bricks'}${wiresCount > 0 ? ` · ${wiresCount} ${wiresCount === 1 ? 'wire' : 'wires'}` : ''}`
                    : 'Double-click to open inner canvas'
            }
        ]
    }
}

// What a project can put on its card in the Output lens, read from the
// layer counts the projects list already carries (src/project/layers.js):
//   'none'    — nothing at all in it: the card keeps its name and no preview
//               is booted (owner N10409: no empty floor)
//   'measure' — something is in it; whether it LOOKS like anything is told by
//               the preview itself (an empty room: PublicProjectViewer; a text
//               page: presentationPreviewDocument.js), and the card keeps its
//               name when it does not
//   'unknown' — no counts (an older server, or not signed in): as 'measure'
export const projectOutputKind = (project) => {
    const counts = project?.layers && typeof project.layers === 'object' ? project.layers : null
    if (!counts) return 'unknown'
    if (counts.page) return 'measure'
    const n = (key) => Number(counts[key]) || 0
    const keys = ['things', 'images', 'videos', 'surfaces', 'nodes', 'wires', 'files']
    return keys.some((key) => n(key) > 0) ? 'measure' : 'none'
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

// Zero-overlap layout: more than 8 projects go in a 4-column grid.
const flowSlotForProject = () => null
const flowSlotForSpace = () => null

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
        liveDeskSummary = null,
        now = Date.now()
    } = {}
) {
    if (!Array.isArray(projects) || !projects.length || !spaceId) return []
    const cols = projects.length > 8 ? 4 : Math.max(1, Math.min(perRow, projects.length))
    const colGap = projects.length > 8 ? 64 : COLUMN_GAP
    const usedSlots = new Set()
    const useFlowLayout = projects.length <= 8 && projects.filter((p) => flowSlotForProject(p, projects.length)).length >= 3
    let fallbackIdx = 0
    return projects.map((project, index) => {
        const col = index % cols
        const row = Math.floor(index / cols)
        const id = `project:${project.id}`
        const savedPos = positions?.[id]
        const rawFlowPos = useFlowLayout ? flowSlotForProject(project, projects.length) : null
        const flowKey = rawFlowPos ? `${rawFlowPos.x},${rawFlowPos.y}` : null
        const flowPos = flowKey && !usedSlots.has(flowKey) ? (usedSlots.add(flowKey), rawFlowPos) : null
        let defaultX = col * (BRICK_CARD_WIDTH + colGap)
        let defaultY = row * (BRICK_CARD_HEIGHT + ROW_GAP)
        if (useFlowLayout) {
            if (flowPos) {
                defaultX = flowPos.x
                defaultY = flowPos.y
            } else {
                defaultX = (fallbackIdx % 3) * (BRICK_CARD_WIDTH + COLUMN_GAP)
                defaultY = 670 + Math.floor(fallbackIdx / 3) * (BRICK_CARD_HEIGHT + ROW_GAP)
                fallbackIdx += 1
            }
        }
        const { category, color } = classifyProjectBrick(project)
        const visuals = enrichProjectVisuals(project)
        const sections = [...(visuals.sections || [])]
        const lowerTitle = `${project.id} ${project.title}`.toLowerCase()
        // The live desk's own numbers, only when it gave them (no stand-in counts).
        if (liveDeskSummary && lowerTitle.includes('light desk') && Number.isFinite(liveDeskSummary?.looks)) {
            const cueName = liveDeskSummary?.cues?.name
            const fixN = liveDeskSummary?.fixtures
            sections[0] = {
                heading: 'LIVE DESK · READ-ONLY',
                text: [cueName, `${liveDeskSummary.looks} looks`, Number.isFinite(fixN) ? `${fixN} lights` : null].filter(Boolean).join(' · ')
            }
        }
        return {
            id,
            brickKind: category === 'page' ? 'page' : 'project',
            entityId: project.id,
            projectId: project.id,
            label: project.title || project.id,
            category,
            isDoor: Boolean(doorId && project.id === doorId),
            isPrivate: project.visibility === 'private',
            isLive: visuals.isLive,
            inPortLabel: visuals.inPortLabel,
            outPortLabel: visuals.outPortLabel,
            swatches: visuals.swatches,
            miniGraph: visuals.miniGraph,
            sections,
            summary: projectBrickSummary(project),
            updatedLabel: formatRelativeUpdated(project.updatedAt, now),
            // OUTPUT LENS: what this brick puts out — its own public page,
            // drawn small by the same ?preview=1 thumbnail the old space cards use.
            outputHref: publicHrefOf(spaceId, project),
            outputCoverUrl: null,
            outputKind: projectOutputKind(project),
            // A page measured as text is measured again once the project changes.
            outputStamp: Number(project.updatedAt) || 0,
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
                defaultY = 460 + Math.floor(fallbackIdx / 3) * (BRICK_CARD_HEIGHT + ROW_GAP)
                fallbackIdx += 1
            }
        }
        const address = spaceAddressOf(space, space.id)
        const label = spaceWordFor(space?.label, address)
        const projectCount = Number(space?.projectCount) || 0
        const familyColor = SPACE_BRICK_COLOR
        const spaceHref = buildAppSpacePath(address)
        // Only what the spaces list carries; no drawn mini-graph or swatches.
        const miniGraph = null
        const swatches = null
        const sections = [
            {
                heading: 'SPACE',
                text: projectCount > 0
                    ? `${projectCount} inner ${projectCount === 1 ? 'brick' : 'bricks'} · ${space.isPublic ? 'public' : 'private'}`
                    : `Empty · ${space.isPublic ? 'public' : 'private'}`
            }
        ]

        return {
            id,
            brickKind: 'space',
            entityId: space.id,
            projectId: space.id,
            spaceId: space.id,
            label,
            category: 'space',
            isDoor: Boolean(space.publishedProjectId),
            isPrivate: !space.isPublic,
            isLive: false,
            inPortLabel: 'in',
            outPortLabel: 'out',
            swatches,
            miniGraph,
            sections,
            summary: projectCount > 0
                ? `${projectCount} ${projectCount === 1 ? 'brick' : 'bricks'} inside`
                : 'Empty space brick',
            updatedLabel: formatRelativeUpdated(space.lastTouchedAt || space.updatedAt, now),
            // OUTPUT LENS: the space's cover picture when it has one, else its
            // own face page (the same two sources the old /spaces cards used).
            outputHref: buildSpaceFacePath(space),
            outputCoverUrl: space.previewImageAssetId
                ? getServerSpaceAssetUrl(space.id, space.previewImageAssetId, { width: 480 })
                : null,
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
        isLive: true,
        label: loop.label || 'Loop Brick',
        category: loop.category || 'loop',
        inPortLabel: 'in',
        outPortLabel: 'portal',
        swatches: null,
        miniGraph: {
            nodes: [
                { x: 16, y: 16, w: 62, h: 16, c: loop.familyColor || LOOP_BRICK_COLOR },
                { x: 112, y: 16, w: 62, h: 16, c: '#5ce1e6' }
            ],
            edges: [[78, 24, 112, 24]]
        },
        sections: [{ heading: 'MULTI-LOOP PORTAL', text: loop.summary || 'Cross-level brick link' }],
        summary: loop.summary || 'Multi-loop reference',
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

// No wire is drawn between bricks unless someone drew it: the old default
// wires were chosen by matching show and venue names and carried made-up
// labels (his N10462: "the right wiring not the fake one").
export function inferDefaultBrickWires() {
    return []
}
