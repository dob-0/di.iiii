// Pure 2D canvas preview renderer for lighting cards (`kind: 'rig'`) inside CardPreview.
// Zero WebGL contexts, zero DOM/HTML overlay clutter — draws razor-sharp HiDPI/zoom-scaled
// live light beams, colours, APC40 8×5 pad matrix, cue stack, and stage rig layout directly
// onto the card's native 184×104 preview canvas in square-cornered di technical style.

import { decodeFixtureFromDmx } from '../../../project/nodes/light.mirror/lightMirrorModel.js'
import { TOP_PICTURE_HEIGHT, TOP_PICTURE_WIDTH } from '../../utils/cardGeometry.js'

const W = TOP_PICTURE_WIDTH   // 184 logical graph px
const H = TOP_PICTURE_HEIGHT  // 104 logical graph px

const MONO = '600 8.5px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace'
const MONO_SM = '500 7.5px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace'

const CYAN = '#4df9ff'
const AMBER = '#ffb347'
const DANGER = '#f25f5c'

const clamp01 = (v) => {
    const n = Number(v)
    if (!Number.isFinite(n)) return 0
    return Math.max(0, Math.min(1, n))
}

const parseHexRgb = (hex) => {
    const s = String(hex || '').replace('#', '').trim()
    if (s.length !== 6) return [0, 0, 0]
    const r = parseInt(s.slice(0, 2), 16)
    const g = parseInt(s.slice(2, 4), 16)
    const b = parseInt(s.slice(4, 6), 16)
    return [Number.isFinite(r) ? r : 0, Number.isFinite(g) ? g : 0, Number.isFinite(b) ? b : 0]
}

const rgba = ([r, g, b], a) => `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, a)).toFixed(3)})`

const fitText = (str, maxChars) => {
    const s = String(str || '').trim()
    if (s.length <= maxChars) return s
    return `${s.slice(0, Math.max(1, maxChars - 1))}…`
}

// Inset Hayfilm Main Room 33-fixture U-rig coordinates cleanly inside the stage frame
// (15 Back Arc BAR1240PIX57 on U2/U3, 9 Right Truss MovingBar43 on U4, 9 Left Truss MovingBar43 on U5).
const DESK_RIG_POINTS = [
    ...Array.from({ length: 8 }, (_, i) => ({
        profile: 'BAR1240PIX57', universe: 2, address: 1 + i * 57,
        x: 34 + (i / 14) * 116, y: i < 3 ? 34 - i * 4 : 25,
    })),
    ...Array.from({ length: 7 }, (_, i) => ({
        profile: 'BAR1240PIX57', universe: 3, address: 1 + i * 57,
        x: 34 + ((i + 8) / 14) * 116, y: i > 3 ? 25 + (i - 3) * 4 : 25,
    })),
    ...Array.from({ length: 9 }, (_, i) => ({
        profile: 'MovingBar43', universe: 5, address: 1 + i * 43,
        x: 20, y: 36 + (i / 8) * 38,
    })),
    ...Array.from({ length: 9 }, (_, i) => ({
        profile: 'MovingBar43', universe: 4, address: 1 + i * 43,
        x: 164, y: 36 + (i / 8) * 38,
    })),
]

const drawBeam = (ctx, x, y, floorY, { dimmer = 0, color = '#000000', pan = 0.5, tilt = 0.5, strobe = 0, zoom = 0.4 }, widthScale = 1) => {
    const dim = clamp01(dimmer)
    const rgb = parseHexRgb(color)
    // Square fixture head on rail
    ctx.fillStyle = dim > 0.02 ? rgba(rgb, 0.55 + 0.45 * dim) : 'rgba(255, 255, 255, 0.22)'
    ctx.fillRect(Math.round(x - 2), Math.round(y - 1.5), 4, 3)

    if (dim <= 0.01 || (rgb[0] === 0 && rgb[1] === 0 && rgb[2] === 0)) return

    const sway = (clamp01(pan) - 0.5) * 30 + (clamp01(tilt) - 0.5) * 14
    const spread = (5.5 + clamp01(zoom) * 12) * widthScale
    const hitX = Math.max(8 + spread, Math.min(W - 8 - spread, x + sway))
    const grad = ctx.createLinearGradient(x, y, hitX, floorY)
    grad.addColorStop(0, rgba(rgb, 0.62 * dim))
    grad.addColorStop(0.7, rgba(rgb, 0.22 * dim))
    grad.addColorStop(1, rgba(rgb, 0.03 * dim))

    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.moveTo(x - 1.5, y + 1.5)
    ctx.lineTo(x + 1.5, y + 1.5)
    ctx.lineTo(hitX + spread, floorY)
    ctx.lineTo(hitX - spread, floorY)
    ctx.closePath()
    ctx.fill()

    // Square di floor strike bar (no soft rounded ellipses)
    ctx.fillStyle = rgba(rgb, 0.55 * dim)
    ctx.fillRect(Math.round(hitX - spread * 0.75), Math.round(floorY - 1), Math.max(2, Math.round(spread * 1.5)), 2)

    // Subtle strobe tick above rail when fixture strobe is active
    if (strobe > 0.02) {
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(Math.round(x - 1), Math.round(y - 5), 2, 2)
    }
}

