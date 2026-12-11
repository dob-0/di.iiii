import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, waitFor } from '@testing-library/react'
import { StrictMode } from 'react'

// ONE NDI PICTURE = ONE <img>, AND IT LETS GO WHEN IT GOES (2026-12-11).
//
// Typing a source name re-pointed ONE <img> at "p", "po", "pon"… in Chrome. The
// receiver kept "p" (a 1080p stream nobody showed), the new address was never
// asked for, and the wall stayed black; the studio desk had collected four of
// them. The guard: a new name is a NEW element, the old one is pointed at a
// blank pixel (that is what makes Chrome close the connection), and the
// address survives StrictMode's mount → cleanup → mount (the dev desk), which
// the first version of this fix did not (blank pixel, black wall).
vi.mock('./ndiLink.js', () => ({
    NDI_NOT_HERE: 'this di.iiii cannot receive NDI',
    ndiStreamUrl: ({ name, maxWidth }) => `http://wall.test/ndi/in.mjpg?name=${encodeURIComponent(name)}&w=${maxWidth}`,
    ndiTrouble: vi.fn()
}))
vi.mock('../services/apiClient.js', async (importOriginal) => ({
    ...(await importOriginal()),
    apiBaseUrl: 'https://di-studio.xyz/serverXR'
}))

import MapSourceView from './MapSourceView.jsx'
import { ndiTrouble } from './ndiLink.js'
import { isDefaultNdiName, shortNdiName } from './MapScreenParts.jsx'
import { normalizeMappingSurface } from '../shared/projectSchema.js'

const surface = (ref) => normalizeMappingSurface({ id: 'n1', name: 'wall', resolution: [1920, 1080], source: { kind: 'ndi', ref } })
const streamOf = (img) => img.getAttribute('src') || ''
const BLANK = /^data:image\/gif/

beforeEach(() => {
    ndiTrouble.mockReset()
    ndiTrouble.mockResolvedValue({ ready: true, settled: false, detail: 'looking…' })
})
afterEach(() => { vi.useRealTimers() })

describe('an NDI picture and its stream', () => {
    it('asks for the stream under StrictMode, not the blank pixel', async () => {
        const { container } = render(<StrictMode><MapSourceView surface={surface('PONYO (Arena - Composition)')} label="wall" /></StrictMode>)
        await waitFor(() => expect(container.querySelector('img')).toBeTruthy())
        const img = container.querySelector('img')
        expect(streamOf(img)).toMatch(/name=PONYO%20\(Arena%20-%20Composition\)&w=1920$/)
    })

    it('gives a new name a new element and blanks the old one', async () => {
        const { container, rerender } = render(<MapSourceView surface={surface('p')} label="wall" />)
        await waitFor(() => expect(container.querySelector('img')).toBeTruthy())
        const first = container.querySelector('img')
        expect(streamOf(first)).toMatch(/name=p&/)
        rerender(<MapSourceView surface={surface('ponyo')} label="wall" />)
        await waitFor(() => expect(streamOf(container.querySelector('img'))).toMatch(/name=ponyo&/))
        const second = container.querySelector('img')
        expect(second).not.toBe(first)
        expect(streamOf(first)).toMatch(BLANK)
        expect(container.querySelectorAll('img')).toHaveLength(1)
    })

    it('blanks the stream when the picture leaves the wall', async () => {
        const { container, unmount } = render(<MapSourceView surface={surface('ponyo')} label="wall" />)
        await waitFor(() => expect(container.querySelector('img')).toBeTruthy())
        const img = container.querySelector('img')
        unmount()
        expect(streamOf(img)).toMatch(BLANK)
    })
})

// THE WARM PICTURE: switching away and back within a minute hands back the same
// element (same connection, a frame already on it), no probe, and tells the
// crossfade it is ready at once. jsdom never decodes, so a frame is faked by
// giving the element a naturalWidth.
const giveFrame = (img) => { Object.defineProperty(img, 'naturalWidth', { configurable: true, value: 1920 }); img.dispatchEvent(new Event('load')) }

describe('a warm NDI picture', () => {
    it('is handed back, still streaming, when the clip comes back', async () => {
        const first = render(<MapSourceView surface={surface('warm-a')} label="wall" />)
        await waitFor(() => expect(first.container.querySelector('img')).toBeTruthy())
        const img = first.container.querySelector('img')
        giveFrame(img)
        first.unmount()
        expect(streamOf(img)).toMatch(/name=warm-a&/) // kept, not blanked
        expect(img.isConnected).toBe(true)
        ndiTrouble.mockClear()
        const onReady = vi.fn()
        const again = render(<MapSourceView surface={surface('warm-a')} label="wall" onReady={onReady} />)
        expect(again.container.querySelector('img')).toBe(img)
        expect(onReady).toHaveBeenCalled()
        expect(again.queryByText('looking…')).toBeNull()
        expect(ndiTrouble).not.toHaveBeenCalled()
        again.unmount()
    })

    it('keeps one at most, and closes it after a minute', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true })
        const one = render(<MapSourceView surface={surface('warm-b')} label="wall" />)
        await waitFor(() => expect(one.container.querySelector('img')).toBeTruthy())
        const b = one.container.querySelector('img'); giveFrame(b); one.unmount()
        const two = render(<MapSourceView surface={surface('warm-c')} label="wall" />)
        await waitFor(() => expect(two.container.querySelector('img')).toBeTruthy())
        const c = two.container.querySelector('img'); giveFrame(c); two.unmount()
        expect(streamOf(b)).toMatch(BLANK) // pushed out by the newer one
        expect(streamOf(c)).toMatch(/name=warm-c&/)
        vi.advanceTimersByTime(61000)
        expect(streamOf(c)).toMatch(BLANK)
        expect(c.isConnected).toBe(false)
    })
})

describe('naming a clip after the NDI source picked for it', () => {
    it('keeps what is in the brackets: the machine is in the list', () => {
        expect(shortNdiName('PONYO (Arena - Composition)')).toBe('Arena - Composition')
        expect(shortNdiName('td_out')).toBe('td_out')
        expect(shortNdiName('')).toBe('NDI')
    })
    it('renames only a clip still called what "+ Add" called it', () => {
        expect(isDefaultNdiName('NDI')).toBe(true)
        expect(isDefaultNdiName('NDI 2')).toBe(true)
        expect(isDefaultNdiName('Resolume main')).toBe(false)
    })
})
