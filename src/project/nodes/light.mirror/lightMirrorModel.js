// Pure DMX mirror & fixture decoding for real modular lighting nodes (N10194).
// Zero UI widget state, zero wire bypasses: downstream nodes read ONLY wired inputs.

export const PROFILE_OPTIONS = [
    { value: 'MovingBar43',  label: 'MovingBar 43ch' },
    { value: 'BAR1240PIX57', label: 'BAR 12×40 Pix 57ch' },
    { value: 'drgbsc',       label: 'Dimmer RGB 6ch' },
]

const clamp01 = (v) => {
    const n = Number(v)
    if (!Number.isFinite(n)) return 0
    return Math.max(0, Math.min(1, n))
}

const toHexByte = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')

const rgbToHex = (r, g, b) => `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`

const byteAt = (arr, index) => {
    if (!Array.isArray(arr) || index < 0 || index >= arr.length) return 0
    const v = Number(arr[index])
    return Number.isFinite(v) ? Math.max(0, Math.min(255, v)) : 0
}

// Linear RGBW multi-pixel decoder: no premature channel clamping before hue
// normalization, smooth RMS/mean luminance across all pixels (no discontinuity).
const decodePixelsRgbw = (arr, startOffset, pixelCount) => {
    let sumR = 0
    let sumG = 0
    let sumB = 0
    let sumEnergy = 0
    let maxPix = 0
    for (let i = 0; i < pixelCount; i += 1) {
        const base = startOffset + i * 4
        const r = byteAt(arr, base)
        const g = byteAt(arr, base + 1)
        const b = byteAt(arr, base + 2)
        const w = byteAt(arr, base + 3)
        const cr = r + w
        const cg = g + w * 0.96
        const cb = b + w * 0.9
        const pixPeak = Math.min(255, Math.max(cr, cg, cb))
        if (pixPeak > 0) {
            sumR += cr
            sumG += cg
            sumB += cb
            sumEnergy += pixPeak / 255
            if (pixPeak > maxPix) maxPix = pixPeak
        }
    }
    if (maxPix <= 0 || sumEnergy <= 0) {
        return { hex: '#000000', pixelLevel: 0 }
    }
    const peakSum = Math.max(sumR, sumG, sumB, 1)
    const scale = 255 / peakSum
    const meanLevel = sumEnergy / pixelCount
    const peakNorm = maxPix / 255
    // Blend mean coverage with peak so single-pixel comets stay visible without jumping.
    const pixelLevel = clamp01(meanLevel * 0.7 + peakNorm * 0.3)
    return {
        hex: rgbToHex(sumR * scale, sumG * scale, sumB * scale),
        pixelLevel,
    }
}

const pickTopLayer = (layers) => {
    if (!Array.isArray(layers) || !layers.length) return null
    let best = null
    for (const l of layers) {
        if (!l || l.on === false) continue
        if (Number.isFinite(l.level) && l.level <= 0) continue
        if (!l.lookId) continue
        const prio = Number.isFinite(l.priority) ? Number(l.priority) : 0
        const bestPrio = best && Number.isFinite(best.priority) ? Number(best.priority) : -Infinity
        if (!best || prio >= bestPrio) best = l
    }
    return best
}

export const computeDmxBus = (frame) => {
    if (!frame?.ok) return null
    const rawMaster = Number.isFinite(frame.master) ? frame.master : 0
    return {
        kind: 'dmx-bus',
        universes: frame.universes || {},
        master: Math.max(0, Math.min(255, rawMaster)),
        blackout: Boolean(frame.blackout),
        rev: frame.rev || 0,
    }
}