const drawDeskPreview = (ctx, payload) => {
    const frame = payload.dmxFrame
    const master = clamp01(payload.master ?? 0)
    const blackout = Boolean(payload.blackout)
    const bpm = Number.isFinite(payload.bpm) ? Math.round(payload.bpm) : 120
    const look = fitText(payload.look || 'no look', 17)

    // Top telemetry strip
    ctx.font = MONO
    ctx.textBaseline = 'top'
    const statusTxt = blackout
        ? 'BLACKOUT'
        : (!frame ? 'OFFLINE' : (payload.outputEnabled ? 'LIVE · DMX' : 'LIVE · SIM'))
    ctx.fillStyle = blackout ? DANGER : (frame ? CYAN : 'rgba(255,255,255,0.45)')
    ctx.fillText(statusTxt, 6, 4)

    ctx.fillStyle = 'rgba(255, 255, 255, 0.76)'
    const rightMeta = `${bpm} BPM · M${Math.round(master * 100)}%`
    ctx.fillText(rightMeta, W - ctx.measureText(rightMeta).width - 6, 4)

    // Inset stage frame & subtle U-truss rails (crisp 0.5px aligned hairlines)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)'
    ctx.lineWidth = 1
    ctx.strokeRect(8.5, 16.5, W - 17, 65)

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)'
    ctx.beginPath()
    ctx.moveTo(20.5, 74)
    ctx.lineTo(20.5, 36)
    ctx.lineTo(34, 25.5)
    ctx.lineTo(150, 25.5)
    ctx.lineTo(164.5, 36)
    ctx.lineTo(164.5, 74)
    ctx.stroke()

    // Crisp square-cornered fixture cells (zero circular glow blobs — di Rule 2 & 4)
    let litCount = 0
    for (const pt of DESK_RIG_POINTS) {
        const state = frame && frame.universes ? decodeFixtureFromDmx(frame, pt) : { dimmer: 0, color: '#000000' }
        const rgb = parseHexRgb(state.color)
        const dim = clamp01(state.dimmer)
        const x = Math.round(pt.x)
        const y = Math.round(pt.y)
        if (dim > 0.01) {
            litCount += 1
            // Subtle outer 1px square intensity bracket + bright core cell
            ctx.fillStyle = rgba(rgb, 0.28 * dim)
            ctx.fillRect(x - 3, y - 3, 6, 6)
            ctx.fillStyle = rgba(rgb, 0.55 + 0.45 * dim)
            ctx.fillRect(x - 2, y - 2, 4, 4)
        } else {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.18)'
            ctx.fillRect(x - 1.5, y - 1.5, 3, 3)
        }
    }

    // Active look + lit count above master meter
    ctx.font = MONO_SM
    ctx.fillStyle = 'rgba(255, 255, 255, 0.82)'
    ctx.fillText(look, 8, H - 17)
    const countTxt = `${litCount}/33 LIT`
    ctx.fillStyle = litCount > 0 ? AMBER : 'rgba(255, 255, 255, 0.42)'
    ctx.fillText(countTxt, W - ctx.measureText(countTxt).width - 8, H - 17)

    // Bottom master meter bar
    ctx.fillStyle = 'rgba(255, 255, 255, 0.10)'
    ctx.fillRect(8, H - 6, W - 16, 3)
    ctx.fillStyle = blackout ? DANGER : (frame ? CYAN : 'rgba(255, 255, 255, 0.2)')
    ctx.fillRect(8, H - 6, Math.round((W - 16) * (blackout ? 0 : master)), 3)
}

