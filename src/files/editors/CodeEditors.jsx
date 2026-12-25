import { forwardRef, useCallback, useImperativeHandle, useRef, useState } from 'react'
import CodeMirrorBox from '../../studio/components/panels/CodeMirrorBox.jsx'
import { renderReport } from '../reportRender.js'
import { describeJsonProblem, jsonProblem } from '../jsonCheck.js'

// The editors that are text underneath: one CodeMirror (Studio's own code box,
// src/studio/components/panels/CodeMirrorBox.jsx) with its undo history, and a
// handle the editor frame (FileEditor.jsx) drives: getText, undo, redo, check.
function useCodeHandle(ref, boxRef, check = null) {
    useImperativeHandle(ref, () => ({
        getText: () => boxRef.current?.value ?? '',
        undo: () => boxRef.current?.undo(),
        redo: () => boxRef.current?.redo(),
        check: (text) => (check ? check(text) : null)
    }), [boxRef, check])
}

// Text, logs and code.
export const TextEditor = forwardRef(function TextEditor({ name, initialText, onChange }, ref) {
    const boxRef = useRef(null)
    useCodeHandle(ref, boxRef)
    return (
        <div className="fe-pane">
            <CodeMirrorBox ref={boxRef} value={initialText} fileName={name} label={`Text of ${name}`} onCommit={onChange} />
        </div>
    )
})

// Data (.json): the same box, and a check above it on every pause. Save refuses
// text that does not parse; the refusal is said once, in that check line
// ("Not saved · Not valid JSON · Line 7, column 1"), not again in the frame.
const checkJson = (text) => {
    const problem = jsonProblem(text)
    return problem ? describeJsonProblem(problem) : null
}

export const DataEditor = forwardRef(function DataEditor({ name, initialText, onChange }, ref) {
    const boxRef = useRef(null)
    const [problem, setProblem] = useState(() => checkJson(initialText))
    const [refused, setRefused] = useState(false)
    // the frame calls this on Save only
    const checkOnSave = useCallback((text) => {
        const found = checkJson(text)
        setProblem(found)
        setRefused(Boolean(found))
        return found
    }, [])
    useCodeHandle(ref, boxRef, checkOnSave)
    return (
        <div className="fe-pane">
            {/* the check sits above the text, where the eye starts (and clear of the bottom-corner mode chip) */}
            <div className="fe-pane-head fe-check" role="status" data-testid="json-check">
                {problem
                    ? <span className="fe-status fe-status--danger">{refused ? 'Not saved · ' : ''}Not valid JSON · {problem}</span>
                    : <span className="fe-status">Valid JSON</span>}
            </div>
            <CodeMirrorBox
                ref={boxRef}
                value={initialText}
                fileName={name}
                label={`Data of ${name}`}
                onCommit={(text) => { setProblem(checkJson(text)); setRefused(false); onChange?.(text) }}
            />
        </div>
    )
})

// A report (.md): what is written on the left, the page it makes on the right.
// On a phone the two are one at a time (Write / Read).
export const ReportEditor = forwardRef(function ReportEditor({ name, initialText, onChange }, ref) {
    const boxRef = useRef(null)
    const [text, setText] = useState(initialText)
    const [tab, setTab] = useState('write')
    useCodeHandle(ref, boxRef)
    return (
        <div className="fe-pane">
            <div className="fe-tabs" role="tablist" aria-label="Report">
                <button type="button" role="tab" className="fe-tab" aria-selected={tab === 'write'} onClick={() => setTab('write')}>Write</button>
                <button type="button" role="tab" className="fe-tab" aria-selected={tab === 'read'} onClick={() => { setText(boxRef.current?.value ?? text); setTab('read') }}>Read</button>
            </div>
            <div className="fe-split" data-tab={tab}>
                <div className="fe-pane fe-pane--write">
                    <div className="fe-pane-head"><span className="fe-eyebrow">Written</span></div>
                    <CodeMirrorBox ref={boxRef} value={initialText} fileName={name} label={`Text of ${name}`} wrap onCommit={(next) => { setText(next); onChange?.(next) }} />
                </div>
                <div className="fe-pane fe-pane--read">
                    <div className="fe-pane-head"><span className="fe-eyebrow">As a page</span></div>
                    <div className="fe-preview-body">
                        <div className="fe-report" data-testid="report-page" dangerouslySetInnerHTML={{ __html: renderReport(text) }} />
                    </div>
                </div>
            </div>
        </div>
    )
})
