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
        expect(detectTextFormat(raw)).toEqual({ bom: true, eol: '\n' })
        expect(toEditorText(raw)).toBe('{"a": 1}\n')
        expect(roundTrip(raw)).toBe(raw)
    })

    it('BOM and CRLF together', () => {
        const raw = '﻿a\r\nb\r\n'
        expect(roundTrip(raw, (t) => `${t}c\n`)).toBe('﻿a\r\nb\r\nc\r\n')
    })

    it('plain LF text is unchanged', () => {
        expect(roundTrip('a\nb\n')).toBe('a\nb\n')
        expect(detectTextFormat('one line')).toEqual({ bom: false, eol: '\n' })
    })

    it('mixed endings become the dominant one', () => {
        expect(detectTextFormat('a\r\nb\r\nc\n')).toEqual({ bom: false, eol: '\r\n' })
        expect(roundTrip('a\r\nb\r\nc\n')).toBe('a\r\nb\r\nc\r\n')
        expect(detectTextFormat('a\nb\nc\r\n').eol).toBe('\n')
    })
})
