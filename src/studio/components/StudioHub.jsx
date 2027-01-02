import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Box, Container } from '@mui/material'
import { appNavigate } from '../../utils/appNavigate.js'
import { buildAppSpacePath, buildPreferencesPath } from '../../utils/spaceRouting.js'
import { buildRawProjectPath, buildRawProjectsPath } from '../../raw/utils/rawRouting.js'
import { importLegacySceneFile } from '../../project/import/importLegacyScene.js'
import GridFloorBackground from '../../components/GridFloorBackground.jsx'
import useAuthSession from '../../hooks/useAuthSession.js'
import useLocalInstall from '../../hooks/useLocalInstall.js'
import usePhone from '../../hooks/usePhone.js'
import PhoneBar from '../../components/PhoneBar.jsx'
import { addSpace, phoneFacts, phoneParts } from '../../components/phoneParts.js'
import { useAllTools } from '../utils/jamMode.js'
import {
    DEFAULT_PROJECT_SPACE_ID,
    createProject,
    deleteProject,
    listProjects,
    listCollections,
    createCollection,
    setProjectShelf,
    listTrash,
    moveProject,
    restoreProject,
    updateProject,
    updateProjectDocument,
    uploadProjectAsset
} from '../../project/services/projectsApi.js'
import { getServerSpace, listServerSpaces, updateServerSpace } from '../../services/serverSpaces.js'
import { newProjectDestination } from '../utils/newProjectEntry.js'
import { buildStudioHubPath, buildStudioProjectPath, buildSpacesPath, navigateToStudioPath } from '../utils/studioRouting.js'
import { getCodeSpace } from '../utils/codeSpaces.js'
import { describeProjectLayers } from '../../project/layers.js'
import { doorsForListRow } from '../../project/doors.js'
import { navigateInApp, surfaceDestinations } from '../../components/SurfaceBar.jsx'
import { groupByShelf } from '../../project/shelves.js'
import '../styles/studio-hub.css'
import LoadingScreen from '../../components/LoadingScreen.jsx'

