import { useCallback, useEffect, useRef, useState } from 'react'
import { useAsk } from '../components/ui/useAsk.js'
import { kindByKey } from './fileKinds.js'
import { formatSize, formatWhen } from './spaceFiles.js'
import { readFileText, restoreFileVersion, saveFileText } from './filesApi.js'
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

    const savedRef = useRef('')
    const keepSaved = (text) => { savedRef.current = text; setSavedText(text) }

    const openVersion = useCallback(async (assetId) => {
        setLoad({ status: 'loading' })
        try {
            const { text } = await readFileText(spaceId, assetId)
            keepSaved(text)
            setBase(assetId)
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

    const save = useCallback(async () => {
        if (busy || !editorRef.current) return
        const text = editorRef.current.getText()
        const problem = editorRef.current.check?.(text)
        if (problem) {
            setMessage({ tone: 'danger', text: `Not saved: this is not valid JSON. ${problem}` })
            return
        }
        if (text === savedRef.current) {
            setStatus({ text: 'No change to save', tone: '' })
            return
        }
        setBusy(true)
        setMessage(null)
        try {
            const result = await saveFileText(spaceId, file.name, text, base)
            const newest = result?.file?.versions?.[0]
            if (newest) {
                setBase(newest.assetId)
                setVersions(result.file.versions)
            }
            keepSaved(text)
            setDirty(false)
            setStatus({ text: `Saved ${timeOf(Date.now())}`, tone: '' })
            onChanged?.()
        } catch (error) {
            if (error?.status === 409) {
                setMessage({ tone: 'danger', text: 'Not saved: someone saved a newer version while you were editing. Your text is still here. Open History to see theirs.' })
                onChanged?.()
            } else {
                setMessage({ tone: 'danger', text: `Not saved: ${error.message}` })
            }
        } finally {
            setBusy(false)
        }
    }, [busy, spaceId, file.name, base, onChanged])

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
            setViewing({ version, text })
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
        try {
            const result = await restoreFileVersion(spaceId, file.name, version.assetId, base)
            if (result?.file?.versions) setVersions(result.file.versions)
            setViewing(null)
            await openVersion(version.assetId)
            setStatus({ text: `Restored ${formatWhen(version.savedAt)}`, tone: '' })
            onChanged?.()
        } catch (error) {
            setMessage({ tone: 'danger', text: error?.status === 409 ? 'Not restored: someone saved a newer version meanwhile. Reopen the file to see it.' : `Not restored: ${error.message}` })
        } finally {
            setBusy(false)
        }
    }

    const openIndex = versions.findIndex((v) => v.assetId === base)
    const statusLine = dirty ? { text: 'Unsaved', tone: 'live' } : status

    return (
        <div className="fe-editor" data-testid="file-editor">
            <div className="fe-bar">
                <button type="button" className="fe-btn" onClick={leave}>← Files</button>
                <div className="fe-bar-name">
                    <span className="fe-eyebrow">{kind.one} · {formatSize(file.size)}</span>
                    <h1 className="fe-title fe-name">{file.name}</h1>
                </div>
                {statusLine.text ? <span className={`fe-status${statusLine.tone ? ` fe-status--${statusLine.tone}` : ''}`} role="status">{statusLine.text}</span> : null}
                <button type="button" className="fe-btn" onClick={() => editorRef.current?.undo()} disabled={load.status !== 'ready'}>Undo</button>
                <button type="button" className="fe-btn" onClick={() => editorRef.current?.redo()} disabled={load.status !== 'ready'}>Redo</button>
                <button type="button" className="fe-btn" aria-pressed={historyOpen} onClick={() => setHistoryOpen((o) => !o)}>History · {versions.length}</button>
                <button type="button" className={`fe-btn${dirty ? ' fe-btn--live' : ''}`} onClick={save} disabled={busy || load.status !== 'ready'}>{busy ? 'Saving' : 'Save'}</button>
            </div>
            {message ? (
                <div className="fe-message"><p className={`fe-note${message.tone === 'danger' ? ' fe-note--danger' : ''}`} role="alert">{message.text}</p></div>
            ) : null}
            <div className={`fe-work${historyOpen ? ' fe-work--history' : ''}`}>
                {load.status === 'ready' ? (
                    viewing ? (
                        <div className="fe-pane">
                            <div className="fe-viewing">
                                <span className="fe-eyebrow">Version of {formatWhen(viewing.version.savedAt)} · read only</span>
                                <button type="button" className="fe-btn" onClick={() => setViewing(null)}>Back to editing</button>
                                <button type="button" className="fe-btn fe-btn--live" onClick={() => restore(viewing.version)} disabled={busy}>Restore</button>
                            </div>
                            <div className="fe-preview-body"><pre className="fe-pre" data-testid="version-text">{viewing.text}</pre></div>
                        </div>
                    ) : (
                        <Editor key={editorKey} ref={editorRef} name={file.name} initialText={savedText} onChange={onChange} />
                    )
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
                                <div key={`${version.assetId}-${i}`} className="fe-version" aria-current={i === openIndex}>
                                    <span className={`fe-eyebrow${i === openIndex ? ' fe-eyebrow--live' : ''}`}>{i === openIndex ? 'Open now' : version.assetId === base ? `Version ${versions.length - i} · same as open` : i === 0 ? 'Newest' : `Version ${versions.length - i}`}</span>
                                    <span className="fe-fact">{formatWhen(version.savedAt)} · {formatSize(version.size)}</span>
                                    {version.by ? <span className="fe-note">{version.by}</span> : null}
                                    <div className="fe-actions">
                                        <button type="button" className="fe-btn" onClick={() => view(version)}>View</button>
                                        {version.assetId !== base ? <button type="button" className="fe-btn" onClick={() => restore(version)} disabled={busy}>Restore</button> : null}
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