const drawApc40Preview = (ctx, payload) => {
    const apc = payload.apc || {}
    ctx.textBaseline = 'top'

    if (!apc.connected) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)'
        ctx.lineWidth = 1
        ctx.strokeRect(6.5, 6.5, W - 13, H - 13)
        ctx.font = MONO
        ctx.fillStyle = 'rgba(255, 255, 255, 0.48)'
        ctx.fillText('APC40 · WIRE DESK', 14, Math.round(H / 2 - 4))
        return
    }

    // Header strip: dynamic Page badge + active pad name (never collides)
    ctx.font = MONO
    const pageTag = `P${apc.page}/${apc.totalPages}`
    ctx.fillStyle = apc.blackout ? DANGER : CYAN
    ctx.fillText(pageTag, 6, 4)

    const lookX = 6 + Math.ceil(ctx.measureText(pageTag).width) + 6
    ctx.fillStyle = apc.activePad ? AMBER : 'rgba(255, 255, 255, 0.65)'
    ctx.fillText(fitText(apc.look || 'no pad', 19), lookX, 4)

    // Centered 8×5 real APC40 clip matrix
    const cols = 8
    const rows = 5
    const gap = 2
    const cellW = 19
    const cellH = 11
    const gridW = cols * cellW + (cols - 1) * gap // 166px
    const gx = Math.floor((W - gridW) / 2)        // 9px symmetric left & right
    const gy = 17

    const padMap = new Map()
    for (const p of (apc.pagePads || [])) {
        if (p && p.id) padMap.set(`${p.row}:${p.column}`, p)
    }

    for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
            const px = gx + c * (cellW + gap)
            const py = gy + r * (cellH + gap)
            const pad = padMap.get(`${r}:${c}`)
            const isActive = Boolean(pad && apc.activeLookId && pad.id === apc.activeLookId)

            if (isActive) {
                ctx.fillStyle = apc.blackout ? DANGER : AMBER
                ctx.fillRect(px, py, cellW, cellH)
                ctx.strokeStyle = '#ffffff'
                ctx.lineWidth = 1
                ctx.strokeRect(px + 0.5, py + 0.5, cellW - 1, cellH - 1)
            } else if (pad && pad.id) {
                const norm = Math.max(0.14, Math.min(0.88, (Number(pad.brightness) || 0) / 40))
                ctx.fillStyle = `rgba(77, 249, 255, ${(0.14 + norm * 0.36).toFixed(3)})`
                ctx.fillRect(px, py, cellW, cellH)
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)'
                ctx.lineWidth = 1
                ctx.strokeRect(px + 0.5, py + 0.5, cellW - 1, cellH - 1)
            } else {
                ctx.fillStyle = 'rgba(255, 255, 255, 0.03)'
                ctx.fillRect(px, py, cellW, cellH)
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)'
                ctx.lineWidth = 1
                ctx.strokeRect(px + 0.5, py + 0.5, cellW - 1, cellH - 1)
            }
        }
    }

    // Bottom MIDI telemetry strip (honest MIDI activity indicator: only cyan when midiActive > 0)
    const counts = apc.counts || {}
    ctx.font = MONO_SM
    ctx.fillStyle = apc.midiActive ? CYAN : 'rgba(255, 255, 255, 0.68)'
    ctx.fillText(apc.midiActive ? 'MIDI LIVE' : `${apc.maps} MIDI`, gx, H - 14)

    const rightStats = `${counts.kn || 0} KN · ${counts.grp || 0} GRP · ${counts.hit || 0} HIT`
    ctx.fillStyle = 'rgba(255, 255, 255, 0.52)'
    ctx.fillText(rightStats, W - gx - ctx.measureText(rightStats).width, H - 14)
}

