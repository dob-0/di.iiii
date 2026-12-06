import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react'
import { useLocation } from 'react-router-dom'
import SurfaceBar from '../components/SurfaceBar.jsx'
import useLocalInstall from '../hooks/useLocalInstall.js'
import { appNavigate } from '../utils/appNavigate.js'
import { buildFilesPath } from '../utils/spaceRouting.js'
import { buildStudioHubPath } from '../studio/utils/studioRouting.js'
import { FILE_KINDS, isTextEditor, kindByKey, MAX_EDIT_BYTES } from './fileKinds.js'
import { countByKind, filterFiles, formatSize, formatWhen, SORTS } from './spaceFiles.js'
import { loadSpaceFiles } from './filesApi.js'
import FilePreview from './FilePreview.jsx'
import './files.css'

const FileEditor = lazy(() => import('./FileEditor.jsx'))

// wide enough for list and preview side by side (files.css phone break is 760px)
const WIDE = '(min-width: 761px)'
const isWide = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(WIDE).matches

function useWide() {
    const [wide, setWide] = useState(isWide)
    useEffect(() => {
        if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined
        const query = window.matchMedia(WIDE)
        const onChange = () => setWide(query.matches)
        query.addEventListener?.('change', onChange)
        return () => query.removeEventListener?.('change', onChange)
    }, [])
    return wide
}

