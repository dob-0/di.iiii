// THE SOUND ON THE MAPPER — the show engine's bass, for a setting whose LFO
// wave is "Sound" (paramLfo.js). Hayfilm 2026-12-18: the deck's Sound box makes
// every clip follow the music, and the picture has to pump WITH the kick, so
// the following happens here, in the page that draws (/out, the desk), not
// through the document.
//
// deskBeat.js already holds the page's stream to the engine; it hands each
// 'audio' line's bass here (~30 Hz, 0..1, the engine's own auto gain). The
// level rises at once and falls over RELEASE_MS, read on the clock, so a frame
// never flickers on the raw meter. No sound for STALE_MS (no engine, a dead
// mic): the level reads 1, so the setting sits at its own value — the clip as
// it was set, as the light desk's sound layer gives the rig back to the scene.

export const RELEASE_MS = 250
export const STALE_MS = 1500

let peak = 0
let peakAt = 0
let heardAt = -Infinity

const clamp01 = (v) => Math.min(1, Math.max(0, Number(v) || 0))

// 0..1, the followed bass right now.
export const soundLevel = (now = Date.now()) => {
    if (now - heardAt > STALE_MS) return 1
    return Math.max(0, peak - ((now - peakAt) / RELEASE_MS))
}

export const hearSound = (bass, now = Date.now()) => {
    const v = clamp01(bass)
    const fresh = now - heardAt <= STALE_MS
    // A rise (or the first sound after a silence) takes the level at once; a
    // lower reading lets it keep falling.
    if (!fresh || v >= soundLevel(now)) {
        peak = v
        peakAt = now
    }
    heardAt = now
}

// For tests: no sound heard yet.
export const resetDeskSound = () => {
    peak = 0
    peakAt = 0
    heardAt = -Infinity
}
