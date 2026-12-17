// Pure DMX mirror & fixture decoding for real modular lighting nodes (N10194).
// Zero UI widget state, zero wire bypasses: light.decode reads ONLY its wired `dmx` input.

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

const decodePixelsRgbw = (arr, startOffset, pixelCount) => {
    let sumR = 0
    let sumG = 0
    let sumB = 0
    let maxPeak = 0
    let lit = 0
    for (let i = 0; i < pixelCount; i += 1) {
        const base = startOffset + i * 4
        const r = byteAt(arr, base)
        const g = byteAt(arr, base + 1)
        const b = byteAt(arr, base + 2)
        const w = byteAt(arr, base + 3)
        // Blend warm-neutral white LED into RGB channels
        const cr = Math.min(255, r + w)
        const cg = Math.min(255, g + w * 0.96)
        const cb = Math.min(255, b + w * 0.9)
        const peak = Math.max(cr, cg, cb)
        if (peak > 0) {
            sumR += cr
            sumG += cg
            sumB += cb
            lit += 1
            if (peak > maxPeak) maxPeak = peak
        }
    }
    if (!lit || maxPeak <= 0) {
        return { hex: '#000000', pixelLevel: 0 }
    }
    const avgR = sumR / lit
    const avgG = sumG / lit
    const avgB = sumB / lit
    const avgPeak = Math.max(avgR, avgG, avgB, 1)
    // Normalize hue to full saturation for light.lamp's `color`, carry overall intensity in pixelLevel
    const scale = 255 / avgPeak
    const fillRatio = lit / pixelCount
    const pixelLevel = clamp01((maxPeak / 255) * (0.35 + 0.65 * fillRatio))
    return {
        hex: rgbToHex(avgR * scale, avgG * scale, avgB * scale),
        pixelLevel,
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
    const bpm = ok && Number.isFinite(frame.bpm) ? Number(frame.bpm) : 120
    const look = ok && frame.lookId
        ? String(frame.lookId)
        : (deskOk ? String(deskOverview.onair?.lookId || '') : '')
    const cue = ok && Number.isFinite(frame.cueIndex) && frame.cueIndex > 0
        ? Number(frame.cueIndex)
        : (deskOk && Number.isFinite(deskOverview.cues?.index) ? Number(deskOverview.cues.index) : 0)
    const dmx = ok
        ? {
            kind: 'dmx-bus',
            universes: frame.universes || {},
            master: rawMaster,
            blackout,
            rev: frame.rev || 0,
        }
        : null
    const desk = deskOk
        ? {
            kind: 'desk-bus',
            show: deskOverview.show || {},
            summary: deskOverview.summary || {},
            onair: {
                ...(deskOverview.onair || {}),
                lookId: look || deskOverview.onair?.lookId || '',
                blackout,
            },
            layers: Array.isArray(deskOverview.layers) ? deskOverview.layers : [],
            cues: deskOverview.cues || { list: [] },
            midi: deskOverview.midi || { mapCount: 0, counts: {}, maps: [] },
            pads: Array.isArray(deskOverview.pads) ? deskOverview.pads : [],
            rev: (deskOverview.rev || 0) + (frame?.rev ? 0 : 0),
        }
        : null
    return { dmx, desk, master, bpm, blackout, look, cue }
}

const OFFLINE_APC40 = Object.freeze({
    connected: false,
    pad: 0,
    page: 1,
    look: '',
    maps: 0,
    counts: {},
    activePad: null,
    pagePads: [],
    totalPads: 0,
    totalPages: 1,
})

// Pure wired APC40 MIDI & pad-matrix decoder. Strictly requires its wired `desk`
// bus — unplugging `desk` immediately drops the APC40 view offline.
export const decodeApc40FromDesk = (deskBus, { page = 0 } = {}) => {
    if (!deskBus || typeof deskBus !== 'object' || deskBus.kind !== 'desk-bus') {
        return { ...OFFLINE_APC40 }
    }
    const pads = Array.isArray(deskBus.pads) ? deskBus.pads : []
    const onAirLookId = String(deskBus.onair?.lookId || '')
    const activePad = pads.find((p) => p.id && p.id === onAirLookId) || null
    const maxPage = pads.reduce((m, p) => Math.max(m, Number(p.page) || 0), 0)
    const totalPages = maxPage + 1
    const requested = Math.round(Number(page) || 0)
    const pageZero = requested >= 1 && requested <= totalPages
        ? requested - 1
        : (activePad ? Number(activePad.page) || 0 : 0)
    const pagePads = pads.filter((p) => (Number(p.page) || 0) === pageZero)
    const maps = Number(deskBus.midi?.mapCount) || 0
    const counts = deskBus.midi?.counts || {}
    return {
        connected: true,
        pad: activePad ? (Number(activePad.pad) || 0) + 1 : 0,
        page: pageZero + 1,
        look: activePad ? String(activePad.name || activePad.id) : onAirLookId,
        maps,
        counts,
        activePad,
        pagePads,
        totalPads: pads.length,
        totalPages,
    }
}

const OFFLINE_CUES = Object.freeze({
    connected: false,
    index: 0,
    count: 0,
    name: '',
    look: '',
    layer: '',
    progress: 0,
    running: false,
    fading: false,
    list: [],
    layers: [],
    fx: { mode: 'none', enabled: false },
})

// Pure wired Cue Stack + Layer decoder. Strictly requires its wired `desk` bus.
export const decodeCuesFromDesk = (deskBus) => {
    if (!deskBus || typeof deskBus !== 'object' || deskBus.kind !== 'desk-bus') {
        return { ...OFFLINE_CUES }
    }
    const cues = deskBus.cues || {}
    const list = Array.isArray(cues.list) ? cues.list : []
    const layers = Array.isArray(deskBus.layers) ? deskBus.layers : []
    const activeLayer = layers.find((l) => l.on) || layers[0] || null
    const index = Number.isFinite(cues.index) ? Number(cues.index) : 0
    const count = Number.isFinite(cues.n) ? Number(cues.n) : list.length
    const activeCue = list[Math.max(0, index - 1)] || null
    const name = String(cues.name || activeCue?.name || '')
    const look = String(deskBus.onair?.lookId || activeLayer?.lookId || activeCue?.lookId || '')
    const layer = activeLayer
        ? `${activeLayer.id} · ${String(activeLayer.merge || 'ltp').toUpperCase()}`
        : ''
    const progress = clamp01(cues.progress ?? 0)
    return {
        connected: true,
        index,
        count,
        name,
        look,
        layer,
        progress,
        running: Boolean(cues.running),
        fading: Boolean(cues.fading),
        list,
        layers,
        fx: deskBus.summary?.fx || { mode: 'none', enabled: false },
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
        const strobe = clamp01(byteAt(uni, off + 7) / 255)
        const { hex, pixelLevel } = decodePixelsRgbw(uni, off + 8, 12)
        const dimmer = blackout ? 0 : Math.round(rawDim * pixelLevel * trimFactor * 1000) / 1000
        return { dimmer, color: dimmer > 0 ? hex : '#000000', pan: 0.5, tilt, strobe, zoom }
    }

    if (profile === 'drgbsc') {
        const rawDim = clamp01(byteAt(uni, off) / 255)
        const r = byteAt(uni, off + 1)
        const g = byteAt(uni, off + 2)
        const b = byteAt(uni, off + 3)
        const strobe = clamp01(byteAt(uni, off + 4) / 255)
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
    const pan = clamp01((byteAt(uni, off) + byteAt(uni, off + 1) / 256) / 255)
    const tilt = clamp01((byteAt(uni, off + 2) + byteAt(uni, off + 3) / 256) / 255)
    const strobe = clamp01(byteAt(uni, off + 7) / 255)
    const rawDim = clamp01(byteAt(uni, off + 8) / 255)
    const { hex, pixelLevel } = decodePixelsRgbw(uni, off + 15, 7)
    const dimmer = blackout ? 0 : Math.round(rawDim * pixelLevel * trimFactor * 1000) / 1000
    return { dimmer, color: dimmer > 0 ? hex : '#000000', pan, tilt, strobe, zoom: 0.35 }
}