// `/{space}/files` — every file of a space, by kind: the kinds with their counts,
// the files of the chosen kind (name, kind, size, when), and what the chosen one
// holds. `?file=<name>` opens that file in the editor its kind has (a report, a
// table, data, text and code); pictures, sound, video and PDFs are shown, 3D
// models open in Studio. Owner 2026-12-06: "we are multimedia so we need to for
// every kind of file and browse and edit".
export default function FilesSurface({ spaceId, initialFiles = null }) {
    const localInstall = useLocalInstall()
    const location = useLocation()
    const openName = useMemo(() => new URLSearchParams(location.search).get('file'), [location.search])

    const [state, setState] = useState(initialFiles ? { status: 'ready', files: initialFiles } : { status: 'loading', files: [] })
    const [kind, setKind] = useState('all')
    const [query, setQuery] = useState('')
    const [sort, setSort] = useState('newest')
    const [selected, setSelected] = useState(null)
    const wide = useWide()

    const reload = useCallback(async () => {
        try {
            const { files } = await loadSpaceFiles(spaceId)
            setState({ status: 'ready', files })
            return files
        } catch (error) {
            setState((prev) => ({ ...prev, status: prev.files.length ? 'ready' : 'error', error: error.message }))
            return null
        }
    }, [spaceId])

    useEffect(() => { if (!initialFiles) reload() }, [reload, initialFiles])

    // Kinds count what the search finds, and a kind with nothing in it is not listed:
    // a filter or a search never shows an empty kind (owner 2026-12-06, "check it
    // again and fix it all" — a kind filter had opened empty tables).
    const matching = useMemo(() => filterFiles(state.files, { query }), [state.files, query])
    const counts = useMemo(() => countByKind(matching), [matching])
    const kindsShown = useMemo(() => FILE_KINDS.filter((k) => counts[k.key] || k.key === kind), [counts, kind])
    const shown = useMemo(() => filterFiles(state.files, { kind, query, sort }), [state.files, kind, query, sort])
    const selectedFile = useMemo(() => state.files.find((f) => f.name === selected) || null, [state.files, selected])
    const openFile = useMemo(() => (openName ? state.files.find((f) => f.name === openName) || null : null), [state.files, openName])

    const open = useCallback((file) => appNavigate(buildFilesPath(spaceId, { file: file.name })), [spaceId])
    const backToList = useCallback(() => {
        if (openName) setSelected(openName)
        appNavigate(buildFilesPath(spaceId))
    }, [spaceId, openName])
    const openStudio = useCallback(() => appNavigate(buildStudioHubPath(spaceId)), [spaceId])

    const canEdit = (file) => isTextEditor(kindByKey(file.kind)) && (file.size || 0) <= MAX_EDIT_BYTES

    let body
    if (state.status === 'loading') {
        body = <p className="fe-note fe-empty">Reading the space’s files…</p>
    } else if (state.status === 'error') {
        body = <p className="fe-note fe-note--danger fe-empty">Could not read the files: {state.error}</p>
    } else if (openName && openFile && canEdit(openFile)) {
        body = (
            <Suspense fallback={<p className="fe-note fe-empty">Opening the editor…</p>}>
                <FileEditor key={openFile.name} spaceId={spaceId} file={openFile} onBack={backToList} onChanged={reload} />
            </Suspense>
        )
    } else if (openName && !openFile) {
        body = (
            <div className="fe-empty">
                <p className="fe-note">This space has no file called “{openName}”.</p>
                <p><button type="button" className="fe-btn" onClick={backToList}>← Files</button></p>
            </div>
        )
    } else {
        // on a wide screen the first file of the list is shown until one is chosen, so
        // the width holds what a file contains, not an empty band (a phone keeps the list)
        const preview = openFile || selectedFile || (wide ? shown[0] || null : null)
        body = (
            <div className={`fe-main${preview ? ' fe-main--preview' : ''}`}>
                <nav className="fe-col fe-col--kinds" aria-label="Kinds">
                    <div className="fe-scroll fe-kinds">
                        <div className="fe-eyebrow">Kinds</div>
                        {matching.length ? (
                            <>
                                <button type="button" className="fe-kind" aria-pressed={kind === 'all'} onClick={() => setKind('all')}>
                                    <span>All</span><span className="fe-fact">{matching.length}</span>
                                </button>
                                {kindsShown.map((k) => (
                                    <button key={k.key} type="button" className="fe-kind" aria-pressed={kind === k.key} onClick={() => setKind(k.key)}>
                                        <span>{k.label}</span><span className="fe-fact">{counts[k.key] || 0}</span>
                                    </button>
                                ))}
                            </>
                        ) : (
                            <p className="fe-note">No kind holds “{query.trim()}”.</p>
                        )}
                    </div>
                </nav>
                <section className="fe-col fe-col--list" aria-label="Files">
                    <div className="fe-tools">
                        <select className="fe-select fe-kind-select" aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value)}>
                            <option value="all">All · {matching.length}</option>
                            {kindsShown.map((k) => <option key={k.key} value={k.key}>{k.label} · {counts[k.key] || 0}</option>)}
                        </select>
                        <input className="fe-input" type="search" placeholder="Find by name" aria-label="Find by name" value={query} onChange={(e) => setQuery(e.target.value)} />
                        <select className="fe-select" aria-label="Order" value={sort} onChange={(e) => setSort(e.target.value)}>
                            {Object.entries(SORTS).map(([key, s]) => <option key={key} value={key}>{s.label}</option>)}
                        </select>
                    </div>
                    <div className="fe-scroll">
                        {shown.length ? (
                            <table className="fe-list" data-testid="file-list">
                                <thead>
                                    <tr>
                                        <th className="fe-eyebrow" scope="col">Name</th>
                                        <th className="fe-eyebrow fe-c-kind" scope="col">Kind</th>
                                        <th className="fe-eyebrow fe-c-size fe-num" scope="col">Size</th>
                                        <th className="fe-eyebrow fe-c-when" scope="col">Saved</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {shown.map((file) => (
                                        <tr
                                            key={file.name}
                                            className="fe-row"
                                            tabIndex={0}
                                            aria-selected={preview?.name === file.name}
                                            onClick={() => setSelected(file.name)}
                                            onDoubleClick={() => { if (canEdit(file)) open(file) }}
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter') { if (canEdit(file)) open(file); else setSelected(file.name) }
                                                if (e.key === ' ') { e.preventDefault(); setSelected(file.name) }
                                            }}
                                        >
                                            <td><span className="fe-name">{file.name}</span></td>
                                            <td className="fe-fact fe-c-kind">{kindByKey(file.kind).one}</td>
                                            <td className="fe-fact fe-c-size fe-num">{formatSize(file.size)}</td>
                                            <td className="fe-fact fe-c-when">{formatWhen(file.savedAt).split(' ').map((part, i) => <span key={i} className={i ? 'fe-when-time' : undefined}>{i ? ' ' : ''}{part}</span>)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        ) : (
                            <p className="fe-note fe-empty">{state.files.length ? 'No file matches.' : 'This space holds no files yet.'}</p>
                        )}
                    </div>
                </section>
                <section className="fe-col fe-col--preview" aria-label="Preview">
                    {preview ? (
                        <FilePreview
                            key={preview.name}
                            spaceId={spaceId}
                            file={preview}
                            onEdit={open}
                            onOpenStudio={openStudio}
                            onBack={() => { setSelected(null); if (openName) appNavigate(buildFilesPath(spaceId)) }}
                        />
                    ) : (
                        <p className="fe-note fe-empty">Choose a file to see what it holds.</p>
                    )}
                </section>
            </div>
        )
    }

    const total = state.files.reduce((sum, f) => sum + (f.size || 0), 0)
    return (
        <div className="fe" data-testid="files-surface">
            <SurfaceBar here="files" space={spaceId} isLocalInstall={localInstall.isLocal} files />
            {openName && openFile && canEdit(openFile) ? null : (
                <header className="fe-head">
                    <h1 className="fe-title">files</h1>
                    {state.status === 'ready' ? <span className="fe-fact">{state.files.length} files · {formatSize(total)}</span> : null}
                </header>
            )}
            {body}
        </div>
    )
}
