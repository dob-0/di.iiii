import { describe, expect, it } from 'vitest'
import { addRow, columnCount, delimiterFor, parseTable, removeRow, serializeTable, setCell, sortRows } from './tableText.js'

// The grid editor's promise: a table you open and do not touch is written back
// byte for byte, and only the cells you change are rewritten.
const roundTrip = (text, delimiter) => serializeTable(parseTable(text, delimiter))

describe('tableText: exact round-trip', () => {
    it.each([
        ['plain tsv with trailing newline', 'name\tsize\nalpha\t3\nbeta\t10\n', '\t'],
        ['tsv without trailing newline', 'a\tb\nc\td', '\t'],
        ['csv with CRLF', 'a,b\r\n1,2\r\n', ','],
        ['csv with quoted delimiter, quote and newline', 'id,text\n1,"a, b"\n2,"say ""hi"""\n3,"line\nbreak"\n', ','],
        ['quotes that did not need to be there stay', '"a","b"\n"1","2"\n', ','],
        ['empty cells and ragged rows', 'a,,c\n,\nx\n', ','],
        ['blank lines in the middle and at the end', 'a\tb\n\nc\td\n\n', '\t'],
        ['a byte-order mark', '﻿a,b\n1,2\n', ','],
        ['unicode', 'город\tքաղաք\n東京\t🙂\n', '\t'],
        ['an unclosed quote', 'a,"b\nc,d\n', ','],
        ['only a newline', '\n', ','],
        ['empty file', '', ',']
    ])('%s', (_label, text, delimiter) => {
        expect(roundTrip(text, delimiter)).toBe(text)
    })

    it('reads quoted values', () => {
        const table = parseTable('id,text\n1,"a, ""b"""\n', ',')
        expect(table.rows[1][1].value).toBe('a, "b"')
    })

    it('picks the delimiter from the name', () => {
        expect(delimiterFor('x.tsv')).toBe('\t')
        expect(delimiterFor('x.CSV')).toBe(',')
    })
})

describe('tableText: edits rewrite only what changed', () => {
    it('an edited cell is quoted only when it must be; the others keep their bytes', () => {
        const text = '"a","b"\n"1","2"\n'
        const table = setCell(parseTable(text, ','), 1, 1, 'x, y')
        expect(serializeTable(table)).toBe('"a","b"\n"1","x, y"\n')
        const plain = setCell(parseTable(text, ','), 1, 1, 'z')
        expect(serializeTable(plain)).toBe('"a","b"\n"1",z\n')
    })

    it('writing the same value back changes nothing', () => {
        const text = '"a",b\n'
        const table = parseTable(text, ',')
        expect(serializeTable(setCell(table, 0, 0, 'a'))).toBe(text)
    })

    it('a tab inside a tsv cell is quoted; a quote is doubled', () => {
        const table = setCell(parseTable('a\tb\n', '\t'), 0, 0, 'he said "x"\there')
        expect(serializeTable(table)).toBe('"he said ""x""\there"\tb\n')
        expect(parseTable(serializeTable(table), '\t').rows[0][0].value).toBe('he said "x"\there')
    })

    it('adds and removes rows with the table width', () => {
        let table = parseTable('a,b,c\n1,2,3\n', ',')
        table = addRow(table)
        expect(columnCount(table)).toBe(3)
        expect(serializeTable(table)).toBe('a,b,c\n1,2,3\n,,\n')
        table = removeRow(table, 1)
        expect(serializeTable(table)).toBe('a,b,c\n,,\n')
    })

    it('a new row in an empty file gets a line ending', () => {
        const table = setCell(addRow(parseTable('', ',')), 0, 0, 'x')
        expect(serializeTable(table)).toBe('x\n')
    })
})

describe('tableText: sort', () => {
    const text = 'name\tsize\nbeta\t10\nalpha\t9\ngamma\t\ndelta\t100\n'

    it('numbers as numbers, header stays, empty last', () => {
        const sorted = sortRows(parseTable(text, '\t'), 1, 'asc')
        expect(serializeTable(sorted)).toBe('name\tsize\nalpha\t9\nbeta\t10\ndelta\t100\ngamma\t\n')
        const desc = sortRows(parseTable(text, '\t'), 1, 'desc')
        expect(desc.rows.map((r) => r[0].value)).toEqual(['name', 'delta', 'beta', 'alpha', 'gamma'])
    })

    it('words with numbers inside sort naturally and stay stable', () => {
        const t = parseTable('f\nitem 10\nItem 2\nitem 2\n', ',')
        expect(sortRows(t, 0).rows.map((r) => r[0].value)).toEqual(['f', 'Item 2', 'item 2', 'item 10'])
    })
})
