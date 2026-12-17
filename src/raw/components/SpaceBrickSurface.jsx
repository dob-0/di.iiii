import '../styles/raw.css'
import { useEffect, useMemo, useState } from 'react'
import SurfaceBar, { navigateInApp } from '../../components/SurfaceBar.jsx'
import RawGraphSurface from './RawGraphSurface.jsx'
import useAuthSession from '../../hooks/useAuthSession.js'
import useLocalInstall from '../../hooks/useLocalInstall.js'
import useDocumentTitle from '../../hooks/useDocumentTitle.js'
import { useAllTools } from '../../studio/utils/jamMode.js'
import { isEmbedRequest } from '../../utils/previewMode.js'
import { isSpaceInSessionScope } from '../../utils/sessionScope.js'
import { spaceAddressOf } from '../../utils/spaceAddress.js'
import { spaceTabTitle, spaceWordFor } from '../../utils/oneNamePerSpace.js'
import { getServerSpace } from '../../services/serverSpaces.js'
import { listProjects, listSpaceContents } from '../../project/services/projectsApi.js'
import { buildSpacesPath } from '../../studio/utils/studioRouting.js'
import { buildSpace3DPath } from '../../utils/spaceRouting.js'
import { buildRawScratchPath } from '../utils/rawRouting.js'
import { appNavigate } from '../../utils/appNavigate.js'
import { buildProjectBrickCards, pickLatestProjectId } from '../utils/brickCards.js'

const ask = (read) => new Promise((resolve) => { resolve(read()) })

export default function SpaceBrickSurface({
    spaceId,
    space: spaceProp = null,
    spaceLabel: spaceLabelProp = null,
    spaceAddress: spaceAddressProp = null,
    publishedProjectId: publishedProjectIdProp = null,
    initialProjects = null
}) {
    const session = useAuthSession()
    const localInstall = useLocalInstall()
    const allTools = useAllTools()
    const isEmbed = isEmbedRequest()

    const [spaceMeta, setSpaceMeta] = useState(spaceProp)
    const [contentsState, setContentsState] = useState(() => (
        Array.isArray(initialProjects)
            ? { status: 'ready', spaceId, projects: initialProjects, error: null }
            : { status: 'loading', spaceId: null, projects: [], error: null }
    ))
    const [layerCountsById, setLayerCountsById] = useState(() => new Map())
    const [selectedBrickId, setSelectedBrickId] = useState(null)

    useEffect(() => {
        if (spaceProp) setSpaceMeta(spaceProp)
    }, [spaceProp])

    useEffect(() => {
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
    }, [spaceId, initialProjects, spaceProp])

    const canEdit = useMemo(() => {
        if (!session.requireAuth) return true
        if (session.role === 'admin') return true
        return Boolean(session.authenticated) && isSpaceInSessionScope(session, spaceId)
    }, [session, spaceId])

    const sessionAnswered = !session.loading && !session.error
    const contentsReady = contentsState.status === 'ready' && contentsState.spaceId === spaceId

    // Enrich project bricks with per-project node/object/page counts from
    // listProjects (the exact member-only pattern SpaceContentsPage uses).
    useEffect(() => {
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
    }, [canEdit, sessionAnswered, isEmbed, contentsReady, spaceId])

    const address = spaceAddressProp || spaceAddressOf(spaceMeta, spaceId)
    const label = spaceLabelProp || spaceWordFor(spaceMeta?.label, address)
    const doorId = publishedProjectIdProp ?? spaceMeta?.publishedProjectId ?? null

    useDocumentTitle(
        contentsReady
            ? spaceTabTitle({ spaceId: spaceMeta?.id || spaceId, label: spaceMeta?.label, address })
            : null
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

    const brickCards = useMemo(() => buildProjectBrickCards(enrichedProjects, {
        spaceId,
        doorId,
        isLocalInstall: localInstall.isLocal,
        canEdit,
        allTools
    }), [enrichedProjects, spaceId, doorId, localInstall.isLocal, canEdit, allTools])

    const has3DView = Boolean(doorId) || enrichedProjects.some((p) => (p.mode || 'scene') !== 'code')
    const view3DHref = buildSpace3DPath(address)
    const scratchHref = buildRawScratchPath(spaceId)

    const emptyHint = contentsState.status === 'loading'
        ? `Loading ${label}…`
        : contentsState.status === 'error'
            ? contentsState.error
            : `No projects in ${label} yet. Open Studio or + New scratch to begin.`

    return (
        <main className="raw-space-brick-shell" data-testid="space-brick-surface" data-space-id={spaceId}>
            <SurfaceBar
                float
                space={spaceId}
                spaceLabel={label}
                spaceAddress={address}
                isLocalInstall={localInstall.isLocal}
                hidden={isEmbed}
                knownProjects={knownProjects}
                latestProject={latestProjectId}
            >
                <span className="raw-space-bar-actions">
                    {has3DView ? (
                        <a
                            className="raw-space-bar-action"
                            href={view3DHref}
                            onClick={(event) => navigateInApp(event, view3DHref)}
                        >3D View</a>
                    ) : null}
                    {canEdit ? (
                        <a
                            className="raw-space-bar-action"
                            href={scratchHref}
                            onClick={(event) => navigateInApp(event, scratchHref)}
                        >+ New scratch</a>
                    ) : null}
                </span>
            </SurfaceBar>

            <RawGraphSurface
                key={`space:${spaceId}`}
                topInset={isEmbed ? 0 : 40}
                nodes={[]}
                edges={[]}
                brickCards={brickCards}
                selectedBrickId={selectedBrickId}
                onSelectBrick={setSelectedBrickId}
                onClearSelection={() => setSelectedBrickId(null)}
                onEnterBrick={(card) => {
                    if (card?.primaryHref) appNavigate(card.primaryHref)
                }}
                onOpenBrickDoor={(event, door) => {
                    navigateInApp(event, door.href)
                }}
                onLeaveScope={() => appNavigate(buildSpacesPath())}
                emptyHint={emptyHint}
            />
        </main>
    )
}