export const computeDeskBus = (deskOverview, frame = null) => {
    if (!deskOverview?.ok) return null
    const blackout = frame?.ok ? Boolean(frame.blackout) : Boolean(deskOverview.summary?.blackout ?? deskOverview.onair?.blackout)
    // Prefer authoritative deskOverview.onair.lookId (uses server onAirOf priority).
    const lookId = String(deskOverview.onair?.lookId || (frame?.ok ? frame.lookId : '') || '')
    return {
        kind: 'desk-bus',
        show: deskOverview.show || {},
        summary: deskOverview.summary || {},
        onair: {
            ...(deskOverview.onair || {}),
            lookId,
            blackout,
        },
        layers: Array.isArray(deskOverview.layers) ? deskOverview.layers : [],
        cues: deskOverview.cues || { list: [] },
        midi: deskOverview.midi || { mapCount: 0, counts: {}, maps: [] },
        pads: Array.isArray(deskOverview.pads) ? deskOverview.pads : [],
        rev: deskOverview.rev || 0,
    }
}

export const computeDeskOutputs = (frame, deskOverview = null) => {
    const ok = Boolean(frame?.ok)
    const deskOk = Boolean(deskOverview?.ok)
    const rawMaster = ok && Number.isFinite(frame.master)
        ? frame.master
        : (deskOk && Number.isFinite(deskOverview.summary?.master) ? deskOverview.summary.master : 0)
    const master = Math.round((Math.max(0, Math.min(255, rawMaster)) / 255) * 1000) / 1000
    const blackout = ok ? Boolean(frame.blackout) : (deskOk ? Boolean(deskOverview.summary?.blackout) : false)
    const bpm = ok && Number.isFinite(frame.bpm)
        ? Number(frame.bpm)
        : (deskOk && Number.isFinite(deskOverview.summary?.fx?.bpm) ? Number(deskOverview.summary.fx.bpm) : null)
    // Prefer authoritative onair.lookId from deskOverview when available.
    const look = deskOk && deskOverview.onair?.lookId
        ? String(deskOverview.onair.lookId)
        : (ok ? String(frame.lookId || '') : '')
    const cue = ok && Number.isFinite(frame.cueIndex) && frame.cueIndex > 0
        ? Number(frame.cueIndex)
        : (deskOk && Number.isFinite(deskOverview.cues?.index) ? Number(deskOverview.cues.index) : 0)
    const dmx = computeDmxBus(frame)
    const desk = computeDeskBus(deskOverview, frame)
    return { dmx, desk, master, bpm, blackout, look, cue }
}

const OFFLINE_APC40 = Object.freeze({
    connected: false,
    pad: 0,
    page: 1,
    look: '',
    maps: 0,
    midiActive: false,
    counts: {},
    activePad: null,
    activeLookId: '',
    pagePads: [],
    totalPads: 0,
    totalPages: 1,
    blackout: false,
})

// Pure wired APC40 MIDI & pad-matrix decoder. Strictly requires its wired `desk`
// bus — unplugging `desk` immediately drops the APC40 view offline.
export const decodeApc40FromDesk = (deskBus, { page = 0, midiTrigger = 0 } = {}) => {
    if (!deskBus || typeof deskBus !== 'object' || deskBus.kind !== 'desk-bus') {
        return { ...OFFLINE_APC40, midiActive: Number(midiTrigger) > 0 }
    }
    const rawPads = Array.isArray(deskBus.pads) ? deskBus.pads : []
    const realPads = rawPads.filter((p) => p && p.id)
    const onAirLookId = String(deskBus.onair?.lookId || '')
    const activePad = realPads.find((p) => p.id === onAirLookId) || null
    const maxPage = realPads.reduce((m, p) => Math.max(m, Number(p.page) || 0), 0)
    const totalPages = Math.max(1, maxPage + 1)
    const requested = Math.round(Number(page) || 0)
    // Honor explicit Page 1 / Page 2 selection even when Page 2 is empty.
    const pageZero = requested >= 1
        ? requested - 1
        : (activePad ? Number(activePad.page) || 0 : 0)
    const pagePads = realPads.filter((p) => (Number(p.page) || 0) === pageZero)
    const maps = Number(deskBus.midi?.mapCount) || 0
    const counts = deskBus.midi?.counts || {}
    return {
        connected: true,
        pad: activePad ? (Number(activePad.pad) || 0) + 1 : 0,
        page: pageZero + 1,
        look: activePad ? String(activePad.name || activePad.id) : onAirLookId,
        maps,
        midiActive: Number(midiTrigger) > 0,
        counts,
        activePad,
        activeLookId: onAirLookId,
        pagePads,
        totalPads: realPads.length,
        totalPages: Math.max(totalPages, pageZero + 1),
        blackout: Boolean(deskBus.onair?.blackout ?? deskBus.summary?.blackout),
    }
}

