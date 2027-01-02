import { useEffect, useMemo, useState } from 'react'
import { kindByKey, MAX_EDIT_BYTES, isTextEditor } from './fileKinds.js'
import { formatSize, formatWhen } from './spaceFiles.js'
import { fileUrl, readFileBlob, readPreviewText } from './filesApi.js'
import { renderReport } from './reportRender.js'
import { delimiterFor, parseTable } from './tableText.js'
import MediaPlayer from './MediaPlayer.jsx'

const TEXT_KINDS = new Set(['reports', 'tables', 'pages', 'data', 'text'])
const TABLE_PREVIEW_ROWS = 60

// What a file holds, without opening its editor. Text kinds read only their first
// 64 KB; a picture asks the server for a resized copy; a PDF shows its first page.
function PreviewBody({ spaceId, file }) {
    const [state, setState] = useState({ status: 'idle' })
    const kind = file.kind

    useEffect(() => {
        const controller = new AbortController()
        let objectUrl = null
        if (TEXT_KINDS.has(kind)) {
            setState({ status: 'loading' })
            readPreviewText(spaceId, file.assetId, { signal: controller.signal })
                .then(({ text, cut }) => setState({ status: 'ready', text, cut }))
                .catch((error) => { if (!controller.signal.aborted) setState({ status: 'error', error: error.message }) })
        } else if (kind === 'pdf') {
            setState({ status: 'loading' })
            readFileBlob(spaceId, file.assetId)
                .then(async (blob) => {
                    const { pdfToImageFiles } = await import('../studio/utils/assetFormats.js')
                    const [page] = await pdfToImageFiles(new File([blob], file.name, { type: 'application/pdf' }), { maxPages: 1, scale: 1.5 })
                    if (controller.signal.aborted) return
                    if (!page) throw new Error('This PDF has no page to show.')
                    objectUrl = URL.createObjectURL(page)
                    setState({ status: 'ready', src: objectUrl })
                })
                .catch((error) => { if (!controller.signal.aborted) setState({ status: 'error', error: error.message }) })
        } else {
            setState({ status: 'ready' })
        }
        return () => {
            controller.abort()
            if (objectUrl) URL.revokeObjectURL(objectUrl)
        }
    }, [spaceId, file.assetId, file.name, kind])

    const reportHtml = useMemo(() => (kind === 'reports' && state.text != null ? renderReport(state.text) : ''), [kind, state.text])
    const table = useMemo(() => (kind === 'tables' && state.text != null ? parseTable(state.text, delimiterFor(file.name)) : null), [kind, state.text, file.name])

    if (state.status === 'loading' || state.status === 'idle') return <p className="fe-note">Reading the file…</p>
    if (state.status === 'error') return <p className="fe-note fe-note--danger">Could not read this file: {state.error}</p>

    const cutNote = state.cut ? <p className="fe-note">Only the first 64 KB are shown here; the editor opens all of it.</p> : null
    const url = fileUrl(spaceId, file.assetId)

    switch (kind) {
    case 'reports':
        return <>{cutNote}<div className="fe-report" data-testid="preview-report" dangerouslySetInnerHTML={{ __html: reportHtml }} /></>
    case 'tables': {
        const rows = table?.rows || []
        return (
            <>
                {cutNote}
                <table className="fe-grid" data-testid="preview-table">
                    <tbody>
                        {rows.slice(0, TABLE_PREVIEW_ROWS).map((row, r) => (
                            <tr key={r}>{row.map((cell, c) => (r === 0 ? <th key={c} className="fe-pcell" scope="col">{cell.value}</th> : <td key={c} className="fe-pcell">{cell.value}</td>))}</tr>
                        ))}
                    </tbody>
                </table>
                {rows.length > TABLE_PREVIEW_ROWS ? <p className="fe-note">First {TABLE_PREVIEW_ROWS} of {rows.length} rows.</p> : null}
            </>
        )
    }
    case 'pages':
        // A page someone made, shown as itself in a box that may run nothing.
        return <iframe className="fe-frame" title={file.name} sandbox="" srcDoc={state.text} />
    case 'data':
    case 'text':
        return <>{cutNote}<pre className="fe-pre" data-testid="preview-text">{state.text}</pre></>
    case 'pictures':
        return <img className="fe-media" src={fileUrl(spaceId, file.assetId, { width: 1200 })} alt={file.name} />
    case 'sound':
        return <MediaPlayer kind="sound" src={url} name={file.name} />
    case 'video':
        return <MediaPlayer kind="video" src={url} name={file.name} />
    case 'pdf':
        return <img className="fe-media" src={state.src} alt={`${file.name}, first page`} />
    case '3d':
        return <p className="fe-note">A 3D model opens in Studio, where it can be placed, lit and looked at from every side.</p>
    default:
        return <p className="fe-note">This kind has no view here yet. Download it to open it on your machine.</p>
    }
}

/** An older version, read only, shown the way its kind is read: a report as its page, a table as cells, the rest as text. */
export function VersionBody({ kind, name, text }) {
    const html = useMemo(() => (kind === 'reports' ? renderReport(text) : ''), [kind, text])
    const rows = useMemo(() => (kind === 'tables' ? parseTable(text, delimiterFor(name)).rows : null), [kind, text, name])
    if (kind === 'reports') return <div className="fe-report" data-testid="version-report" dangerouslySetInnerHTML={{ __html: html }} />
    if (kind === 'tables') {
        return (
            <table className="fe-grid" data-testid="version-table">
                <tbody>
                    {rows.map((row, r) => (
                        <tr key={r}>{row.map((cell, c) => (r === 0 ? <th key={c} className="fe-pcell" scope="col">{cell.value}</th> : <td key={c} className="fe-pcell">{cell.value}</td>))}</tr>
                    ))}
                </tbody>
            </table>
        )
    }
    return <pre className="fe-pre" data-testid="version-text">{text}</pre>
}

export default function FilePreview({ spaceId, file, onEdit, onOpenStudio, onBack }) {
    const kind = kindByKey(file.kind)
    const editable = isTextEditor(kind) && (file.size || 0) <= MAX_EDIT_BYTES
    const tooBig = isTextEditor(kind) && !editable
    return (
        <div className="fe-preview" data-testid="file-preview">
            <div className="fe-preview-head">
                <div className="fe-actions fe-back-list"><button type="button" className="fe-btn" onClick={onBack}>← Files</button></div>
                <span className="fe-eyebrow">{kind.one}</span>
                <h2 className="fe-title fe-name">{file.name}</h2>
                <div className="fe-facts">
                    <span className="fe-fact">{formatSize(file.size)}</span>
                    <span className="fe-fact">{formatWhen(file.savedAt)}</span>
                    <span className="fe-fact">{file.versions.length} {file.versions.length === 1 ? 'version' : 'versions'}</span>
                </div>
                <div className="fe-actions">
                    {editable ? <button type="button" className="fe-btn" onClick={() => onEdit(file)}>Edit</button> : null}
                    {kind.editor === 'studio' ? <button type="button" className="fe-btn" onClick={onOpenStudio}>Open Studio</button> : null}
                    <a className="fe-btn" href={fileUrl(spaceId, file.assetId)} download={file.name}>Download</a>
                </div>
                {tooBig ? <p className="fe-note">Larger than {formatSize(MAX_EDIT_BYTES)}: shown here, edited on your machine.</p> : null}
            </div>
            <div className="fe-preview-body">
                <PreviewBody spaceId={spaceId} file={file} />
            </div>
        </div>
    )
}
