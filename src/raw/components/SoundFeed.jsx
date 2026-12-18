import { useEffect, useRef } from 'react'
import { ENGINE_URL } from '../../map/deskBeat.js'

// The show engine's ears in the graph — no window, one per Sound node
// (Hayfilm 2026-12-18: "the sound analyse and visuals and lights, blackout").
// The studio engine (studio-show/engine.cjs, :4790) already listens to the
// room's mic: it finds the tempo, the bass and the drops and sends them on its
// stream. This feed only READS that stream; it never writes to the engine.
//
// - Bass: the bass, rising at once on a kick and falling over RELEASE_MS,
//   between Lowest and 1 — what a light group or a level follows without ever
//   going dark. While no sound comes (no engine, a dead mic) it is 1: the
//   lights and the screen sit at their own levels.
// - Look: 1..Looks, the next one at each drop (after the last, the first
//   again). It starts at the look this deck last played (kept in the
//   browser), once the engine is heard — never before, so opening the deck
//   with no engine moves nothing.
// - Sound: for a Clip node — the screen follows the bass itself, in the page
//   that draws, so the picture pumps with the kick (paramLfo.js wave 'sound').
export const RELEASE_MS = 250
export const STALE_MS = 1500
// Not 'visual' (the engine's projection windows) nor 'desk' (its laser desk).
const ROLE = 'deck'
const STEP = 0.01

export const lookKey = (nodeId) => `di.sound.look.${nodeId}`
export const nextLook = (look, looks) => (Math.max(1, Math.round(look)) % looks) + 1

const clamp01 = (v) => Math.min(1, Math.max(0, Number(v) || 0))
const looksOf = (value) => {
    const n = Math.round(Number(value))
    return Number.isFinite(n) && n >= 1 ? Math.min(64, n) : 8
}
const lowestOf = (value) => {
    const n = Number(value)
    return Number.isFinite(n) ? clamp01(n) : 0.4
}

const readLook = (storage, nodeId, looks) => {
    try {
        const n = Math.round(Number(storage?.getItem(lookKey(nodeId))))
        return n >= 1 && n <= looks ? n : 1
    } catch {
        return 1
    }
}
const keepLook = (storage, nodeId, look) => {
    try { storage?.setItem(lookKey(nodeId), String(look)) } catch { /* private mode: the deck starts on 1 */ }
}

export default function SoundFeed({
    node,
    onLiveOutput,
    engine = ENGINE_URL,
    EventSourceImpl = globalThis.EventSource,
    clock = Date.now,
    storage = globalThis.localStorage,
    timers = globalThis,
}) {
    const looks = looksOf(node.values?.looks)
    const lowest = lowestOf(node.values?.lowest)
    const outRef = useRef(onLiveOutput)
    useEffect(() => { outRef.current = onLiveOutput }, [onLiveOutput])

    useEffect(() => {
        const id = node.id
        const put = (port, value) => outRef.current?.(id, port, value)
        const where = String(engine).replace(/^https?:\/\//, '')
        put('sound', { band: 'bass', lowest })
        if (typeof EventSourceImpl !== 'function') {
            put('status', 'This browser cannot listen to the engine')
            return () => put('sound', null)
        }

        let look = readLook(storage, id, looks)
        let drops = 0
        let bpm = null
        let heard = false
        let heardAt = -Infinity
        let peak = 0
        let peakAt = 0
        let bass = null
        let quiet = true

        const say = (text) => put('status', text)
        const sayListening = () => say(`Listening · ${bpm ? `${Math.round(bpm)} BPM · ` : ''}look ${look} · ${drops} drop${drops === 1 ? '' : 's'}`)
        const putBass = (value) => {
            // Every 0.01, and the ends exactly, so a light lands on its top and its floor.
            if (bass !== null && (value === bass || (Math.abs(value - bass) < STEP && value !== 1 && value !== lowest))) return
            bass = value
            put('bass', Math.round(value * 1000) / 1000)
        }
        const hearBpm = (clockMessage) => {
            const next = Number(clockMessage?.bpm)
            if (!Number.isFinite(next) || next <= 0) return
            const shown = Math.round(next * 10) / 10
            if (shown === bpm) return
            const wholeChanged = Math.round(shown) !== Math.round(bpm ?? 0)
            bpm = shown
            put('bpm', shown)
            if (heard && wholeChanged) sayListening()
        }

        say(`Looking for the sound engine on ${where}…`)
        const source = new EventSourceImpl(`${engine}/events?role=${ROLE}`)
        source.onmessage = (event) => {
            const data = String(event?.data || '')
            let message
            try { message = JSON.parse(data) } catch { return }
            const now = clock()
            if (message.type === 'audio') {
                const v = clamp01(message.bands?.bass)
                const level = now - heardAt > STALE_MS ? 0 : Math.max(0, peak - ((now - peakAt) / RELEASE_MS))
                if (quiet || v >= level) { peak = v; peakAt = now }
                heardAt = now
                if (quiet) { quiet = false; if (heard) sayListening() }
                const env = Math.max(0, peak - ((now - peakAt) / RELEASE_MS))
                putBass(lowest + ((1 - lowest) * env))
                return
            }
            if (message.type === 'hello') {
                hearBpm(message.clock)
                if (!heard) {
                    heard = true
                    put('look', look)
                    put('drops', drops)
                }
                sayListening()
                return
            }
            if (message.type === 'clock') { hearBpm(message); return }
            if (message.type === 'drop' && heard) {
                look = nextLook(look, looks)
                drops += 1
                keepLook(storage, id, look)
                put('look', look)
                put('drops', drops)
                sayListening()
            }
        }
        source.onerror = () => {
            // EventSource tries again by itself (the engine asks for 1 s).
            say(`The sound engine on ${where} is not answering`)
        }
        // No sound for STALE_MS: everything that follows the bass sits at its own level.
        const watch = timers.setInterval(() => {
            if (quiet || clock() - heardAt <= STALE_MS) return
            quiet = true
            putBass(1)
            if (heard) say(`No sound heard · look ${look}`)
        }, 500)

        return () => {
            timers.clearInterval(watch)
            source.close()
            for (const port of ['bass', 'look', 'drops', 'bpm', 'sound', 'status']) put(port, null)
        }
    }, [node.id, engine, EventSourceImpl, clock, storage, timers, looks, lowest])

    return null
}
