// A table file (tsv / csv) as rows of cells, written back byte for byte.
//
// The grid editor must never change a file it did not change: open a table, touch
// nothing, save — the bytes are the same. So the parser keeps how each cell was
// written (its raw text, quoted or not), the line ending, and whether the file ended
// with one; a cell the person never edited is written back from its raw text, and
// only an edited cell is quoted again (RFC 4180: quote when the value holds the
// delimiter, a quote or a line break; a quote inside is doubled).
//
// TSV files in the wild are rarely quoted; a .tsv is read the same way (a cell that
// starts with a quote is read as quoted), which is also what the IANA
// text/tab-separated-values note allows and what spreadsheet programs do.

export const delimiterFor = (name = '') => (/\.tsv$/i.test(String(name)) ? '\t' : ',')

// text -> { rows: [[{ value, raw }]], delimiter, newline, trailingNewline, bom }
export function parseTable(text = '', delimiter = ',') {
    let source = String(text)
    const bom = source.startsWith('﻿')
    if (bom) source = source.slice(1)
    const newline = /\r\n/.test(source) ? '\r\n' : '\n'
    const rows = []
    let row = []
    let i = 0
    const n = source.length
    // true only when the last row was closed by a line break (an unclosed quote
    // swallows the rest of the file, line breaks included)
    let trailingNewline = false

    if (n === 0) return { rows: [], delimiter, newline, trailingNewline: false, bom }

    while (i <= n) {
        // one cell
        const start = i
        let value = ''
        if (source[i] === '"') {
            i += 1
            let closed = false
            while (i < n) {
                if (source[i] === '"') {
                    if (source[i + 1] === '"') { value += '"'; i += 2; continue }
                    i += 1
                    closed = true
                    break
                }
                value += source[i]
                i += 1
            }
            // text after the closing quote up to the delimiter is kept as written
            while (i < n && source[i] !== delimiter && source[i] !== '\n' && source[i] !== '\r') {
                value += source[i]
                i += 1
            }
            if (!closed) value = source.slice(start + 1, i)
        } else {
            while (i < n && source[i] !== delimiter && source[i] !== '\n' && !(source[i] === '\r' && source[i + 1] === '\n')) i += 1
            value = source.slice(start, i)
        }
        row.push({ value, raw: source.slice(start, i) })
        if (i >= n) {
            rows.push(row)
            break
        }
        if (source[i] === delimiter) {
            i += 1
            continue
        }
        // end of a line
        i += source[i] === '\r' ? 2 : 1
        rows.push(row)
        row = []
        if (i >= n) { trailingNewline = true; break }
    }
    return { rows, delimiter, newline, trailingNewline, bom }
}

const needsQuotes = (value, delimiter) =>
    value.includes(delimiter) || value.includes('"') || value.includes('\n') || value.includes('\r')

export const quoteCell = (value, delimiter) => {
    const text = String(value ?? '')
    return needsQuotes(text, delimiter) ? `"${text.replace(/"/g, '""')}"` : text
}

export function serializeTable(table) {
    const { rows, delimiter, newline, trailingNewline, bom } = table
    const lines = rows.map((row) => row.map((cell) => (cell.raw !== undefined ? cell.raw : quoteCell(cell.value, delimiter))).join(delimiter))
    const body = lines.join(newline) + (trailingNewline && rows.length ? newline : '')
    return (bom ? '﻿' : '') + body
}

// Edits return a new table; the cell that changed loses its raw text, so it is
// written fresh and quoted when it has to be.
export function setCell(table, rowIndex, colIndex, value) {
    const rows = table.rows.map((row, r) => {
        if (r !== rowIndex) return row
        const next = row.slice()
        while (next.length <= colIndex) next.push({ value: '' })
        if (next[colIndex]?.value === value) return row
        next[colIndex] = { value }
        return next
    })
    return { ...table, rows }
}

export function addRow(table, atIndex = table.rows.length) {
    const width = columnCount(table)
    const fresh = Array.from({ length: Math.max(1, width) }, () => ({ value: '' }))
    const rows = table.rows.slice()
    rows.splice(Math.max(0, Math.min(atIndex, rows.length)), 0, fresh)
    // A file that had no rows gets the usual ending.
    return { ...table, rows, trailingNewline: table.rows.length ? table.trailingNewline : true }
}

export function removeRow(table, rowIndex) {
    return { ...table, rows: table.rows.filter((_, r) => r !== rowIndex) }
}

export const columnCount = (table) => table.rows.reduce((max, row) => Math.max(max, row.length), 0)

const asNumber = (value) => {
    const text = String(value ?? '').trim()
    if (!text || !/^[-+]?(\d+[.,]?\d*|[.,]\d+)([eE][-+]?\d+)?%?$/.test(text)) return null
    const n = Number(text.replace('%', '').replace(',', '.'))
    return Number.isFinite(n) ? n : null
}

// Sort the rows below the header by one column: numbers as numbers, the rest by
// the person's language (numeric-aware), empty cells last either way. The sort is
// stable, so equal cells keep their order.
export function sortRows(table, colIndex, direction = 'asc', { header = true } = {}) {
    const head = header ? table.rows.slice(0, 1) : []
    const order = sortedOrder(table, colIndex, direction, { header })
    return { ...table, rows: [...head, ...order.map((r) => table.rows[r])] }
}

// The row numbers (indexes into table.rows) in sorted order, the header left out.
// The editor shows rows in this order without changing the file (a view order).
export function sortedOrder(table, colIndex, direction = 'asc', { header = true } = {}) {
    const first = header ? 1 : 0
    const body = table.rows.slice(first).map((row, i) => ({ row, index: i + first }))
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
    const sign = direction === 'desc' ? -1 : 1
    body.sort((a, b) => {
        const av = a.row[colIndex]?.value ?? ''
        const bv = b.row[colIndex]?.value ?? ''
        if (av === '' && bv !== '') return 1
        if (bv === '' && av !== '') return -1
        const an = asNumber(av)
        const bn = asNumber(bv)
        let order
        if (an !== null && bn !== null) order = an - bn
        else order = collator.compare(av, bv)
        return order === 0 ? a.index - b.index : order * sign
    })
    return body.map((entry) => entry.index)
}
