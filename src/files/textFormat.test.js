import { describe, expect, it } from 'vitest'
import { detectTextFormat, toEditorText, toFileText } from './textFormat.js'

const roundTrip = (raw, edit = (t) => t) => {
    const format = detectTextFormat(raw)
    return toFileText(edit(toEditorText(raw)), format)
}

describe('textFormat — a save keeps the file\'s line ending and BOM', () => {
    it('CRLF file: the editor sees \\n, the save writes \\r\\n back', () => {
        const raw = 'name,count\r\npear,3\r\n'
        expect(toEditorText(raw)).toBe('name,count\npear,3\n')
        expect(roundTrip(raw)).toBe(raw)
        expect(roundTrip(raw, (t) => t.replace('3', '4'))).toBe('name,count\r\npear,4\r\n')
    })

    it('a UTF-8 BOM survives the round trip and is not in the editor text', () => {
        const raw = '﻿{"a": 1}\n'
        expect(detectTextFormat(raw)).toMatchObject({ bom: true, eol: '\n' })
        expect(toEditorText(raw)).toBe('{"a": 1}\n')
        expect(roundTrip(raw)).toBe(raw)
    })

    it('BOM and CRLF together', () => {
        const raw = '﻿a\r\nb\r\n'
        expect(roundTrip(raw, (t) => `${t}c\n`)).toBe('﻿a\r\nb\r\nc\r\n')
    })

    it('plain LF text is unchanged', () => {
        expect(roundTrip('a\nb\n')).toBe('a\nb\n')
        expect(detectTextFormat('one line')).toMatchObject({ bom: false, eol: '\n' })
    })

    it('counts every ending, blank lines too ("\\n\\n\\n" is 3)', () => {
        expect(detectTextFormat('\n\n\n').lines.filter((l) => l.end === '\n')).toHaveLength(3)
        // 3 bare \n against 2 \r\n: \n is dominant (the old count said 2 against 2)
        expect(detectTextFormat('a\r\nb\r\n\n\n\n').eol).toBe('\n')
        expect(detectTextFormat('a\r\nb\r\nc\n').eol).toBe('\r\n')
        expect(detectTextFormat('a\nb\nc\r\n').eol).toBe('\n')
        expect(detectTextFormat('a\rb\rc\n').eol).toBe('\r')
    })

    it('mixed endings: an unchanged file is byte for byte the same', () => {
        for (const raw of ['a\r\nb\nc\r\n', 'a\nb\r\n\r\n\nc', 'x\ry\r\nz\n', '\n\n\n', '']) {
            expect(roundTrip(raw)).toBe(raw)
        }
    })

    it('mixed endings: untouched lines keep their own ending, changed and new lines take the dominant one', () => {
        const raw = 'one\r\ntwo\nthree\r\nfour\r\n'
        expect(roundTrip(raw, (t) => t.replace('three', 'THREE'))).toBe('one\r\ntwo\nTHREE\r\nfour\r\n')
        expect(roundTrip(raw, (t) => t.replace('two\n', 'two\nnew\n'))).toBe('one\r\ntwo\nnew\r\nthree\r\nfour\r\n')
        expect(roundTrip(raw, (t) => t.replace('one\n', ''))).toBe('two\nthree\r\nfour\r\n')
        // an edit in the middle of a longer file: the lines around it are matched both ways
        const many = 'h\r\n' + Array.from({ length: 50 }, (_, i) => `r${i}${i % 7 ? '\r\n' : '\n'}`).join('')
        const edited = roundTrip(many, (t) => t.replace('r20\n', 'r20 changed\nextra\n').replace('r40\n', ''))
        expect(edited).toBe(many.replace('r20\r\n', 'r20 changed\r\nextra\r\n').replace('r40\r\n', ''))
    })

    it('a bare \\n inside a quoted CSV cell of a \\r\\n file stays a bare \\n when another row changes', () => {
        const raw = 'name,note\r\npear,"two\nlines"\r\napple,3\r\n'
        expect(roundTrip(raw, (t) => t.replace('apple,3', 'apple,4'))).toBe('name,note\r\npear,"two\nlines"\r\napple,4\r\n')
    })
})