const OFFLINE_CUES = Object.freeze({
    connected: false,
    index: 0,
    activeIndex: 0,
    standbyIndex: 0,
    count: 0,
    name: '',
    standbyName: '',
    look: '',
    layer: '',
    firedBy: '',
    status: 'offline',
    progress: 0,
    running: false,
    fading: false,
    list: [],
    layers: [],
    fx: { mode: 'none', enabled: false },
    chase: { enabled: false, index: 0, count: 0 },
})

// Pure wired Cue Stack + Layer decoder. Strictly requires its wired `desk` bus.
// Distinguishes live running cue (`activeIndex`) from parked cursor (`standbyIndex`)
// when a look was fired manually via APC40.
export const decodeCuesFromDesk = (deskBus) => {
    if (!deskBus || typeof deskBus !== 'object' || deskBus.kind !== 'desk-bus') {
        return { ...OFFLINE_CUES }
    }
    const cues = deskBus.cues || {}
    const list = Array.isArray(cues.list) ? cues.list : []
    const layers = Array.isArray(deskBus.layers) ? deskBus.layers : []
    const byOnAirId = deskBus.onair?.layerId
        ? layers.find((l) => l.id === deskBus.onair.layerId)
        : null
    const activeLayer = byOnAirId || pickTopLayer(layers) || layers[0] || null

    const rawIndex = Number.isFinite(cues.index) ? Number(cues.index) : 0
    const standbyIndex = rawIndex > 0 && rawIndex <= list.length ? rawIndex : 0
    const count = Number.isFinite(cues.n) ? Number(cues.n) : list.length
    const standbyCue = standbyIndex > 0 ? (list[standbyIndex - 1] || null) : null
    const standbyName = String(cues.name || standbyCue?.name || '')
    const onAirLookId = String(deskBus.onair?.lookId || activeLayer?.lookId || '')
    const firedBy = String(activeLayer?.firedBy || '')

    const matchesOnAir = Boolean(standbyCue?.lookId && onAirLookId && standbyCue.lookId === onAirLookId)
    const cueOwnsOutput = Boolean(
        standbyIndex > 0
        && (cues.running || cues.fading)
        && (firedBy === 'cue' || (firedBy !== 'manual' && matchesOnAir))
    )
    const activeIndex = cueOwnsOutput ? standbyIndex : 0
    const status = cueOwnsOutput
        ? (cues.fading ? 'fading' : 'live')
        : (onAirLookId && firedBy === 'manual' ? 'manual' : 'standby')

    const mergeTag = String(activeLayer?.merge || 'ltp').toUpperCase()
    const layer = activeLayer
        ? (status === 'manual' ? `manual · ${mergeTag}` : `${activeLayer.id} · ${mergeTag}`)
        : ''
    const progress = clamp01(cues.progress ?? 0)
    return {
        connected: true,
        index: standbyIndex,
        activeIndex,
        standbyIndex,
        count,
        name: cueOwnsOutput ? standbyName : standbyName,
        standbyName,
        look: onAirLookId,
        layer,
        firedBy,
        status,
        progress,
        running: Boolean(cues.running),
        fading: Boolean(cues.fading),
        list,
        layers,
        fx: deskBus.summary?.fx || { mode: 'none', enabled: false },
        chase: deskBus.summary?.chase || { enabled: false, index: 0, count: 0 },
    }
}

const DARK_FIXTURE = Object.freeze({
    dimmer: 0,
    color: '#000000',
    pan: 0.5,
    tilt: 0.5,
    strobe: 0,
    zoom: 0.5,
})