const drawCuesPreview = (ctx, payload) => {
    const cues = payload.cues || {}
    ctx.textBaseline = 'top'

    if (!cues.connected) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)'
        ctx.lineWidth = 1
        ctx.strokeRect(6.5, 6.5, W - 13, H - 13)
        ctx.font = MONO
        ctx.fillStyle = 'rgba(255, 255, 255, 0.48)'
        ctx.fillText('CUES · WIRE DESK', 14, Math.round(H / 2 - 4))
        return
    }

    const isCueLive = cues.status === 'live' || cues.status === 'fading'
    const isManual = cues.status === 'manual'

    // Top bar: clearly distinguish LIVE cue vs parked NEXT/STANDBY cursor
    ctx.font = MONO
    const leftHead = isCueLive
        ? `CUE ${cues.activeIndex}/${cues.count || 0}`
        : `NEXT ${cues.standbyIndex || 0}/${cues.count || 0}`
    ctx.fillStyle = isCueLive ? CYAN : 'rgba(255, 255, 255, 0.56)'
    ctx.fillText(leftHead, 6, 4)

    const rightTag = cues.fxEnabled
        ? `FX:${fitText(cues.fxMode || 'ON', 8).toUpperCase()}`
        : fitText((cues.layer || (isManual ? 'MANUAL · LTP' : 'STANDBY')).toUpperCase(), 14)
    ctx.fillStyle = isCueLive ? CYAN : AMBER
    ctx.fillText(rightTag, W - ctx.measureText(rightTag).width - 6, 4)

    // 4-row cue window centered on current cursor
    const rows = Array.isArray(cues.rows) ? cues.rows : []
    const rowH = 15
    for (let i = 0; i < rows.length; i += 1) {
        const c = rows[i]
        const ry = 17 + i * rowH
        const isLiveRow = isCueLive && c.index === cues.activeIndex
        const isStandbyRow = !isLiveRow && c.index === cues.standbyIndex

        if (isLiveRow) {
            ctx.fillStyle = 'rgba(255, 179, 71, 0.22)'
            ctx.fillRect(6, ry, W - 12, rowH - 1)
            ctx.fillStyle = AMBER
            ctx.fillRect(6, ry, 2, rowH - 1)
        } else if (isStandbyRow) {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.05)'
            ctx.fillRect(6, ry, W - 12, rowH - 1)
            ctx.fillStyle = 'rgba(255, 255, 255, 0.36)'
            ctx.fillRect(6, ry, 2, rowH - 1)
        }

        ctx.font = MONO_SM
        ctx.fillStyle = isLiveRow ? '#ffffff' : (isStandbyRow ? 'rgba(255, 255, 255, 0.80)' : 'rgba(255, 255, 255, 0.46)')
        ctx.fillText(fitText(c.name, 20), 11, ry + 3)

        const timing = isStandbyRow ? 'STBY' : `${c.fade || 0}s`
        ctx.fillStyle = isLiveRow ? AMBER : (isStandbyRow ? 'rgba(255, 255, 255, 0.48)' : 'rgba(255, 255, 255, 0.30)')
        ctx.fillText(timing, W - ctx.measureText(timing).width - 8, ry + 3)
    }

    // Footer: promote ON AIR look cleanly when manual APC40 owns output
    ctx.font = MONO_SM
    const footPrefix = isManual ? 'ON AIR · ' : 'LOOK · '
    ctx.fillStyle = isManual ? CYAN : 'rgba(255, 255, 255, 0.72)'
    ctx.fillText(fitText(`${footPrefix}${cues.look || '—'}`, 26), 6, H - 16)

    // Progress bar
    ctx.fillStyle = 'rgba(255, 255, 255, 0.10)'
    ctx.fillRect(6, H - 6, W - 12, 3)
    ctx.fillStyle = isCueLive ? CYAN : (isManual ? AMBER : 'rgba(255, 255, 255, 0.24)')
    ctx.fillRect(6, H - 6, Math.round((W - 12) * clamp01(isCueLive ? cues.progress : (isManual ? 1 : 0))), 3)
}

