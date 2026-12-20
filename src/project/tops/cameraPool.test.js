import { describe, expect, it, vi } from 'vitest'
import { cameraPoolSize, FULL_HD_VIDEO, openSharedCamera, withFullHd } from './cameraPool.js'

const fakeMedia = () => {
    const opened = []
    const makeStream = (label) => {
        const tracks = [{ label, stopped: false, stop() { this.stopped = true } }]
        return { tracks, getTracks: () => tracks, clone: () => makeStream(label + '-clone') }
    }
    return { opened, getUserMedia: vi.fn(async () => { const s = makeStream('cam'); opened.push(s); return s }) }
}
const dev = (id) => ({ video: { deviceId: { exact: id } }, audio: false })

describe('one camera, one reader per page', () => {
    it('two openers of the same device open it once', async () => {
        const media = fakeMedia()
        const [a, b] = await Promise.all([openSharedCamera(media, dev('phone')), openSharedCamera(media, dev('phone'))])
        expect(media.getUserMedia).toHaveBeenCalledTimes(1)
        expect(a).not.toBe(b)
    })
    it('releases the device only when the last one stops', async () => {
        const media = fakeMedia()
        const a = await openSharedCamera(media, dev('phone2'))
        const b = await openSharedCamera(media, dev('phone2'))
        a.getTracks().forEach((t) => t.stop())
        expect(media.opened[0].tracks[0].stopped).toBe(false)
        b.getTracks().forEach((t) => t.stop())
        expect(media.opened[0].tracks[0].stopped).toBe(true)
        expect(cameraPoolSize()).toBe(1)
    })
    it('another device is opened separately; a failed open is not cached', async () => {
        const media = fakeMedia()
        await openSharedCamera(media, dev('a')); await openSharedCamera(media, dev('b'))
        expect(media.getUserMedia).toHaveBeenCalledTimes(2)
        const bad = { getUserMedia: vi.fn().mockRejectedValueOnce(new Error('busy')).mockResolvedValue({ getTracks: () => [], clone() { return this } }) }
        await expect(openSharedCamera(bad, dev('c'))).rejects.toThrow('busy')
        await openSharedCamera(bad, dev('c'))
        expect(bad.getUserMedia).toHaveBeenCalledTimes(2)
    })
    it('an ended stream is not served again: the retry opens the device afresh', async () => {
        const opened = []
        const makeStream = (isMaster = false) => {
            const track = { readyState: 'live', stopped: false, stop() { this.stopped = true } }
            const stream = { track, getTracks: () => [track], getVideoTracks: () => [track], clone: () => makeStream() }
            if (isMaster) opened.push(stream)
            return stream
        }
        const media = { getUserMedia: vi.fn(async () => makeStream(true)) }
        const first = await openSharedCamera(media, dev('dropping'))
        // the device drops: the capture ends, the view stops its clone and asks again
        opened[0].track.readyState = 'ended'
        first.getTracks().forEach((t) => t.stop())
        const second = await openSharedCamera(media, dev('dropping'))
        expect(media.getUserMedia).toHaveBeenCalledTimes(2)
        expect(second.getVideoTracks()[0].readyState).toBe('live')
        // another viewer still holding the dead clone stopping it must not stop the new capture
        first.getTracks().forEach((t) => t.stop())
        expect(opened[1].track.stopped).toBe(false)
    })
    it('asks the device for full HD, and the caller still wins', async () => {
        const media = fakeMedia()
        await openSharedCamera(media, dev('card'))
        expect(media.getUserMedia.mock.calls[0][0].video).toEqual({ ...FULL_HD_VIDEO, deviceId: { exact: 'card' } })
        await openSharedCamera(media, { video: { deviceId: { exact: 'card2' }, frameRate: { ideal: 30 } }, audio: false })
        expect(media.getUserMedia.mock.calls[1][0].video.frameRate).toEqual({ ideal: 30 })
        expect(media.getUserMedia.mock.calls[1][0].video.width).toEqual({ ideal: 1920 })
    })
    it('full HD means 1920x1080 at 60', () => {
        expect(FULL_HD_VIDEO).toEqual({ width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 60 } })
        expect(withFullHd({ deviceId: 'card', width: { ideal: 1280 } }).width).toEqual({ ideal: 1280 })
        expect(withFullHd({ deviceId: 'card' }).deviceId).toBe('card')
    })
    it('full HD for "any camera" and nothing when no video is asked', () => {
        expect(withFullHd(true)).toEqual(FULL_HD_VIDEO)
        expect(withFullHd(false)).toBe(false)
    })
})
