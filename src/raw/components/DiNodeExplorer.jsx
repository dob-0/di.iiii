import '../styles/raw.css'
import { useCallback, useEffect, useMemo, useState } from 'react'
import SurfaceBar, { navigateInApp } from '../../components/SurfaceBar.jsx'
import RawGraphSurface from './RawGraphSurface.jsx'
import useLocalInstall from '../../hooks/useLocalInstall.js'
import useDocumentTitle from '../../hooks/useDocumentTitle.js'
import { appNavigate } from '../../utils/appNavigate.js'
import { listServerSpaces } from '../../services/serverSpaces.js'
import { buildSpaceBrickPath } from '../../utils/spaceRouting.js'
import { buildRawProjectPath } from '../utils/rawRouting.js'
import {
    BRICK_CARD_HEIGHT,
    BRICK_CARD_WIDTH,
    DESK_BRICK_COLOR,
    formatRelativeUpdated,
    LOOP_BRICK_COLOR,
    PAGE_BRICK_COLOR,
    PROJECT_BRICK_COLOR,
    SHOW_BRICK_COLOR,
    SPACE_BRICK_COLOR
} from '../utils/brickCards.js'
import {
    clearBrickPositions,
    makeWireId,
    readBrickWorkspace,
    writeBrickWorkspace
} from '../utils/brickWorkspaceStore.js'
import {
    deleteDiCoreWire,
    fetchDiCoreGraph,
    fetchDiNode,
    fetchDiNodeSpaceProjects,
    pushDiCoreMove,
    pushDiCoreWire
} from '../utils/diCoreClient.js'

const inAppProjectPath = (spaceId, project) => {
    const isPage = Boolean(project?.layers?.page) && !Number(project?.layers?.nodes)
    if (isPage) return `/${encodeURIComponent(spaceId)}/${encodeURIComponent(project.id)}`
    return buildRawProjectPath(project.id, spaceId)
}