// The four beats of a Beat node, the one now lit, and its tempo.
function drawBeatPreview(ctx, payload) {
    const gap = 6
    const size = Math.min(30, Math.floor((W - 24 - gap * 3) / 4))
    const x0 = Math.round((W - (size * 4 + gap * 3)) / 2)
    const y0 = 22
    for (let i = 0; i < 4; i += 1) {
        const on = i === payload.beat
        ctx.fillStyle = on ? AMBER : 'rgba(255, 255, 255, 0.08)'
        ctx.fillRect(x0 + i * (size + gap), y0, size, size)
        ctx.strokeStyle = on ? AMBER : 'rgba(255, 255, 255, 0.22)'
        ctx.lineWidth = 1
        ctx.strokeRect(x0 + i * (size + gap) + 0.5, y0 + 0.5, size - 1, size - 1)
    }
    ctx.font = MONO_SM
    ctx.textBaseline = 'top'
    ctx.fillStyle = 'rgba(255, 255, 255, 0.82)'
    ctx.fillText(`${payload.bpm} BPM`, 8, H - 13)
    const beatTxt = `BEAT ${payload.beat + 1}/4`
    ctx.fillStyle = 'rgba(255, 255, 255, 0.5)'
    ctx.fillText(beatTxt, W - ctx.measureText(beatTxt).width - 8, H - 13)
}

// A fader at its level: the track, the filled part, the cap, the value.
function drawFaderPreview(ctx, payload) {
    const level = clamp01(payload.level)
    const trackX = Math.round(W / 2) - 5
    const top = 10
    const bottom = H - 20
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)'
    ctx.fillRect(trackX, top, 10, bottom - top)
    const fillTop = Math.round(bottom - (bottom - top) * level)
    ctx.fillStyle = 'rgba(255, 179, 71, 0.55)'
    ctx.fillRect(trackX, fillTop, 10, bottom - fillTop)
    ctx.fillStyle = '#e8edf2'
    ctx.fillRect(trackX - 9, fillTop - 2, 28, 4)
    ctx.font = MONO_SM
    ctx.textBaseline = 'top'
    const pct = `${Math.round(level * 100)}%`
    ctx.fillStyle = 'rgba(255, 255, 255, 0.82)'
    ctx.fillText(pct, 8, H - 13)
    const val = Number.isFinite(payload.value) ? String(Math.round(payload.value * 100) / 100) : ''
    ctx.fillStyle = 'rgba(255, 255, 255, 0.5)'
    ctx.fillText(val, W - ctx.measureText(val).width - 8, H - 13)
}

// What a group holds, small: up to 12 pictures in a grid (cover, never
// stretched), then its colours as a strip. A picture still loading is a dark
// tile; options.image(assetId) hands back a loaded picture or null.
function drawMosaicPreview(ctx, payload, options) {
    const pictures = payload.pictures || []
    const swatches = payload.swatches || []
    const stripH = swatches.length ? 10 : 0
    const footH = 14
    const areaH = H - footH - stripH - (stripH ? 2 : 0)
    const n = pictures.length
    if (n) {
        const cols = n <= 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : 4
        const rows = Math.ceil(n / cols)
        const gap = 2
        const cw = (W - gap * (cols - 1)) / cols
        const ch = (areaH - gap * (rows - 1)) / rows
        for (let i = 0; i < n; i += 1) {
            const x = (i % cols) * (cw + gap)
            const y = Math.floor(i / cols) * (ch + gap)
            const img = options?.image?.(pictures[i]) || null
            ctx.fillStyle = 'rgba(255, 255, 255, 0.06)'
            ctx.fillRect(x, y, cw, ch)
            if (img && img.naturalWidth && img.naturalHeight) {
                const scale = Math.max(cw / img.naturalWidth, ch / img.naturalHeight)
                const sw = cw / scale
                const sh = ch / scale
                ctx.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, x, y, cw, ch)
            }
        }
    }
    if (swatches.length) {
        const y = n ? areaH + 2 : Math.round((H - footH) / 2 - 10)
        const h = n ? stripH : 20
        const sw = W / swatches.length
        swatches.forEach((colour, i) => {
            ctx.fillStyle = colour
            ctx.fillRect(Math.floor(i * sw), y, Math.ceil(sw), h)
        })
    }
    const c = payload.counts || {}
    ctx.font = MONO_SM
    ctx.textBaseline = 'top'
    ctx.fillStyle = 'rgba(255, 255, 255, 0.82)'
    const left = [c.pictures ? `${c.pictures} PICTURES` : '', c.colours ? `${c.colours} COLOURS` : ''].filter(Boolean).join(' · ')
    ctx.fillText(left, 4, H - 11)
    const right = `${c.inside || 0} INSIDE`
    ctx.fillStyle = 'rgba(255, 255, 255, 0.5)'
    ctx.fillText(right, W - ctx.measureText(right).width - 4, H - 11)
}