const formatRelativeDate = (iso) => {
    const d = new Date(iso || Date.now())
    const diff = Date.now() - d.getTime()
    if (diff < 60000) return 'just now'
    if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`
    if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`
    if (diff < 7 * 86400000) return `${Math.floor(diff / 86400000)}d ago`
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

const formatSource = (source = '') => {
    switch (source) {
        case 'studio-v3': return 'Studio'
        case 'raw-v2': return 'Nodes'
        case 'legacy-import-studio': return 'Imported'
        case 'beta-v2': return 'Legacy'
        case 'legacy-import': return 'Legacy'
        default: return 'Project'
    }
}

// Until 2026-09-10 the only archive was this: the word typed into the title.
// A database that has been migrated has no such titles left, but a project
// created on an older build and synced in can still arrive wearing one.
const isArchivedTitle = (title = '') => title.trimStart().startsWith('[archived]')
const projectState = (project) => project?.state || (isArchivedTitle(project?.title) ? 'archived' : 'live')

// A space has one project list. Studio's address and Nodes' address both show
// it; the only thing that differs is which editor a card opens in, and the one
// button that crosses to the other tool's copy of the same list. Nodes had a
// list of its own until 2026-09-23 — onboarding cards, a title box, a flat
// list with no shelves, drafts or trash — "a separate line not connected to
// the system", in the owner's words.
const TOOLS = {
    studio: {
        // `name` is what the page says a card opens in. `from` is the desk a
        // card's Perform door says it came from, and `own` is the one door a
        // card does not repeat, because the card itself opens it.
        name: 'Studio',
        from: 'studio',
        own: 'studio',
        source: 'studio-v3',
        open: (projectId, spaceId) => navigateToStudioPath(buildStudioProjectPath(projectId, spaceId)),
        other: { label: 'Nodes', title: 'The node editor', path: buildRawProjectsPath }
    },
    nodes: {
        name: 'Nodes',
        from: 'raw',
        own: 'raw',
        source: 'raw-v2',
        open: (projectId, spaceId) => appNavigate(buildRawProjectPath(projectId, spaceId)),
        other: { label: 'Studio', title: 'Open this space in Studio', path: buildStudioHubPath }
    }
}

export default function StudioHub({ spaceId = DEFAULT_PROJECT_SPACE_ID, openIn = 'studio', children = null }) {
    const tool = TOOLS[openIn] || TOOLS.studio
    const { role, openSpaceId } = useAuthSession()
    // What decides which doors a card offers: the install (Light opens another
    // way on a local one) and the top bar's own "All tools" switch.
    const { isLocal: isLocalInstall } = useLocalInstall()
    const allTools = useAllTools()
    const [projects, setProjects] = useState([])
    const [status, setStatus] = useState('loading...')
    const [isBusy, setIsBusy] = useState(false)
    const [spaceLabel, setSpaceLabel] = useState(spaceId)
    // The space's steward (owner or admin) decides who sees each project —
    // the same person who decides whether the space itself is public.
    const [spaceMeta, setSpaceMeta] = useState(null)
    const [creatingTitle, setCreatingTitle] = useState(null)
    const [createError, setCreateError] = useState('')
    const [renamingId, setRenamingId] = useState(null)
    const onPhone = usePhone()
    const [openedId, setOpenedId] = useState(null)
    const importRef = useRef(null)
    const [renameValue, setRenameValue] = useState('')
    const [showArchived, setShowArchived] = useState(false)
    // Shelves inside this space, the trash, and which card has its shelf menu
    // open. See serverXR/src/collectionStore.js for what a collection is.
    const [collections, setCollections] = useState([])
    const [creatingShelf, setCreatingShelf] = useState(null)
    const [trash, setTrash] = useState(null)
    const [showTrash, setShowTrash] = useState(false)

    // Non-null when this space's scene is code rather than a project document.
    const codeSpace = useMemo(() => getCodeSpace(spaceId), [spaceId])

    const mostRecentProject = useMemo(() => projects[0] || null, [projects])
    const archivedProjects = useMemo(() => projects.filter(p => projectState(p) === 'archived'), [projects])
    const visibleProjects = useMemo(
        () => showArchived ? projects : projects.filter(p => projectState(p) !== 'archived'),
        [projects, showArchived]
    )

    // The shelves, in their order, each with what is on it — and everything
    // else under one last heading. A space with no shelves renders exactly as
    // it did before: one grid, no headings, nothing to learn. The grouping is
    // shared with the space page (src/project/shelves.js).
    const shelved = useMemo(() => groupByShelf(visibleProjects, collections), [collections, visibleProjects])

    useEffect(() => {
        setSpaceLabel(spaceId)
        setSpaceMeta(null)
        // A slow answer for the previous space must not overwrite the new one.
        let cancelled = false
        getServerSpace(spaceId).then((space) => {
            if (cancelled) return
            if (space?.label) setSpaceLabel(space.label)
            setSpaceMeta(space || null)
        }).catch(() => {})
        return () => { cancelled = true }
    }, [spaceId])

    // Latest-request-wins for the project list: every load (space change or a
    // handler's reload) takes a number, and only the newest may apply its answer.
    const loadRequestRef = useRef(0)

    const loadProjects = useCallback(async () => {
        const requestId = ++loadRequestRef.current
        setStatus('loading...')
        try {
            const [next, shelves] = await Promise.all([
                listProjects(spaceId),
                // A space on an older server has no shelves and no endpoint for
                // them; that is a space with no shelves, not an error to show.
                listCollections(spaceId).catch(() => [])
            ])
            if (requestId !== loadRequestRef.current) return
            setProjects(next)
            setCollections(shelves)
            setStatus('')
        } catch (e) {
            if (requestId !== loadRequestRef.current) return
            setStatus(e.message || 'error loading projects')
        }
    }, [spaceId])

    useEffect(() => { loadProjects() }, [loadProjects])

    const loadTrash = useCallback(async () => {
        try { setTrash(await listTrash(spaceId)) } catch { setTrash({ projects: [], ttlMs: 0 }) }
    }, [spaceId])

    // What is in the trash is worth knowing before anyone asks for it — the
    // whole point is that a deletion is recoverable, and a count says so.
    useEffect(() => { loadTrash() }, [loadTrash, projects])

    const handleNewShelf = useCallback(async (event) => {
        event.preventDefault()
        const label = String(creatingShelf || '').trim()
        if (!label) { setCreatingShelf(null); return }
        try {
            await createCollection(spaceId, label)
            setCreatingShelf(null)
            await loadProjects()
        } catch (e) {
            setStatus(e.message || 'could not make that shelf')
        }
    }, [creatingShelf, spaceId, loadProjects])

    const handleShelve = useCallback(async (project, collectionId) => {
        try {
            await setProjectShelf(project.id, { collectionId: collectionId || null })
            await loadProjects()
        } catch (e) {
            setStatus(e.message || 'could not move that')
        }
    }, [loadProjects])

    const handleState = useCallback(async (project, state) => {
        try {
            await setProjectShelf(project.id, { state })
            await loadProjects()
        } catch (e) {
            setStatus(e.message || 'could not change that')
        }
    }, [loadProjects])

    // Private: only the space's members see it; to a visitor of a public space
    // it is not there at all (serverXR/src/projectVisibility.js).
    const canSetVisibility = role === 'admin' || Boolean(spaceMeta?.isOwner)
    // Where a project can go: the other spaces this account owns (an admin: all).
    // The server checks again — it takes owner-or-admin of BOTH spaces.
    const [moveTargets, setMoveTargets] = useState([])
    useEffect(() => {
        if (!canSetVisibility) { setMoveTargets([]); return undefined }
        let cancelled = false
        listServerSpaces()
            .then((all) => {
                if (cancelled) return
                setMoveTargets(all.filter(s => s.id !== spaceId && s.kind !== 'sandbox' && (role === 'admin' || s.isOwner)))
            })
            .catch(() => { if (!cancelled) setMoveTargets([]) })
        return () => { cancelled = true }
    }, [canSetVisibility, role, spaceId])

    const handleMove = useCallback(async (project, target) => {
        if (!target) return
        const where = target.label || target.id
        if (!window.confirm(`Move "${project.title || project.id}" to "${where}"? Its link keeps working.`)) return
        try {
            try {
                await moveProject(project.id, target.id)
            } catch (e) {
                // The one refusal with a way on: it is this space's front door.
                if (e?.data?.code !== 'is_published') throw e
                if (!window.confirm(`"${project.title || project.id}" is what this space opens on. Move it and leave the space with no front door?`)) return
                await moveProject(project.id, target.id, { unpublish: true })
            }
            await loadProjects()
            // after the reload: loading clears the status line on success
            setStatus(`Moved "${project.title || project.id}" to "${where}".`)
        } catch (e) {
            setStatus(e.message || 'could not move that')
        }
    }, [loadProjects])

    const handleVisibility = useCallback(async (project, visibility) => {
        try {
            await updateProject(project.id, { visibility })
            await loadProjects()
        } catch (e) {
            setStatus(e.message || 'could not change who sees that')
        }
    }, [loadProjects])

    const handleRestore = useCallback(async (project) => {
        try {
            await restoreProject(project.id)
            await loadProjects()
        } catch (e) {
            setStatus(e.message || 'could not bring that back')
        }
    }, [loadProjects])

    // The open space is a door, not a lobby: forward straight into the shared
    // jam project so "step inside" lands in 3D. ?browse=1 keeps the project
    // list reachable for management.
    // The forward REPLACES its history entry — pushing left the door itself in
    // history, so browser Back returned to /open/studio, which immediately
    // re-forwarded: visitors could never get back to where they came from.
    // Studio's address only: /open/studio is the door that is handed out, and
    // the Nodes copy of the list is where you go to manage, not to step in.
    useEffect(() => {
        if (openIn !== 'studio') return
        if (!openSpaceId || spaceId !== openSpaceId) return
        if (new URLSearchParams(window.location.search).has('browse')) return
        const jam = projects.find(p => p.id === 'open-jam') || projects[0]
        if (jam) navigateToStudioPath(buildStudioProjectPath(jam.id, spaceId), { replace: true })
    }, [projects, spaceId, openSpaceId, openIn])

    const openProject = (projectId) => tool.open(projectId, spaceId)

    const handleNew = () => {
        if (isBusy) return
        setCreatingTitle('')
    }

    const submitNew = async (title) => {
        if (isBusy) return
        // Only the name goes: the server keeps it unique inside this space and picks
        // the project's id (docs/ai/decisions/2026-10-29-project-names-per-space.md).
        // An empty name is named there ("Untitled", "Untitled 2"). The form stays
        // open until the project exists, so a clash is read beside what was typed.
        setCreateError('')
        setIsBusy(true)
        setStatus('creating...')
        try {
            const res = await createProject(spaceId, { title: title.trim(), source: tool.source })
            setCreatingTitle(null)
            // Studio: a new project is empty, so it opens its project view, not the 3D editor.
            // Nodes keeps its own editor (the person chose that tool).
            if (openIn === 'nodes') openProject(res.project.id)
            else navigateToStudioPath(newProjectDestination({ projectId: res.project.id, spaceId }))
        } catch (e) {
            setStatus('')
            setCreateError(e.message || 'Could not make that project. Try again.')
            setIsBusy(false)
        }
    }

    const handleImport = async (event) => {
        const file = event.target.files?.[0]
        if (!file) return
        setIsBusy(true)
        setStatus(`importing ${file.name}...`)
        try {
            const { document, assetFiles, warnings } = await importLegacySceneFile(file)
            const title = document.projectMeta.title
            const res = await createProject(spaceId, { title, slug: title, source: 'legacy-import-studio' })
            for (const [assetId, assetFile] of assetFiles.entries()) {
                await uploadProjectAsset(res.project.id, assetFile, { assetId })
            }
            await updateProjectDocument(res.project.id, {
                ...document,
                projectMeta: { ...document.projectMeta, id: res.project.id, spaceId, source: 'legacy-import-studio' }
            })
            if (warnings.length) setStatus(warnings.join(' '))
            openProject(res.project.id)
        } catch (e) {
            setStatus(e.message || 'import failed')
        } finally {
            setIsBusy(false)
            event.target.value = ''
        }
    }

    const startRename = (project, e) => {
        e.stopPropagation()
        setRenamingId(project.id)
        setRenameValue(project.title || '')
    }

    const submitRename = async (projectId, e) => {
        e?.preventDefault?.()
        const next = renameValue.trim()
        if (!next) return
        try {
            await updateProject(projectId, { title: next })
            setProjects(prev => prev.map(p => p.id === projectId ? { ...p, title: next } : p))
        } catch (err) {
            setStatus(err.message || 'rename failed')
        } finally {
            setRenamingId(null)
            setRenameValue('')
        }
    }

    const handleDelete = async (project) => {
        if (!project?.id) return
        if (!window.confirm(`Delete "${project.title || project.id}"? Moves to the trash for 30 days.`)) return
        setIsBusy(true)
        try {
            const spaceMeta = await getServerSpace(spaceId).catch(() => null)
            const wasPublished = spaceMeta?.publishedProjectId === project.id
            // Delete first: if it fails, nothing about the space's publish
            // state changes. Only clear the live pointer once the project is
            // actually gone, so a failed delete never leaves the space
            // silently unpublished while the project still exists.
            await deleteProject(project.id)
            if (wasPublished) {
                try {
                    await updateServerSpace(spaceId, { publishedProjectId: null })
                } catch (unpublishError) {
                    setStatus(`Project deleted, but this space still points at it as its live project: ${unpublishError.message || unpublishError}`)
                }
            }
            await loadProjects()
        } catch (e) {
            setStatus(e.message || 'delete failed')
        } finally {
            setIsBusy(false)
        }
    }

    // One card. Lifted out of the grid so the grid can be several grids — one
    // per shelf — without the card being written three times.
    const renderProjectCard = (project) => {
        const isRenaming = renamingId === project.id
        // The other places this project opens: Perform, and whichever of Studio
        // and Nodes this card does not open itself, plus Projection and Light
        // when the card's own counts say the project reached them. A row is read
        // in one place (doorsForListRow): a page that is read (layers.page) has
        // no desk, so it gets none.
        const doors = isRenaming
            ? []
            : doorsForListRow(project, {
                space: spaceId,
                from: tool.from,
                isLocalInstall,
                allTools
            }).filter(door => door.key !== tool.own)
        // The project this space opens on: the same mark the space page uses.
        const isWayIn = !codeSpace && Boolean(project.id) && spaceMeta?.publishedProjectId === project.id
        // On a phone a project is its name and one line of facts; its dots open the whole card.
        const opened = openedId === project.id
        const brief = onPhone && !opened && !isRenaming
        return (
            <div
                key={project.id}
                className={`sh-project-card${brief ? ' sh-project-card--brief' : ''}`}
                role="presentation"
                onClick={() => !isRenaming && openProject(project.id)}
            >
                {/* The name and its Rename and Delete share one row, so a long name
                    wraps beside the two words whatever their length (UX S10). */}
                <div className="sh-project-head">
                    {isRenaming ? (
                        // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
                        <form
                            className="sh-rename-form"
                            onSubmit={e => submitRename(project.id, e)}
                            onClick={e => e.stopPropagation()}
                            onKeyDown={e => e.stopPropagation()}
                        >
                            <input
                                className="sh-rename-input"
                                ref={el => el?.focus()}
                                value={renameValue}
                                onChange={e => setRenameValue(e.target.value)}
                                onKeyDown={e => {
                                    if (e.key === 'Escape') { setRenamingId(null); setRenameValue('') }
                                }}
                            />
                            <button className="sh-rename-save" type="submit">Save</button>
                            <button className="sh-rename-cancel" type="button" onClick={() => { setRenamingId(null); setRenameValue('') }}>✕</button>
                        </form>
                    ) : (
                        <p
                            className="sh-project-title"
                            onDoubleClick={e => startRename(project, e)}
                            title="Double-click to rename"
                        >
                            {/* The card's one control that opens it (keyboard and screen
                                reader); a click anywhere else on the card is a mouse bonus.
                                The card is no longer a button holding buttons (UX S10, F031). */}
                            <button
                                type="button"
                                className="sh-project-open"
                                onClick={e => { e.stopPropagation(); openProject(project.id) }}
                            >{project.title}</button>
                        </p>
                    )}
                    {onPhone && !isRenaming && (
                        <button
                            type="button"
                            className="sh-card-dots"
                            aria-label={`${opened ? 'Close' : 'More about'} ${project.title || project.id}`}
                            aria-expanded={opened}
                            onClick={e => { e.stopPropagation(); setOpenedId(opened ? null : project.id) }}
                        >{opened ? '✕' : '⋯'}</button>
                    )}
                    {!isRenaming && !brief && (
                        <div className="sh-project-tools">
                            <button
                                className="sh-btn-rename"
                                onClick={e => startRename(project, e)}
                                title="Rename project"
                            >Rename</button>
                            <button
                                className="sh-btn-delete"
                                onClick={e => { e.stopPropagation(); handleDelete(project) }}
                                title="Delete — held in the trash for 30 days"
                            >Delete</button>
                        </div>
                    )}
                </div>
                {!brief && doors.length > 0 && (
                    // The doors are links, not buttons: a middle click opens a new
                    // tab, and a click on one never reaches the card. A group with a
                    // name is a non-interactive role, so this is the rule that fires.
                    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
                    <div
                        className="sh-card-doors"
                        role="group"
                        aria-label={`Open ${project.title || project.id} in`}
                        onClick={e => e.stopPropagation()}
                        onKeyDown={e => e.stopPropagation()}
                    >
                        {doors.map(door => (
                            <a
                                key={door.key}
                                className="sh-door"
                                href={door.href}
                                onClick={door.clientSide ? (e) => navigateInApp(e, door.href) : undefined}
                            >{door.label}</a>
                        ))}
                    </div>
                )}
                {/* What the project holds, in one line — "3 things · 2 wires ·
                    1 surface · 1 lamp", or "empty" — worked out by the server
                    from the document (src/project/layers.js), never stored. A
                    server too old to send it leaves the card as it was. */}
                {!brief && project.layers && (
                    <p className="sh-code-blurb">{describeProjectLayers(project.layers)}</p>
                )}
                <div className="sh-project-meta">
                    {isWayIn && (
                        <span className="sh-way-in" title="What this space opens on">the way in</span>
                    )}
                    <span className="sh-meta-tag">{formatRelativeDate(project.updatedAt)}</span>
                    <span className="sh-meta-tag">{formatSource(project.source)}</span>
                    {projectState(project) !== 'live' && (
                        <span className={`sh-state sh-state--${projectState(project)}`}>{projectState(project)}</span>
                    )}
                    {project.visibility === 'private' && (
                        <span className="sh-state sh-state--private" title="Private — only members of this space see it">
                            <svg className="sh-lock" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
                                <rect x="2" y="5.5" width="8" height="5.5" rx="1" />
                                <path d="M4 5.5V4a2 2 0 0 1 4 0v1.5" />
                            </svg>
                            private
                        </span>
                    )}
                </div>
                {!isRenaming && !brief && (
                    <>
                        {/* Where it sits and what it is. Two selects rather than
                            a menu: both are one-tap on a phone, and both say
                            their current answer without being opened. */}
                        <div className="sh-card-filing" role="presentation" onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
                            {collections.length > 0 && (
                                <select
                                    className="sh-select"
                                    aria-label="Shelf"
                                    value={project.collectionId || ''}
                                    onChange={e => handleShelve(project, e.target.value)}
                                >
                                    <option value="">no shelf</option>
                                    {collections.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
                                </select>
                            )}
                            <select
                                className="sh-select"
                                aria-label="State"
                                value={projectState(project)}
                                onChange={e => handleState(project, e.target.value)}
                            >
                                <option value="draft">draft</option>
                                <option value="live">live</option>
                                <option value="archived">archived</option>
                            </select>
                            {canSetVisibility && moveTargets.length > 0 && (
                                <select
                                    className="sh-select"
                                    aria-label="Move to another space"
                                    value=""
                                    onChange={e => handleMove(project, moveTargets.find(s => s.id === e.target.value))}
                                >
                                    <option value="">move to…</option>
                                    {moveTargets.map(s => <option key={s.id} value={s.id}>{s.label || s.id}</option>)}
                                </select>
                            )}
                            {canSetVisibility && (
                                <select
                                    className="sh-select"
                                    aria-label="Who sees it"
                                    title="Private — only members see it"
                                    value={project.visibility === 'private' ? 'private' : 'public'}
                                    onChange={e => handleVisibility(project, e.target.value)}
                                >
                                    <option value="public">public</option>
                                    <option value="private">private</option>
                                </select>
                            )}
                        </div>
                    </>
                )}
            </div>
        )
    }

    // On a phone the page's own doors stand behind More, and "+" makes a project here.
    const ownDoors = [
        { key: tool.own === 'raw' ? 'studio' : 'raw', label: tool.other.label, onPress: () => appNavigate(tool.other.path(spaceId)) },
        { key: 'live', label: 'View live', onPress: () => appNavigate(buildAppSpacePath(spaceId)) },
        mostRecentProject && { key: 'latest', label: 'Latest', onPress: () => openProject(mostRecentProject.id) },
        { key: 'import', label: 'Import', disabled: isBusy, onPress: () => importRef.current?.click() },
        { key: 'shelf', label: '+ Shelf', onPress: () => setCreatingShelf('') },
        archivedProjects.length > 0 && { key: 'archived', label: showArchived ? 'Hide archived' : `${archivedProjects.length} archived`, on: showArchived, onPress: () => setShowArchived(v => !v) },
        role === 'admin' && { key: 'admin', label: 'Admin', onPress: () => appNavigate(buildPreferencesPath(spaceId)) }
    ]
    const bar = onPhone ? phoneParts({
        destinations: surfaceDestinations({ isLocalInstall, space: spaceId }).filter(d => d.key !== tool.own),
        isLocalInstall,
        own: { add: { ...addSpace, name: 'New project', href: undefined, disabled: isBusy, onPress: handleNew }, more: ownDoors }
    }) : null

    return (
        <Box component="main" className="studio-shell-root studio-hub-root">
            {bar && <PhoneBar {...bar} facts={phoneFacts()} />}
            <GridFloorBackground
                opacity={0.25}
                showNodes={false}
                overlayGradient="radial-gradient(ellipse at 50% 50%, transparent 35%, rgba(0,0,0,0.6) 100%), linear-gradient(to bottom, rgba(0,0,0,0.2) 0%, transparent 30%, transparent 70%, rgba(0,0,0,0.4) 100%)"
            />
            {/* The end of the list clears the floating account button, so the last
                row (the live-sync row on /<space>/raw/projects) can scroll out
                from under it. */}
            <Container maxWidth="xl" sx={{ pt: { xs: 3, md: 4 }, pb: 'var(--di-account-btn-clear)', position: 'relative', zIndex: 1 }}>

                {/* Top row */}
                <div className="sh-top-row">
                    <div>
                        <p className="sh-space-context">Space: {spaceLabel}</p>
                        <h1 className="sh-title">projects</h1>
                        {visibleProjects.length > 0 && (
                            <p className="sh-tool-line">
                                Pick a project. A card opens it in <strong className="sh-tool-name">{tool.name}</strong>.
                            </p>
                        )}
                    </div>
                    {creatingTitle === null ? !onPhone && (
                        <div className="sh-top-actions">
                            <button
                                className="sh-btn-outline"
                                title={tool.other.title}
                                onClick={() => appNavigate(tool.other.path(spaceId))}
                            >
                                {tool.other.label}
                            </button>
                            <button className="sh-btn-new" onClick={handleNew} disabled={isBusy}>
                                + New project
                            </button>
                        </div>
                    ) : (
                        <form
                            className="sh-new-form"
                            onSubmit={e => { e.preventDefault(); submitNew(creatingTitle) }}
                        >
                            <input
                                className="sh-new-input"
                                ref={el => el?.focus()}
                                placeholder="Project name"
                                value={creatingTitle}
                                aria-invalid={createError ? 'true' : undefined}
                                aria-describedby={createError ? 'sh-new-error' : undefined}
                                onChange={e => { setCreatingTitle(e.target.value); setCreateError('') }}
                                onKeyDown={e => { if (e.key === 'Escape') { setCreatingTitle(null); setCreateError('') } }}
                            />
                            <button className="sh-btn-new" type="submit" disabled={isBusy}>Create</button>
                            <button className="sh-btn-cancel" type="button" onClick={() => { setCreatingTitle(null); setCreateError('') }}>✕</button>
                        </form>
                    )}
                </div>
                {creatingTitle !== null && createError && (
                    <p id="sh-new-error" className="sh-status sh-status-error" role="alert">{createError}</p>
                )}

                {/* Secondary actions */}
                <div className={`sh-secondary-row${creatingShelf === null ? '' : ' is-naming'}`}>
                    <button className="sh-link" onClick={() => appNavigate(buildSpacesPath())}>Spaces</button>
                    <span className="sh-sep">·</span>
                    {creatingShelf === null ? (
                        <button className="sh-link" type="button" onClick={() => setCreatingShelf('')}>+ Shelf</button>
                    ) : (
                        <form className="sh-shelf-form" onSubmit={handleNewShelf}>
                            <input
                                className="sh-rename-input"
                                ref={el => el?.focus()}
                                placeholder="Name this shelf"
                                value={creatingShelf}
                                onChange={e => setCreatingShelf(e.target.value)}
                                onKeyDown={e => { if (e.key === 'Escape') setCreatingShelf(null) }}
                            />
                            <button className="sh-rename-save" type="submit">Make it</button>
                            <button className="sh-rename-cancel" type="button" onClick={() => setCreatingShelf(null)}>✕</button>
                        </form>
                    )}
                    <span className="sh-sep">·</span>
                    <label className={`sh-link${isBusy ? ' sh-link-disabled' : ''}`}>
                        Import
                        <input
                            ref={importRef}
                            hidden type="file"
                            accept=".zip,.json,application/zip,application/json"
                            onChange={handleImport}
                            disabled={isBusy}
                        />
                    </label>
                    {mostRecentProject && (
                        <>
                            <span className="sh-sep">·</span>
                            <button
                                className="sh-link"
                                onClick={() => openProject(mostRecentProject.id)}
                            >
                                Latest
                            </button>
                        </>
                    )}
                    {/* /admin gates non-admins out — showing this to everyone
                        was the audit's "Settings dead-end" (labeled Settings, led
                        to an admin wall, bounced the user back). Admin-only now. */}
                    {role === 'admin' && (
                        <>
                            <span className="sh-sep">·</span>
                            <button className="sh-link" onClick={() => appNavigate(buildPreferencesPath(spaceId))}>Admin</button>
                        </>
                    )}
                    <span className="sh-sep">·</span>
                    <button className="sh-link" onClick={() => appNavigate(buildAppSpacePath(spaceId))}>View live</button>
                    {archivedProjects.length > 0 && (
                        <>
                            <span className="sh-sep">·</span>
                            <button className="sh-link" onClick={() => setShowArchived(v => !v)}>
                                {showArchived ? 'Hide archived' : `${archivedProjects.length} archived`}
                            </button>
                        </>
                    )}
                </div>

                {/* Status */}
                {status === 'loading...' && <LoadingScreen variant="inline" label="Loading" text="loading" />}
                {status && status !== 'loading...' && (
                    <p className={`sh-status${status.includes('error') || status.includes('failed') ? ' sh-status-error' : ''}`}>
                        {status}
                    </p>
                )}

                {/* Empty state — first visit to a fresh space. Suppressed for a
                    code space: "No projects yet" beside a finished installation
                    is simply untrue, and the invitation to create one leads
                    nowhere useful. */}
                {projects.length === 0 && !codeSpace && !status && creatingTitle === null && (
                    <div className="sh-empty-state">
                        <p className="sh-empty-title">No projects yet</p>
                        <p className="sh-empty-hint">
                            A project is one thing you build and publish.
                            Create your first one — you can rename or delete it anytime.
                        </p>
                        <button className="sh-btn-new" onClick={handleNew} disabled={isBusy}>
                            + Create your first project
                        </button>
                    </div>
                )}

                {/* Projects. A space whose scene is code has content even with
                    zero projects, and it shares the grid rather than sitting in
                    one of its own — it is one of this space's things, not a
                    separate category. See utils/codeSpaces.js. */}
                {/* Shelves. A space with none renders exactly as it always did:
                    one grid, no headings, nothing new to learn. The moment there
                    is a shelf, the grid becomes one grid per shelf and whatever
                    is loose gets a heading of its own — so nothing is ever
                    hidden by the act of filing something else. */}
                {(codeSpace || visibleProjects.length > 0) && (
                    <div className="sh-projects-grid">
                        {codeSpace && (
                            <div
                                className="sh-project-card sh-project-card--code"
                                role="button"
                                tabIndex={0}
                                onClick={() => appNavigate(codeSpace.path)}
                                onKeyDown={e => e.key === 'Enter' && appNavigate(codeSpace.path)}
                            >
                                <p className="sh-project-title">{codeSpace.label}</p>
                                <span className="sh-code-badge">built from code</span>
                                <p className="sh-code-blurb">{codeSpace.blurb}</p>
                                <div className="sh-code-actions">
                                    <button
                                        className="sh-link"
                                        type="button"
                                        onClick={e => { e.stopPropagation(); appNavigate(codeSpace.path) }}
                                    >
                                        Open
                                    </button>
                                    {codeSpace.directorPath && (
                                        <>
                                            <span className="sh-sep">·</span>
                                            <button
                                                className="sh-link"
                                                type="button"
                                                onClick={e => { e.stopPropagation(); appNavigate(codeSpace.directorPath) }}
                                            >
                                                {codeSpace.directorLabel}
                                            </button>
                                        </>
                                    )}
                                    {codeSpace.scenePath && codeSpace.sceneLabel && (
                                        <>
                                            <span className="sh-sep">·</span>
                                            <button
                                                className="sh-link"
                                                type="button"
                                                onClick={e => { e.stopPropagation(); appNavigate(codeSpace.scenePath) }}
                                            >
                                                {codeSpace.sceneLabel}
                                            </button>
                                        </>
                                    )}
                                </div>
                            </div>
                        )}
                        {collections.length === 0 && visibleProjects.map(renderProjectCard)}
                    </div>
                )}

                {collections.length > 0 && shelved.map(group => (
                    <section className="sh-shelf" key={group.id}>
                        <header className="sh-shelf-head">
                            <h2 className="sh-shelf-label">{group.label}</h2>
                            <span className="sh-shelf-count">{group.items.length}</span>
                        </header>
                        {group.items.length === 0 ? (
                            <p className="sh-shelf-empty">Nothing on this shelf yet.</p>
                        ) : (
                            <div className="sh-projects-grid">{group.items.map(renderProjectCard)}</div>
                        )}
                    </section>
                ))}

                {/* The trash. Delete used to remove the row and the files in the
                    same breath; it holds for thirty days now, and this is where
                    you see that it did. */}
                {/* Always there, so the way back is findable before a first delete (UX F078). */}
                {trash && (
                    <section className="sh-trash">
                        <button className="sh-link" type="button" onClick={() => setShowTrash(v => !v)}>
                            {showTrash ? 'Hide the trash' : `Trash — ${trash.projects?.length || 0}`}
                        </button>
                        {showTrash && !(trash.projects?.length > 0) && (
                            <p className="sh-shelf-empty">Nothing in the trash. Deleted things wait here for 30 days.</p>
                        )}
                        {showTrash && trash.projects?.length > 0 && (
                            <ul className="sh-trash-list">
                                {trash.projects.map(project => (
                                    <li key={project.id} className="sh-trash-row">
                                        <span className="sh-trash-title">{project.title}</span>
                                        <span className="sh-trash-when">
                                            deleted {formatRelativeDate(project.deletedAt)} · kept until{' '}
                                            {new Date(project.deletedAt + (trash.ttlMs || 0)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                                        </span>
                                        <button className="sh-link" type="button" onClick={() => handleRestore(project)}>Bring it back</button>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </section>
                )}

                {children}
            </Container>
        </Box>
    )
}
