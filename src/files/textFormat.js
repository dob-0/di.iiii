// A text file's own form — its line ending and whether it starts with a UTF-8 BOM —
// read when it opens and put back when it is saved, so a save changes only what
// the person changed. The editors work on plain "\n" text (CodeMirror turns every
// "\r\n" and lone "\r" into "\n", src/studio/components/panels/CodeMirrorBox.jsx),
// and the browser's response.text() would drop a BOM (filesApi.readFileText keeps it).
//
// One ending per file: a file with MIXED endings is saved with the one it has
// most of ("\r\n" when it has more of those than bare "\n"; a tie keeps "\n").
// A lone "\r" (old Mac) is counted as neither and saved as the file's ending.

const BOM = '﻿'

export function detectTextFormat(raw = '') {
    const text = String(raw)
    const bom = text.startsWith(BOM)
    const crlf = (text.match(/\r\n/g) || []).length
    const lf = (text.match(/(^|[^\r])\n/g) || []).length
    return { bom, eol: crlf > lf ? '\r\n' : '\n' }
}

// The stored text as the editors hold it: no BOM, every line ending "\n".
export function toEditorText(raw = '') {
    const text = String(raw)
    return (text.startsWith(BOM) ? text.slice(1) : text).replace(/\r\n?/g, '\n')
}

// The editors' text as the file is stored: its own ending and BOM back.
export function toFileText(text = '', format = { bom: false, eol: '\n' }) {
    const body = String(text).replace(/\r\n?/g, '\n')
    const lines = format?.eol === '\r\n' ? body.replace(/\n/g, '\r\n') : body
    return format?.bom ? BOM + lines : lines
}
