import '../styles/raw.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import SurfaceBar, { navigateInApp } from '../../components/SurfaceBar.jsx'
import RawGraphSurface from './RawGraphSurface.jsx'
import BrickViewsMenu from './BrickViewsMenu.jsx'
import { activateView, deleteView, readBrickViews, renameView, saveView, writeBrickViews } from '../utils/brickViewsStore.js'
import useAuthSession from '../../hooks/useAuthSession.js'
import useLocalInstall from '../../hooks/useLocalInstall.js'
import useDocumentTitle from '../../hooks/useDocumentTitle.js'
import { useAllTools } from '../../studio/utils/jamMode.js'
import { isEmbedRequest } from '../../utils/previewMode.js'
import { isSpaceInSessionScope } from '../../utils/sessionScope.js'
import { spaceAddressOf } from '../../utils/spaceAddress.js'
import { spaceTabTitle, spaceWordFor } from '../../utils/oneNamePerSpace.js'
import { createServerSpace, getServerSpace, listServerSpaces } from '../../services/serverSpaces.js'
import { createProject, listProjects, listSpaceContents } from '../../project/services/projectsApi.js'
import { buildSpacesPath } from '../../studio/utils/studioRouting.js'
import { buildAppSpacePath, buildSpace3DPath } from '../../utils/spaceRouting.js'
import { buildRawProjectPath, buildRawScratchPath } from '../utils/rawRouting.js'
import { appNavigate } from '../../utils/appNavigate.js'
import {
    buildLoopBrickCard,
    buildProjectBrickCards,
    buildSpaceBrickCards,
    DESK_BRICK_COLOR,
    inferDefaultBrickWires,
    LOOP_BRICK_COLOR,
    pickLatestProjectId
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
    fetchDiCoreSummary,
    pushDiCoreMove,
    pushDiCoreWire
} from '../utils/diCoreClient.js'

const BRICK_LENS_KEY = 'dii:brick-lens'
const TEXT_OUTPUTS_KEY = 'dii:brick-text-outputs'
const readTextOutputs = () => {
    try {
        const raw = window.sessionStorage?.getItem(TEXT_OUTPUTS_KEY)
        const parsed = raw ? JSON.parse(raw) : null
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
    } catch {
        return {}
    }
}
const writeTextOutputs = (value) => {
    try { window.sessionStorage?.setItem(TEXT_OUTPUTS_KEY, JSON.stringify(value)) } catch { /* storage off: kept for this view only */ }
}
const readBrickLens = () => {
    try {
        const fromUrl = new URLSearchParams(window.location.search).get('lens')
        if (fromUrl === 'output' || fromUrl === 'names') return fromUrl
        return window.localStorage.getItem(BRICK_LENS_KEY) === 'output' ? 'output' : 'names'
    } catch { return 'names' }
}

const ask = (read) => new Promise((resolve) => { resolve(read()) })

