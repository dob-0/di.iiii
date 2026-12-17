// ONE NDI® PICTURE, READ BY US RATHER THAN BY AN <img>.
//
// The server hands an NDI source over as multipart/x-mixed-replace, one JPEG
// after another (serverXR/src/routes/ndiRoutes.js). An <img> can show that, and
// until 2026-12-11 that is what the wall did. An <img> also cannot say that a
// frame arrived, that the picture stopped, or that it is done with the
// connection, and it draws in one place only. On the studio desk that came out
// as: a stream each for Preview, Output and the wall (three decodes of the same
// 1080p60, three of the six connections a page gets), streams that stayed open
// after the clip had gone, "looking for it…" in letters a metre high on the
// projector while a connection was waited for, and none of the desk's effects
// on a live picture.
//
// So the page reads the stream itself. Each JPEG is decoded off the main thread
// (createImageBitmap) and handed on as a bitmap, the same thing an HTML clip's
// frames are, so the media rack (mediaRack.js) holds ONE feed per source and
// page, and every slice, monitor and effect draws from it.
//
//   latest wins   a frame that arrives while the decoders are busy replaces the
//                 one waiting: the wall shows the present, never a queue.
//   never blank   a feed that drops keeps its last picture (the rack's texture
//                 stays) and asks again, 0.2 s to 2 s apart, for as long as
//                 somebody holds it.
//   resting       a feed nobody shows right now keeps its connection but
//                 decodes only twice a second: switching back is instant and
//                 costs almost nothing meanwhile.
//   stop()        aborts the request. The connection is closed, not hoped for.

const RETRY_MS = [200, 400, 800, 1500, 2000]
// No first frame, or none since: say so (to the desk, never to the wall).
const QUIET_AFTER_MS = 2500
// A connection that has said nothing for this long is asked for again: a
// server that slept or a socket that died without saying so.
const REASK_AFTER_MS = 12000
const RESTING_EVERY_MS = 500
const MAX_DECODES = 2
const HEAD_LIMIT = 4096
const BODY_LIMIT = 32 * 1024 * 1024

/**
 * Cuts a multipart stream into its parts, whatever sizes it arrives in.
 * push(Uint8Array) calls onPart(Uint8Array) once per whole part. The length is
 * the part's own Content-Length; a part without one ends the stream (throws).
 */
export function createPartReader(onPart) {
    let head = ''
    let body = null
    let filled = 0
    return (chunk) => {
        let at = 0
        while (at < chunk.length) {
            if (body) {
                const take = Math.min(body.length - filled, chunk.length - at)
                body.set(chunk.subarray(at, at + take), filled)
                filled += take
                at += take
                if (filled === body.length) { const whole = body; body = null; filled = 0; onPart(whole) }
                continue
            }
            // Header bytes are ASCII and few: read up to the blank line.
            head += String.fromCharCode(chunk[at])
            at += 1
            if (!head.endsWith('\r\n\r\n')) {
                if (head.length > HEAD_LIMIT) throw new Error('not a picture stream')
                continue
            }
            const length = Number(/content-length:\s*(\d+)/i.exec(head)?.[1])
            head = ''
            if (!Number.isFinite(length) || length <= 0 || length > BODY_LIMIT) throw new Error('a picture without a size')
            body = new Uint8Array(length)
        }
    }
}

const decodeJpeg = (bytes) => createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }))

/**
 * @param {object} options
 * @param {string} options.url                    the in.mjpg address
 * @param {(bitmap: ImageBitmap) => void} options.onFrame   takes the bitmap over (and closes it)
 * @param {(state: 'starting'|'live'|'quiet'|'lost'|'none') => void} [options.onState]
 *        quiet  connected, but no picture is coming (the sender is off)
 *        lost   the server is not answering; asking again
 *        none   this server has no NDI at all (hosted): it stopped asking
 */
export function createNdiFeed({
    url, onFrame, onState = () => {},
    fetchImpl = (...args) => fetch(...args), decode = decodeJpeg,
    retryMs = RETRY_MS, quietAfterMs = QUIET_AFTER_MS, reaskAfterMs = REASK_AFTER_MS, restingEveryMs = RESTING_EVERY_MS
}) {
    let stopped = false
    let state = 'starting'
    let failures = 0
    let controller = null
    let retryTimer = null
    let quietTimer = null
    let lastPartAt = 0
    let resting = false
    let restedAt = 0
    // Decoding: at most two at once, and whatever came last waits its turn.
    let decoding = 0
    let waiting = null
    let sequence = 0
    let shown = 0

    const say = (next) => { if (next !== state) { state = next; onState(next) } }

    const draw = async (bytes) => {
        decoding += 1
        sequence += 1
        const mine = sequence
        try {
            const bitmap = await decode(bytes)
            // A slower decode of an older frame finished after a newer one.
            if (stopped || mine < shown) bitmap.close?.()
            else { shown = mine; onFrame(bitmap) }
        } catch { /* one broken JPEG: the next one is 16 ms away */ }
        decoding -= 1
        if (waiting && !stopped) { const next = waiting; waiting = null; void draw(next) }
    }
    const take = (bytes) => {
        lastPartAt = Date.now()
        failures = 0
        say('live')
        if (resting && lastPartAt - restedAt < restingEveryMs) { waiting = null; return }
        restedAt = lastPartAt
        if (decoding >= MAX_DECODES) { waiting = bytes; return }
        void draw(bytes)
    }

    const watch = () => {
        clearInterval(quietTimer)
        const since = Date.now()
        quietTimer = setInterval(() => {
            const silent = Date.now() - Math.max(since, lastPartAt)
            if (silent > quietAfterMs && (state === 'live' || state === 'starting' || state === 'lost')) say('quiet')
            if (silent > reaskAfterMs) controller?.abort()
        }, Math.max(20, Math.min(500, quietAfterMs / 4)))
    }

    const connect = async () => {
        if (stopped) return
        controller = new AbortController()
        const mine = controller
        try {
            const response = await fetchImpl(url, { signal: mine.signal, cache: 'no-store' })
            const type = response?.headers?.get?.('content-type') || ''
            if (response?.status === 404 || (response?.ok && !/^multipart\//i.test(type))) {
                // A server with no NDI lane answers 404, a hosted one its own page.
                say('none')
                stopped = true
                mine.abort()
                return
            }
            if (!response?.ok || !response.body) throw new Error(`ndi ${response?.status}`)
            watch()
            const reader = response.body.getReader()
            const push = createPartReader(take)
            for (;;) {
                const { done, value } = await reader.read()
                if (done || stopped) break
                push(value)
            }
        } catch { /* dropped, refused, aborted: asked again below */ }
        clearInterval(quietTimer)
        mine.abort()
        if (stopped) return
        if (state !== 'quiet') say('lost')
        retryTimer = setTimeout(connect, retryMs[Math.min(failures, retryMs.length - 1)])
        failures += 1
    }
    void connect()

    return {
        get state() { return state },
        /** Nobody shows it for now: keep it warm without decoding every frame. */
        rest(on) { resting = Boolean(on); if (!resting) restedAt = 0 },
        stop() {
            if (stopped && !controller) return
            stopped = true
            clearTimeout(retryTimer)
            clearInterval(quietTimer)
            waiting = null
            controller?.abort()
            controller = null
        }
    }
}
