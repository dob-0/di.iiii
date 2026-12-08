// A text file's own form — the ending of each of its lines and whether it starts
// with a UTF-8 BOM — read when it opens and put back when it is saved, so a save
// changes only what the person changed. The editors work on plain "\n" text
// (CodeMirror turns every "\r\n" and lone "\r" into "\n",
// src/studio/components/panels/CodeMirrorBox.jsx), and the browser's
// response.text() would drop a BOM (filesApi.readFileText keeps it).
//
// Line by line: on save the editor's lines are matched to the file's old lines
// (common start, common end, and the longest common run in between). A line that
// is still there keeps its own ending, so a file with MIXED endings, or a CSV whose
// quoted cell holds a bare "\n" in an otherwise "\r\n" file, keeps every untouched
// byte. A changed or new line takes the file's dominant ending ("\r\n" or "\r" when
// it has more of those than "\n"; a tie keeps "\n").

const BOM = '﻿'

// Above this many old × new changed lines the in-between run is not searched (a
// huge rewrite): those lines take the dominant ending. Start and end still match.
const MAX_MIDDLE_CELLS = 2_000_000

// [{ text, end }] — every line with the ending it had ('' for the last one).
export function splitLines(body = '') {
    const lines = []
    const re = /\r\n|\n|\r/g
    let last = 0
    let m
    while ((m = re.exec(body))) {
        lines.push({ text: body.slice(last, m.index), end: m[0] })
        last = re.lastIndex
    }
    lines.push({ text: body.slice(last), end: '' })
    return lines
}

export function detectTextFormat(raw = '') {
    const text = String(raw)
    const bom = text.startsWith(BOM)
    const lines = splitLines(bom ? text.slice(1) : text)
    const count = { '\r\n': 0, '\n': 0, '\r': 0 }
    for (const line of lines) if (line.end) count[line.end] += 1
    let eol = '\n'
    if (count['\r\n'] > count['\n'] && count['\r\n'] >= count['\r']) eol = '\r\n'
    else if (count['\r'] > count['\n'] && count['\r'] > count['\r\n']) eol = '\r'
    return { bom, eol, lines }
}

// The stored text as the editors hold it: no BOM, every line ending "\n".
export function toEditorText(raw = '') {
    const text = String(raw)
    return (text.startsWith(BOM) ? text.slice(1) : text).replace(/\r\n?/g, '\n')
}

// For each new line, the index of the old line it is (unchanged), or -1.
function matchLines(oldTexts, newTexts) {
    const match = new Array(newTexts.length).fill(-1)
    const o = oldTexts.length
    const n = newTexts.length
    let start = 0
    while (start < o && start < n && oldTexts[start] === newTexts[start]) { match[start] = start; start += 1 }
    let end = 0
    while (end < o - start && end < n - start && oldTexts[o - 1 - end] === newTexts[n - 1 - end]) {
        match[n - 1 - end] = o - 1 - end
        end += 1
    }
    const rows = o - start - end
    const cols = n - start - end
    if (rows <= 0 || cols <= 0 || rows * cols > MAX_MIDDLE_CELLS) return match
    // longest common subsequence of the changed middle, read back from its end
    const width = cols + 1
    const table = new Uint32Array((rows + 1) * width)
    for (let i = rows - 1; i >= 0; i -= 1) {
        for (let j = cols - 1; j >= 0; j -= 1) {
            table[i * width + j] = oldTexts[start + i] === newTexts[start + j]
                ? table[(i + 1) * width + j + 1] + 1
                : Math.max(table[(i + 1) * width + j], table[i * width + j + 1])
        }
    }
    let i = 0
    let j = 0
    while (i < rows && j < cols) {
        if (oldTexts[start + i] === newTexts[start + j]) { match[start + j] = start + i; i += 1; j += 1 }
        else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) i += 1
        else j += 1
    }
    return match
}

// The editors' text as the file is stored: each untouched line's own ending, the
// dominant one for the rest, and the BOM back.
export function toFileText(text = '', format = { bom: false, eol: '\n' }) {
    const eol = format?.eol || '\n'
    const newTexts = String(text).replace(/\r\n?/g, '\n').split('\n')
    const old = Array.isArray(format?.lines) ? format.lines : null
    let body
    if (!old) {
        body = newTexts.join(eol)
    } else {
        const match = matchLines(old.map((line) => line.text), newTexts)
        const last = newTexts.length - 1
        body = newTexts.map((line, k) => {
            if (k === last) return line
            const was = match[k] >= 0 ? old[match[k]].end : ''
            return line + (was || eol)
        }).join('')
    }
    return format?.bom ? BOM + body : body
}