// Pure DMX fixture decoder. Strictly requires a wired `dmxFrame` — when unwired
// (null/undefined), every fixture immediately drops to DARK_FIXTURE.
export const decodeFixtureFromDmx = (dmxFrame, { profile = 'MovingBar43', universe = 4, address = 1, trim = 1 } = {}) => {
    if (!dmxFrame || typeof dmxFrame !== 'object' || !dmxFrame.universes) {
        return { ...DARK_FIXTURE }
    }
    const uni = dmxFrame.universes[String(Math.round(Number(universe) || 1))]
    if (!Array.isArray(uni) || !uni.length) {
        return { ...DARK_FIXTURE }
    }
    const off = Math.max(0, Math.round(Number(address) || 1) - 1)
    const trimFactor = clamp01(trim === undefined || trim === null ? 1 : trim)
    const blackout = Boolean(dmxFrame.blackout)

    if (profile === 'BAR1240PIX57') {
        const tilt = clamp01((byteAt(uni, off) + byteAt(uni, off + 1) / 256) / 255)
        const zoom = clamp01(byteAt(uni, off + 3) / 255)
        const rawDim = clamp01((byteAt(uni, off + 5) + byteAt(uni, off + 6) / 256) / 255)
        // BAR1240PIX57 ch+7: 0..3 open (0 Hz), 4..103 strobe 1..20 Hz, >103 programs/open
        const sByte = byteAt(uni, off + 7)
        const strobe = (sByte >= 4 && sByte <= 103) ? Math.round(((sByte - 3) / 100) * 1000) / 1000 : 0
        const { hex, pixelLevel } = decodePixelsRgbw(uni, off + 8, 12)
        const dimmer = blackout ? 0 : Math.round(rawDim * pixelLevel * trimFactor * 1000) / 1000
        return { dimmer, color: dimmer > 0 ? hex : '#000000', pan: 0.5, tilt, strobe, zoom }
    }

    if (profile === 'drgbsc') {
        const rawDim = clamp01(byteAt(uni, off) / 255)
        const r = byteAt(uni, off + 1)
        const g = byteAt(uni, off + 2)
        const b = byteAt(uni, off + 3)
        const sByte = byteAt(uni, off + 4)
        const strobe = sByte >= 4 && sByte <= 247 ? Math.round(((sByte - 3) / 244) * 1000) / 1000 : 0
        const peak = Math.max(r, g, b)
        const dimmer = blackout || peak === 0 ? 0 : Math.round(rawDim * (peak / 255) * trimFactor * 1000) / 1000
        const scale = peak > 0 ? 255 / peak : 0
        return {
            dimmer,
            color: dimmer > 0 ? rgbToHex(r * scale, g * scale, b * scale) : '#000000',
            pan: 0.5,
            tilt: 0.5,
            strobe,
            zoom: 0.5,
        }
    }

    // Default: MovingBar43 (43ch, 7 RGBW pixels starting at ch+15)
    // ch+7 is Shutter: 0..3 = CLOSED, 4..7 or 248..255 = OPEN (no strobe), 8..247 = Strobe
    const pan = clamp01((byteAt(uni, off) + byteAt(uni, off + 1) / 256) / 255)
    const tilt = clamp01((byteAt(uni, off + 2) + byteAt(uni, off + 3) / 256) / 255)
    const shutter = byteAt(uni, off + 7)
    const shutterClosed = shutter < 4
    const strobe = (shutter >= 8 && shutter <= 247) ? Math.round(((shutter - 7) / 240) * 1000) / 1000 : 0
    const rawDim = clamp01(byteAt(uni, off + 8) / 255)
    const { hex, pixelLevel } = decodePixelsRgbw(uni, off + 15, 7)
    const dimmer = (blackout || shutterClosed)
        ? 0
        : Math.round(rawDim * pixelLevel * trimFactor * 1000) / 1000
    return { dimmer, color: dimmer > 0 ? hex : '#000000', pan, tilt, strobe, zoom: 0.35 }
}
