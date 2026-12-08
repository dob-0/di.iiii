import { useCallback, useEffect, useRef, useState } from 'react'
import { useAsk } from '../components/ui/useAsk.js'
import { kindByKey } from './fileKinds.js'
import { formatSize, formatWhen } from './spaceFiles.js'
import { VersionBody } from './FilePreview.jsx'
import { readFileText, restoreFileVersion, saveFileText } from './filesApi.js'
import { detectTextFormat, toEditorText, toFileText } from './textFormat.js'
import { DataEditor, ReportEditor, TextEditor } from './editors/CodeEditors.jsx'
import { TableEditor } from './editors/TableEditor.jsx'

const EDITORS = { report: ReportEditor, table: TableEditor, data: DataEditor, text: TextEditor }

const timeOf = (ms) => formatWhen(ms).split(' ')[1] || ''

// One file open in the editor its kind has. The frame is the same for every
// kind: back to the list, the name, Undo / Redo, History, Save. A save is a new
// version in the space's file record (serverXR/src/fileRecord.js); nothing is
// ever overwritten, and History can make any older version the newest again.
export default function FileEditor({ spaceId, file, onBack, onChanged }) {
    const kind = kindByKey(file.kind)
    const Editor = EDITORS[kind.editor] || TextEditor
    const editorRef = useRef(null)
    const { ask, askDialog } = useAsk()

    const [load, setLoad] = useState({ status: 'loading' })
    const [savedText, setSavedText] = useState('')
    const [base, setBase] = useState(file.assetId)
    const [versions, setVersions] = useState(file.versions)
    const [editorKey, setEditorKey] = useState(0)
    const [dirty, setDirty] = useState(false)
    const [busy, setBusy] = useState(false)
    const [status, setStatus] = useState({ text: '', tone: '' })
    const [message, setMessage] = useState(null)
    const [historyOpen, setHistoryOpen] = useState(false)
    const [viewing, setViewing] = useState(null)
    // the viewed card is found by what it is (id + time), not by object: a list read again makes new objects
    const isViewed = (version) => viewing?.version?.assetId === version.assetId && viewing?.version?.savedAt === version.savedAt
    // set after a 409 on SAVE (never on a restore): the newest version someone else
    // saved, to save on top of on purpose
    const [conflict, setConflict] = useState(null)
    // a file whose bytes are not UTF-8 opens read only: saving its decoded text would
    // change bytes nobody touched
    const [readOnly, setReadOnly] = useState(false)

    const savedRef = useRef('')
    // the file's own line ending and BOM, put back on save (textFormat.js)
    const formatRef = useRef({ bom: false, eol: '\n' })
    const keepSaved = (text) => { savedRef.current = text; setSavedText(text) }

    const openVersion = useCallback(async (assetId) => {
        setLoad({ status: 'loading' })
        try {
            const { text, utf8 = true } = await readFileText(spaceId, assetId)
            formatRef.current = detectTextFormat(text)
            setReadOnly(!utf8)
            keepSaved(toEditorText(text))
            setBase(assetId)
            setConflict(null)
            setDirty(false)
            setEditorKey((k) => k + 1)
            setLoad({ status: 'ready' })
        } catch (error) {
            setLoad({ status: 'error', error: error.message })
        }
    }, [spaceId])

    // Read once, when the file opens. A save or a restore changes the newest
    // version under this editor; the text in it is already that version.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => { openVersion(file.assetId) }, [])

    const isDirty = useCallback(() => {
        const text = editorRef.current?.getText()
        return text != null && text !== savedRef.current
    }, [])

    const onChange = useCallback(() => {
        // the table's state settles after this call; read it on the next frame
        requestAnimationFrame(() => setDirty(isDirty()))
    }, [isDirty])

    // After a 409 the list is read again (onChanged answers the space's files), so
    // History shows the version someone else saved. Answers that newest version
    // (its id, time, size, author), from the list or else from the 409 itself.
    const refreshAfterConflict = useCallback(async (data) => {
        const files = await onChanged?.()
        const fresh = Array.isArray(files) ? files.find((f) => f.name === file.name) : null
        if (fresh?.versions?.length) setVersions(fresh.versions)
        // the server's own word on which version is newest wins over a list read a moment later
        const listed = fresh?.versions?.[0] || null
        const newest = data?.current && listed?.assetId !== data.current
            ? (data.newest || { assetId: data.current })
            : (listed || data?.newest || null)
        return newest?.assetId ? newest : null
    }, [onChanged, file.name])

    // `over`: save on top of this version (the newest someone else saved), on purpose.
    const save = useCallback(async ({ over = null } = {}) => {
        if (busy || viewing || !editorRef.current || readOnly) return
        const text = editorRef.current.getText()
        // a refused data save is said once, in the editor's own check line
        if (editorRef.current.check?.(text)) return
        if (text === savedRef.current && !over) {
            setStatus({ text: 'No change to save', tone: '' })
            return
        }
        setBusy(true)
        setMessage(null)
        try {
            const fileText = toFileText(text, formatRef.current)
            const result = await saveFileText(spaceId, file.name, fileText, over || base)
            // the next save keeps the endings of THIS version's lines
            formatRef.current = detectTextFormat(fileText)
            const newest = result?.file?.versions?.[0]
            if (newest) {
                setBase(newest.assetId)
                setVersions(result.file.versions)
            }
            setConflict(null)
            keepSaved(text)
            setDirty(false)
            setStatus({ text: `Saved ${timeOf(Date.now())}`, tone: '' })
            onChanged?.()
        } catch (error) {
            if (error?.status === 409) {
                setMessage({ tone: 'danger', text: 'Not saved: someone saved a newer version while you were editing. Your text is still here. History shows theirs.' })
                setHistoryOpen(true)
                setConflict(await refreshAfterConflict(error?.data))
            } else {
                setMessage({ tone: 'danger', text: `Not saved: ${error.message}` })
            }
        } finally {
            setBusy(false)
        }
    }, [busy, viewing, readOnly, spaceId, file.name, base, onChanged, refreshAfterConflict])

    // "Save mine on top of theirs": first say which version that is, and ask once.
    const saveOnTop = async () => {
        if (!conflict?.assetId) return
        const facts = [formatWhen(conflict.savedAt), conflict.size != null ? formatSize(conflict.size) : '', conflict.by ? `by ${conflict.by}` : ''].filter(Boolean).join(' · ')
        const ok = await ask({
            title: 'Save yours on top?',
            body: `The newest version is ${facts || 'the one in History'}. Yours becomes the newest; theirs stays in History.`,
            confirmLabel: 'Save mine on top',
            cancelLabel: 'Not now'
        })
        if (ok) await save({ over: conflict.assetId })
    }

    // Ctrl/Cmd-S saves; leaving with unsaved text asks first.
    useEffect(() => {
        const onKey = (event) => {
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
                event.preventDefault()
                save()
            }
        }
        const onUnload = (event) => {
            if (!isDirty()) return
            event.preventDefault()
            event.returnValue = ''
        }
        window.addEventListener('keydown', onKey)
        window.addEventListener('beforeunload', onUnload)
        return () => {
            window.removeEventListener('keydown', onKey)
            window.removeEventListener('beforeunload', onUnload)
        }
    }, [save, isDirty])

    const leave = async () => {
        if (isDirty()) {
            const ok = await ask({ title: 'Leave without saving?', body: 'What you changed since the last save will be lost.', confirmLabel: 'Leave', cancelLabel: 'Keep editing', danger: true })
            if (!ok) return
        }
        onBack()
    }

    const view = async (version) => {
        try {
            const { text } = await readFileText(spaceId, version.assetId)
            setViewing({ version, text: toEditorText(text) })
            // a phone has room for one: the version, not the list over it
            if (window.matchMedia?.('(max-width: 760px)').matches) setHistoryOpen(false)
        } catch (error) {
            setMessage({ tone: 'danger', text: `Could not read that version: ${error.message}` })
        }
    }

    const restore = async (version) => {
        if (isDirty()) {
            const ok = await ask({ title: 'Restore this version?', body: 'Your unsaved changes will be replaced by this version.', confirmLabel: 'Restore', danger: true })
            if (!ok) return
        }
        setBusy(true)
        // a restore is a new action: a pending "save mine on top" and the old message go
        setConflict(null)
        setMessage(null)
        try {
            const result = await restoreFileVersion(spaceId, file.name, version.assetId, base)
            if (result?.file?.versions) setVersions(result.file.versions)
            setViewing(null)
            await openVersion(version.assetId)
            setStatus({ text: `Restored ${formatWhen(version.savedAt)}`, tone: '' })
            onChanged?.()
        } catch (error) {
            if (error?.status === 409) {
                // a restore that lost is never offered as "save mine on top": that would
                // write the editor's text, not the restore
                setConflict(null)
                setMessage({ tone: 'danger', text: 'Not restored: someone saved a newer version meanwhile. History shows it.' })
                await refreshAfterConflict(error?.data)
            } else {
                setMessage({ tone: 'danger', text: `Not restored: ${error.message}` })
            }
        } finally {
            setBusy(false)
        }
    }

    const openIndex = versions.findIndex((v) => v.assetId === base)
    const statusLine = readOnly ? { text: 'Read only', tone: '' } : dirty ? { text: 'Unsaved', tone: 'live' } : status

    return (
        <div className="fe-editor" data-testid="file-editor">
            <div className="fe-bar">
                <button type="button" className="fe-btn" onClick={leave}>← Files</button>
                <div className="fe-bar-name">
                    <span className="fe-eyebrow">{kind.one} · {formatSize(file.size)}</span>
                    <h1 className="fe-title fe-name">{file.name}</h1>
                </div>
                {statusLine.text ? <span className={`fe-status${statusLine.tone ? ` fe-status--${statusLine.tone}` : ''}`} role="status">{statusLine.text}</span> : null}
                {/* Save first: on a phone the tools take the second row, Save first */}
                <div className="fe-bar-tools">
                    <button type="button" className={`fe-btn fe-btn--save${dirty && !viewing ? ' fe-btn--live' : ''}`} onClick={() => save()} disabled={busy || readOnly || load.status !== 'ready' || Boolean(viewing)}>{busy ? 'Saving' : 'Save'}</button>
                    <button type="button" className="fe-btn" onClick={() => editorRef.current?.undo()} disabled={load.status !== 'ready' || readOnly || Boolean(viewing)}>Undo</button>
                    <button type="button" className="fe-btn" onClick={() => editorRef.current?.redo()} disabled={load.status !== 'ready' || readOnly || Boolean(viewing)}>Redo</button>
                    <button type="button" className="fe-btn" aria-pressed={historyOpen} onClick={() => setHistoryOpen((o) => !o)}>History · {versions.length}</button>
                </div>
            </div>
            {message ? (
                <div className="fe-message">
                    <p className={`fe-note${message.tone === 'danger' ? ' fe-note--danger' : ''}`} role="alert">{message.text}</p>
                    {conflict?.assetId ? <button type="button" className="fe-btn" onClick={saveOnTop} disabled={busy || Boolean(viewing)}>Save mine on top of theirs</button> : null}
                </div>
            ) : null}
            <div className={`fe-work${historyOpen ? ' fe-work--history' : ''}`}>
                {load.status === 'ready' ? (
                    <>
                        {viewing ? (
                            <div className="fe-pane">
                                <div className="fe-viewing">
                                    <span className="fe-eyebrow">Version of {formatWhen(viewing.version.savedAt)} · read only</span>
                                    <button type="button" className="fe-btn" onClick={() => setViewing(null)}>Back to editing</button>
                                    {viewing.version.assetId !== base ? <button type="button" className="fe-btn" onClick={() => restore(viewing.version)} disabled={busy}>Restore</button> : null}
                                </div>
                                <div className="fe-preview-body"><VersionBody kind={file.kind} name={file.name} text={viewing.text} /></div>
                            </div>
                        ) : null}
                        {/* the editor stays mounted while an old version is viewed: what was typed and
                            its undo history are still there on "Back to editing", and leaving still asks */}
                        {readOnly ? (
                            <div className="fe-pane" hidden={Boolean(viewing)}>
                                <p className="fe-note fe-readonly" role="note">This file is not UTF-8 text; editing would change its bytes, so it opens read-only.</p>
                                <div className="fe-preview-body"><pre className="fe-pre" data-testid="readonly-text">{savedText}</pre></div>
                            </div>
                        ) : (
                            <div className="fe-slot" hidden={Boolean(viewing)}>
                                <Editor key={editorKey} ref={editorRef} name={file.name} initialText={savedText} onChange={onChange} />
                            </div>
                        )}
                    </>
                ) : (
                    <div className="fe-pane fe-empty">
                        {load.status === 'error'
                            ? <p className="fe-note fe-note--danger">Could not read this file: {load.error}</p>
                            : <p className="fe-note">Reading the file…</p>}
                    </div>
                )}
                {historyOpen ? (
                    <aside className="fe-history" aria-label="History">
                        <div className="fe-pane-head">
                            <span className="fe-eyebrow">History · newest first</span>
                            <button type="button" className="fe-btn fe-btn--quiet fe-back-list" onClick={() => setHistoryOpen(false)}>Close</button>
                        </div>
                        <div className="fe-scroll">
                            {versions.map((version, i) => (
                                // one entry is the open one (the newest with these bytes); an older entry
                                // with the same bytes says so and has nothing to restore
                                <div key={`${version.assetId}-${i}`} className="fe-version" aria-current={viewing ? isViewed(version) : i === openIndex}>
                                    <span className={`fe-eyebrow${i === openIndex ? ' fe-eyebrow--live' : ''}`}>{i === openIndex ? 'Open now' : i === 0 ? 'Newest' : `Version ${versions.length - i}`}{` · ${formatSize(version.size)}`}{i !== openIndex && version.assetId === base ? ' · same as open' : ''}{viewing && isViewed(version) ? ' · viewing' : ''}</span>
                                    {version.by ? <span className="fe-note">{version.by}</span> : null}
                                    <div className="fe-version-row">
                                        <span className="fe-fact">{formatWhen(version.savedAt)}</span>
                                        <button type="button" className="fe-btn fe-btn--small" onClick={() => view(version)}>View</button>
                                        {version.assetId !== base ? <button type="button" className="fe-btn fe-btn--small" onClick={() => restore(version)} disabled={busy}>Restore</button> : null}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </aside>
                ) : null}
            </div>
            {askDialog}
        </div>
    )
}
