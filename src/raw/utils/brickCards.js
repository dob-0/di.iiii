import { describeProjectLayers, openLayersFromCounts } from '../../project/layers.js'
import { projectDoors } from '../../project/doors.js'
import { buildPublicProjectPath, buildVanityProjectPath, buildAppSpacePath } from '../../utils/spaceRouting.js'
import { buildRawProjectPath, buildRawProjectsPath } from './rawRouting.js'
import { buildStudioHubPath, buildStudioProjectPath } from '../../studio/utils/studioRouting.js'
import { spaceAddressOf } from '../../utils/spaceAddress.js'
import { spaceWordFor } from '../../utils/oneNamePerSpace.js'
import { makeWireId } from './brickWorkspaceStore.js'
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
    if (text.includes('bcco') || text.includes('death bell') || text.includes('show') || text.includes('stage') || text.includes('rig')) {
        return { category: 'show', color: SHOW_BRICK_COLOR }
    }
    if (text.includes('studio') || text.includes('ponyo') || text.includes('loop') || text.includes('reika')) {
        return { category: 'loop', color: LOOP_BRICK_COLOR }
    }
    return { category: 'project', color: PROJECT_BRICK_COLOR }
}

// Rich fractal visual insides (colour bars, mini-graphs, native section lines,
// and semantic port labels) so every brick shows what is alive inside it.
const enrichProjectVisuals = (project) => {
    const lower = `${project?.id || ''} ${project?.title || ''}`.toLowerCase()
    const counts = project?.layers && typeof project.layers === 'object' ? project.layers : null
    const nodesCount = Number(counts?.nodes) || 0
    const wiresCount = Number(counts?.wires ?? counts?.edges) || 0

    if (lower.includes('moodboard') || lower.includes('mood board') || lower.includes('palette')) {
        return {
            inPortLabel: 'brief',
            outPortLabel: 'palette',
            isLive: true,
            swatches: [
                { color: '#33d189', label: 'POSTER' },
                { color: '#22c7c7', label: 'TEAL' },
                { color: '#e89c28', label: 'OCHRE' },
                { color: '#e5484d', label: 'RED' }
            ],
            sections: [
                { heading: 'MOOD BOARD · GUARDRAILS', text: 'Max 2 colours · no red+blue · flash ≤ 4/s' }
            ],
            miniGraph: null
        }
    }
    if (lower.includes('3d room') || lower.includes('3d-room')) {
        return {
            inPortLabel: 'Art-Net',
            outPortLabel: '3D room',
            isLive: true,
            swatches: null,
            miniGraph: {
                nodes: [
                    { x: 12, y: 8, w: 68, h: 16, c: '#ff8a5c' },
                    { x: 12, y: 30, w: 68, h: 16, c: '#ff8a5c' },
                    { x: 112, y: 18, w: 72, h: 18, c: '#67e8a5' }
                ],
                edges: [[80, 16, 112, 27], [80, 38, 112, 27]]
            },
            sections: [
                { heading: '3D STAGE · 33 REAL LIGHTS', text: '15× BAR1240 · 18× MovingBar43 · live view' }
            ]
        }
    }
    if (lower.includes('run sheet') || lower.includes('run-sheet')) {
        return {
            inPortLabel: 'checks',
            outPortLabel: 'ready',
            isLive: true,
            swatches: null,
            miniGraph: {
                nodes: [
                    { x: 14, y: 16, w: 56, h: 16, c: '#67e8a5' },
                    { x: 96, y: 16, w: 56, h: 16, c: '#5ce1e6' },
                    { x: 178, y: 16, w: 52, h: 16, c: '#ff8a5c' }
                ],
                edges: [[70, 24, 96, 24], [152, 24, 178, 24]]
            },
            sections: [
                { heading: 'PREFLIGHT · SAFE TO PACK', text: 'Setup 17:00 · READY 22:00 · Opens 23:00' }
            ]
        }
    }
    if (lower.includes('bcco') || lower.includes('death bell')) {
        return {
            inPortLabel: 'palette',
            outPortLabel: '41 looks',
            isLive: true,
            swatches: [
                { color: '#22c7c7', label: 'FÖRM' },
                { color: '#e89c28', label: 'TØTAL' },
                { color: '#33d189', label: 'FENIM0RE' },
                { color: '#e5484d', label: 'KAMAV.' }
            ],
            sections: [
                { heading: 'SET ORDER · 23:00', text: 'FÖRM → TØTAL → FENIM0RE → KAMAVOSIAN' }
            ],
            miniGraph: null
        }
    }
    if (lower.includes('ponyo')) {
        return {
            inPortLabel: 'sync',
            outPortLabel: 'studio',
            isLive: true,
            swatches: [
                { color: '#eef3f7', label: 'WHITE' },
                { color: '#4ae8ff', label: 'CYAN' }
            ],
            sections: [
                { heading: 'EMILYA · STUDIO', text: 'BELLUIAN → YHII · no green · ≤ 3/s' }
            ],
            miniGraph: null
        }
    }
    if (lower.includes('light desk')) {
        return {
            inPortLabel: 'cues / midi',
            outPortLabel: 'Art-Net',
            isLive: true,
            swatches: null,
            miniGraph: {
                nodes: [
                    { x: 10, y: 12, w: 38, h: 16, c: '#67e8a5' },
                    { x: 64, y: 6, w: 46, h: 18, c: '#5ce1e6' },
                    { x: 64, y: 30, w: 46, h: 16, c: '#e6b15c' },
                    { x: 126, y: 16, w: 46, h: 18, c: '#ff8a5c' },
                    { x: 188, y: 16, w: 44, h: 18, c: '#67e8a5' }
                ],
                edges: [[48, 20, 64, 15], [48, 20, 64, 38], [110, 15, 126, 25], [110, 38, 126, 25], [172, 25, 188, 25]]
            },
            sections: [
                { heading: 'LIVE DESK · READ-ONLY', text: '37 looks · 1 page · 33 fixtures' }
            ]
        }
    }
    if (lower.includes('main stage') || lower.includes('33 fixture')) {
        return {
            inPortLabel: 'Art-Net',
            outPortLabel: 'stage',
            isLive: true,
            swatches: null,
            miniGraph: {
                nodes: [
                    { x: 12, y: 8, w: 68, h: 16, c: '#ff8a5c' },
                    { x: 12, y: 30, w: 68, h: 16, c: '#ff8a5c' },
                    { x: 112, y: 18, w: 72, h: 18, c: '#67e8a5' }
                ],
                edges: [[80, 16, 112, 27], [80, 38, 112, 27]]
            },
            sections: [
                { heading: 'RIG · U2–U5 · NO LASER', text: '15× BAR1240 · 18× MovingBar43' }
            ]
        }
    }
    if (lower.includes('apc40')) {
        return {
            inPortLabel: 'hw:3,0',
            outPortLabel: 'MIDI',
            isLive: true,
            swatches: null,
            miniGraph: {
                nodes: [
                    { x: 12, y: 16, w: 62, h: 18, c: '#67e8a5' },
                    { x: 102, y: 8, w: 54, h: 14, c: '#5ce1e6' },
                    { x: 102, y: 28, w: 54, h: 14, c: '#5ce1e6' },
                    { x: 182, y: 16, w: 50, h: 18, c: '#67e8a5' }
                ],
                edges: [[74, 25, 102, 15], [74, 25, 102, 35], [156, 15, 182, 25], [156, 35, 182, 25]]
            },
            sections: [
                { heading: '4 BRIDGES ACTIVE', text: '37 pad slots · 164 maps · LEDs on' }
            ]
        }
    }
    if (lower.includes('reika')) {
        return {
            inPortLabel: 'archive',
            outPortLabel: 'fallback',
            isLive: false,
            swatches: null,
            miniGraph: {
                nodes: [
                    { x: 14, y: 16, w: 78, h: 18, c: '#c8a2ff' },
                    { x: 122, y: 16, w: 78, h: 18, c: '#67e8a5' }
                ],
                edges: [[92, 25, 122, 25]]
            },
            sections: [
                { heading: 'RULE A3 · UNTOUCHED', text: '185 looks · 4-place backup · 1-call undo' }
            ]
        }
    }
    // Generic project brick: still shows fractal mini-graph + native section lines!
    const miniNodes = nodesCount > 0
        ? Array.from({ length: Math.min(4, nodesCount) }, (_, i) => ({
            x: 12 + i * 56,
            y: i % 2 === 0 ? 10 : 24,
            w: 42,
            h: 16,
            c: PROJECT_BRICK_COLOR
        }))
        : [{ x: 14, y: 16, w: 68, h: 18, c: PROJECT_BRICK_COLOR }]
    const miniEdges = miniNodes.length > 1
        ? miniNodes.slice(0, -1).map((n, i) => [n.x + n.w, n.y + n.h / 2, miniNodes[i + 1].x, miniNodes[i + 1].y + miniNodes[i + 1].h / 2])
        : []
    return {
        inPortLabel: 'in',
        outPortLabel: 'out',
        isLive: false,
        swatches: null,
        miniGraph: { nodes: miniNodes, edges: miniEdges },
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

// Clean zero-overlap layout: when a space has > 8 real projects (like live
// Hayfilm with 18+ projects), place every card in a crisp 4-column grid with
// the BCCO show flow (Moodboard -> Show Board -> 3D Room -> Run Sheet) cleanly
// ordered in Row 0 so ZERO cards ever stack or overlap.
const flowSlotForProject = (project, totalCount) => {
    if (totalCount > 8) return null
    const t = `${project?.id || ''} ${project?.title || ''}`.toLowerCase()
    if (t.includes('moodboard') || t.includes('mood board') || t.includes('palette')) return { x: 0, y: 0 }
    if (t.includes('apc40')) return { x: 0, y: 266 }
    if (t.includes('reika')) return { x: 0, y: 500 }
    if (t.includes('bcco-deathbell') || (t.includes('bcco') && !t.includes('run') && !t.includes('mood'))) return { x: 384, y: 32 }
    if (t.includes('ponyo') || t.includes('studio')) return { x: 768, y: 0 }
    if (t.includes('light desk')) return { x: 768, y: 266 }
    if (t.includes('main stage') || t.includes('33 fixture') || t.includes('3d-room')) return { x: 1152, y: 266 }
    return null
}

const flowSlotForSpace = (space) => {
    const t = `${space?.id || ''} ${space?.label || ''}`.toLowerCase()
    if (t.includes('hayfilm')) return { x: 0, y: 0 }
    if (t.includes('reika')) return { x: 0, y: 248 }
    if (t.includes('bcco') || t.includes('death bell')) return { x: 396, y: 0 }
    if (t.includes('open')) return { x: 396, y: 248 }
    if (t.includes('ponyo') || t.includes('studio')) return { x: 792, y: 0 }
    if (t.includes('main')) return { x: 792, y: 248 }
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
        if (liveDeskSummary && lowerTitle.includes('light desk')) {
            const cueName = liveDeskSummary?.cues?.name || 'idle'
            const looksN = liveDeskSummary?.looks ?? 41
            const fixN = liveDeskSummary?.fixtures ?? 33
            const rss = liveDeskSummary?.perf?.rss_mib
            const p50 = liveDeskSummary?.perf?.eval_p50_us
            const pass = liveDeskSummary?.guard?.passing
            const tot = liveDeskSummary?.guard?.total
            sections[0] = {
                heading: rss ? `DI-CORE RUST · ${rss}M · ${p50}µs` : 'LIVE DESK · READ-ONLY',
                text: `${cueName} · ${looksN} looks · ${fixN} fix${tot ? ` · guard ${pass}/${tot}` : ''}`
            }
        } else if (liveDeskSummary && !lowerTitle.includes('reika') && (lowerTitle.includes('main stage') || lowerTitle.includes('33 fixture'))) {
            const unis = Array.isArray(liveDeskSummary?.universes) ? liveDeskSummary.universes.join(',') : '2–5'
            const fixN = liveDeskSummary?.fixtures ?? 33
            sections[0] = {
                heading: `RIG · U${unis} · DI-GUARD ACTIVE`,
                text: `${fixN} fixtures · 0 red+blue · 44 Hz ready`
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
        const text = `${space.id} ${label}`.toLowerCase()
        const isHayfilm = text.includes('hayfilm')
        const isShow = text.includes('bcco') || isHayfilm || text.includes('reika')
        const isStudio = text.includes('ponyo') || text.includes('studio')
        const familyColor = isShow ? SHOW_BRICK_COLOR : isStudio ? LOOP_BRICK_COLOR : SPACE_BRICK_COLOR
        const spaceHref = buildAppSpacePath(address)

        // Fractal preview inside each root space brick!
        let miniGraph = null
        let swatches = null
        if (isHayfilm) {
            miniGraph = {
                nodes: [
                    { x: 8, y: 6, w: 34, h: 12, c: '#e6b15c' },
                    { x: 8, y: 24, w: 34, h: 12, c: '#67e8a5' },
                    { x: 8, y: 40, w: 34, h: 10, c: '#c8a2ff' },
                    { x: 64, y: 16, w: 42, h: 16, c: '#ff8a5c' },
                    { x: 128, y: 6, w: 38, h: 14, c: '#c8a2ff' },
                    { x: 128, y: 28, w: 38, h: 14, c: '#67e8a5' },
                    { x: 188, y: 28, w: 42, h: 14, c: '#ff8a5c' }
                ],
                edges: [
                    [42, 12, 64, 24], [42, 45, 64, 24], [42, 30, 128, 35],
                    [106, 24, 128, 13], [106, 24, 128, 35], [166, 35, 188, 35]
                ]
            }
        } else if (text.includes('bcco')) {
            swatches = [
                { color: '#22c7c7', label: 'FÖRM' },
                { color: '#e89c28', label: 'TØTAL' },
                { color: '#33d189', label: 'FENIM0RE' },
                { color: '#e5484d', label: 'KAMAV.' }
            ]
        } else if (isStudio) {
            swatches = [
                { color: '#eef3f7', label: 'WHITE' },
                { color: '#4ae8ff', label: 'CYAN' }
            ]
        } else {
            miniGraph = {
                nodes: projectCount > 0
                    ? Array.from({ length: Math.min(3, projectCount) }, (_, i) => ({
                        x: 16 + i * 64, y: 18, w: 48, h: 16, c: familyColor
                    }))
                    : [{ x: 16, y: 18, w: 60, h: 16, c: familyColor }],
                edges: projectCount > 1 ? [[64, 26, 80, 26]] : []
            }
        }

        const sections = [
            {
                heading: isHayfilm ? 'MAIN EVENT HUB' : isStudio ? 'STUDIO STAGE' : isShow ? 'SHOW SPACE' : 'SPACE',
                text: projectCount > 0
                    ? `${projectCount} inner ${projectCount === 1 ? 'brick' : 'bricks'} · ${space.isPublic ? 'public' : 'private'}`
                    : (isStudio ? 'Emilya · WHITE + CYAN · :8090' : (text.includes('reika') ? '185 looks · Rule A3 fallback' : `Ready · ${space.isPublic ? 'public' : 'private'}`))
            }
        ]

        return {
            id,
            brickKind: 'space',
            entityId: space.id,
            projectId: space.id,
            spaceId: space.id,
            label,
            category: isShow ? 'event' : 'space',
            isDoor: Boolean(space.publishedProjectId),
            isPrivate: !space.isPublic,
            isLive: isShow || isStudio,
            inPortLabel: 'in',
            outPortLabel: isHayfilm ? 'event' : (text.includes('bcco') ? 'sync' : 'out'),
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

export function inferDefaultBrickWires(cards = []) {
    if (!Array.isArray(cards) || cards.length < 2) return []
    // On large real spaces (> 8 cards in a clean grid), only wire the core
    // adjacent show bricks so long diagonal wires never cross over other cards.
    const byText = (needle) => cards.find((c) => `${c.id} ${c.label}`.toLowerCase().includes(needle))
    const wires = []
    const link = (a, b, label = '', live = false) => {
        if (!a || !b || a.id === b.id) return
        if (cards.length > 8 && Math.abs(a.graphY - b.graphY) > 10) return
        if (cards.length > 8 && b.graphX <= a.graphX) return
        const id = makeWireId(a.id, b.id)
        if (wires.some((w) => w.id === id)) return
        wires.push({ id, fromId: a.id, toId: b.id, label, live })
    }
    const show = byText('bcco-deathbell') || byText('bcco') || byText('death bell')
    const mood = byText('moodboard') || byText('mood board') || byText('palette')
    const room3d = byText('3d room') || byText('3d-room')
    const runsheet = byText('run sheet') || byText('run-sheet')
    const desk = byText('light desk')
    const rig = byText('main stage') || byText('33 fixture') || byText('rig')
    const apc = byText('apc40')
    const studio = byText('ponyo') || byText('studio')
    const reika = byText('reika')
    const hayfilm = byText('hayfilm')

    if (mood && show && mood.id !== show.id) link(mood, show, 'palette', true)
    if (runsheet && show && runsheet.id !== show.id) link(runsheet, show, 'preflight', false)
    if (show && room3d && show.id !== room3d.id) link(show, room3d, '33 lights', true)
    if (reika && show && reika.id !== show.id) link(reika, show, 'fallback', false)
    if (show && studio && show.id !== studio.id) link(show, studio, 'sync', true)
    if (show && desk && show.id !== desk.id) link(show, desk, '41 looks', true)
    if (apc && desk && apc.id !== desk.id) link(apc, desk, 'MIDI', true)
    if (desk && rig && desk.id !== rig.id) link(desk, rig, 'Art-Net U2–U5', true)
    if (hayfilm && show && hayfilm.id !== show.id) link(hayfilm, show, 'event', true)
    return wires
}
