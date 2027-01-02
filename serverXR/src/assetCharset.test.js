// @vitest-environment node

import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { withTextCharset, isTextMime, fileIsUtf8, UTF8_CHECK_BYTES, utf8Answers } = require('./assetCharset.js')

// Real letters from the asset that showed mojibake on 2026-12-06: Armenian and
// an em dash, both outside ASCII.
const UTF8_TEXT = '# Բարև աշխարհ — notes\n'
// The same kind of letters in Latin-1 (é = 0xE9): valid windows-1252, not UTF-8.
const LATIN1_BYTES = Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a])

let tmpDir
const write = (name, bytes) => {
    const file = path.join(tmpDir, name)
    fs.writeFileSync(file, bytes)
    return { file, size: fs.statSync(file).size }
}

beforeEach(() => { tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asset-charset-')) })
afterEach(() => { fs.rmSync(tmpDir, { recursive: true, force: true }) })

describe('isTextMime', () => {
    it('knows every text kind an asset can be', () => {
        for (const mime of ['text/plain', 'text/markdown', 'text/csv', 'text/html', 'text/css', 'text/vtt',
            'application/json', 'application/ld+json', 'image/svg+xml', 'application/javascript', 'application/yaml']) {
            expect(isTextMime(mime), mime).toBe(true)
        }
    })

    it('leaves binary kinds alone', () => {
        for (const mime of ['image/png', 'video/mp4', 'application/pdf', 'model/gltf-binary', 'application/octet-stream', '', undefined]) {
            expect(isTextMime(mime), String(mime)).toBe(false)
        }
    })
})

describe('withTextCharset', () => {
    it('names utf-8 for every text kind whose bytes are UTF-8', () => {
        const { file } = write('a.md', UTF8_TEXT)
        for (const mime of ['text/plain', 'text/markdown', 'text/csv', 'application/json', 'image/svg+xml']) {
            expect(withTextCharset(mime, file)).toBe(`${mime}; charset=utf-8`)
        }
    })

    it('keeps a charset the uploader already named', () => {
        const { file } = write('a.txt', UTF8_TEXT)
        expect(withTextCharset('text/plain;charset=UTF-8', file)).toBe('text/plain;charset=UTF-8')
        expect(withTextCharset('text/plain; charset=iso-8859-1', file)).toBe('text/plain; charset=iso-8859-1')
    })

    it('does not relabel a Latin-1 file as utf-8 (it would turn letters into marks)', () => {
        const { file } = write('old.txt', LATIN1_BYTES)
        expect(withTextCharset('text/plain', file)).toBe('text/plain')
    })

    it('leaves a UTF-16 file (BOM) to the browser', () => {
        const { file } = write('u16.txt', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('hi—', 'utf16le')]))
        expect(withTextCharset('text/plain', file)).toBe('text/plain')
    })

    it('drops a stray ";" and leaves html/xml to the safety helpers', () => {
        const { file } = write('a.txt', UTF8_TEXT)
        expect(withTextCharset('text/plain;', file)).toBe('text/plain; charset=utf-8')
        for (const mime of ['text/html', 'text/xml', 'application/xml', 'application/xhtml+xml']) {
            expect(withTextCharset(mime, file), mime).toBe(mime)
        }
    })

    it('reads a file once, then answers from memory until the file changes', () => {
        const { file } = write('once.md', UTF8_TEXT)
        utf8Answers.clear()
        expect(withTextCharset('text/markdown', file)).toBe('text/markdown; charset=utf-8')
        expect(utf8Answers.size).toBe(1)
        expect(withTextCharset('text/markdown', file)).toBe('text/markdown; charset=utf-8')
        expect(utf8Answers.size).toBe(1)
        // Same path, new bytes (another size): asked again, answered right.
        fs.writeFileSync(file, Buffer.concat([Buffer.from(UTF8_TEXT), LATIN1_BYTES]))
        expect(withTextCharset('text/markdown', file, fs.statSync(file).size)).toBe('text/markdown')
    })

    it('treats an empty file as utf-8', () => {
        const { file } = write('empty.csv', '')
        expect(withTextCharset('text/csv', file)).toBe('text/csv; charset=utf-8')
    })

    it('never touches a binary type and never throws on a missing file', () => {
        const { file } = write('a.png', UTF8_TEXT)
        expect(withTextCharset('image/png', file)).toBe('image/png')
        expect(withTextCharset(undefined, file)).toBe(undefined)
        expect(withTextCharset('text/plain', path.join(tmpDir, 'gone'))).toBe('text/plain')
    })
})

describe('fileIsUtf8 on a file past the check size', () => {
    it('checks the first part, even when the cut splits a character', () => {
        // "—" is 3 bytes; place one so it straddles the check edge.
        const head = Buffer.alloc(UTF8_CHECK_BYTES - 1, 0x61)
        const { file, size } = write('big.md', Buffer.concat([head, Buffer.from('——tail')]))
        expect(size).toBeGreaterThan(UTF8_CHECK_BYTES)
        expect(fileIsUtf8(file, size)).toBe(true)
    })

    it('still says no when the first part is not UTF-8', () => {
        const head = Buffer.alloc(UTF8_CHECK_BYTES - 10, 0x61)
        const { file, size } = write('big.txt', Buffer.concat([head, LATIN1_BYTES, Buffer.alloc(100, 0x61)]))
        expect(fileIsUtf8(file, size)).toBe(false)
    })
})
