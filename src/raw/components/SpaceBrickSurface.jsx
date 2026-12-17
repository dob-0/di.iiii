import '../styles/raw.css'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { navigateInApp } from '../../components/SurfaceBar.jsx'
import RawGraphSurface from './RawGraphSurface.jsx'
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
    LOOP_BRICK_COLOR
} from '../utils/brickCards.js'
import {
    clearBrickPositions,
    makeWireId,
    readBrickWorkspace,
    writeBrickWorkspace
} from '../utils/brickWorkspaceStore.js'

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
    const [workspace, setWorkspace] = useState(() => readBrickWorkspace(scopeKey))
    const [createOpen, setCreateOpen] = useState(false)
    const [newBrickTitle, setNewBrickTitle] = useState('')
    const [creating, setCreating] = useState(false)
    const [createError, setCreateError] = useState(null)

    useEffect(() => {
        setWorkspace(readBrickWorkspace(scopeKey))
        setSelectedBrickId(null)
        setCreateOpen(false)
    }, [scopeKey])

    useEffect(() => {
        if (spaceProp) setSpaceMeta(spaceProp)
    }, [spaceProp])

    // Always load spaces list (at root it IS the brick list; inside a space it
    // powers multi-loop portal bricks so any brick can link across spaces).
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

    // Load projects inside a space when at space level.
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
            ? 'di.iiii — Root Bricks'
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
            positions: workspace.positions
        })
    }, [isRoot, allSpaces, enrichedProjects, spaceId, doorId, localInstall.isLocal, canEdit, allTools, workspace.positions])

    const loopBrickCards = useMemo(() => (
        (workspace.loops || []).map((loop, idx) => buildLoopBrickCard(loop, {
            positions: workspace.positions,
            index: baseBrickCards.length + idx
        }))
    ), [workspace.loops, workspace.positions, baseBrickCards.length])

    const brickCards = useMemo(
        () => [...baseBrickCards, ...loopBrickCards],
        [baseBrickCards, loopBrickCards]
    )

    const brickWires = useMemo(() => {
        if (workspace.hasCustomWires) return workspace.wires || []
        const inferred = inferDefaultBrickWires(brickCards)
        return [...inferred, ...(workspace.wires || [])]
    }, [workspace.hasCustomWires, workspace.wires, brickCards])

    const selectedBrick = useMemo(() => (
        brickCards.find((c) => c.projectId === selectedBrickId || c.id === selectedBrickId) || null
    ), [brickCards, selectedBrickId])

    const persistWorkspace = useCallback((updater) => {
        setWorkspace((prev) => {
            const next = typeof updater === 'function' ? updater(prev) : updater
            writeBrickWorkspace(scopeKey, next)
            return next
        })
    }, [scopeKey])

    const handleMoveBrick = useCallback((cardId, x, y) => {
        persistWorkspace((prev) => ({
            ...prev,
            positions: { ...(prev.positions || {}), [cardId]: { x, y } }
        }))
    }, [persistWorkspace])

    const handleConnectBrick = useCallback((fromId, toId) => {
        if (!fromId || !toId || fromId === toId) return
        const wireId = makeWireId(fromId, toId)
        persistWorkspace((prev) => {
            const baseWires = prev.hasCustomWires ? (prev.wires || []) : inferDefaultBrickWires(brickCards)
            if (baseWires.some((w) => w.id === wireId)) return prev
            return {
                ...prev,
                hasCustomWires: true,
                wires: [...baseWires, { id: wireId, fromId, toId, label: 'loop' }]
            }
        })
    }, [persistWorkspace, brickCards])

    const handleDeleteBrickWire = useCallback((wireId) => {
        persistWorkspace((prev) => {
            const baseWires = prev.hasCustomWires ? (prev.wires || []) : inferDefaultBrickWires(brickCards)
            return {
                ...prev,
                hasCustomWires: true,
                wires: baseWires.filter((w) => w.id !== wireId)
            }
        })
    }, [persistWorkspace, brickCards])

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

    const handleRemoveLoopBrick = (cardId) => {
        persistWorkspace((prev) => ({
            ...prev,
            loops: (prev.loops || []).filter((l) => (l.id.startsWith('loop:') ? l.id : `loop:${l.id}`) !== cardId),
            wires: (prev.wires || []).filter((w) => w.fromId !== cardId && w.toId !== cardId)
        }))
        setSelectedBrickId(null)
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
                summary: 'Back to all spaces',
                insides: [`${allSpaces.length || 1} spaces`, 'multi-loop'],
                targetHref: buildSpacesPath(),
                familyColor: LOOP_BRICK_COLOR
            })
        }
        out.push({
            key: 'light-desk',
            label: 'Light Desk · Live',
            category: 'desk loop',
            summary: 'Lighting desk lens',
            insides: ['Art-Net', 'APC40', 'cues'],
            targetHref: '/light/',
            familyColor: DESK_BRICK_COLOR
        })
        for (const sp of allSpaces) {
            if (!isRoot && sp.id === spaceId) continue
            const spAddr = spaceAddressOf(sp, sp.id)
            const spName = spaceWordFor(sp.label, spAddr)
            out.push({
                key: `space-${sp.id}`,
                label: `${spName} (Space Loop)`,
                category: 'space loop',
                summary: `${Number(sp.projectCount) || 0} bricks inside`,
                insides: ['cross-space', sp.isPublic ? 'public' : 'private'],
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
                : 'No space bricks yet. Click + Brick to create your first brick.')
        : (contentsState.status === 'loading'
            ? `Loading ${label}…`
            : contentsState.status === 'error'
                ? contentsState.error
                : `No bricks inside ${label} yet. Click + Brick to create one or add a loop.`)

    return (
        <main
            className="raw-space-brick-shell"
            data-testid={isRoot ? 'root-brick-surface' : 'space-brick-surface'}
            data-space-id={spaceId || 'root'}
        >
            {!isEmbed ? (
                <header className="raw-brick-topbar" data-testid="brick-topbar">
                    <nav className="raw-brick-crumb" aria-label="Brick depth">
                        {isRoot ? (
                            <span className="raw-brick-crumb-brand">di.iiii</span>
                        ) : (
                            <>
                                <a
                                    className="raw-brick-crumb-link raw-brick-crumb-brand"
                                    href={buildSpacesPath()}
                                    onClick={(event) => navigateInApp(event, buildSpacesPath())}
                                >di.iiii</a>
                                <span className="raw-brick-crumb-sep" aria-hidden="true">›</span>
                                <span className="raw-brick-crumb-here">{label}</span>
                            </>
                        )}
                        <span className="raw-brick-crumb-hint">
                            drag to arrange · drag right dot to wire · double-click to dive in
                        </span>
                    </nav>
                    <div className="raw-space-bar-actions">
                        {canEdit ? (
                            <button
                                type="button"
                                className="raw-space-bar-action is-accent"
                                onClick={() => setCreateOpen((open) => !open)}
                            >{createOpen ? 'Close' : '+ Brick'}</button>
                        ) : null}
                        {hasMovedPositions ? (
                            <button
                                type="button"
                                className="raw-space-bar-action"
                                onClick={handleResetLayout}
                            >Reset layout</button>
                        ) : null}
                        {has3DView ? (
                            <a
                                className="raw-space-bar-action"
                                href={view3DHref}
                                onClick={(event) => navigateInApp(event, view3DHref)}
                            >3D View</a>
                        ) : null}
                        {!isRoot && canEdit ? (
                            <a
                                className="raw-space-bar-action"
                                href={scratchHref}
                                onClick={(event) => navigateInApp(event, scratchHref)}
                            >Scratch</a>
                        ) : null}
                        {isRoot ? (
                            <a
                                className="raw-space-bar-action"
                                href="/spaces?view=list"
                                onClick={(event) => navigateInApp(event, '/spaces?view=list')}
                            >List</a>
                        ) : (
                            <a
                                className="raw-space-bar-action"
                                href="/light/"
                            >Light Desk</a>
                        )}
                    </div>
                </header>
            ) : null}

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
                        <button type="submit" className="raw-space-bar-action is-accent" disabled={creating || !newBrickTitle.trim()}>
                            {creating ? '…' : 'Create'}
                        </button>
                    </form>
                    {createError ? <div className="raw-brick-create-note">{createError}</div> : null}

                    <div className="raw-brick-create-heading">Or Add Multi-Loop Portal</div>
                    <div className="raw-brick-loop-list">
                        {loopCandidates.map((cand) => (
                            <button
                                key={cand.key}
                                type="button"
                                className="raw-brick-loop-option"
                                onClick={() => handleAddLoopBrick(cand)}
                            >
                                <span>{cand.label}</span>
                                <span style={{ opacity: 0.6 }}>{cand.category}</span>
                            </button>
                        ))}
                    </div>
                    <div className="raw-brick-create-note">
                        Every brick keeps the same skeleton. Wire its right port to any other brick.
                    </div>
                </div>
            ) : null}

            <RawGraphSurface
                key={scopeKey}
                topInset={isEmbed ? 0 : 44}
                bottomInset={selectedBrick ? 62 : 40}
                nodes={[]}
                edges={[]}
                brickCards={brickCards}
                brickWires={brickWires}
                selectedBrickId={selectedBrickId}
                onSelectBrick={setSelectedBrickId}
                onClearSelection={() => setSelectedBrickId(null)}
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

            {selectedBrick && !isEmbed ? (
                <div className="raw-brick-dock" role="toolbar" aria-label={`Lenses for ${selectedBrick.label}`}>
                    <span className="raw-brick-dock-title">{selectedBrick.label}</span>
                    <button
                        type="button"
                        className="raw-brick-dock-btn is-primary"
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
                                className="raw-brick-dock-btn"
                                href={door.href}
                                onClick={(event) => {
                                    if (door.clientSide) navigateInApp(event, door.href)
                                }}
                            >{door.label}</a>
                        ))}
                    {selectedBrick.isLoop ? (
                        <button
                            type="button"
                            className="raw-brick-dock-btn is-danger"
                            onClick={() => handleRemoveLoopBrick(selectedBrick.id)}
                        >Remove loop</button>
                    ) : null}
                </div>
            ) : null}
        </main>
    )
}

export { buildRawProjectPath }