export default function DiNodeExplorer({ embedded = false } = {}) {
    const localInstall = useLocalInstall()
    const [diNode, setDiNode] = useState(null)
    const [fallbackSpaces, setFallbackSpaces] = useState([])
    const [loading, setLoading] = useState(true)
    // Recursive depth inside the real `di.iiii` node — every dive stays INSIDE
    // this dev copy so the upgraded UI/UX works seamlessly at every depth:
    //   'root'              -> THE single `di.iiii` brick itself
    //   'inside'            -> Inside `di.iiii` (Spaces, Hayfilm, Brain, APC40, Fleet, Live Desk, 33 Fixtures)
    //   'spaces'            -> All real spaces (filterable, double-click opens space bricks in-app!)
    //   'fleet'             -> Real fleet machines (aylmo, ponyo-1, di-work, di-server)
    //   'space:<spaceId>'   -> Real projects inside a space (double-click opens real nodes/pages in-app!)
    const [view, setView] = useState('root')
    const [spaceProjectsCache, setSpaceProjectsCache] = useState(() => ({}))
    const [selectedBrickId, setSelectedBrickId] = useState(null)
    const [selectedWireId, setSelectedWireId] = useState(null)
    const [spaceQuery, setSpaceQuery] = useState('')
    const scopeKey = `di-node:${view}`
    const [workspace, setWorkspace] = useState(() => readBrickWorkspace(scopeKey))

    useDocumentTitle(
        embedded
            ? null
            : (view === 'root'
                ? 'di.iiii — Root Node'
                : view === 'inside'
                    ? 'Inside di.iiii'
                    : view === 'spaces'
                        ? 'di.iiii › Spaces'
                        : view === 'fleet'
                            ? 'di.iiii › Fleet'
                            : `di.iiii › ${view.replace(/^space:/, '')}`)
    )

    useEffect(() => {
        let alive = true
        setLoading(true)
        Promise.all([
            fetchDiNode().catch(() => null),
            listServerSpaces().catch(() => [])
        ]).then(([nodeData, spacesData]) => {
            if (!alive) return
            if (nodeData) {
                setDiNode(nodeData)
                if (nodeData.hayfilmProjects) {
                    setSpaceProjectsCache((prev) => ({ ...prev, hayfilm: nodeData.hayfilmProjects }))
                }
            }
            if (Array.isArray(spacesData) && spacesData.length) {
                setFallbackSpaces(spacesData)
            }
            setLoading(false)
        })
        return () => { alive = false }
    }, [])

    useEffect(() => {
        setWorkspace(readBrickWorkspace(scopeKey))
        setSelectedBrickId(null)
        setSelectedWireId(null)
        fetchDiCoreGraph(scopeKey).then((remote) => {
            if (!remote) return
            const hasPos = remote.positions && Object.keys(remote.positions).length > 0
            if (!hasPos && !remote.has_custom_wires) return
            setWorkspace((prev) => {
                const merged = {
                    ...prev,
                    positions: hasPos ? { ...(prev.positions || {}), ...remote.positions } : prev.positions,
                    hasCustomWires: remote.has_custom_wires ? true : prev.hasCustomWires,
                    wires: remote.has_custom_wires
                        ? (remote.wires || []).map((w) => ({
                            id: w.id,
                            fromId: w.from_id,
                            toId: w.to_id,
                            label: w.label,
                            live: Boolean(w.live)
                        }))
                        : prev.wires
                }
                writeBrickWorkspace(scopeKey, merged)
                return merged
            })
        })
    }, [scopeKey])

    useEffect(() => {
        if (!view.startsWith('space:')) return undefined
        const sid = view.slice('space:'.length)
        if (spaceProjectsCache[sid]) return undefined
        let alive = true
        fetchDiNodeSpaceProjects(sid).then((res) => {
            if (!alive) return
            setSpaceProjectsCache((prev) => ({
                ...prev,
                [sid]: Array.isArray(res?.projects) ? res.projects : []
            }))
        })
        return () => { alive = false }
    }, [view, spaceProjectsCache])

    const persistWorkspace = useCallback((updater) => {
        setWorkspace((prev) => {
            const next = typeof updater === 'function' ? updater(prev) : updater
            writeBrickWorkspace(scopeKey, next)
            return next
        })
    }, [scopeKey])

    const realSpaces = useMemo(() => (
        (diNode?.spaces?.length ? diNode.spaces : fallbackSpaces) || []
    ), [diNode, fallbackSpaces])

    const { brickCards, defaultWires } = useMemo(() => {
        const pos = workspace.positions || {}
        const at = (id, x, y) => ({
            graphX: Number.isFinite(pos[id]?.x) ? pos[id].x : x,
            graphY: Number.isFinite(pos[id]?.y) ? pos[id].y : y
        })
        const rust = diNode?.rustCore
        const desk = diNode?.liveDesk
        const spaceCount = realSpaces.length
        const hfCount = diNode?.hayfilmProjectCount ?? 19

        // DEPTH 0: THE SINGLE `di.iiii` ROOT BRICK
        if (view === 'root') {
            const id = 'di:root'
            return {
                brickCards: [{
                    id,
                    projectId: id,
                    brickKind: 'root',
                    label: 'di.iiii',
                    category: 'root brick',
                    isLive: true,
                    inPortLabel: 'MIDI · sensors · human',
                    outPortLabel: '3D · DMX · pages · sync',
                    miniGraph: diNode?.rootMinimap || {
                        nodes: [
                            { x: 10, y: 6, w: 38, h: 12, c: '#5ce1e6' },
                            { x: 10, y: 22, w: 38, h: 12, c: '#e6b15c' },
                            { x: 10, y: 38, w: 38, h: 12, c: '#67e8a5' },
                            { x: 74, y: 18, w: 46, h: 16, c: '#ff8a5c' },
                            { x: 146, y: 8, w: 42, h: 14, c: '#c8a2ff' },
                            { x: 146, y: 28, w: 42, h: 14, c: '#67e8a5' },
                            { x: 204, y: 28, w: 32, h: 14, c: '#ff8a5c' }
                        ],
                        edges: [[48, 12, 74, 26], [48, 28, 74, 26], [48, 44, 146, 35], [120, 26, 146, 15], [120, 26, 146, 35], [188, 35, 204, 35]]
                    },
                    swatches: null,
                    sections: [{
                        heading: rust ? `DI-CORE RUST · ${rust.rss_mib}M · ${rust.eval_p50_us}µs` : 'MAIN RECURSIVE BRICK',
                        text: `${spaceCount} real spaces · ${desk?.looks ?? 41} looks · ${desk?.fixtures ?? 33} fixtures · 4 machines`
                    }],
                    summary: 'Double-click to open inside di.iiii',
                    updatedLabel: desk?.artnetOk ? 'Art-Net OK' : 'live',
                    enterView: 'inside',
                    doors: [
                        { key: 'hayfilm', label: 'Hayfilm', href: '/hayfilm?view=brick', clientSide: true },
                        { key: 'light', label: 'Light Desk', href: '/light/', clientSide: false },
                        { key: 'list', label: 'Classic List', href: '/spaces?view=list', clientSide: true }
                    ],
                    familyColor: SPACE_BRICK_COLOR,
                    ...at(id, 0, 0),
                    width: 348,
                    height: 224
                }],
                defaultWires: []
            }
        }

        // DEPTH 1: INSIDE `di.iiii` (Real Ecosystem Wired Left-to-Right)
        if (view === 'inside') {
            const cards = [
                {
                    id: 'di:spaces',
                    projectId: 'di:spaces',
                    label: `Spaces (${spaceCount})`,
                    category: 'spaces',
                    isLive: true,
                    inPortLabel: 'root',
                    outPortLabel: 'spaces',
                    miniGraph: diNode?.spacesMinimap || null,
                    sections: [{ heading: 'YOUR REAL DI SPACES', text: 'Hayfilm · Atlas · Home · BCCO · Memory…' }],
                    summary: `${spaceCount} real spaces on aylmo`,
                    updatedLabel: 'live',
                    enterView: 'spaces',
                    doors: [{ key: 'list', label: 'Classic List', href: '/spaces?view=list', clientSide: true }],
                    familyColor: SPACE_BRICK_COLOR,
                    ...at('di:spaces', 0, 0),
                    width: BRICK_CARD_WIDTH,
                    height: BRICK_CARD_HEIGHT
                },
                {
                    id: 'di:brain',
                    projectId: 'di:brain',
                    label: 'Brain · Atlas & Memory',
                    category: 'brain',
                    isLive: false,
                    inPortLabel: 'rules',
                    outPortLabel: 'truth',
                    miniGraph: {
                        nodes: [
                            { x: 14, y: 14, w: 68, h: 18, c: '#e6b15c' },
                            { x: 112, y: 14, w: 72, h: 18, c: '#5ce1e6' }
                        ],
                        edges: [[82, 23, 112, 23]]
                    },
                    sections: [{ heading: 'ATLAS (17) · MEMORY (1)', text: 'Shared rules, handovers & show plans' }],
                    summary: 'Double-click to open Atlas bricks',
                    updatedLabel: 'synced',
                    primaryHref: '/atlas?view=brick',
                    doors: [
                        { key: 'atlas', label: 'Open Atlas', href: '/atlas?view=brick', clientSide: true },
                        { key: 'memory', label: 'Memory', href: '/memory?view=brick', clientSide: true }
                    ],
                    familyColor: PROJECT_BRICK_COLOR,
                    ...at('di:brain', 0, 260),
                    width: BRICK_CARD_WIDTH,
                    height: BRICK_CARD_HEIGHT
                },
                {
                    id: 'di:apc40',
                    projectId: 'di:apc40',
                    label: 'APC40 mkII · MIDI',
                    category: 'io',
                    isLive: true,
                    inPortLabel: 'hw:3,0',
                    outPortLabel: 'MIDI',
                    miniGraph: {
                        nodes: [
                            { x: 12, y: 14, w: 62, h: 18, c: '#67e8a5' },
                            { x: 102, y: 6, w: 54, h: 14, c: '#5ce1e6' },
                            { x: 102, y: 26, w: 54, h: 14, c: '#5ce1e6' },
                            { x: 182, y: 14, w: 50, h: 18, c: '#67e8a5' }
                        ],
                        edges: [[74, 23, 102, 13], [74, 23, 102, 33], [156, 13, 182, 23], [156, 33, 182, 23]]
                    },
                    sections: [{ heading: '4 BRIDGES ACTIVE', text: '164 maps · 56 pad slots · LEDs active' }],
                    summary: 'Hardware controller → Light Desk',
                    updatedLabel: 'live',
                    doors: [{ key: 'light', label: 'Light Desk', href: '/light/', clientSide: false }],
                    familyColor: DESK_BRICK_COLOR,
                    ...at('di:apc40', 0, 510),
                    width: BRICK_CARD_WIDTH,
                    height: BRICK_CARD_HEIGHT
                },
                {
                    id: 'di:hayfilm',
                    projectId: 'di:hayfilm',
                    label: 'Hayfilm · BCCO × Death Bell',
                    category: 'active event',
                    isLive: true,
                    inPortLabel: 'brief',
                    outPortLabel: 'show',
                    miniGraph: diNode?.hayfilmMinimap || null,
                    swatches: [
                        { color: '#22c7c7', label: 'FÖRM' },
                        { color: '#e89c28', label: 'TØTAL' },
                        { color: '#33d189', label: 'FENIM0RE' },
                        { color: '#e5484d', label: 'KAMAV.' }
                    ],
                    sections: [{ heading: `${hfCount} REAL PROJECTS INSIDE`, text: '3D Room · Moodboard · Board · Run Sheet' }],
                    summary: 'Double-click to open real Hayfilm bricks',
                    updatedLabel: 'Fri 23:00',
                    primaryHref: '/hayfilm?view=brick',
                    doors: [
                        { key: 'hayfilm', label: 'Hayfilm Bricks', href: '/hayfilm?view=brick', clientSide: true },
                        { key: 'board', label: 'Show Board (Nodes)', href: '/hayfilm/raw/projects/bcco-deathbell-2026-12-18', clientSide: true },
                        { key: 'mood', label: 'Moodboard', href: '/hayfilm/hayfilm-moodboard-2026-12-18', clientSide: true },
                        { key: '3d', label: '3D Room', href: '/hayfilm/hayfilm-3d-room-2026-12-18', clientSide: true }
                    ],
                    familyColor: SHOW_BRICK_COLOR,
                    ...at('di:hayfilm', 388, 70),
                    width: BRICK_CARD_WIDTH,
                    height: 236
                },
                {
                    id: 'di:fleet',
                    projectId: 'di:fleet',
                    label: 'Fleet · 4 Machines',
                    category: 'sync',
                    isLive: true,
                    inPortLabel: 'sync',
                    outPortLabel: 'stages',
                    swatches: [
                        { color: '#67e8a5', label: 'AYLMO' },
                        { color: '#4ae8ff', label: 'PONYO' },
                        { color: '#5ce1e6', label: 'DI-WORK' },
                        { color: '#c8a2ff', label: 'SERVER' }
                    ],
                    sections: [{ heading: 'MULTI-MACHINE LOOP', text: 'Main · Studio (Emilya) · Monitor · Backup' }],
                    summary: 'Double-click to inspect machine bricks',
                    updatedLabel: 'all online',
                    enterView: 'fleet',
                    doors: [],
                    familyColor: LOOP_BRICK_COLOR,
                    ...at('di:fleet', 776, 0),
                    width: BRICK_CARD_WIDTH,
                    height: BRICK_CARD_HEIGHT
                },
                {
                    id: 'di:desk',
                    projectId: 'di:desk',
                    label: 'Light Desk · Live + di-core',
                    category: 'desk',
                    isLive: true,
                    inPortLabel: 'cues / midi',
                    outPortLabel: 'Art-Net',
                    miniGraph: {
                        nodes: [
                            { x: 10, y: 14, w: 50, h: 16, c: '#67e8a5' },
                            { x: 84, y: 14, w: 62, h: 16, c: '#5ce1e6' },
                            { x: 170, y: 14, w: 60, h: 16, c: '#ff8a5c' }
                        ],
                        edges: [[60, 22, 84, 22], [146, 22, 170, 22]]
                    },
                    sections: [{
                        heading: rust ? `DI-CORE RUST · ${rust.rss_mib}M · ${rust.eval_p50_us}µs` : 'LIVE DESK',
                        text: `${desk?.activeCue || '01 C1 Sleep'} · ${desk?.looks ?? 41} looks · guard ${rust?.guardPassing ?? 40}/${rust?.guardTotal ?? 41}`
                    }],
                    summary: 'bcco-death-bell-18-dec (live desk)',
                    updatedLabel: desk?.artnetOk ? 'Art-Net OK' : 'standby',
                    primaryHref: '/light/',
                    externalHref: true,
                    doors: [{ key: 'light', label: 'Open Light Desk', href: '/light/', clientSide: false }],
                    familyColor: DESK_BRICK_COLOR,
                    ...at('di:desk', 776, 290),
                    width: BRICK_CARD_WIDTH,
                    height: BRICK_CARD_HEIGHT
                },
                {
                    id: 'di:rig',
                    projectId: 'di:rig',
                    label: 'Main Stage · 33 Fixtures',
                    category: 'output',
                    isLive: true,
                    inPortLabel: 'Art-Net',
                    outPortLabel: 'room',
                    miniGraph: {
                        nodes: [
                            { x: 12, y: 8, w: 72, h: 14, c: '#ff8a5c' },
                            { x: 12, y: 28, w: 72, h: 14, c: '#ff8a5c' },
                            { x: 118, y: 18, w: 80, h: 16, c: '#67e8a5' }
                        ],
                        edges: [[84, 15, 118, 26], [84, 35, 118, 26]]
                    },
                    sections: [{ heading: 'U2,3,4,5 · DI-GUARD ACTIVE', text: '15× BAR1240 · 18× MovingBar43 · no laser' }],
                    summary: 'Real 3D room & fixture output',
                    updatedLabel: '44 Hz ready',
                    primaryHref: '/hayfilm/hayfilm-3d-room-2026-12-18',
                    doors: [{ key: '3d', label: 'Open 3D Room', href: '/hayfilm/hayfilm-3d-room-2026-12-18', clientSide: true }],
                    familyColor: SHOW_BRICK_COLOR,
                    ...at('di:rig', 1164, 290),
                    width: BRICK_CARD_WIDTH,
                    height: BRICK_CARD_HEIGHT
                }
            ]
            const wires = [
                { id: makeWireId('di:spaces', 'di:hayfilm'), fromId: 'di:spaces', toId: 'di:hayfilm', label: 'active space', live: true },
                { id: makeWireId('di:brain', 'di:hayfilm'), fromId: 'di:brain', toId: 'di:hayfilm', label: 'rules & brief', live: false },
                { id: makeWireId('di:hayfilm', 'di:fleet'), fromId: 'di:hayfilm', toId: 'di:fleet', label: 'backup & sync', live: true },
                { id: makeWireId('di:hayfilm', 'di:desk'), fromId: 'di:hayfilm', toId: 'di:desk', label: `${desk?.looks ?? 41} looks`, live: true },
                { id: makeWireId('di:apc40', 'di:desk'), fromId: 'di:apc40', toId: 'di:desk', label: 'MIDI', live: true },
                { id: makeWireId('di:desk', 'di:rig'), fromId: 'di:desk', toId: 'di:rig', label: 'Art-Net U2–U5', live: true }
            ]
            return { brickCards: cards, defaultWires: wires }
        }

        // DEPTH 2: FLEET MACHINES
        if (view === 'fleet') {
            const fleetSpecs = [
                { id: 'm:aylmo', label: 'aylmo · Main Stage', role: 'MAIN DESK + DI-CORE', text: '41 looks · APC40 · Art-Net U2–U5 · safe to pack', color: SHOW_BRICK_COLOR, x: 0, y: 0 },
                { id: 'm:ponyo', label: 'ponyo-1 · Studio (Emilya)', role: 'STUDIO STAGE', text: 'WHITE + CYAN · no green · ≤ 3/s · :8090 + Piece 1', color: '#4ae8ff', x: 396, y: 0, swatches: [{ color: '#eef3f7', label: 'WHITE' }, { color: '#4ae8ff', label: 'CYAN' }] },
                { id: 'm:di-work', label: 'di-work · Monitor', role: 'READ-ONLY MONITOR', text: 'Tunnel :8780 -> aylmo HTTP 200 · backup copy', color: SPACE_BRICK_COLOR, x: 396, y: 248 },
                { id: 'm:di-server', label: 'di-server · Backup & Sync', role: 'ARCHIVE + DEV.DIIII.XYZ', text: 'Verified sha match · cloud mirror', color: LOOP_BRICK_COLOR, x: 792, y: 120 }
            ]
            return {
                brickCards: fleetSpecs.map((m) => ({
                    id: m.id,
                    projectId: m.id,
                    label: m.label,
                    category: 'machine',
                    isLive: true,
                    inPortLabel: 'sync',
                    outPortLabel: 'link',
                    swatches: m.swatches || null,
                    miniGraph: m.swatches ? null : {
                        nodes: [{ x: 24, y: 16, w: 80, h: 16, c: m.color }, { x: 132, y: 16, w: 72, h: 16, c: '#67e8a5' }],
                        edges: [[104, 24, 132, 24]]
                    },
                    sections: [{ heading: m.role, text: m.text }],
                    summary: 'Tailscale online',
                    updatedLabel: 'synced',
                    familyColor: m.color,
                    doors: [],
                    ...at(m.id, m.x, m.y),
                    width: BRICK_CARD_WIDTH,
                    height: BRICK_CARD_HEIGHT
                })),
                defaultWires: [
                    { id: makeWireId('m:aylmo', 'm:ponyo'), fromId: 'm:aylmo', toId: 'm:ponyo', label: 'stage sync', live: true },
                    { id: makeWireId('m:aylmo', 'm:di-work'), fromId: 'm:aylmo', toId: 'm:di-work', label: ':8780 watch', live: true },
                    { id: makeWireId('m:ponyo', 'm:di-server'), fromId: 'm:ponyo', toId: 'm:di-server', label: 'backup', live: false },
                    { id: makeWireId('m:di-work', 'm:di-server'), fromId: 'm:di-work', toId: 'm:di-server', label: 'sha verify', live: true }
                ]
            }
        }

        // DEPTH 2: ALL REAL SPACES — DOUBLE-CLICK OPENS THAT SPACE RIGHT INSIDE THIS DEV COPY!
        if (view === 'spaces') {
            const q = spaceQuery.trim().toLowerCase()
            const list = realSpaces.filter((s) => {
                if (!q) return true
                return `${s.id} ${s.label || ''}`.toLowerCase().includes(q)
            })
            const cols = 4
            return {
                brickCards: list.map((s, idx) => {
                    const id = `real-space:${s.id}`
                    const pc = Number(s.projectCount) || 0
                    const isFlag = s.id.includes('hayfilm') || s.id.includes('bcco') || s.id === 'reika'
                    const color = isFlag ? SHOW_BRICK_COLOR : (s.id === 'atlas' || s.id === 'memory') ? PROJECT_BRICK_COLOR : SPACE_BRICK_COLOR
                    const routeSeg = s.slug || (s.id === 'hayfilm-research' ? 'hayfilm' : s.id)
                    const href = buildSpaceBrickPath(routeSeg)
                    return {
                        id,
                        projectId: id,
                        label: s.label || s.id,
                        category: isFlag ? 'event' : 'space',
                        isLive: isFlag,
                        inPortLabel: 'in',
                        outPortLabel: 'out',
                        miniGraph: {
                            nodes: Array.from({ length: Math.max(1, Math.min(4, pc)) }, (_, i) => ({
                                x: 12 + i * 54, y: i % 2 === 0 ? 10 : 24, w: 40, h: 14, c: color
                            })),
                            edges: pc > 1 ? [[52, 17, 66, 31]] : []
                        },
                        sections: [{ heading: s.id.toUpperCase(), text: `${pc} ${pc === 1 ? 'project' : 'projects'} · ${s.isPublic ? 'public' : 'private'}` }],
                        summary: `${pc} bricks inside`,
                        updatedLabel: formatRelativeUpdated(s.lastTouchedAt || s.updatedAt),
                        primaryHref: href,
                        doors: [
                            { key: 'open', label: 'Dive In ↵', href, clientSide: true },
                            { key: 'studio', label: 'Studio', href: `/${encodeURIComponent(routeSeg)}/studio`, clientSide: true }
                        ],
                        familyColor: color,
                        ...at(id, (idx % cols) * (BRICK_CARD_WIDTH + 48), Math.floor(idx / cols) * (BRICK_CARD_HEIGHT + 32)),
                        width: BRICK_CARD_WIDTH,
                        height: BRICK_CARD_HEIGHT
                    }
                }),
                defaultWires: []
            }
        }

        // DEPTH 2: REAL PROJECTS INSIDE A SPACE — STAYS IN THIS DEV COPY!
        if (view.startsWith('space:')) {
            const sid = view.slice('space:'.length)
            const projs = spaceProjectsCache[sid] || []
            const cols = 4
            const cards = projs.map((p, idx) => {
                const id = `real-proj:${sid}:${p.id}`
                const ly = p.layers || {}
                const isPage = Boolean(ly.page)
                const isBcco = `${p.id} ${p.title}`.toLowerCase().includes('bcco') || p.id.includes('3d-room') || p.id.includes('moodboard')
                const color = isBcco ? SHOW_BRICK_COLOR : isPage ? PAGE_BRICK_COLOR : PROJECT_BRICK_COLOR
                const swatches = p.id.includes('moodboard') || p.id.includes('bcco-deathbell')
                    ? [
                        { color: '#22c7c7', label: 'FÖRM' },
                        { color: '#e89c28', label: 'TØTAL' },
                        { color: '#33d189', label: 'FENIM0RE' },
                        { color: '#e5484d', label: 'KAMAV.' }
                    ]
                    : null
                const nCount = Number(ly.nodes) || 0
                const oCount = Number(ly.objects || ly.things) || 0
                const href = inAppProjectPath(sid, p)
                return {
                    id,
                    projectId: id,
                    label: p.title || p.id,
                    category: isPage ? 'page' : (nCount > 0 ? 'nodes' : 'project'),
                    isLive: isBcco,
                    inPortLabel: 'in',
                    outPortLabel: isPage ? 'view' : 'out',
                    swatches,
                    miniGraph: swatches ? null : {
                        nodes: Array.from({ length: Math.max(1, Math.min(4, nCount || oCount || 1)) }, (_, i) => ({
                            x: 12 + i * 54, y: i % 2 === 0 ? 10 : 24, w: 40, h: 14, c: color
                        })),
                        edges: (nCount || oCount) > 1 ? [[52, 17, 66, 31]] : []
                    },
                    sections: [{
                        heading: isPage ? `LIVE PAGE · ${Math.max(1, Math.round((ly.pageBytes || 0) / 1024))} KB` : (nCount ? `${nCount} REAL NODES` : 'PROJECT BRICK'),
                        text: p.id
                    }],
                    summary: isPage ? 'Double-click to open page' : 'Double-click to open inside nodes',
                    updatedLabel: formatRelativeUpdated(p.updatedAt),
                    primaryHref: href,
                    doors: [
                        { key: 'open', label: 'Dive In ↵', href, clientSide: true },
                        { key: 'studio', label: 'Studio', href: `/${encodeURIComponent(sid)}/studio/projects/${encodeURIComponent(p.id)}`, clientSide: true }
                    ],
                    familyColor: color,
                    ...at(id, (idx % cols) * (BRICK_CARD_WIDTH + 54), Math.floor(idx / cols) * (BRICK_CARD_HEIGHT + 34)),
                    width: BRICK_CARD_WIDTH,
                    height: BRICK_CARD_HEIGHT
                }
            })
            return { brickCards: cards, defaultWires: [] }
        }

        return { brickCards: [], defaultWires: [] }
    }, [view, diNode, realSpaces, workspace.positions, spaceQuery, spaceProjectsCache])

    const brickWires = useMemo(() => {
        if (workspace.hasCustomWires) return workspace.wires || []
        return [...defaultWires, ...(workspace.wires || [])]
    }, [workspace.hasCustomWires, workspace.wires, defaultWires])

    const selectedBrick = useMemo(() => (
        brickCards.find((c) => c.projectId === selectedBrickId || c.id === selectedBrickId) || null
    ), [brickCards, selectedBrickId])

    const selectedWire = useMemo(() => (
        brickWires.find((w) => w.id === selectedWireId) || null
    ), [brickWires, selectedWireId])

    const stepUp = useCallback(() => {
        if (view === 'root') return
        if (view === 'inside') setView('root')
        else setView('inside')
    }, [view])

    const handleMoveBrick = useCallback((cardId, x, y) => {
        persistWorkspace((prev) => ({
            ...prev,
            positions: { ...(prev.positions || {}), [cardId]: { x, y } }
        }))
        void pushDiCoreMove(scopeKey, cardId, x, y)
    }, [persistWorkspace, scopeKey])

    const handleConnectBrick = useCallback((fromId, toId) => {
        if (!fromId || !toId || fromId === toId) return
        const wireId = makeWireId(fromId, toId)
        const wireObj = { id: wireId, fromId, toId, label: 'loop', live: true }
        persistWorkspace((prev) => {
            const base = prev.hasCustomWires ? (prev.wires || []) : defaultWires
            if (base.some((w) => w.id === wireId)) return prev
            return { ...prev, hasCustomWires: true, wires: [...base, wireObj] }
        })
        void pushDiCoreWire(scopeKey, wireObj)
    }, [persistWorkspace, defaultWires, scopeKey])

    const handleDeleteWire = useCallback((wireId) => {
        persistWorkspace((prev) => {
            const base = prev.hasCustomWires ? (prev.wires || []) : defaultWires
            return { ...prev, hasCustomWires: true, wires: base.filter((w) => w.id !== wireId) }
        })
        setSelectedWireId(null)
        void deleteDiCoreWire(scopeKey, wireId)
    }, [persistWorkspace, defaultWires, scopeKey])

    const enterBrick = useCallback((card) => {
        if (!card) return
        if (card.enterView) {
            setView(card.enterView)
            return
        }
        if (card.primaryHref) {
            if (card.externalHref || card.primaryHref.startsWith('/light')) {
                window.location.assign(card.primaryHref)
            } else {
                appNavigate(card.primaryHref)
            }
        }
    }, [])

    const rust = diNode?.rustCore
    const hasMoved = Object.keys(workspace.positions || {}).length > 0

    return (
        <main
            className={`raw-editor-shell raw-space-brick-shell${embedded ? ' is-embedded-home' : ''}`}
            data-testid="di-node-explorer"
        >
            <SurfaceBar
                float
                here="spaces"
                isLocalInstall={localInstall.isLocal}
            >
                <span className="raw-bar-tools">
                    <button
                        type="button"
                        className={`raw-cell${view === 'root' ? ' is-active' : ''}`}
                        onClick={() => setView('root')}
                    >di.iiii</button>
                    {view !== 'root' ? (
                        <button
                            type="button"
                            className={`raw-cell${view === 'inside' ? ' is-active' : ''}`}
                            onClick={() => setView('inside')}
                        >› Inside</button>
                    ) : null}
                    {view !== 'root' && view !== 'inside' ? (
                        <span className="raw-cell raw-cell--count">
                            › {view.replace(/^space:/, '')}
                        </span>
                    ) : null}
                    {view === 'spaces' ? (
                        <input
                            type="search"
                            className="raw-brick-create-input"
                            style={{ width: 150 }}
                            placeholder={`Filter ${realSpaces.length} spaces…`}
                            value={spaceQuery}
                            onChange={(e) => setSpaceQuery(e.target.value)}
                        />
                    ) : null}
                    {rust ? (
                        <span className="raw-cell raw-cell--count raw-cell--rust">
                            ● rust {rust.rss_mib}M · {rust.eval_p50_us}µs
                        </span>
                    ) : null}
                    {hasMoved ? (
                        <button
                            type="button"
                            className="raw-cell"
                            onClick={() => setWorkspace(clearBrickPositions(scopeKey))}
                        >Reset</button>
                    ) : null}
                    <button
                        type="button"
                        className="raw-cell"
                        onClick={(e) => navigateInApp(e, '/spaces?view=list')}
                    >List</button>
                </span>
            </SurfaceBar>

            <RawGraphSurface
                key={scopeKey}
                topInset={40}
                bottomInset={selectedBrick || selectedWire ? 44 : 0}
                nodes={[]}
                edges={[]}
                brickCards={brickCards}
                brickWires={brickWires}
                selectedBrickId={selectedBrickId}
                selectedBrickWireId={selectedWireId}
                onSelectBrick={(id) => {
                    setSelectedWireId(null)
                    setSelectedBrickId(id)
                }}
                onSelectBrickWire={(id) => {
                    setSelectedBrickId(null)
                    setSelectedWireId(id)
                }}
                onClearSelection={() => {
                    setSelectedBrickId(null)
                    setSelectedWireId(null)
                }}
                onMoveBrick={handleMoveBrick}
                onConnectBrick={handleConnectBrick}
                onDeleteBrickWire={handleDeleteWire}
                onEnterBrick={enterBrick}
                onLeaveScope={view === 'root' ? null : stepUp}
                emptyHint={loading ? 'Loading real di.iiii bricks…' : 'No bricks at this level yet.'}
            />

            {selectedBrick ? (
                <div className="raw-brick-dock" role="toolbar" aria-label={`Lenses for ${selectedBrick.label}`}>
                    <span className="raw-brick-dock-label">{selectedBrick.label}</span>
                    {selectedBrick.enterView || selectedBrick.primaryHref ? (
                        <button
                            type="button"
                            className="raw-brick-dock-cell is-primary"
                            onClick={() => enterBrick(selectedBrick)}
                        >Dive In ↵</button>
                    ) : null}
                    {(selectedBrick.doors || [])
                        .filter((d) => d.href !== selectedBrick.primaryHref)
                        .map((door) => (
                            <a
                                key={door.key}
                                className="raw-brick-dock-cell"
                                href={door.href}
                                onClick={(event) => {
                                    if (door.clientSide) navigateInApp(event, door.href)
                                }}
                            >{door.label}</a>
                        ))}
                    {view !== 'root' ? (
                        <button type="button" className="raw-brick-dock-cell" onClick={stepUp}>↑ Up</button>
                    ) : null}
                </div>
            ) : null}

            {selectedWire && !selectedBrick ? (
                <div className="raw-brick-dock" role="toolbar" aria-label="Selected wire">
                    <span className="raw-brick-dock-label">wire · {selectedWire.label || 'loop'}</span>
                    <button
                        type="button"
                        className="raw-brick-dock-cell is-danger"
                        onClick={() => handleDeleteWire(selectedWire.id)}
                    >Disconnect</button>
                </div>
            ) : null}
        </main>
    )
}
