// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'

const apiFetch = vi.fn()
vi.mock('../services/apiClient.js', async (importOriginal) => ({ ...(await importOriginal()), apiFetch: (...a) => apiFetch(...a) }))

import { readFileText, readPreviewText } from './filesApi.js'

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
