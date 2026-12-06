// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'

const apiFetch = vi.fn()
vi.mock('../services/apiClient.js', async (importOriginal) => ({ ...(await importOriginal()), apiFetch: (...a) => apiFetch(...a) }))

import { readPreviewText } from './filesApi.js'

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
