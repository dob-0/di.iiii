// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'

const apiFetch = vi.fn()
vi.mock('../services/apiClient.js', async (importOriginal) => ({ ...(await importOriginal()), apiFetch: (...a) => apiFetch(...a) }))

import { readFileText, readPreviewText, restoreFileVersion, saveFileText } from './filesApi.js'

const answer = (status, body, range) => ({ status, text: async () => body, headers: { get: (h) => (h.toLowerCase() === 'content-range' ? range : null) } })

afterEach(() => apiFetch.mockReset())

describe('readPreviewText — "cut" only when the file goes on', () => {
    it('a 206 holding the whole file is not cut', async () => {
        apiFetch.mockResolvedValue(answer(206, '# hi\n', 'bytes 0-4/5'))
        expect((await readPreviewText('s', 'a')).cut).toBe(false)
    })
    it('a 206 with more bytes behind it is cut', async () => {
        apiFetch.mockResolvedValue(answer(206, 'x'.repeat(10), 'bytes 0-65535/900000'))
        expect((await readPreviewText('s', 'a')).cut).toBe(true)
    })
})

describe('readFileText — a UTF-8 BOM is kept for the editor to put back', () => {
    it('keeps the BOM that response.text() would drop', async () => {
        const bytes = new Uint8Array([0xef, 0xbb, 0xbf, 0x7b, 0x7d])
        apiFetch.mockResolvedValue({ status: 200, arrayBuffer: async () => bytes.buffer, text: async () => '{}', headers: { get: () => null } })
        expect((await readFileText('s', 'a')).text).toBe('﻿{}')
    })
})

describe('readFileText — a file that is not UTF-8 says so', () => {
    const bytesAnswer = (bytes, status = 200, range = null) => ({ status, arrayBuffer: async () => new Uint8Array(bytes).buffer, headers: { get: (h) => (h.toLowerCase() === 'content-range' ? range : null) } })
    it('Latin-1 bytes: utf8 false (decoding them would put replacement characters in)', async () => {
        apiFetch.mockResolvedValue(bytesAnswer([0x63, 0x61, 0x66, 0xe9, 0x0a])) // "café\n" in Latin-1
        const read = await readFileText('s', 'a')
        expect(read.utf8).toBe(false)
        expect(read.text).toBe('caf\uFFFD\n')
    })
    it('UTF-8 bytes: utf8 true', async () => {
        apiFetch.mockResolvedValue(bytesAnswer([0x63, 0x61, 0x66, 0xc3, 0xa9, 0x0a]))
        expect(await readFileText('s', 'a')).toMatchObject({ text: 'café\n', utf8: true })
    })
    it('a preview cut inside a character is still UTF-8', async () => {
        apiFetch.mockResolvedValue(bytesAnswer([0x63, 0x61, 0x66, 0xc3], 206, 'bytes 0-3/6'))
        expect(await readPreviewText('s', 'a')).toMatchObject({ text: 'caf', utf8: true, cut: true })
    })
})

describe('saveFileText — ONE request: the bytes, the name and the base together', () => {
    it('posts one multipart form to /files/save, nothing to /assets', async () => {
        apiFetch.mockResolvedValue({ saved: true, file: { name: 'n.md', versions: [] } })
        await saveFileText('demo', 'n.md', '# hi\n', 'abc')
        expect(apiFetch).toHaveBeenCalledTimes(1)
        const [url, init] = apiFetch.mock.calls[0]
        expect(url).toBe('/api/spaces/demo/files/save')
        expect(init.method).toBe('POST')
        expect(init.body).toBeInstanceOf(FormData)
        expect(init.body.get('name')).toBe('n.md')
        expect(init.body.get('base')).toBe('abc')
        const file = init.body.get('file')
        expect(file.type).toBe('text/plain')
        expect(await file.text()).toBe('# hi\n')
    })
    it('a new file sends no base; a restore is its own call', async () => {
        apiFetch.mockResolvedValue({})
        await saveFileText('demo', 'new.json', '{}', null)
        expect(apiFetch.mock.calls[0][1].body.get('base')).toBeNull()
        expect(apiFetch.mock.calls[0][1].body.get('file').type).toBe('application/json')
        await restoreFileVersion('demo', 'new.json', 'old', 'cur')
        expect(apiFetch.mock.calls[1]).toEqual(['/api/spaces/demo/files/versions', { method: 'POST', body: { name: 'new.json', assetId: 'old', base: 'cur' } }])
    })
})