export function drawRigPreview(ctx, payload, options = {}) {
    if (!ctx || !payload) return
    // Scale logical 184×104 coordinates cleanly to the HiDPI/zoom backing buffer.
    const sx = ctx.canvas.width / W
    const sy = ctx.canvas.height / H
    ctx.save()
    ctx.setTransform(sx, 0, 0, sy, 0, 0)
    ctx.fillStyle = '#05070a'
    ctx.fillRect(0, 0, W, H)

    if (payload.mode === 'desk') {
        drawDeskPreview(ctx, payload)
        ctx.restore()
        return
    }
    if (payload.mode === 'apc40') {
        drawApc40Preview(ctx, payload)
        ctx.restore()
        return
    }
    if (payload.mode === 'cues') {
        drawCuesPreview(ctx, payload)
        ctx.restore()
        return
    }
    if (payload.mode === 'beat') {
        drawBeatPreview(ctx, payload)
        ctx.restore()
        return
    }
    if (payload.mode === 'fader') {
        drawFaderPreview(ctx, payload)
        ctx.restore()
        return
    }
    if (payload.mode === 'mosaic') {
        drawMosaicPreview(ctx, payload, options)
        ctx.restore()
        return
    }

    // Subtle floor reference line (pixel-aligned hairline)
    const floorY = H - 18
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(6, floorY + 0.5)
    ctx.lineTo(W - 6, floorY + 0.5)
    ctx.stroke()

    if (payload.mode === 'group') {
        const fixtures = Array.isArray(payload.fixtures) ? payload.fixtures : []
        const n = fixtures.length
        if (!n) {
            ctx.restore()
            return
        }
        const railY = 18
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)'
        ctx.beginPath()
        ctx.moveTo(12, railY + 0.5)
        ctx.lineTo(W - 12, railY + 0.5)
        ctx.stroke()

        let lit = 0
        let sumDim = 0
        const span = Math.max(1, W - 28)
        const widthScale = n > 10 ? 0.52 : 0.72
        for (let i = 0; i < n; i += 1) {
            const fx = fixtures[i]
            const d = clamp01(fx?.dimmer ?? 0)
            if (d > 0.01) lit += 1
            sumDim += d
            const x = n === 1 ? W / 2 : 14 + (i / (n - 1)) * span
            drawBeam(ctx, x, railY, floorY, fx, widthScale)
        }

        const avgPct = Math.round((sumDim / n) * 100)
        ctx.font = MONO_SM
        ctx.textBaseline = 'top'
        const uniTag = payload.universes ? ` · ${payload.universes}` : ''
        ctx.fillStyle = lit > 0 ? AMBER : 'rgba(255, 255, 255, 0.44)'
        ctx.fillText(lit > 0 ? `${lit}/${n} LIT${uniTag}` : `${n}× DARK${uniTag}`, 8, H - 13)
        const pctTxt = `${avgPct}%`
        ctx.fillStyle = lit > 0 ? 'rgba(255, 255, 255, 0.82)' : 'rgba(255, 255, 255, 0.38)'
        ctx.fillText(pctTxt, W - ctx.measureText(pctTxt).width - 8, H - 13)
        ctx.restore()
        return
    }

    // Single lamp / fixture decode preview
    const fx = payload.fixture || {}
    const railY = 16
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)'
    ctx.beginPath()
    ctx.moveTo(W / 2 - 22, railY + 0.5)
    ctx.lineTo(W / 2 + 22, railY + 0.5)
    ctx.stroke()
    drawBeam(ctx, W / 2, railY, floorY, fx, 1.25)

    const pct = Math.round(clamp01(fx.dimmer ?? 0) * 100)
    const strobeTag = Number(fx.strobe) > 0.02 ? ' · STR' : ''
    ctx.font = MONO_SM
    ctx.textBaseline = 'top'
    ctx.fillStyle = pct > 0 ? 'rgba(255, 255, 255, 0.82)' : 'rgba(255, 255, 255, 0.38)'
    ctx.fillText(pct > 0 ? `${pct}% · ${String(fx.color || '').toUpperCase()}${strobeTag}` : '0% · DARK', 8, H - 13)
    ctx.restore()
}
