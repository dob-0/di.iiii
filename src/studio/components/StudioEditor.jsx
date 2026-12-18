import { playScene } from '../utils/playScene.js'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useMediaQuery, useTheme } from '@mui/material'
import { Vector3 } from 'three'
import { createEntityOfType, getInspectorSections } from '../../project/entityRegistry.js'
import { currentAuthor } from '../../project/authorship.js'
import useDocumentTitle from '../../hooks/useDocumentTitle.js'
import { pageTitle } from '../../hooks/pageTitles.js'
import useDeleteConfirm from '../../hooks/useDeleteConfirm.jsx'
import { useProjectDocumentSync } from '../../project/hooks/useProjectDocumentSync.js'
import { useOpHistory } from '../../project/hooks/useOpHistory.js'
import { isTypingTarget, lockFromKey, undoRedoFromKey } from '../utils/editKeys.js'
import { letterKeyIsOff } from '../utils/studioKeyPrefs.js'
import { unitMembersOf } from '../utils/laserTest.js'
import { clearFromKey, clearTransformOps } from '../utils/clearTransform.js'
import { hallEntityIds, lockOps, movableEntities, selectionWithout } from '../utils/selectionTools.js'
import { useProjectPresence } from '../../project/hooks/useProjectPresence.js'
import { isPreviewRequest } from '../../utils/previewMode.js'
import { useProjectStore } from '../../project/state/projectStore.js'
import { DEFAULT_PROJECT_SPACE_ID, buildProjectAssetUrl, deleteProjectAsset, getProject, uploadProjectAsset } from '../../project/services/projectsApi.js'
import { mountRelativeApiUrl } from '../../services/assetSources.js'
import { isHtmlLikeMimeType } from '../../utils/assetContentType.js'
import { createStudioProjectBundle, readStudioProjectBundle } from '../../project/transfer/studioProjectBundle.js'
import { defaultWorldState, normalizeProjectDocument } from '../../shared/projectSchema.js'
import useXrAr from '../../hooks/useXrAr.js'
import useSpaceAssets from '../../hooks/useSpaceAssets.js'
import { deleteServerAsset, getServerSpace, importCommonsAssets, importDriveAssets, importDriveSelection, listServerSpaces, setAssetShared, updateServerSpace } from '../../services/serverSpaces.js'
import { spaceAddressOf } from '../../utils/spaceAddress.js'
import { buildAppSpacePath, buildPublicProjectPath, buildShareUrl } from '../../utils/spaceRouting.js'
import { buildStudioPreviewUrl } from '../utils/previewUrl.js'
import { buildSpaceProjectsPath, buildStudioDeckPath, navigateToStudioPath } from '../utils/studioRouting.js'
import { buildRawProjectPath } from '../../raw/utils/rawRouting.js'
import { buildMapPath } from '../../map/mapRouting.js'
import { buildScreenOps, buildVideoToScreenOps, findPictureSource, screenSurfaceOptions } from '../utils/screenOps.js'
import { ScreenActionsContext } from './ScreenActionsContext.js'
import { useStudioCues } from '../hooks/useStudioCues.js'
import useProjectViews from '../hooks/useProjectViews.js'
import useLightEnvPicker from '../hooks/useLightEnvPicker.js'
import { frameEntities, runViewCommand } from '../utils/viewCommands.js'
import { resolveViewKey } from '../../utils/viewAxisPose.js'
import StudioShell from './StudioShell.jsx'
import StudioWalkBuild from '../walkBuild/StudioWalkBuild.jsx'
import AssetOptimizationDialog from './AssetOptimizationDialog.jsx'
import { formatAssetSize, optimizeGlbAsset, shouldSuggestGlbOptimization } from '../utils/assetOptimization.js'
import { canPlaceInScene, isPdfAsset, pdfToImageFiles } from '../utils/assetFormats.js'
import { getSelectionCentroid } from '../utils/multiTransform.js'
import { buildReparentPatch, cloneSubtree, collectSubtree, topLevelTargets } from '../utils/entityClipboard.js'
import { isTimelinePreviewPosed, setTimelinePreview } from '../utils/timelinePreview.js'
import { useProjectLayers } from '../../project/useProjectLayers.js'
import { useRigAutoPatch } from '../hooks/useRigAutoPatch.js'
import { appNavigate } from '../../utils/appNavigate.js'
import { readGeoIdFromSearch, withGeoQuery } from '../utils/geoScopeAddress.js'
import { isJamProject } from '../utils/jamMode.js'
import { movedTransforms, transformChange } from '../utils/transformDelta.js'
import { LIGHTS, PRIMITIVES } from '../../project/entityPalette.js'
import {
    GEO_ADD_TYPES,
    buildAddIntoGeoOps,
    buildNewGeoOps,
    findGeoNode,
    geoChildRow,
    geoNodeInspectorSections,
    geoNodeInspectorValues,
    listGeoChildren,
    listGeoChoices,
    listRoomNodes,
    nodeTransformPatch,
    nodeValuesPatch,
    roomNodeRow
} from '../../project/graph/geoScope.js'
import { isPlaying } from '../../project/play/playingFlag.js'

// Inside a Geo, Create offers what exists as a node — the Create window's own
// entries, filtered (src/project/graph/geoScope.js GEO_ADD_TYPES).
const GEO_CREATE_PALETTE = {
    primitives: PRIMITIVES.filter(({ key }) => GEO_ADD_TYPES[key]),
    lights: LIGHTS.filter(({ key }) => GEO_ADD_TYPES[key])
}

const DISPLAY_NAME_KEY = 'dii.studio.displayName'

const detectEntityTypeFromFile = (file) => {
    const mime = file?.type || file?.mimeType || ''
    if (mime.startsWith('image/')) return 'image'
    if (mime.startsWith('video/')) return 'video'
    if (mime.startsWith('audio/')) return 'audio'
    return 'model'
}

// Support files that should import as assets only — placing them as entities
// would create a broken model: env maps feed the World window, .mtl pairs
// with an OBJ via the model's Materials picker.
const isSupportAssetFile = (file) => /\.(hdr|exr|mtl)$/i.test(file?.name || '')

const getStarterPlacement = (count = 0) => [((count % 4) - 1.5) * 1.4, 0, Math.floor(count / 4) * -1.8]

// New objects should appear where the user is looking, not march out from world
// origin. Drop them at the orbit target (centre of the current view) with a small
// per-count ring offset so repeated inserts don't perfectly overlap.
const getViewPlacement = (controlsRef, count = 0) => {
    const target = controlsRef?.current?.getTarget?.(new Vector3())
    if (!target) return getStarterPlacement(count)
    const ring = count % 6
    const angle = ring * (Math.PI / 3)
    const spread = ring === 0 ? 0 : 0.75
    return [target.x + Math.cos(angle) * spread, Math.max(0, target.y), target.z + Math.sin(angle) * spread]
}

const buildDownload = (content, filename, type = 'application/json') => {
    const blob = content instanceof Blob ? content : new Blob([content], { type })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    document.body.appendChild(anchor)
    anchor.click()
    document.body.removeChild(anchor)
    URL.revokeObjectURL(url)
}

const readCurrentCameraSnapshot = (controlsRef, fallback) => {
    const cc = controlsRef.current
    const camera = cc?.camera || cc?._camera
    if (!camera || typeof cc.getTarget !== 'function') {
        return fallback
    }
    const target = cc.getTarget(new Vector3())
    return {
        position: camera.position.toArray(),
        target: target.toArray(),
        projection: camera.isOrthographicCamera ? 'orthographic' : 'perspective',
        fov: Number.isFinite(camera.fov) ? camera.fov : 50,
        zoom: Number.isFinite(camera.zoom) ? camera.zoom : 1,
        near: Number.isFinite(camera.near) ? camera.near : 0.1,
        far: Number.isFinite(camera.far) ? camera.far : 200,
        locked: true
    }
}

