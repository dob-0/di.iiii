// How a clip's own picture sits in its frame (2026-12-18, Emily: "I don't want it automatically
// cut. Like Resolume: it comes in at its own size, then with Transform you change scale and
// rotation").
//
// - A brought-in FILE (video, picture) is FIT: the whole picture, its own shape, as large as the
//   frame allows, centred; what it does not cover stays black (the mesh and fit shaders draw
//   nothing outside the picture). Resolume's default "Fit". Scale it up with Transform.
// - A camera keeps the cover-fit it always had (a live feed fills its wall).
// - A page, a test card or a colour is laid out at the frame's own size: nothing to fit.
// Returned in frame pixels: the picture's shown size and its top-left offset.
export const FILE_KINDS = new Set(['video', 'image'])
export const OWN_SHAPE_KINDS = new Set(['video', 'image', 'camera'])

export const sourceFit = (frame, entry) => {
    const W = frame.width
    const H = frame.height
    const element = entry?.element
    const own = Boolean(entry) && OWN_SHAPE_KINDS.has(entry.kind)
    const sw = own ? (element?.videoWidth || element?.naturalWidth || W) : W
    const sh = own ? (element?.videoHeight || element?.naturalHeight || H) : H
    const scale = FILE_KINDS.has(entry?.kind) ? Math.min(W / sw, H / sh) : Math.max(W / sw, H / sh)
    const shownW = sw * scale
    const shownH = sh * scale
    return { shownW, shownH, offX: (W - shownW) / 2, offY: (H - shownH) / 2 }
}
