import { forwardRef, useCallback, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { addRow, columnCount, delimiterFor, parseTable, removeRow, serializeTable, setCell, sortedOrder } from '../tableText.js'

const SHOWN_ROWS = 2000

// A table (.tsv / .csv) as cells. The first row is the header; a click on a
// header's arrow sorts the rows below it FOR THE EYE ONLY: the file keeps its own
// row order, a sort is not a change and is never saved (the row number on the left
// is the row's place in the file). Cells nobody touched keep their exact text
// (quotes, spacing, line ends), so a save changes only what was changed
// (src/files/tableText.js). Its own undo history: one step per cell edited, per
// row added or removed.
export const TableEditor = forwardRef(function TableEditor({ name, initialText, onChange }, ref) {
    const [hist, setHist] = useState(() => ({ past: [], table: parseTable(initialText, delimiterFor(name)), future: [], last: null }))
    const [sortBy, setSortBy] = useState(null)
    const tableRef = useRef(hist.table)
    tableRef.current = hist.table

    const commit = useCallback((next, editKey = null) => {
        setHist((h) => {
            if (next === h.table) return h
            // typing in one cell is one step, not one per letter
            const same = editKey && h.last === editKey
            return { past: same ? h.past : [...h.past.slice(-199), h.table], table: next, future: [], last: editKey }
        })
        onChange?.()
    }, [onChange])

    useImperativeHandle(ref, () => ({
        getText: () => serializeTable(tableRef.current),
        undo: () => { setHist((h) => (h.past.length ? { past: h.past.slice(0, -1), table: h.past[h.past.length - 1], future: [h.table, ...h.future], last: null } : h)); onChange?.() },
        redo: () => { setHist((h) => (h.future.length ? { past: [...h.past, h.table], table: h.future[0], future: h.future.slice(1), last: null } : h)); onChange?.() },
        check: () => null
    }), [onChange])

    const table = hist.table
    const width = Math.max(1, columnCount(table))
    const cols = useMemo(() => Array.from({ length: width }, (_, i) => i), [width])
    const rows = table.rows
    // row numbers in the order shown: the file's order, or a sort's view order
    const order = useMemo(() => (sortBy && sortBy.col < width
        ? sortedOrder(table, sortBy.col, sortBy.dir)
        : table.rows.slice(1).map((_, i) => i + 1)), [table, sortBy, width])
    const body = order.slice(0, SHOWN_ROWS)

    // asc → desc → the file's own order
    const onSort = (c) => setSortBy((s) => (s?.col !== c ? { col: c, dir: 'asc' } : s.dir === 'asc' ? { col: c, dir: 'desc' } : null))

    const cell = (r, c) => (
        <textarea
            className="fe-cell"
            rows={1}
            value={rows[r]?.[c]?.value ?? ''}
            aria-label={r === 0 ? `Header ${c + 1}` : `Row ${r}, column ${c + 1}`}
            onChange={(e) => commit(setCell(table, r, c, e.target.value), `${r}:${c}`)}
        />
    )

    return (
        <div className="fe-pane">
            <div className="fe-pane-head">
                <span className="fe-fact">{Math.max(0, rows.length - 1)} rows · {width} columns</span>
                <button type="button" className="fe-btn fe-btn--quiet" onClick={() => commit(addRow(table))}>+ Row</button>
            </div>
            <div className="fe-grid-wrap">
                <table className="fe-grid fe-grid--edit" data-testid="table-grid">
                    <thead>
                        <tr>
                            <th className="fe-rownum" scope="col"><span className="fe-eyebrow">#</span></th>
                            {cols.map((c) => (
                                <th key={c} scope="col">
                                    <div className="fe-headcell">
                                        {cell(0, c)}
                                        <button
                                            type="button"
                                            className="fe-sort"
                                            aria-pressed={sortBy?.col === c}
                                            aria-label={`Sort by column ${c + 1}`}
                                            title="Sort the view; the file keeps its order"
                                            onClick={() => onSort(c)}
                                        >{sortBy?.col === c ? (sortBy.dir === 'asc' ? '↑' : '↓') : '↕'}</button>
                                    </div>
                                </th>
                            ))}
                            <th aria-hidden="true" />
                        </tr>
                    </thead>
                    <tbody>
                        {body.map((r) => {
                            return (
                                <tr key={r}>
                                    <th className="fe-rownum" scope="row">{r}</th>
                                    {cols.map((c) => <td key={c}>{cell(r, c)}</td>)}
                                    <td><button type="button" className="fe-rowdel" aria-label={`Remove row ${r}`} onClick={() => commit(removeRow(table, r))}>×</button></td>
                                </tr>
                            )
                        })}
                    </tbody>
                </table>
                {rows.length - 1 > SHOWN_ROWS ? <p className="fe-note fe-empty">The first {SHOWN_ROWS} of {rows.length - 1} rows are shown; a save keeps every row.</p> : null}
            </div>
        </div>
    )
})