export default function StudioEditor({ projectId, spaceId = DEFAULT_PROJECT_SPACE_ID }) {
    const [displayName, setDisplayName] = useState(() => {
        try {
            return window.localStorage.getItem(DISPLAY_NAME_KEY)
                || window.localStorage.getItem('dii.beta.displayName')
                || ''
        } catch {
            return ''
        }
    })
    const store = useProjectStore()
    const { state, dispatch } = store
    const { applyLocalOps: _applyLocalOps, replaceDocument } = useProjectDocumentSync({
        projectId,
        store,
        clientIdPrefix: 'studio-client',
        opIdPrefix: 'studio-op'
    })
    const clipboardRef = useRef(null)
    const { applyLocalOps, undo, redo, history, jumpTo, edits } = useOpHistory({
        projectId,
        document: state.document,
        applyLocalOps: _applyLocalOps
    })
    // ?preview=1 — a PICTURE of Studio on another page (a Kit card on /tools).
    // It draws the project and follows its edits, but announces nobody: a
    // presence joined from a thumbnail is a stranger who is not there.
    const [isPreview] = useState(() => isPreviewRequest())
    const presence = useProjectPresence({
        projectId: isPreview ? '' : projectId,
        displayName,
        displayNameStorageKey: DISPLAY_NAME_KEY,
        userIdStorageKey: 'dii.studio.userId',
        legacyDisplayNameStorageKeys: ['dii.beta.displayName'],
        legacyUserIdStorageKeys: ['dii.beta.userId'],
        anonymousLabel: 'Guest',
        userIdPrefix: 'studio-user'
    })
    const { requestDelete, deleteConfirm } = useDeleteConfirm()
    const document = state.document
    // What each layer of this project holds and which are open, once the real
    // document has arrived (src/project/layers.js): a new project opens bare,
    // and the bar grows as it fills.
    const layers = useProjectLayers(document, projectId, state.hasLoaded)
    // The project's cues, fired from the 3D scene with the projection tool's
    // own number keys and through its own firing path. Number keys are free in
    // Studio; see src/studio/hooks/useStudioCues.js for the one thing that
    // takes them and why it still wins.
    const { cues, liveCueId, fireCue } = useStudioCues({
        projectId,
        document,
        applyLocalOps
    })
    // Lamps with a fixture type are patched on this machine's desk when THIS person places,
    // duplicates or deletes them (docs/architecture/RIG_BUILD.md §4) — never on opening the
    // project or on a collaborator's change (a reader never writes); a room without them,
    // or a machine without a desk, is untouched.
    useRigAutoPatch({ projectId, entities: document.entities, applyOps: _applyLocalOps, edits })
    const resolvedSpaceId = spaceId || document.projectMeta?.spaceId || DEFAULT_PROJECT_SPACE_ID
    useDocumentTitle(pageTitle('studio-project', { project: document.projectMeta?.title, space: resolvedSpaceId }))
    const { assets: spaceAssets, refresh: refreshSpaceAssets } = useSpaceAssets(resolvedSpaceId)
    // useDriveImport counts result.entries, the routes answer with .assets
    const asImportResult = (data) => ({ entries: data?.assets || [], failed: data?.failed || [] })
    const handleDriveImportUrl = useCallback(async (url) => {
        const result = asImportResult(await importDriveAssets(resolvedSpaceId, url))
        refreshSpaceAssets()
        return result
    }, [resolvedSpaceId, refreshSpaceAssets])
    const handleDriveImportSelection = useCallback(async (fileIds) => {
        const result = asImportResult(await importDriveSelection(resolvedSpaceId, fileIds))
        refreshSpaceAssets()
        return result
    }, [resolvedSpaceId, refreshSpaceAssets])
    const handleToggleAssetShared = useCallback(async (asset, shared) => {
        await setAssetShared(resolvedSpaceId, asset.id, shared)
        refreshSpaceAssets()
    }, [resolvedSpaceId, refreshSpaceAssets])
    const handleCommonsImport = useCallback(async (assetIds) => {
        const result = asImportResult(await importCommonsAssets(resolvedSpaceId, assetIds))
        refreshSpaceAssets()
        return result
    }, [resolvedSpaceId, refreshSpaceAssets])
    const entities = document.entities || []
    const selectedEntity = entities.find((entity) => entity.id === state.selectedEntityId) || null
    const selectedEntityIds = state.selectedEntityIds || []

    // STANDING INSIDE A GEO (owner's decision 2026-10-02). `?geo=<nodeId>` on
    // the project's address opens Studio inside that Geo: Create puts nodes
    // into it, Objects lists what stands in it, the gizmo and the inspector
    // write the node's own values — the ops Nodes writes, so Nodes sees it all
    // live. With no Geo (or on the open jam) everything below is inert and
    // Studio is exactly the object editor it was.
    const geoAllowed = !isJamProject(projectId)
    const [geoId, setGeoId] = useState(() => (
        typeof window !== 'undefined' && geoAllowed ? readGeoIdFromSearch(window.location.search) : null
    ))
    useEffect(() => {
        if (!geoAllowed) return undefined
        const onPop = () => setGeoId(readGeoIdFromSearch(window.location.search))
        window.addEventListener('popstate', onPop)
        return () => window.removeEventListener('popstate', onPop)
    }, [geoAllowed])
    const geoNode = geoAllowed ? findGeoNode(document, geoId) : null
    const insideGeo = Boolean(geoNode)
    const [geoSelectedId, setGeoSelectedId] = useState(null)
    const geoChildren = useMemo(
        () => (insideGeo ? listGeoChildren(document, geoNode.id) : []),
        [insideGeo, document, geoNode?.id]
    )
    const geoRows = useMemo(() => geoChildren.map(geoChildRow), [geoChildren])
    const roomNodeRows = useMemo(
        // Only where Studio draws them (graphRoom: never in a jam project).
        () => (insideGeo || !geoAllowed || !document ? [] : listRoomNodes(document).map(roomNodeRow)),
        [insideGeo, geoAllowed, document]
    )
    const geoSelectedNode = insideGeo ? (geoChildren.find((node) => node.id === geoSelectedId) || null) : null
    const geoSelectedRow = geoSelectedNode ? geoChildRow(geoSelectedNode) : null
    const openGeo = useCallback((nextGeoId) => {
        setGeoId(nextGeoId || null)
        setGeoSelectedId(null)
        dispatch({ type: 'select-entity', entityId: null })
        if (typeof window !== 'undefined') {
            appNavigate(withGeoQuery(window.location.pathname, window.location.search, nextGeoId || null))
        }
    }, [dispatch])
    // A Geo named in the address that this project does not hold (deleted in
    // Nodes, or a stale link): say so once and stand in the whole room.
    const missingGeoReported = useRef(null)
    useEffect(() => {
        if (!geoAllowed || !geoId || !state.hasLoaded || geoNode) return
        if (missingGeoReported.current === geoId) return
        missingGeoReported.current = geoId
        dispatch({ type: 'append-activity', level: 'warning', message: 'That Geo is not in this project any more — showing the whole room.' })
        openGeo(null)
    }, [geoAllowed, geoId, geoNode, state.hasLoaded, dispatch, openGeo])

    // One library view over both stores. Asset ids are content-hashed, so a
    // file adopted from the space shares its id with the project copy —
    // merge on id and track residency instead of showing two lists.
    const libraryItems = useMemo(() => {
        const usedCount = new Map()
        for (const entity of document.entities || []) {
            const id = entity?.components?.media?.assetId
            if (id) usedCount.set(id, (usedCount.get(id) || 0) + 1)
        }
        const items = new Map()
        for (const asset of document.assets || []) {
            items.set(asset.id, { ...asset, inProject: true, inSpace: false, shared: false })
        }
        for (const asset of spaceAssets) {
            const existing = items.get(asset.id)
            if (existing) {
                items.set(asset.id, { ...existing, inSpace: true, shared: Boolean(asset.shared), size: existing.size || asset.size })
            } else {
                items.set(asset.id, { ...asset, inProject: false, inSpace: true, shared: Boolean(asset.shared) })
            }
        }
        return [...items.values()].map((item) => ({ ...item, usedByCount: usedCount.get(item.id) || 0 }))
    }, [document.assets, document.entities, spaceAssets])
    const selectedEntities = entities.filter((entity) => selectedEntityIds.includes(entity.id))
    const [transformOp, setTransformOp] = useState(null)
    const [exportStatus, setExportStatus] = useState(null)
    const [assetOptimizationPrompt, setAssetOptimizationPrompt] = useState(null)
    const assetOptimizationResolveRef = useRef(null)
    const transformOpRef = useRef(null)
    useEffect(() => { transformOpRef.current = transformOp }, [transformOp])
    const theme = useTheme()
    const isMobile = useMediaQuery(theme.breakpoints.down('sm'))
    const isTablet = useMediaQuery(theme.breakpoints.between('sm', 'lg'))
    // The real camera-controls instance lives inside the active viewport pane
    // (StudioViewportLayout registers it into paneControlsRef). controlsRef is
    // a live proxy so every editor read resolves to the actual controls at call
    // time — a plain useRef here was never attached to anything and silently
    // broke save-view, frame-selected, click placement, XR restore, and
    // saved-view-on-load.
    const paneControlsRef = useRef(null)
    const controlsRef = useMemo(() => ({
        get current() { return paneControlsRef.current?.current ?? null }
    }), [])
    const [spaceMeta, setSpaceMeta] = useState(null)
    // The project's own record, for its public handle (slug): the Studio's document does not carry it
    // (projectMeta is { id, spaceId, title, … }). Keyed by id, so a slug is never shown for another project.
    const [projectRecord, setProjectRecord] = useState(null)
    // Spaces list powers the portal entity's Space dropdown (pick by name instead
    // of typing a raw id). Projects for the chosen space are fetched on demand
    // inside the inspector field itself.
    const [spaceOptions, setSpaceOptions] = useState([])
    useEffect(() => {
        let alive = true
        listServerSpaces()
            .then((spaces) => { if (alive) setSpaceOptions(spaces.map((s) => ({ value: s.id, label: s.label || s.id }))) })
            .catch(() => {})
        return () => { alive = false }
    }, [])
    const [isUpdatingLiveProject, setIsUpdatingLiveProject] = useState(false)
    const [cameraView, setCameraView] = useState(() => ({
        position: document.worldState?.savedView?.position || defaultWorldState.savedView.position,
        target: document.worldState?.savedView?.target || defaultWorldState.savedView.target
    }))

    useEffect(() => {
        const savedView = document.worldState?.savedView || defaultWorldState.savedView
        setCameraView({
            position: savedView.position,
            target: savedView.target
        })
    }, [document.worldState?.savedView])

    useEffect(() => {
        try {
            window.localStorage.setItem(DISPLAY_NAME_KEY, displayName)
        } catch {
            // ignore local storage errors
        }
    }, [displayName])

    useEffect(() => () => {
        assetOptimizationResolveRef.current?.(null)
        assetOptimizationResolveRef.current = null
    }, [])

    useEffect(() => {
        // Undo/redo replays inverse ops through applyLocalOps — the same
        // network-backed path as every other document write. A local-only
        // dispatch here never persists or broadcasts to collaborators, and a
        // whole-document replace would revert their concurrent edits too
        // (see docs/ai/known-fixes.md).
        const handler = (event) => {
            if (isPlaying()) return
            if (isTypingTarget(event.target)) return
            // By the key's place as well as its letter: Shift makes it 'Z', and the
            // Armenian layout makes it '\u0566' — both used to fall through (utils/editKeys.js).
            const command = undoRedoFromKey(event)
            if (!command) return
            event.preventDefault()
            if (command === 'undo') undo()
            else redo()
        }
        window.addEventListener('keydown', handler)
        return () => window.removeEventListener('keydown', handler)
    }, [undo, redo])

    useEffect(() => {
        let cancelled = false

        getServerSpace(resolvedSpaceId)
            .then((space) => {
                if (cancelled) return
                setSpaceMeta(space)
            })
            .catch(() => {
                if (cancelled) return
                setSpaceMeta(null)
            })

        return () => {
            cancelled = true
        }
    }, [resolvedSpaceId])

    useEffect(() => {
        if (!projectId) return undefined
        let cancelled = false
        getProject(projectId)
            .then((result) => {
                if (cancelled) return
                setProjectRecord({ id: projectId, slug: result?.project?.slug || null })
            })
            .catch(() => {
                // Best effort: without the record the Preview button falls back to the permanent /p/{id} address.
                if (cancelled) return
                setProjectRecord(null)
            })
        return () => {
            cancelled = true
        }
    }, [projectId])

    const xr = useXrAr({
        default3DView: document.worldState?.savedView || defaultWorldState.savedView,
        controlsRef,
        setCameraPosition: (position) => setCameraView((current) => ({ ...current, position })),
        setCameraTarget: (target) => setCameraView((current) => ({ ...current, target }))
    })

    const handleCreateEntity = (type, asset = null, position = null) => {
        if (insideGeo) {
            // A point on the floor of the Geo's inside: the node stands on it
            // with its own lift, as when Nodes' room is double-clicked.
            const point = position || getViewPlacement(controlsRef, geoChildren.length)
            const result = buildAddIntoGeoOps(document, geoNode.id, type, {
                position: [point[0], 0, point[2]],
                src: asset?.id || null,
                label: asset?.name ? asset.name.replace(/\.[^.]+$/, '') : null,
                createdBy: currentAuthor(displayName)
            })
            if (!result) {
                dispatch({
                    type: 'append-activity',
                    level: 'warning',
                    message: `A ${type} cannot stand inside a Geo yet — open the whole room to place one.`
                })
                return
            }
            applyLocalOps(result.ops, { activityMessage: `Put ${result.node.label} into ${geoNode.label}.` })
            setGeoSelectedId(result.node.id)
            return
        }
        if (type === 'screen') {
            // One batch (surface + plane): one Ctrl+Z takes both back.
            const made = buildScreenOps(document, {
                position: position || getViewPlacement(controlsRef, entities.length),
                createdBy: currentAuthor(displayName)
            })
            applyLocalOps(made.ops, {
                activityMessage: made.bound
                    ? 'Created a Screen showing the live deck.'
                    : 'Created a Screen. The project has no deck yet — add one in Nodes, then pick it under Shows.'
            })
            dispatch({ type: 'select-entity', entityId: made.entity.id })
            return
        }
        const entity = createEntityOfType(type, {
            name: asset?.name ? asset.name.replace(/\.[^.]+$/, '') : undefined,
            createdBy: currentAuthor(displayName),
            components: {
                transform: {
                    position: position || getViewPlacement(controlsRef, entities.length)
                },
                ...(asset ? {
                    media: {
                        assetId: asset.id,
                        autoplay: type !== 'image',
                        loop: true,
                        muted: type === 'video'
                    }
                } : {})
            }
        })
        applyLocalOps({
            type: 'createEntity',
            payload: { entity }
        }, { activityMessage: `Created ${entity.type} object.` })
        dispatch({ type: 'select-entity', entityId: entity.id })
    }

    // PDFs can't render in the scene directly — rasterize the pages to PNG
    // project assets and place each page as an image entity.
    const importPdfAsImagePages = async (file) => {
        const pageFiles = await pdfToImageFiles(file)
        for (const pageFile of pageFiles) {
            const asset = await uploadProjectAsset(projectId, pageFile)
            applyLocalOps({
                type: 'upsertAsset',
                payload: { asset }
            }, { activityMessage: `Imported ${pageFile.name} (PDF page).` })
            handleCreateEntity('image', asset)
        }
        return pageFiles.length
    }

    // Space/commons assets live outside the project document; adopt them into
    // document.assets first, or buildAssetMap can't resolve the entity's
    // media.assetId and the created entity renders invisible.
    const handleCreateFromAsset = async (asset, position = null) => {
        if (isPdfAsset(asset)) {
            try {
                // Project-document assets store mount-relative `/api/…` urls
                // (and legacy imports can carry an empty one). Fetching those
                // verbatim on the deployed stack hits nginx's SPA fallback and
                // returns 200 text/html, which pdfToImageFiles then fails to
                // parse — "works on localhost, broken on prod".
                const pdfUrl = mountRelativeApiUrl(asset.url) || buildProjectAssetUrl(projectId, asset.id)
                const res = await fetch(pdfUrl, { credentials: 'include' })
                if (!res.ok) throw new Error(`fetch failed (${res.status})`)
                if (isHtmlLikeMimeType(res.headers?.get?.('content-type') || '')) {
                    throw new Error('asset URL returned HTML, not a PDF')
                }
                const blob = await res.blob()
                await importPdfAsImagePages(new File([blob], asset.name || 'document.pdf', { type: 'application/pdf' }))
            } catch (error) {
                applyLocalOps([], { activityMessage: `Could not import ${asset?.name || 'PDF'}: ${error.message}`, activityLevel: 'error' })
            }
            return
        }
        if (!canPlaceInScene(asset)) return
        if (asset?.id && !(document.assets || []).some((a) => a.id === asset.id)) {
            applyLocalOps({
                type: 'upsertAsset',
                payload: { asset }
            }, { activityMessage: `Added ${asset.name || 'asset'} to project assets.` })
        }
        handleCreateEntity(detectEntityTypeFromFile(asset), asset, position)
    }

    const handleDeleteLibraryItem = async (item) => {
        const scopeNote = item.inProject && item.inSpace
            ? 'It will be removed from this project and from the space files.'
            : item.inSpace ? 'It will be removed from the space files.' : 'It will be removed from this project.'
        const usedNote = item.usedByCount
            ? ` ${item.usedByCount} object${item.usedByCount === 1 ? ' uses' : 's use'} it here and will lose their file.`
            : ''
        if (!window.confirm(`Delete "${item.name || item.id}"? ${scopeNote}${usedNote}`)) return
        try {
            if (item.inProject) {
                applyLocalOps({
                    type: 'deleteAsset',
                    payload: { assetId: item.id }
                }, { activityMessage: `Deleted ${item.name || 'asset'} from project assets.` })
                await deleteProjectAsset(projectId, item.id).catch((error) => {
                    if (error?.status !== 404) throw error
                })
            }
            if (item.inSpace) {
                try {
                    await deleteServerAsset(resolvedSpaceId, item.id)
                } catch (error) {
                    if (error?.status !== 409 || !Array.isArray(error?.data?.usedBy)) throw error
                    // The scan may still see this project's just-removed reference;
                    // only re-confirm when OTHER projects use the file.
                    const others = error.data.usedBy.filter((u) => u.projectId !== projectId)
                    if (others.length) {
                        const where = others.map((u) => `${u.title} (${u.entities.length})`).join(', ')
                        if (!window.confirm(`Other projects in this space still use this file: ${where}. Delete anyway?`)) return
                    }
                    await deleteServerAsset(resolvedSpaceId, item.id, { force: true })
                }
                applyLocalOps([], { activityMessage: `Deleted ${item.name || 'asset'} from space files.` })
            }
        } catch (error) {
            applyLocalOps([], { activityMessage: `Could not delete ${item.name || 'asset'}: ${error.message}`, activityLevel: 'error' })
        } finally {
            refreshSpaceAssets()
        }
    }

    const requestAssetUploadFile = (file) => {
        if (!shouldSuggestGlbOptimization(file)) return Promise.resolve(file)
        return new Promise((resolve) => {
            assetOptimizationResolveRef.current = resolve
            setAssetOptimizationPrompt({ file, status: 'choice', error: null })
        })
    }

    const finishAssetOptimizationPrompt = (file) => {
        const resolve = assetOptimizationResolveRef.current
        assetOptimizationResolveRef.current = null
        setAssetOptimizationPrompt(null)
        resolve?.(file)
    }

    const handleOptimizeAsset = async () => {
        const file = assetOptimizationPrompt?.file
        if (!file) return
        setAssetOptimizationPrompt((current) => ({ ...current, status: 'optimizing', error: null }))
        try {
            const optimized = await optimizeGlbAsset(file)
            finishAssetOptimizationPrompt(optimized)
        } catch (error) {
            setAssetOptimizationPrompt((current) => ({
                ...current,
                status: 'error',
                error: error instanceof Error ? error.message : 'Model optimization failed.'
            }))
        }
    }

    const importAssetFiles = async (files, position = null) => {
        if (!files.length) return
        try {
            for (const file of files) {
                // One rejected file must not swallow the rest of the selection,
                // and it must say why — the server refuses images whose EXIF it
                // cannot strip (HEIC), and silence there looks like a dead button.
                try {
                    if (isPdfAsset(file)) {
                        await importPdfAsImagePages(file)
                        continue
                    }
                    const uploadFile = await requestAssetUploadFile(file)
                    if (!uploadFile) continue
                    const asset = await uploadProjectAsset(projectId, uploadFile)
                    const wasOptimized = uploadFile !== file
                    const activityMessage = wasOptimized
                        ? `Optimized ${file.name} from ${formatAssetSize(file.size)} to ${formatAssetSize(uploadFile.size)} and imported it.`
                        : `Imported ${file.name}.`
                    applyLocalOps({
                        type: 'upsertAsset',
                        payload: { asset }
                    }, { activityMessage })
                    if (isSupportAssetFile(file)) continue
                    const entityAsset = wasOptimized ? { ...asset, name: file.name } : asset
                    handleCreateEntity(detectEntityTypeFromFile(file), entityAsset, position)
                } catch (error) {
                    applyLocalOps([], {
                        activityMessage: `Could not import ${file.name || 'file'}: ${error.message}`,
                        activityLevel: 'error'
                    })
                }
            }
        } finally {
            refreshSpaceAssets()
        }
    }

    const handleAssetFilesSelected = async (event) => {
        const files = Array.from(event.target.files || [])
        try {
            await importAssetFiles(files)
        } finally {
            event.target.value = ''
        }
    }

    const handleDeleteSelected = () => {
        if (insideGeo) {
            if (!geoSelectedNode) return
            const node = geoSelectedNode
            requestDelete(
                [{ id: node.id, name: node.label, author: node.createdBy }],
                () => {
                    // deleteNode takes what stands inside it too (projectSchema.js),
                    // and its undo brings both back — the same op Nodes writes.
                    applyLocalOps(
                        { type: 'deleteNode', payload: { nodeId: node.id } },
                        { activityMessage: `Deleted ${node.label}.`, activityLevel: 'warning' }
                    )
                    setGeoSelectedId(null)
                }
            )
            return
        }
        const targets = selectedEntities.length ? selectedEntities : (selectedEntity ? [selectedEntity] : [])
        if (!targets.length) return
        // Nothing is applied until the confirm comes back: a delete is the one
        // edit the person who loses the work cannot undo, because undo history
        // is per-client.
        requestDelete(
            targets.map((entity) => ({ id: entity.id, name: entity.name, author: entity.createdBy })),
            () => {
                applyLocalOps(
                    targets.map((entity) => ({ type: 'deleteEntity', payload: { entityId: entity.id } })),
                    {
                        activityMessage: targets.length === 1
                            ? `Deleted ${targets[0].name}.`
                            : `Deleted ${targets.length} objects.`,
                        activityLevel: 'warning'
                    }
                )
                dispatch({ type: 'select-entity', entityId: null })
            }
        )
    }

    // Build a new entity from any source (selected entity or clipboard), offset
    // slightly on X/Z so the copy doesn't sit exactly on top of the original.
    const handleDuplicateSelected = () => {
        const targets = topLevelTargets(entities, selectedEntities.length ? selectedEntities : (selectedEntity ? [selectedEntity] : []))
        if (!targets.length) return
        const cloneGroups = targets.map((target) => cloneSubtree(collectSubtree(entities, target.id), currentAuthor(displayName)))
        const clones = cloneGroups.flat()
        applyLocalOps(
            clones.map((entity) => ({ type: 'createEntity', payload: { entity } })),
            {
                activityMessage: targets.length === 1
                    ? `Duplicated ${targets[0].name}.`
                    : `Duplicated ${targets.length} objects.`
            }
        )
        dispatch({ type: 'select-entities', entityIds: cloneGroups.map((group) => group[0].id) })
    }

    const handleCopySelected = () => {
        const targets = topLevelTargets(entities, selectedEntities.length ? selectedEntities : (selectedEntity ? [selectedEntity] : []))
        if (!targets.length) return
        clipboardRef.current = {
            subtrees: targets.map((target) => structuredClone(collectSubtree(entities, target.id)))
        }
    }

    const handlePasteClipboard = () => {
        const source = clipboardRef.current
        if (!source?.subtrees?.length) return
        const cloneGroups = source.subtrees.map((subtree) => cloneSubtree(subtree, currentAuthor(displayName)))
        const clones = cloneGroups.flat()
        applyLocalOps(
            clones.map((entity) => ({ type: 'createEntity', payload: { entity } })),
            {
                activityMessage: cloneGroups.length === 1
                    ? `Pasted ${source.subtrees[0][0].name}.`
                    : `Pasted ${cloneGroups.length} objects.`
            }
        )
        dispatch({ type: 'select-entities', entityIds: cloneGroups.map((group) => group[0].id) })
    }

    const handleCutSelected = () => {
        if (!selectedEntity && !selectedEntities.length) return
        handleCopySelected()
        handleDeleteSelected()
    }

    const handleRenameEntity = (entityId, name) => {
        const trimmed = String(name || '').trim()
        const entity = entities.find((e) => e.id === entityId)
        if (!entity || !trimmed || trimmed === entity.name) return
        applyLocalOps({
            type: 'updateEntity',
            payload: { entityId, patch: { name: trimmed } }
        }, { activityMessage: `Renamed ${entity.name} to ${trimmed}.` })
    }

    const handleToggleEntityVisible = (entityId) => {
        const entity = entities.find((e) => e.id === entityId)
        if (!entity) return
        const nextVisible = entity.components?.runtime?.visible === false
        applyLocalOps({
            type: 'updateComponent',
            payload: { entityId, component: 'runtime', patch: { visible: nextVisible } }
        }, { activityMessage: `${nextVisible ? 'Showed' : 'Hid'} ${entity.name}.` })
    }

    const handleToggleEntityLocked = (entityId) => {
        const entity = entities.find((e) => e.id === entityId)
        if (!entity) return
        const nextLocked = entity.components?.runtime?.locked !== true
        applyLocalOps({
            type: 'updateComponent',
            payload: { entityId, component: 'runtime', patch: { locked: nextLocked } }
        }, { activityMessage: `${nextLocked ? 'Locked' : 'Unlocked'} ${entity.name}.` })
        // A locked object leaves the selection — from the outliner's padlock as from L and
        // the Inspector's button (N581: the padlock kept it selected, and X on that selection
        // armed a transform nothing could run).
        if (nextLocked && selectedEntityIds.includes(entityId)) {
            dispatch({ type: 'select-entities', entityIds: selectionWithout(selectedEntityIds, [entityId]) })
        }
    }

    // Lock / unlock several at once (the Inspector's toggle, "Lock the hall", "Unlock all"):
    // one batch, so one Ctrl+Z puts it back.
    const handleSetEntitiesLocked = (ids, locked) => {
        const ops = lockOps(entities, ids, locked)
        if (!ops.length) return
        applyLocalOps(ops, { activityMessage: `${locked ? 'Locked' : 'Unlocked'} ${ops.length} object${ops.length === 1 ? '' : 's'}.` })
        // A locked object leaves the selection: it can no longer be picked or moved.
        if (locked) {
            const out = new Set(ids)
            dispatch({ type: 'select-entities', entityIds: selectedEntityIds.filter((id) => !out.has(id)) })
        }
    }
    const handleLockHall = () => handleSetEntitiesLocked(hallEntityIds(entities), true)
    const handleUnlockAll = () => handleSetEntitiesLocked(entities.map((entity) => entity.id), false)

    const handleGroupSelected = () => {
        const targets = selectedEntities.length > 1
            ? selectedEntities
            : (selectedEntity ? [selectedEntity] : [])
        if (targets.length < 2) return
        const centroid = getSelectionCentroid(targets)
        const group = createEntityOfType('group', {
            name: 'Group',
            createdBy: currentAuthor(displayName),
            components: { transform: { position: centroid, rotation: [0, 0, 0], scale: [1, 1, 1] } }
        })
        const ops = [{ type: 'createEntity', payload: { entity: group } }]
        for (const entity of targets) {
            const wp = entity.components?.transform?.position || [0, 0, 0]
            ops.push({
                type: 'updateEntity',
                payload: {
                    entityId: entity.id,
                    patch: {
                        parentId: group.id,
                        components: {
                            transform: {
                                ...entity.components?.transform,
                                position: [wp[0] - centroid[0], wp[1] - centroid[1], wp[2] - centroid[2]]
                            }
                        }
                    }
                }
            })
        }
        applyLocalOps(ops, { activityMessage: `Grouped ${targets.length} objects.` })
        dispatch({ type: 'select-entity', entityId: group.id })
    }

    const handleUngroup = () => {
        const target = selectedEntity
        if (!target || target.type !== 'group') return
        const gp = target.components?.transform?.position || [0, 0, 0]
        const children = entities.filter((e) => e.parentId === target.id)
        const ops = children.map((child) => {
            const lp = child.components?.transform?.position || [0, 0, 0]
            return {
                type: 'updateEntity',
                payload: {
                    entityId: child.id,
                    patch: {
                        parentId: null,
                        components: {
                            transform: {
                                ...child.components?.transform,
                                position: [lp[0] + gp[0], lp[1] + gp[1], lp[2] + gp[2]]
                            }
                        }
                    }
                }
            }
        })
        ops.push({ type: 'deleteEntity', payload: { entityId: target.id } })
        applyLocalOps(ops, { activityMessage: `Ungrouped ${target.name}.` })
        dispatch({ type: 'select-entity', entityId: null })
    }

    const handleReparentEntity = (entityId, newParentId) => {
        const patch = buildReparentPatch(entities, entityId, newParentId)
        if (!patch) return
        const entity = entities.find((e) => e.id === entityId)
        const parent = newParentId ? entities.find((e) => e.id === newParentId) : null
        applyLocalOps({
            type: 'updateEntity',
            payload: { entityId, patch }
        }, { activityMessage: parent ? `Moved ${entity.name} into ${parent.name}.` : `Moved ${entity.name} to the root.` })
        dispatch({ type: 'select-entity', entityId })
    }

    // Real extents (object bounding boxes), not origin points: src/utils/entityBounds.js.
    const handleFrameSelected = () => frameEntities(controlsRef.current, entities, selectedEntities)

    useEffect(() => {
        const handler = (event) => {
            if (isPlaying()) return
            const tag = event.target?.tagName?.toLowerCase?.()
            if (tag === 'input' || tag === 'textarea' || event.target?.isContentEditable) return

            // While a modal transform is running, the operator owns the keyboard
            // (X/Y/Z constrain, Enter/Esc finish) — don't let these shortcuts fire.
            if (transformOpRef.current) return

            const meta = event.ctrlKey || event.metaKey
            const key = event.key
            // Letter keys switched off (Help > Shortcuts, WCAG 2.1.4): A, F, ".", Shift+D, Shift+G do nothing; Ctrl/Cmd/Alt ones stay.
            if (letterKeyIsOff(event)) return

            // Blender view keys by event.code (numpad, Home, and the no-numpad
            // Shift+1/3/7, Shift+Arrows) -- see resolveViewKey. Skipped while focus is
            // on a widget that owns these keys.
            const viewCommand = resolveViewKey(event)
            if (viewCommand && !event.target?.closest?.('select,[role="slider"],[role="listbox"],[role="tree"],[role="menu"]')) {
                event.preventDefault()
                runViewCommand(controlsRef.current, viewCommand, insideGeo
                    ? { entities: geoRows, selectedEntities: geoSelectedRow ? [geoSelectedRow] : [] }
                    : { entities, selectedEntities })
                return
            }

            // Inside a Geo the keys that act on a selection act on the node:
            // Delete and Escape. Select-all, the clipboard, grouping and
            // duplicating are the object editor's, and stay with it.
            if (insideGeo) {
                // L locks the picked thing, Alt+L unlocks all (his N10366): the
                // same keys as for objects, the same batch as the padlocks.
                const geoLock = lockFromKey(event)
                if (geoLock) {
                    event.preventDefault()
                    if (geoLock === 'unlock-all') handleUnlockAllGeoChildren()
                    else if (geoSelectedNode) handleSetGeoChildrenFlag([geoSelectedNode.id], 'locked', true)
                    return
                }
                if (!meta && (key === 'Delete' || key === 'Backspace') && geoSelectedNode) {
                    event.preventDefault()
                    handleDeleteSelected()
                } else if (key === 'Escape' && geoSelectedNode) {
                    setGeoSelectedId(null)
                }
                return
            }

            // Select all (A) / deselect all (Alt+A) — Blender style
            if (!meta && (key === 'a' || key === 'A')) {
                event.preventDefault()
                if (event.altKey) {
                    dispatch({ type: 'select-entities', entityIds: [] })
                } else {
                    dispatch({
                        type: 'select-entities',
                        entityIds: entities
                            .filter((entity) => entity.components?.runtime?.visible !== false && entity.components?.runtime?.locked !== true)
                            .map((entity) => entity.id)
                    })
                }
                return
            }

            // Select grouped (Shift+G, Blender's): every line of the laser unit(s) the selection touches, so the
            // multi-selection gizmo moves the whole unit by hand (utils/laserTest.js unitMembersOf; Alt+click does it too).
            if (!meta && !event.altKey && event.shiftKey && (key === 'G' || event.code === 'KeyG')) {
                event.preventDefault()
                const current = selectedEntities.map((entity) => entity.id)
                const grouped = unitMembersOf(entities, current)
                if (grouped.length !== current.length) dispatch({ type: 'select-entities', entityIds: grouped })
                return
            }

            // Lock the selection (L) / unlock everything (Alt+L) -- our own rule (Blender has no lock
            // key; its hide is H / Alt+H). The same batch as the Inspector button: one Ctrl+Z undoes it.
            const lockCommand = lockFromKey(event)
            if (lockCommand && !isTypingTarget(event.target)) {
                event.preventDefault()
                if (lockCommand === 'unlock-all') handleUnlockAll()
                else if (selectedEntities.length) handleSetEntitiesLocked(selectedEntities.map((entity) => entity.id), true)
                return
            }

            // Clear Location / Rotation / Scale (Alt+G / Alt+R / Alt+S, Blender): the selection back to
            // the rest value in one batch (one Ctrl+Z); locked objects are left where they are.
            const clearCommand = clearFromKey(event)
            if (clearCommand && !isTypingTarget(event.target)) {
                event.preventDefault()
                const ops = clearTransformOps(entities, selectedEntities.map((entity) => entity.id), clearCommand)
                if (ops.length) applyLocalOps(ops, { activityMessage: `Cleared the ${clearCommand} of ${ops.length} object${ops.length === 1 ? '' : 's'}.` })
                return
            }

            // Clipboard — Copy (Ctrl/Cmd+C), Paste (Ctrl/Cmd+V), Cut (Ctrl/Cmd+X)
            if (meta && (key === 'c' || key === 'C')) {
                if (!selectedEntity && !selectedEntities.length) return
                event.preventDefault()
                handleCopySelected()
                return
            }
            if (meta && (key === 'v' || key === 'V')) {
                if (!clipboardRef.current) return
                event.preventDefault()
                handlePasteClipboard()
                return
            }
            if (meta && (key === 'x' || key === 'X')) {
                if (!selectedEntity && !selectedEntities.length) return
                event.preventDefault()
                handleCutSelected()
                return
            }

            // Group selected (Ctrl+G) / Ungroup (Ctrl+Shift+G)
            if (meta && !event.shiftKey && (key === 'g' || key === 'G')) {
                event.preventDefault()
                handleGroupSelected()
                return
            }
            if (meta && event.shiftKey && (key === 'g' || key === 'G')) {
                event.preventDefault()
                handleUngroup()
                return
            }

            // Duplicate — Shift+D (Blender) or Ctrl/Cmd+D. Shift+D then moves the copy at once (Blender's
            // Duplicate Objects: a grab follows; Esc leaves the copy where the original stands). Ctrl+D only copies.
            if ((event.shiftKey || meta) && (key === 'd' || key === 'D')) {
                if (!selectedEntity) return
                event.preventDefault()
                handleDuplicateSelected()
                if (event.shiftKey && !meta) handleStartTransform('translate', null)
                return
            }
            // Delete / Backspace. Bare X is reserved for gizmo axis constraint.
            if (!meta && (key === 'Delete' || key === 'Backspace')) {
                if (!selectedEntity) return
                event.preventDefault()
                handleDeleteSelected()
                return
            }
            // Frame selected — F (Maya/Unity) or "." (Blender numpad). Both
            // supported. The !meta guard matches the sibling Delete/A branches:
            // without it, Ctrl/Cmd+F (find-in-page, preventable in Chrome and
            // Firefox) was swallowed and the camera jumped instead.
            // With nothing selected it frames the whole room (the visible
            // entities -- handleFrameSelected's own fallback). A return here on
            // !selectedEntity used to make that branch unreachable, so F did
            // nothing at all after Alt+A.
            if (!meta && (event.key === 'f' || event.key === 'F' || event.key === '.')) {
                event.preventDefault()
                handleFrameSelected()
                return
            }
            // Deselect
            if (event.key === 'Escape' && selectedEntity) {
                dispatch({ type: 'select-entity', entityId: null })
            }
        }
        window.addEventListener('keydown', handler)
        return () => window.removeEventListener('keydown', handler)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedEntity, selectedEntities, entities, dispatch, insideGeo, geoRows, geoSelectedRow, geoSelectedNode])

    const handleWorldPatch = (patch) => {
        applyLocalOps({
            type: 'setWorldState',
            payload: { patch }
        })
    }

    const handleRenderSettingsPatch = (patch) => {
        applyLocalOps({
            type: 'setRenderSettings',
            payload: { patch }
        })
    }

    const handleProjectMetaPatch = (patch) => {
        applyLocalOps({
            type: 'setProjectMeta',
            payload: { patch }
        })
    }

    const handlePresentationPatch = (patch) => {
        applyLocalOps({
            type: 'setPresentationState',
            payload: { patch }
        })
    }

    const handlePublishPatch = (patch) => {
        applyLocalOps({
            type: 'setPublishState',
            payload: { patch }
        })
    }

    const handleInspectorChange = (component, nextValue) => {
        if (insideGeo) {
            if (!geoSelectedNode || component !== 'values') return
            const patch = nodeValuesPatch(geoSelectedNode, nextValue)
            // a locked thing keeps its place, turn and size; colour and the rest stay editable (as an object's)
            if (geoSelectedNode.values?.locked === true) for (const key of ['position', 'rotation', 'scale']) delete patch[key]
            if (Object.keys(patch).length) {
                applyLocalOps({ type: 'updateNode', payload: { nodeId: geoSelectedNode.id, patch: { values: patch } } })
            }
            return
        }
        if (selectedEntity) {
            // Editing the transform while a timeline preview holds the pose would be
            // invisible — release the hold so the edit shows, same as grabbing the gizmo.
            if (component === 'transform' && isTimelinePreviewPosed(selectedEntity.id)) {
                setTimelinePreview({ playing: false, hold: false })
            }
            // A transform edit carries only what moved (transformDelta.js): a re-typed or re-spelled value writes nothing.
            const patch = component === 'transform'
                ? transformChange(selectedEntity.components?.transform, nextValue)
                : nextValue
            if (!patch) return
            applyLocalOps({
                type: 'updateComponent',
                payload: {
                    entityId: selectedEntity.id,
                    component,
                    patch
                }
            })
            return
        }
        if (component === 'worldState') {
            handleWorldPatch(nextValue)
        }
    }

    // Every gizmo / modal commit passes transformChange against the STORED transform: nothing that did not
    // move is written, whatever the caller sent (a selection never writes — transformDelta.js).
    const entitiesRef = useRef(entities)
    useEffect(() => { entitiesRef.current = document.entities || [] }, [document.entities])
    const handleTransformCommit = useCallback((entityId, transform) => {
        if (!entityId) return
        const stored = entitiesRef.current.find((entity) => entity.id === entityId)?.components?.transform
        const patch = transformChange(stored, transform)
        if (!patch) return
        applyLocalOps({
            type: 'updateComponent',
            payload: { entityId, component: 'transform', patch }
        })
    }, [applyLocalOps])

    // The gizmo let go of a thing inside the Geo: the node's own position,
    // rotation and scale — the values Nodes' room reads. One edit per drag.
    const geoChildrenRef = useRef(geoChildren)
    useEffect(() => { geoChildrenRef.current = geoChildren }, [geoChildren])
    const handleNodeTransformCommit = useCallback((nodeId, transform) => {
        const node = geoChildrenRef.current.find((candidate) => candidate.id === nodeId)
        // locked: never moved, turned or sized, whatever path asked (N10382 review)
        if (!node || node.values?.locked === true) return
        const patch = nodeTransformPatch(node, transform)
        if (!Object.keys(patch).length) return
        applyLocalOps({ type: 'updateNode', payload: { nodeId, patch: { values: patch } } })
    }, [applyLocalOps])

    // Hide and lock for what stands in a Geo or Room (his N10366): the same buttons,
    // L key and padlocks as for objects, kept in the node's values. A locked or
    // hidden node leaves the selection: it can no longer be clicked or moved.
    const geoFlagOps = (ids, key, value) => ids
        .map((id) => geoChildren.find((node) => node.id === id))
        .filter((node) => node && (key === 'locked' ? (node.values?.locked === true) !== value : (node.values?.visible !== false) !== value))
        .map((node) => ({ type: 'updateNode', payload: { nodeId: node.id, patch: { values: { [key]: value } } } }))
    const handleSetGeoChildrenFlag = (ids, key, value) => {
        const ops = geoFlagOps(ids, key, value)
        if (!ops.length) return
        const verb = key === 'locked' ? (value ? 'Locked' : 'Unlocked') : (value ? 'Showed' : 'Hid')
        applyLocalOps(ops, { activityMessage: `${verb} ${ops.length} thing${ops.length === 1 ? '' : 's'}.` })
        const leaves = key === 'locked' ? value : !value
        if (leaves && ids.includes(geoSelectedId)) setGeoSelectedId(null)
    }
    const handleToggleGeoChildLocked = (nodeId) => {
        const node = geoChildren.find((n) => n.id === nodeId)
        if (node) handleSetGeoChildrenFlag([nodeId], 'locked', node.values?.locked !== true)
    }
    const handleToggleGeoChildVisible = (nodeId) => {
        const node = geoChildren.find((n) => n.id === nodeId)
        if (node) handleSetGeoChildrenFlag([nodeId], 'visible', node.values?.visible === false)
    }
    const handleUnlockAllGeoChildren = () => handleSetGeoChildrenFlag(geoChildren.filter((n) => n.values?.locked === true).map((n) => n.id), 'locked', false)

    const handleRenameGeoChild = (nodeId, name) => {
        const label = String(name || '').trim()
        if (!label) return
        applyLocalOps({ type: 'updateNode', payload: { nodeId, patch: { label } } })
    }

    // "+ Geo": an empty Geo in the top room, and Studio stands inside it.
    const handleNewGeo = () => {
        const { node, ops } = buildNewGeoOps(document, { createdBy: currentAuthor(displayName) })
        applyLocalOps(ops, { activityMessage: `Made ${node.label}.` })
        openGeo(node.id)
    }

    const graphRoom = useMemo(() => {
        if (!geoAllowed) return null
        if (insideGeo) {
            return {
                scopeId: geoNode.id,
                editable: true,
                selectedNodeId: geoSelectedId,
                onSelectNode: (nodeId) => setGeoSelectedId(nodeId || null),
                onCommitTransform: handleNodeTransformCommit
            }
        }
        return { scopeId: null, editable: false }
    }, [geoAllowed, insideGeo, geoNode?.id, geoSelectedId, handleNodeTransformCommit])

    const geoList = useMemo(
        () => (geoAllowed ? listGeoChoices(document) : []),
        [geoAllowed, document]
    )

    // Commit several entity transforms at once as a single undo step.
    // Does NOT clear transformOp -- the V1 model calls onCommit multiple times
    // per session (once per mode-switch via commitIfMoved), so clearing here
    // would prematurely unmount ModalTransform. Session ends via onCancel→handleTransformCancel.
    const handleTransformCommitMany = useCallback((list) => {
        const ops = movedTransforms(entitiesRef.current, (list || []).filter((entry) => entry?.id && entry.transform))
            .map((entry) => ({
                type: 'updateComponent',
                payload: { entityId: entry.id, component: 'transform', patch: entry.transform }
            }))
        if (ops.length) applyLocalOps(ops)
    }, [applyLocalOps])

    // The operator is armed only while something can move. StudioSceneContent mounts
    // ModalTransform for the movable part of the selection and nothing else cancels the
    // op, so an op armed for a selection that cannot move (every object locked) stayed set
    // for the rest of the page: the keyboard handler above returned on transformOpRef, the
    // gizmo stayed hidden, Escape could not deselect (N581, 2026-10-15).
    const selectedEntitiesRef = useRef(selectedEntities)
    useEffect(() => { selectedEntitiesRef.current = selectedEntities })
    const handleStartTransform = useCallback((mode, axis = null) => {
        const movable = movableEntities(selectedEntitiesRef.current, selectedEntitiesRef.current.map((entity) => entity.id))
        if (!movable.length) return
        setTransformOp({ mode, axis, seq: Date.now() })
    }, [])

    const handleTransformCancel = useCallback(() => {
        setTransformOp(null)
    }, [])

    const handleCameraViewChange = (nextView) => {
        if (!nextView) return
        setCameraView({
            position: nextView.position,
            target: nextView.target
        })
    }

    const handleSaveCurrentCamera = () => {
        const snapshot = readCurrentCameraSnapshot(controlsRef, {
            ...document.worldState?.savedView
        })
        handleCameraViewChange(snapshot)
        handleWorldPatch({
            savedView: {
                position: snapshot.position,
                target: snapshot.target,
                mode: 'perspective',
                fov: snapshot.fov,
                zoom: snapshot.zoom,
                near: snapshot.near,
                far: snapshot.far
            }
        })
        dispatch({
            type: 'append-activity',
            level: 'info',
            message: 'Saved current camera as the editor default view.'
        })
    }

    // Views as data (src/project/viewport/smartView/viewData.js): live or work, hide a built-in, add this camera.
    const logViews = useCallback((level, message) => dispatch({ type: 'append-activity', level, message }), [dispatch])
    const projectViews = useProjectViews({ projectId, document, applyLocalOps, log: logViews })
    const handleAddCurrentView = (label) => {
        const snapshot = readCurrentCameraSnapshot(controlsRef, null)
        if (!snapshot) {
            logViews('warning', 'No camera to add: open the 3D view first.')
            return null
        }
        return projectViews.addCamera({ position: snapshot.position, target: snapshot.target, fov: snapshot.fov }, label)
    }
    const lightEnvPicker = useLightEnvPicker({ projectId, spaceId: resolvedSpaceId, document, applyLocalOps })
    const viewsPanel = { ...projectViews, onAddCurrent: handleAddCurrentView }

    // The Studio's Preview button: this project's VIEW page, as a visitor opens it (see utils/previewUrl.js).
    const previewUrl = buildStudioPreviewUrl({
        spaceSlug: spaceMeta?.slug,
        spaceId: resolvedSpaceId,
        projectSlug: projectRecord?.id === projectId ? projectRecord.slug : null,
        projectId
    })

    const handleViewLive = () => {
        const url = `${window.location.origin}${buildAppSpacePath(resolvedSpaceId)}`
        window.open(url, '_blank', 'noopener,noreferrer')
    }

    const handleCopyShareLink = async () => {
        const isLiveProject = spaceMeta?.publishedProjectId === projectId
        // Share means the VIEWER address. The non-live branch used to copy the
        // editor URL — the recipient hit a sign-in wall (doors audit 2026-08-21).
        // /p/ is gated only by the space's isPublic, same as the live link.
        const sharePath = isLiveProject
            ? buildAppSpacePath(resolvedSpaceId)
            : buildPublicProjectPath(resolvedSpaceId, projectId)
        const url = buildShareUrl({ spaceId: resolvedSpaceId, spaceSlug: spaceMeta?.slug, domain: spaceMeta?.domain, path: sharePath })
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(url)
            } else if (typeof window.prompt === 'function') {
                window.prompt('Copy share link', url)
            }
            dispatch({
                type: 'append-activity',
                level: 'info',
                message: `${isLiveProject ? 'Copied the live space link' : 'Copied the project share link'}: ${url}`
            })
        } catch (error) {
            dispatch({
                type: 'append-activity',
                level: 'error',
                message: `Could not copy share link: ${error.message || 'unknown error'}`
            })
        }
    }

    const handleSetLiveProject = async () => {
        setIsUpdatingLiveProject(true)
        try {
            const nextSpace = await updateServerSpace(resolvedSpaceId, {
                publishedProjectId: projectId
            })
            setSpaceMeta(nextSpace)
            dispatch({
                type: 'append-activity',
                level: 'info',
                message: nextSpace?.isPublic
                    ? `Published this project to /${resolvedSpaceId} — live for visitors.`
                    : `Set as the live project for /${resolvedSpaceId}. The space is still private — visitors will see a login wall until you make it public.`
            })
        } catch (error) {
            dispatch({
                type: 'append-activity',
                level: 'error',
                message: `Could not set the live project: ${error.message || 'unknown error'}`
            })
        } finally {
            setIsUpdatingLiveProject(false)
        }
    }

    const handleMakeSpacePublic = async () => {
        setIsUpdatingLiveProject(true)
        try {
            const nextSpace = await updateServerSpace(resolvedSpaceId, { isPublic: true })
            setSpaceMeta(nextSpace)
            dispatch({
                type: 'append-activity',
                level: 'info',
                message: `Made /${resolvedSpaceId} public — visitors can now enter.`
            })
        } catch (error) {
            dispatch({
                type: 'append-activity',
                level: 'error',
                message: `Could not make the space public: ${error.message || 'unknown error'}`
            })
        } finally {
            setIsUpdatingLiveProject(false)
        }
    }

    const handleClearLiveProject = async () => {
        setIsUpdatingLiveProject(true)
        try {
            const nextSpace = await updateServerSpace(resolvedSpaceId, {
                publishedProjectId: null
            })
            setSpaceMeta(nextSpace)
            dispatch({
                type: 'append-activity',
                level: 'info',
                message: `Cleared the live project for /${resolvedSpaceId}.`
            })
        } catch (error) {
            dispatch({
                type: 'append-activity',
                level: 'error',
                message: `Could not clear the live project: ${error.message || 'unknown error'}`
            })
        } finally {
            setIsUpdatingLiveProject(false)
        }
    }

    const handleExportProject = async () => {
        if (exportStatus && exportStatus.phase !== 'error') return
        const exportedAt = Date.now()
        const exportDocument = normalizeProjectDocument({
            ...document,
            publishState: {
                ...document.publishState,
                lastExportAt: exportedAt
            }
        })
        try {
            setExportStatus({ phase: 'downloading', completed: 0, total: exportDocument.assets.length })
            const bundle = await createStudioProjectBundle(exportDocument, { onProgress: setExportStatus })
            buildDownload(bundle, `${document.projectMeta?.title || projectId}.studio.zip`, 'application/zip')
            setExportStatus(null)
            handlePublishPatch({ lastExportAt: exportedAt })
            dispatch({
                type: 'append-activity',
                level: 'info',
                message: `Exported project with ${exportDocument.assets.length} bundled assets.`
            })
        } catch (error) {
            setExportStatus({ phase: 'error', message: error.message || 'unknown error' })
            dispatch({
                type: 'append-activity',
                level: 'error',
                message: `Could not export complete project: ${error.message || 'unknown error'}`
            })
        }
    }

    const handleImportProjectFile = async (event) => {
        const file = event.target.files?.[0]
        if (!file) return
        try {
            const { document: importedDocument, assetFiles } = await readStudioProjectBundle(file)
            const uploadedAssets = new Map()
            for (const [assetId, assetFile] of assetFiles.entries()) {
                const uploaded = await uploadProjectAsset(projectId, assetFile, { assetId, filename: assetFile.name })
                uploadedAssets.set(assetId, uploaded)
            }
            const imported = normalizeProjectDocument({
                ...importedDocument,
                assets: importedDocument.assets.map((asset) => uploadedAssets.get(asset.id) || asset)
            })
            await replaceDocument({
                ...imported,
                projectMeta: {
                    ...imported.projectMeta,
                    id: document.projectMeta?.id || projectId,
                    spaceId: spaceId || document.projectMeta?.spaceId || imported.projectMeta.spaceId
                }
            }, {
                activityMessage: `Imported ${file.name}.`
            })
        } catch (error) {
            dispatch({
                type: 'append-activity',
                level: 'error',
                message: `Could not import project: ${error.message || 'unknown error'}`
            })
        } finally {
            event.target.value = ''
        }
    }

    // The project's own mapping surfaces, for a plane that is a screen.
    const surfaceOptions = useMemo(
        () => screenSurfaceOptions(document),
        [document]
    )

    const inspectorSections = insideGeo
        ? (geoSelectedNode ? geoNodeInspectorSections(geoSelectedNode) : [])
        : selectedEntity
        ? getInspectorSections(selectedEntity)
        : [
            {
                id: 'worldState',
                label: 'Scene',
                fields: [
                    { label: 'Background', component: 'worldState', path: ['backgroundColor'], type: 'color' },
                    { label: 'Grid Visible', component: 'worldState', path: ['gridVisible'], type: 'checkbox' },
                    { label: 'Grid Size', component: 'worldState', path: ['gridSize'], type: 'number', min: 1, step: 1 },
                    { label: 'Ambient Color', component: 'worldState', path: ['ambientLight', 'color'], type: 'color' },
                    { label: 'Ambient Intensity', component: 'worldState', path: ['ambientLight', 'intensity'], type: 'number', min: 0, max: 2, step: 0.05 },
                    { label: 'Sun Color', component: 'worldState', path: ['directionalLight', 'color'], type: 'color' },
                    { label: 'Sun Intensity', component: 'worldState', path: ['directionalLight', 'intensity'], type: 'number', min: 0, max: 3, step: 0.05 }
                ]
            }
        ]

    const inspectorValues = insideGeo
        ? geoNodeInspectorValues(geoSelectedNode)
        : selectedEntity ? selectedEntity.components : { worldState: document.worldState }
    const syncState = {
        activity: state.activity,
        sceneStreamState: state.sceneStreamState,
        sceneStreamError: state.sceneStreamError,
        pendingSyncError: state.pendingSyncError,
        // Edits not yet acknowledged, and whether the sign-in ran out: the save line reads both.
        pendingOpCount: state.pendingOpCount,
        authExpired: state.authExpired,
        // The save line says nothing until the project has loaded, and says so if it could not.
        hasLoaded: state.hasLoaded,
        loadError: state.loadError
    }

    // F125: the tab names the project; the Studio had no h1 and no main
    // landmark, so a screen reader met a page with neither (S19).
    const studioHeading = document.projectMeta?.title || projectId
    const screenActions = useMemo(() => ({
        openProjection: () => navigateToStudioPath(buildMapPath(resolvedSpaceId, projectId)),
        openDeck: () => navigateToStudioPath(buildStudioDeckPath(resolvedSpaceId, projectId)),
        convertToScreen: selectedEntity?.type === 'video'
            ? () => {
                const made = buildVideoToScreenOps(document, selectedEntity, { createdBy: currentAuthor(displayName) })
                if (!made) return
                applyLocalOps(made.ops, { activityMessage: made.bound ? 'The video object now shows the live deck (Undo brings the video back).' : 'The video object is now a Screen; the project has no deck yet.' })
                dispatch({ type: 'select-entity', entityId: made.entity.id })
            }
            : null,
        hasDeck: Boolean(findPictureSource(document))
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }), [document, selectedEntity, resolvedSpaceId, projectId, displayName])

    return (
        <ScreenActionsContext.Provider value={screenActions}>
        <>
            <main className="studio-page-main">
            <h1 className="studio-sr-only">{studioHeading}</h1>
            <StudioShell
            spaceId={resolvedSpaceId}
            document={document}
            walkBuild={(uiHidden) => (
                <StudioWalkBuild
                    spaceId={resolvedSpaceId}
                    projectId={projectId}
                    document={document}
                    entities={entities}
                    applyLocalOps={applyLocalOps}
                    undo={undo}
                    redo={redo}
                    uiHidden={uiHidden}
                />
            )}
            layers={layers}
            loading={state.loading}
            loadError={state.loadError}
            editHistory={history()}
            onHistoryJump={jumpTo}
            onUndo={undo}
            onRedo={redo}
            displayName={displayName}
            onDisplayNameChange={setDisplayName}
            selectedEntity={insideGeo ? geoSelectedRow : selectedEntity}
            selectedEntityId={insideGeo ? (geoSelectedRow?.id || null) : state.selectedEntityId}
            selectedEntityIds={insideGeo ? (geoSelectedRow ? [geoSelectedRow.id] : []) : selectedEntityIds}
            entities={insideGeo ? geoRows : entities}
            nodeRows={roomNodeRows}
            onOpenNodeRow={geoAllowed ? openGeo : undefined}
            graphRoom={graphRoom}
            geoSwitcher={geoAllowed ? {
                geos: geoList,
                currentGeoId: insideGeo ? geoNode.id : null,
                onOpenGeo: openGeo,
                onNewGeo: handleNewGeo
            } : null}
            createPalette={insideGeo ? GEO_CREATE_PALETTE : null}
            inspectorSections={inspectorSections}
            inspectorValues={inspectorValues}
            assetOptions={document.assets || []}
            spaceOptions={spaceOptions}
            surfaceOptions={surfaceOptions}
            libraryItems={libraryItems}
            onDeleteLibraryItem={handleDeleteLibraryItem}
            presence={presence}
            syncState={syncState}
            isDesktop={!isMobile && !isTablet}
            isMobile={isMobile}
            cameraView={cameraView}
            controlsRef={controlsRef}
            paneControlsRef={paneControlsRef}
            xrState={{ ...xr, xrStore: xr.xrStore }}
            onCreateEntity={handleCreateEntity}
            onCreateFromAsset={handleCreateFromAsset}
            onAssetFilesSelected={handleAssetFilesSelected}
            onDriveImportUrl={handleDriveImportUrl}
            onDriveImportSelection={handleDriveImportSelection}
            onToggleAssetShared={handleToggleAssetShared}
            onCommonsImport={handleCommonsImport}
            onDeleteSelected={handleDeleteSelected}
            onGroupSelected={insideGeo ? undefined : handleGroupSelected}
            onUngroup={insideGeo ? undefined : handleUngroup}
            onRenameEntity={insideGeo ? handleRenameGeoChild : handleRenameEntity}
            onToggleEntityVisible={insideGeo ? handleToggleGeoChildVisible : handleToggleEntityVisible}
            onToggleEntityLocked={insideGeo ? handleToggleGeoChildLocked : handleToggleEntityLocked}
            onSetEntitiesLocked={insideGeo ? (ids, locked) => handleSetGeoChildrenFlag(ids, 'locked', locked) : handleSetEntitiesLocked}
            onLockHall={insideGeo ? undefined : handleLockHall}
            onUnlockAll={insideGeo ? handleUnlockAllGeoChildren : handleUnlockAll}
            onSelectEntities={insideGeo ? undefined : (entityIds) => dispatch({ type: 'select-entities', entityIds })}
            onReparentEntity={insideGeo ? undefined : handleReparentEntity}
            onViewportDropFiles={importAssetFiles}
            onDuplicateSelected={insideGeo ? undefined : handleDuplicateSelected}
            onSelectEntity={insideGeo
                ? (nodeId) => setGeoSelectedId(nodeId || null)
                : (entityId) => dispatch({ type: 'select-entity', entityId })}
            onToggleSelectEntity={insideGeo
                ? (nodeId) => setGeoSelectedId(nodeId || null)
                : (entityId) => dispatch({ type: 'toggle-entity-selection', entityId })}
            onInspectorChange={handleInspectorChange}
            onWorldPatch={handleWorldPatch}
            onRenderSettingsPatch={handleRenderSettingsPatch}
            onProjectMetaPatch={handleProjectMetaPatch}
            onPresentationPatch={handlePresentationPatch}
            onPublishPatch={handlePublishPatch}
            onSaveCurrentCamera={handleSaveCurrentCamera}
            views={viewsPanel}
            lightEnv={lightEnvPicker}
            onCopyShareLink={handleCopyShareLink}
            onViewLive={handleViewLive}
            previewUrl={previewUrl}
            onExportProject={handleExportProject}
            exportStatus={exportStatus}
            onImportProjectFile={handleImportProjectFile}
            onEnterXr={xr.handleEnterXrSession}
            onExitXr={xr.handleExitXrSession}
            onBackToHub={() => navigateToStudioPath(buildSpaceProjectsPath(resolvedSpaceId))}
            // "Edit in Nodes" on a node row passes that node's id; the bar's Nodes
            // button passes a click event. Only a string id goes in the address.
            onOpenNodeEditor={(nodeId) => {
                const path = buildRawProjectPath(projectId, resolvedSpaceId)
                navigateToStudioPath(typeof nodeId === 'string' && nodeId ? `${path}?node=${encodeURIComponent(nodeId)}` : path)
            }}
            onOpenProjection={() => navigateToStudioPath(buildMapPath(resolvedSpaceId, projectId))}
            cues={cues}
            liveCueId={liveCueId}
            onFireCue={fireCue}
            onSceneOps={applyLocalOps}
            // a code page's kept values (components/codePageStoreBridge.js): synced like any edit, never undone by Ctrl+Z;
            // a preview card (?preview=1) is a picture and keeps nothing
            onPageStoreOps={isPreview ? null : _applyLocalOps}
            onPlayScene={(cue) => playScene(document, cue)}
            onCameraViewChange={handleCameraViewChange}
            onTransformCommit={handleTransformCommit}
            transformOp={transformOp}
            onStartTransform={handleStartTransform}
            onTransformCommitMany={handleTransformCommitMany}
            onTransformCancel={handleTransformCancel}
            liveProjectState={{
                spaceId: resolvedSpaceId,
                // the space's name, else its address: the one word every surface of the space says (utils/oneNamePerSpace.js)
                spaceLabel: spaceMeta?.label || spaceAddressOf(spaceMeta, resolvedSpaceId),
                spaceAddress: spaceAddressOf(spaceMeta, resolvedSpaceId),
                currentLiveProjectId: spaceMeta?.publishedProjectId || null,
                isLiveProject: spaceMeta?.publishedProjectId === projectId,
                // null until space meta loads, so the panel doesn't flash a
                // "private" warning for a space that turns out to be public
                isPublic: spaceMeta ? Boolean(spaceMeta.isPublic) : null,
                isUpdating: isUpdatingLiveProject
            }}
            onSetLiveProject={handleSetLiveProject}
            onClearLiveProject={handleClearLiveProject}
            onMakeSpacePublic={handleMakeSpacePublic}
            />
            </main>
            <AssetOptimizationDialog
                prompt={assetOptimizationPrompt}
                onOptimize={handleOptimizeAsset}
                onUploadOriginal={() => finishAssetOptimizationPrompt(assetOptimizationPrompt?.file || null)}
                onCancel={() => finishAssetOptimizationPrompt(null)}
            />
            {deleteConfirm}
        </>
        </ScreenActionsContext.Provider>
    )
}
