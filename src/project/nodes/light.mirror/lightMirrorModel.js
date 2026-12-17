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

export const computeDeskOutputs = (frame) => {
    const ok = Boolean(frame?.ok)
    const rawMaster = ok && Number.isFinite(frame.master) ? frame.master : 0
    const master = Math.round((Math.max(0, Math.min(255, rawMaster)) / 255) * 1000) / 1000
    const blackout = ok ? Boolean(frame.blackout) : false
    const bpm = ok && Number.isFinite(frame.bpm) ? Number(frame.bpm) : 120
    const look = ok ? String(frame.lookId || '') : ''
    const cue = ok && Number.isFinite(frame.cueIndex) ? Number(frame.cueIndex) : 0
    const dmx = ok
        ? {
            kind: 'dmx-bus',
            universes: frame.universes || {},
            master: rawMaster,
            blackout,
            rev: frame.rev || 0,
        }
        : null
    return { dmx, master, bpm, blackout, look, cue }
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
