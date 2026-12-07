// ONE CANVAS PER STAGE (2026-12-04).
//
// A stage's slices (MapMeshLayer.jsx) used to each draw their own canvas:
// per slice, per frame, a WebGL draw, a snapshot of it and a 2D copy. With
// the bar's sixteen cubes that was ~5600 GPU flushes a second, Chrome's GPU
// thread sat at 97%, and the wall showed a 120 fps visual at ~60 (12-04:
// "mapping desk is laggy"). This hands the whole stage to the
// renderer's drawStage instead: one picture, one copy, per frame.
//
// It is only a faster way to paint the SAME thing, so it is used only when
// nothing on the stage needs CSS: the stage says whether every surface is a
// mesh with a plain look (MapStage.jsx `eligible`), and each frame this checks
// that no crossfade is mid-way — one shown layer per surface, nothing leaving.
// Otherwise every slice draws itself exactly as before. Switching either way
// happens inside one animation frame (the side switched to is drawn before the
// other is hidden), and both sides draw from the same rack textures, so
// nothing restarts or blinks.
//
// A member (one slice) gives:
//   order()           its surface's place in the mapping (later = in front)
//   phase()           its crossfade layer's phase: 'loading' | 'entering' | 'shown' | 'leaving'
//   prepare(force)    its draw item if it changed since it last drew, or (force)
//                     in any case; null when it cannot draw
//   frame()           draw itself, slice by slice (the old path)
//   invalidate()      draw again next time
//   canvas            its own canvas element (hidden while the stage draws)
// An item carries done(), called once the stage has drawn it.
//
// Off switch, for comparing: localStorage 'di.map.oneCanvas' = 'off'.

const readOff = () => {
    try { return globalThis.localStorage?.getItem('di.map.oneCanvas') === 'off' } catch { return false }
}

// A slice canvas is shown by dropping the inline value; the stage canvas
// must say 'visible', its stylesheet keeps it hidden until it has drawn.
const setShown = (element, on, shownValue = '') => {
    if (!element) return
    const value = on ? shownValue : 'hidden'
    if (element.style.visibility !== value) element.style.visibility = value
}

const byOrder = (a, b) => (a.order() - b.order()) || (a.seq - b.seq)

// Can this list be drawn as one picture? Loading layers wait unseen (skipped);
// a leaving layer, or two shown layers on one surface, means a crossfade the
// CSS is running.
export const batchable = (members) => {
    const seen = new Set()
    for (const member of members) {
        const phase = member.phase()
        if (phase === 'loading') continue
        if (phase !== 'shown') return false
        const order = member.order()
        if (seen.has(order)) return false
        seen.add(order)
    }
    return true
}

// A surface's own opacity fades by CSS (MapStage: transitionDuration = the
// mapping's fade). The painter draws the slice at its stored opacity, so the
// moment a surface reaches 1 it would jump the rest of that fade. A change of
// any surface's opacity therefore holds the slices for the fade + 60 ms (as
// MapCrossfade's 'entering'). update() takes the surfaces as they are now and
// says how many ms the hold still has to run (0 = none).
export const FADE_HOLD_EXTRA_MS = 60
export function createFadeHold() {
    let seen = null
    let until = 0
    return {
        update(surfaces, fade, now) {
            const next = new Map()
            ;(surfaces || []).forEach((surface) => {
                const value = surface.opacity ?? 1
                if (seen && seen.has(surface.id) && seen.get(surface.id) !== value && fade > 0) {
                    until = Math.max(until, now + (fade * 1000) + FADE_HOLD_EXTRA_MS)
                }
                next.set(surface.id, value)
            })
            seen = next
            return Math.max(0, until - now)
        }
    }
}

export function createStageBatch({ renderer, off = readOff(), pixelRatio = () => Math.min(2, globalThis.devicePixelRatio || 1) } = {}) {
    const members = new Set()
    let seq = 0
    let canvas = null
    let context = null
    let size = { width: 0, height: 0 }
    let eligible = false
    let mode = 'slices'
    let dirty = true

    const toSlices = (list) => {
        list.forEach((member) => { member.invalidate(); member.frame() })
        list.forEach((member) => setShown(member.canvas, true))
        setShown(canvas, false, 'visible')
        mode = 'slices'
    }

    const drawStage = (list) => {
        const entering = mode !== 'stage'
        const shown = list.filter((member) => member.phase() !== 'loading')
        const checks = shown.map((member) => member.prepare(false))
        if (!entering && !dirty && !checks.some(Boolean)) return true
        const items = shown.map((member, index) => checks[index] || member.prepare(true)).filter(Boolean)
        const ratio = pixelRatio()
        const width = Math.max(1, Math.round(size.width * ratio))
        const height = Math.max(1, Math.round(size.height * ratio))
        if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height }
        if (!renderer.drawStage({ target: context, width, height, items })) return false
        items.forEach((item) => item.done?.())
        dirty = false
        if (entering) {
            setShown(canvas, true, 'visible')
            list.forEach((member) => setShown(member.canvas, false))
            mode = 'stage'
        }
        return true
    }

    const layer = {
        frame() {
            const list = [...members].sort(byOrder)
            const can = !off && eligible && Boolean(context) && size.width > 0 && size.height > 0
                && typeof renderer?.drawStage === 'function' && batchable(list)
            if (can && drawStage(list)) return
            if (mode === 'stage') toSlices(list)
            else list.forEach((member) => member.frame())
        },
        invalidate() {
            dirty = true
            members.forEach((member) => member.invalidate())
        }
    }

    return {
        layer,
        get mode() { return mode },
        add(member) {
            member.seq = seq
            seq += 1
            members.add(member)
            if (mode === 'stage') setShown(member.canvas, false)
            dirty = true
            return () => {
                members.delete(member)
                dirty = true
            }
        },
        setCanvas(element) {
            canvas = element || null
            context = canvas ? canvas.getContext('2d') : null
            dirty = true
        },
        setSize(width, height) {
            if (width === size.width && height === size.height) return
            size = { width, height }
            dirty = true
        },
        setEligible(next) {
            if (Boolean(next) === eligible) return
            eligible = Boolean(next)
            dirty = true
        }
    }
}