export default function SpaceBrickSurface({
    level = 'space', // 'root' (/spaces) | 'space' (/{space})
    spaceId = null,
    space: spaceProp = null,
    spaceLabel: spaceLabelProp = null,
    spaceAddress: spaceAddressProp = null,
    publishedProjectId: publishedProjectIdProp = null,
    initialProjects = null,
    initialSpaces = null
}) {
    const isRoot = level === 'root' || !spaceId
    const scopeKey = isRoot ? 'root:spaces' : `space:${spaceId}`
    const session = useAuthSession()
    const localInstall = useLocalInstall()
    const allTools = useAllTools()
    const isEmbed = isEmbedRequest()

    const [spaceMeta, setSpaceMeta] = useState(spaceProp)
    const [allSpaces, setAllSpaces] = useState(() => (Array.isArray(initialSpaces) ? initialSpaces : []))
    const [rootStatus, setRootStatus] = useState(() => (
        Array.isArray(initialSpaces) ? { status: 'ready', error: null } : { status: 'loading', error: null }
    ))
    const [contentsState, setContentsState] = useState(() => (
        Array.isArray(initialProjects)
            ? { status: 'ready', spaceId, projects: initialProjects, error: null }
            : { status: 'loading', spaceId: null, projects: [], error: null }
    ))
    const [layerCountsById, setLayerCountsById] = useState(() => new Map())
    const [selectedBrickId, setSelectedBrickId] = useState(null)
    const [selectedWireId, setSelectedWireId] = useState(null)
    const [workspace, setWorkspace] = useState(() => readBrickWorkspace(scopeKey))
    // Output lens: pages measured as text, not pictures (dii:preview-text),
    // by their output address. Kept for the tab, so a reload does not boot
    // a text page again only to hear the same answer.
    const [textOutputs, setTextOutputs] = useState(readTextOutputs)
    const markTextOutput = useCallback((key) => {
        setTextOutputs((prev) => (!key || prev[key] ? prev : { ...prev, [key]: true }))
    }, [])
    useEffect(() => { writeTextOutputs(textOutputs) }, [textOutputs])
    const [createOpen, setCreateOpen] = useState(false)
    const [newBrickTitle, setNewBrickTitle] = useState('')
    const [creating, setCreating] = useState(false)
    const [createError, setCreateError] = useState(null)
    const [coreSummary, setCoreSummary] = useState(null)
    // Names (the brick's name fills the card) or Output (each card shows what
    // it puts out, like the old /spaces cards). ?lens=output wins, then the
    // last pick on this device.
    const [brickLens, setBrickLens] = useState(() => readBrickLens())
    const pickBrickLens = useCallback((lens) => {
        setBrickLens(lens)
        try { window.localStorage.setItem(BRICK_LENS_KEY, lens) } catch { /* blocked */ }
    }, [])

    // Subscribe to parallel Rust `di-core` engine (read-only telemetry + server-backed graph).
    useEffect(() => {
        let alive = true
        fetchDiCoreSummary().then((summary) => {
            if (alive && summary?.engine) setCoreSummary(summary)
        })
        fetchDiCoreGraph(scopeKey).then((remote) => {
            if (!alive || !remote) return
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
        return () => { alive = false }
    }, [scopeKey])

    useEffect(() => {
        setWorkspace(readBrickWorkspace(scopeKey))
        setSelectedBrickId(null)
        setSelectedWireId(null)
        setCreateOpen(false)
    }, [scopeKey])

    useEffect(() => {
        if (spaceProp) setSpaceMeta(spaceProp)
    }, [spaceProp])

    useEffect(() => {
        let alive = true
        if (Array.isArray(initialSpaces)) {
            setAllSpaces(initialSpaces)
            setRootStatus({ status: 'ready', error: null })
            return () => { alive = false }
        }
        ask(() => listServerSpaces())
            .then((rows) => {
                if (!alive) return
                setAllSpaces(Array.isArray(rows) ? rows : [])
                setRootStatus({ status: 'ready', error: null })
            })
            .catch((err) => {
                if (!alive) return
                setRootStatus({ status: 'error', error: err?.message || 'Could not load spaces.' })
            })
        return () => { alive = false }
    }, [initialSpaces, isRoot])

    useEffect(() => {
        if (isRoot) return undefined
        let alive = true
        if (Array.isArray(initialProjects)) {
            setContentsState({ status: 'ready', spaceId, projects: initialProjects, error: null })
            if (!spaceProp) {
                getServerSpace(spaceId)
                    .then((s) => { if (alive && s) setSpaceMeta(s) })
                    .catch(() => {})
            }
            return () => { alive = false }
        }
        setContentsState({ status: 'loading', spaceId: null, projects: [], error: null })
        Promise.all([
            listSpaceContents(spaceId),
            spaceProp ? Promise.resolve(spaceProp) : getServerSpace(spaceId).catch(() => null)
        ])
            .then(([projects, loadedSpace]) => {
                if (!alive) return
                if (loadedSpace) setSpaceMeta(loadedSpace)
                setContentsState({
                    status: 'ready',
                    spaceId,
                    projects: Array.isArray(projects) ? projects : [],
                    error: null
                })
            })
            .catch((error) => {
                if (!alive) return
                setContentsState({
                    status: 'error',
                    spaceId,
                    projects: [],
                    error: error?.message || 'That space did not answer.'
                })
            })
        return () => { alive = false }
    }, [isRoot, spaceId, initialProjects, spaceProp])

    const canEdit = useMemo(() => {
        if (!session.requireAuth) return true
        if (session.role === 'admin') return true
        if (isRoot) return Boolean(session.authenticated)
        return Boolean(session.authenticated) && isSpaceInSessionScope(session, spaceId)
    }, [session, isRoot, spaceId])

    const sessionAnswered = !session.loading && !session.error
    const contentsReady = !isRoot && contentsState.status === 'ready' && contentsState.spaceId === spaceId

    useEffect(() => {
        if (isRoot) return undefined
        let alive = true
        setLayerCountsById(new Map())
        if (!canEdit || !sessionAnswered || isEmbed || !contentsReady) return undefined
        ask(() => listProjects(spaceId))
            .then((rows) => {
                if (!alive || !Array.isArray(rows)) return
                const map = new Map()
                for (const row of rows) {
                    if (row?.id && row.layers && typeof row.layers === 'object') {
                        map.set(row.id, row.layers)
                    }
                }
                setLayerCountsById(map)
            })
            .catch(() => {})
        return () => { alive = false }
    }, [isRoot, canEdit, sessionAnswered, isEmbed, contentsReady, spaceId])

    const address = isRoot ? 'di.iiii' : (spaceAddressProp || spaceAddressOf(spaceMeta, spaceId))
    const label = isRoot ? 'di.iiii' : (spaceLabelProp || spaceWordFor(spaceMeta?.label, address))
    const doorId = publishedProjectIdProp ?? spaceMeta?.publishedProjectId ?? null

    useDocumentTitle(
        isRoot
            ? 'Spaces — di.iiii'
            : (contentsReady
                ? spaceTabTitle({ spaceId: spaceMeta?.id || spaceId, label: spaceMeta?.label, address })
                : null)
    )

    const enrichedProjects = useMemo(() => (
        contentsState.projects.map((project) => {
            const layers = layerCountsById.get(project.id)
            return layers ? { ...project, layers } : project
        })
    ), [contentsState.projects, layerCountsById])

    const latestProjectId = useMemo(
        () => (contentsReady ? pickLatestProjectId(enrichedProjects) : null),
        [contentsReady, enrichedProjects]
    )

    const knownProjects = useMemo(
        () => (contentsReady ? enrichedProjects.map((p) => p.id) : null),
        [contentsReady, enrichedProjects]
    )

    const baseBrickCards = useMemo(() => {
        if (isRoot) {
            return buildSpaceBrickCards(allSpaces, { positions: workspace.positions })
        }
        return buildProjectBrickCards(enrichedProjects, {
            spaceId,
            doorId,
            isLocalInstall: localInstall.isLocal,
            canEdit,
            allTools,
            positions: workspace.positions,
            liveDeskSummary: coreSummary
        })
    }, [isRoot, allSpaces, enrichedProjects, spaceId, doorId, localInstall.isLocal, canEdit, allTools, workspace.positions, coreSummary])

    const loopBrickCards = useMemo(() => (
        (workspace.loops || []).map((loop, idx) => buildLoopBrickCard(loop, {
            positions: workspace.positions,
            index: baseBrickCards.length + idx
        }))
    ), [workspace.loops, workspace.positions, baseBrickCards.length])

    const brickCards = useMemo(() => {
        const hidden = workspace.hiddenPreviews || {}
        return [...baseBrickCards, ...loopBrickCards].map((card) => {
            // Nothing to picture (an empty or nodes-only scene, or a page
            // measured as text): the card keeps its name in Output too.
            const textKey = card.outputHref ? `${card.outputHref}@${card.outputStamp || 0}` : ''
            const measuredText = Boolean(textKey && !card.outputCoverUrl && textOutputs[textKey])
            // false = he pressed Show preview on a card measured as text.
            const forced = hidden[card.id] === false
            return {
                ...card,
                previewHidden: hidden[card.id] === true,
                previewForced: forced,
                outputNone: !forced && (card.outputKind === 'none' || measuredText),
                outputMeasuredText: measuredText,
                onNoVisual: () => markTextOutput(textKey)
            }
        })
    }, [baseBrickCards, loopBrickCards, workspace.hiddenPreviews, textOutputs, markTextOutput])

    const brickWires = useMemo(() => {
        if (workspace.hasCustomWires) return workspace.wires || []
        const inferred = inferDefaultBrickWires(brickCards)
        return [...inferred, ...(workspace.wires || [])]
    }, [workspace.hasCustomWires, workspace.wires, brickCards])

    const selectedBrick = useMemo(() => (
        brickCards.find((c) => c.projectId === selectedBrickId || c.id === selectedBrickId) || null
    ), [brickCards, selectedBrickId])

    const selectedWire = useMemo(() => (
        brickWires.find((w) => w.id === selectedWireId) || null
    ), [brickWires, selectedWireId])

    const persistWorkspace = useCallback((updater) => {
        setWorkspace((prev) => {
            const next = typeof updater === 'function' ? updater(prev) : updater
            writeBrickWorkspace(scopeKey, next)
            return next
        })
    }, [scopeKey])

    // SAVED VIEWS (his N10341 + N10342): the way of looking — lens, hidden
    // previews, card layout, the middle point and zoom — kept under a name per
    // scope (brickViewsStore.js) and switched back to from the zoom strip.
    const viewApiRef = useRef(null)
    const [brickViews, setBrickViews] = useState(() => readBrickViews(scopeKey))
    useEffect(() => { setBrickViews(readBrickViews(scopeKey)) }, [scopeKey])
    const persistViews = useCallback((updater) => {
        setBrickViews((prev) => {
            const next = updater(prev)
            if (next !== prev) writeBrickViews(scopeKey, next)
            return next
        })
    }, [scopeKey])
    const saveBrickView = useCallback((name) => {
        persistViews((prev) => saveView(prev, {
            name,
            lens: brickLens,
            hiddenPreviews: workspace.hiddenPreviews,
            positions: workspace.positions,
            viewport: viewApiRef.current?.getView?.() || null
        }))
    }, [persistViews, brickLens, workspace.hiddenPreviews, workspace.positions])
    const switchBrickView = useCallback((id) => {
        const view = brickViews.views.find((v) => v.id === id)
        if (!view) return
        pickBrickLens(view.lens)
        persistWorkspace((prev) => ({ ...prev, positions: { ...view.positions }, hiddenPreviews: { ...view.hiddenPreviews } }))
        persistViews((prev) => activateView(prev, id))
        // After the cards have moved to the view's places, put its middle
        // point back in the middle at its zoom.
        if (view.viewport) {
            requestAnimationFrame(() => requestAnimationFrame(() => viewApiRef.current?.setView?.(view.viewport)))
        }
    }, [brickViews.views, pickBrickLens, persistWorkspace, persistViews])
    // On opening, the view last switched to comes back where it was looking:
    // its lens, previews and layout are already the stored ones; its middle
    // point and zoom are put back once the first fit (after the fonts) is done.
    const restoredViewRef = useRef(null)
    useEffect(() => {
        if (restoredViewRef.current === scopeKey || !brickCards.length) return undefined
        restoredViewRef.current = scopeKey
        const active = brickViews.views.find((v) => v.id === brickViews.activeId)
        if (!active?.viewport) return undefined
        let alive = true
        const ready = document.fonts?.ready || Promise.resolve()
        ready.then(() => requestAnimationFrame(() => requestAnimationFrame(() => {
            if (alive) viewApiRef.current?.setView?.(active.viewport)
        })))
        return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [scopeKey, brickCards.length])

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
            const baseWires = prev.hasCustomWires ? (prev.wires || []) : inferDefaultBrickWires(brickCards)
            if (baseWires.some((w) => w.id === wireId)) return prev
            return {
                ...prev,
                hasCustomWires: true,
                wires: [...baseWires, wireObj]
            }
        })
        void pushDiCoreWire(scopeKey, wireObj)
    }, [persistWorkspace, brickCards, scopeKey])

    const handleDeleteBrickWire = useCallback((wireId) => {
        persistWorkspace((prev) => {
            const baseWires = prev.hasCustomWires ? (prev.wires || []) : inferDefaultBrickWires(brickCards)
            return {
                ...prev,
                hasCustomWires: true,
                wires: baseWires.filter((w) => w.id !== wireId)
            }
        })
        setSelectedWireId(null)
        void deleteDiCoreWire(scopeKey, wireId)
    }, [persistWorkspace, brickCards, scopeKey])

    const handleRemoveLoopBrick = useCallback((cardId) => {
        persistWorkspace((prev) => ({
            ...prev,
            loops: (prev.loops || []).filter((l) => (l.id.startsWith('loop:') ? l.id : `loop:${l.id}`) !== cardId),
            wires: (prev.wires || []).filter((w) => w.fromId !== cardId && w.toId !== cardId)
        }))
        setSelectedBrickId(null)
    }, [persistWorkspace])

    // Delete / Backspace removes a selected wire or loop brick cleanly.
    useEffect(() => {
        const onKeyDown = (event) => {
            if (event.key !== 'Delete' && event.key !== 'Backspace') return
            const tag = event.target?.tagName
            if (tag === 'INPUT' || tag === 'TEXTAREA') return
            if (selectedWireId) {
                event.preventDefault()
                handleDeleteBrickWire(selectedWireId)
            } else if (selectedBrick?.isLoop) {
                event.preventDefault()
                handleRemoveLoopBrick(selectedBrick.id)
            }
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
    }, [selectedWireId, selectedBrick, handleDeleteBrickWire, handleRemoveLoopBrick])

    const handleCreateBrick = async (event) => {
        event.preventDefault()
        const title = newBrickTitle.trim()
        if (!title || creating) return
        setCreating(true)
        setCreateError(null)
        try {
            if (isRoot) {
                const created = await createServerSpace({ label: title })
                if (created) {
                    setAllSpaces((prev) => [created, ...prev.filter((s) => s.id !== created.id)])
                    setNewBrickTitle('')
                    setCreateOpen(false)
                }
            } else {
                const created = await createProject(spaceId, { title })
                if (created) {
                    setContentsState((prev) => ({
                        ...prev,
                        status: 'ready',
                        spaceId,
                        projects: [created, ...prev.projects.filter((p) => p.id !== created.id)]
                    }))
                    setNewBrickTitle('')
                    setCreateOpen(false)
                }
            }
        } catch (err) {
            setCreateError(err?.message || 'Could not create brick.')
        } finally {
            setCreating(false)
        }
    }

    const handleAddLoopBrick = (loopSpec) => {
        const id = `loop:${loopSpec.key}:${Date.now().toString(36)}`
        persistWorkspace((prev) => ({
            ...prev,
            loops: [...(prev.loops || []), { ...loopSpec, id }]
        }))
        setCreateOpen(false)
    }

    const handleResetLayout = () => {
        const next = clearBrickPositions(scopeKey)
        setWorkspace(next)
    }

    const loopCandidates = useMemo(() => {
        const out = []
        if (!isRoot) {
            out.push({
                key: 'root',
                label: 'di.iiii · Root',
                category: 'root loop',
                summary: 'All spaces at root',
                targetHref: buildSpacesPath(),
                familyColor: LOOP_BRICK_COLOR
            })
        }
        out.push({
            key: 'light-desk',
            label: 'Light Desk · Live',
            category: 'desk loop',
            summary: 'Lighting desk lens',
            targetHref: '/light/',
            familyColor: DESK_BRICK_COLOR
        })
        for (const sp of allSpaces) {
            if (!isRoot && sp.id === spaceId) continue
            const spAddr = spaceAddressOf(sp, sp.id)
            const spName = spaceWordFor(sp.label, spAddr)
            out.push({
                key: `space-${sp.id}`,
                label: `${spName} (Loop)`,
                category: 'space loop',
                summary: `${Number(sp.projectCount) || 0} bricks inside`,
                targetHref: buildAppSpacePath(spAddr),
                familyColor: LOOP_BRICK_COLOR
            })
        }
        return out
    }, [allSpaces, isRoot, spaceId])

    const hasMovedPositions = Object.keys(workspace.positions || {}).length > 0
    const has3DView = !isRoot && (Boolean(doorId) || enrichedProjects.some((p) => (p.mode || 'scene') !== 'code'))
    const view3DHref = !isRoot ? buildSpace3DPath(address) : null
    const scratchHref = !isRoot ? buildRawScratchPath(spaceId) : null

    const emptyHint = isRoot
        ? (rootStatus.status === 'loading'
            ? 'Loading di.iiii bricks…'
            : rootStatus.status === 'error'
                ? rootStatus.error
                : 'No space bricks yet. Double-click canvas or click + Brick.')
        : (contentsState.status === 'loading'
            ? `Loading ${label}…`
            : contentsState.status === 'error'
                ? contentsState.error
                : `No bricks inside ${label} yet. Double-click canvas or click + Brick.`)

    return (
        <main
            className="raw-editor-shell raw-space-brick-shell"
            data-testid={isRoot ? 'root-brick-surface' : 'space-brick-surface'}
            data-space-id={spaceId || 'root'}
        >
            {/* Exact same 40px SurfaceBar + 28px .raw-cell hairline chrome as RawEditor */}
            <SurfaceBar
                float
                here={isRoot ? 'spaces' : 'raw'}
                space={isRoot ? null : spaceId}
                spaceLabel={isRoot ? null : label}
                spaceAddress={isRoot ? null : address}
                isLocalInstall={localInstall.isLocal}
                hidden={isEmbed}
                knownProjects={knownProjects}
                latestProject={latestProjectId}
            >
                <span className="raw-bar-tools" data-testid="brick-topbar-tools">
                    {canEdit ? (
                        <button
                            type="button"
                            className={`raw-cell${createOpen ? ' is-active' : ''}`}
                            onClick={() => setCreateOpen((open) => !open)}
                        >{createOpen ? 'Close' : '+ Brick'}</button>
                    ) : null}
                    <span className="raw-cell raw-cell--count" aria-live="polite">
                        {brickCards.length} {brickCards.length === 1 ? 'brick' : 'bricks'}
                    </span>
                    {/* One button: each card shows its picture (what it puts out) or
                        only its name. Owner N10464: one top-bar button to hide and show. */}
                    <button
                        type="button"
                        className={`raw-cell${brickLens === 'output' ? ' is-active' : ''}`}
                        aria-pressed={brickLens === 'output'}
                        title={brickLens === 'output' ? 'Hide the previews: each card shows its name' : 'Show the previews: each card shows what it puts out'}
                        onClick={() => pickBrickLens(brickLens === 'output' ? 'names' : 'output')}
                    >Previews</button>
                    {coreSummary?.perf ? (
                        <button
                            type="button"
                            className="raw-cell raw-cell--rust"
                            title="Open the real live di.iiii root node (read-only from installed di + Rust di-core)"
                            onClick={(event) => navigateInApp(event, '/spaces?view=di')}
                        >
                            ● di.iiii · {coreSummary.perf.rss_mib}M · {coreSummary.perf.eval_p50_us}µs
                        </button>
                    ) : null}
                    {hasMovedPositions ? (
                        <button type="button" className="raw-cell" onClick={handleResetLayout}>Reset</button>
                    ) : null}
                    {has3DView ? (
                        <button
                            type="button"
                            className="raw-cell"
                            onClick={(event) => navigateInApp(event, view3DHref)}
                        >3D</button>
                    ) : null}
                    {!isRoot && canEdit ? (
                        <button
                            type="button"
                            className="raw-cell"
                            onClick={(event) => navigateInApp(event, scratchHref)}
                        >Scratch</button>
                    ) : null}
                    {isRoot ? (
                        <button
                            type="button"
                            className="raw-cell"
                            onClick={(event) => navigateInApp(event, '/spaces?view=list')}
                        >List</button>
                    ) : null}
                </span>
            </SurfaceBar>

            {createOpen && !isEmbed ? (
                <div className="raw-brick-create-panel" role="dialog" aria-label="Add brick or loop">
                    <div className="raw-brick-create-heading">
                        {isRoot ? 'New Space Brick' : `New Brick inside ${label}`}
                    </div>
                    <form className="raw-brick-create-row" onSubmit={handleCreateBrick}>
                        <input
                            type="text"
                            className="raw-brick-create-input"
                            placeholder={isRoot ? 'Space name…' : 'Brick name…'}
                            value={newBrickTitle}
                            onChange={(e) => setNewBrickTitle(e.target.value)}
                            autoFocus
                        />
                        <button type="submit" className="raw-cell is-active" disabled={creating || !newBrickTitle.trim()}>
                            {creating ? '…' : 'Create'}
                        </button>
                    </form>
                    {createError ? <div className="raw-brick-create-note">{createError}</div> : null}

                    <div className="raw-brick-create-heading">Multi-Loop Portal</div>
                    <div className="raw-brick-loop-list">
                        {loopCandidates.map((cand) => (
                            <button
                                key={cand.key}
                                type="button"
                                className="raw-brick-loop-option"
                                onClick={() => handleAddLoopBrick(cand)}
                            >
                                <span>{cand.label}</span>
                                <span style={{ opacity: 0.55 }}>{cand.category}</span>
                            </button>
                        ))}
                    </div>
                </div>
            ) : null}

            <RawGraphSurface
                key={scopeKey}
                brickLens={brickLens}
                viewApiRef={viewApiRef}
                zoomStripExtra={(
                    <BrickViewsMenu
                        views={brickViews.views}
                        activeId={brickViews.activeId}
                        onSave={saveBrickView}
                        onSwitch={switchBrickView}
                        onRename={(id, name) => persistViews((prev) => renameView(prev, id, name))}
                        onDelete={(id) => persistViews((prev) => deleteView(prev, id))}
                    />
                )}
                topInset={isEmbed ? 0 : 40}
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
                onSelectBrickWire={(wireId) => {
                    setSelectedBrickId(null)
                    setSelectedWireId(wireId)
                }}
                onClearSelection={() => {
                    setSelectedBrickId(null)
                    setSelectedWireId(null)
                }}
                onDoubleClick={canEdit ? () => setCreateOpen(true) : null}
                onMoveBrick={handleMoveBrick}
                onConnectBrick={handleConnectBrick}
                onDeleteBrickWire={handleDeleteBrickWire}
                onEnterBrick={(card) => {
                    if (!card?.primaryHref) return
                    if (card.primaryHref.startsWith('/light')) {
                        window.location.assign(card.primaryHref)
                    } else {
                        appNavigate(card.primaryHref)
                    }
                }}
                onLeaveScope={isRoot ? null : () => appNavigate(buildSpacesPath())}
                emptyHint={emptyHint}
            />

            {/* Native joined .raw-cell strip — exact visual match to the zoom strip */}
            {selectedBrick && !isEmbed ? (
                <div className="raw-brick-dock" role="toolbar" aria-label={`Lenses for ${selectedBrick.label}`}>
                    <span className="raw-brick-dock-label">{selectedBrick.label}</span>
                    <button
                        type="button"
                        className="raw-brick-dock-cell is-primary"
                        onClick={() => {
                            if (selectedBrick.primaryHref?.startsWith('/light')) {
                                window.location.assign(selectedBrick.primaryHref)
                            } else if (selectedBrick.primaryHref) {
                                appNavigate(selectedBrick.primaryHref)
                            }
                        }}
                    >Dive In ↵</button>
                    {(selectedBrick.doors || [])
                        .filter((door) => door.key !== 'enter' && door.href !== selectedBrick.primaryHref)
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
                    {brickLens === 'output' && selectedBrick.outputKind !== 'none' ? (
                        <button
                            type="button"
                            className="raw-brick-dock-cell"
                            aria-pressed={Boolean(selectedBrick.previewHidden || selectedBrick.outputNone)}
                            onClick={() => {
                                const cardId = selectedBrick.id
                                // Hidden by him -> shown; measured as text -> shown anyway
                                // (false); shown anyway -> back to the measure; shown -> hidden.
                                const { previewHidden, outputNone, previewForced } = selectedBrick
                                persistWorkspace((prev) => {
                                    const nextHidden = { ...(prev.hiddenPreviews || {}) }
                                    if (previewHidden || previewForced) delete nextHidden[cardId]
                                    else if (outputNone) nextHidden[cardId] = false
                                    else nextHidden[cardId] = true
                                    return { ...prev, hiddenPreviews: nextHidden }
                                })
                            }}
                        >{selectedBrick.previewHidden || selectedBrick.outputNone ? 'Show preview' : 'Hide preview'}</button>
                    ) : null}
                    {selectedBrick.isLoop ? (
                        <button
                            type="button"
                            className="raw-brick-dock-cell is-danger"
                            onClick={() => handleRemoveLoopBrick(selectedBrick.id)}
                        >Remove</button>
                    ) : null}
                </div>
            ) : null}

            {selectedWire && !selectedBrick && !isEmbed ? (
                <div className="raw-brick-dock" role="toolbar" aria-label="Selected wire">
                    <span className="raw-brick-dock-label">wire · {selectedWire.label || 'loop'}</span>
                    <button
                        type="button"
                        className="raw-brick-dock-cell is-danger"
                        onClick={() => handleDeleteBrickWire(selectedWire.id)}
                    >Disconnect</button>
                </div>
            ) : null}
        </main>
    )
}

export { buildRawProjectPath }
