// One paint loop for every card that draws itself live (light, DMX, MIDI): only the ones on screen, each at its
// own pace, never through React.
const faces = new Set()
let loop = 0
const run = (t) => {
    for (const f of faces) if (f.seen && t - f.last >= f.every) { f.last = t; f.paint(t) }
    loop = faces.size ? requestAnimationFrame(run) : 0
}
export const addLiveFace = (canvas, every, paint) => {
    const face = { seen: true, last: 0, every: every - 4, paint }
    const eye = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((all) => { face.seen = all[all.length - 1].isIntersecting })
    eye?.observe(canvas)
    faces.add(face)
    if (!loop) loop = requestAnimationFrame(run)
    return () => { faces.delete(face); eye?.disconnect() }
}
// whole steps, so a zoom gesture does not make a new picture every frame
export const faceScale = (zoom) => Math.max(1, Math.min(5, Math.ceil((globalThis.devicePixelRatio || 1) * zoom * 2) / 2))
