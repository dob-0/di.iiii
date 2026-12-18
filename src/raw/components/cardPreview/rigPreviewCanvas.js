// Pure 2D canvas preview renderer for lighting cards (`kind: 'rig'`) inside CardPreview.
// Zero WebGL contexts, zero DOM/HTML overlay clutter — draws real live light, beams,
// colours, pan/tilt, APC40 8×5 pad matrix, cue stack, and rig layout directly onto
// the card's native 184×104 preview canvas in square-cornered di technical style.

import { decodeFixtureFromDmx } from '../../../project/nodes/light.mirror/lightMirrorModel.js'

const MONO = '600 8px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace'
const MONO_SM = '500 7.5px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace'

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

// Standard Hayfilm Main Room 33-fixture patch summary for the Desk overview canvas
// (15 Back Arc BAR1240PIX57 on U2/U3, 9 Right Truss MovingBar43 on U4, 9 Left Truss MovingBar43 on U5).
const DESK_RIG_POINTS = [
    ...Array.from({ length: 8 }, (_, i) => ({
        profile: 'BAR1240PIX57', universe: 2, address: 1 + i * 57,
        nx: 0.16 + (i / 14) * 0.68, ny: i < 3 ? 0.36 - i * 0.05 : 0.21,
    })),
    ...Array.from({ length: 7 }, (_, i) => ({
        profile: 'BAR1240PIX57', universe: 3, address: 1 + i * 57,
        nx: 0.16 + ((i + 8) / 14) * 0.68, ny: i > 3 ? 0.21 + (i - 3) * 0.05 : 0.21,
    })),
    ...Array.from({ length: 9 }, (_, i) => ({
        profile: 'MovingBar43', universe: 5, address: 1 + i * 43,
        nx: 0.09, ny: 0.36 + (i / 8) * 0.42,
    })),
    ...Array.from({ length: 9 }, (_, i) => ({
        profile: 'MovingBar43', universe: 4, address: 1 + i * 43,
        nx: 0.91, ny: 0.36 + (i / 8) * 0.42,
    })),
]

const drawBeam = (ctx, x, y, floorY, { dimmer = 0, color = '#000000', pan = 0.5, tilt = 0.5, zoom = 0.4 }, widthScale = 1) => {
    const dim = clamp01(dimmer)
    const rgb = parseHexRgb(color)
    ctx.fillStyle = dim > 0.02 ? rgba(rgb, 0.5 + 0.5 * dim) : 'rgba(255, 255, 255, 0.22)'
    ctx.fillRect(x - 2, y - 1.5, 4, 3)

    if (dim <= 0.01 || (rgb[0] === 0 && rgb[1] === 0 && rgb[2] === 0)) return

    const sway = (clamp01(pan) - 0.5) * 34 + (clamp01(tilt) - 0.5) * 16
    const spread = (6 + clamp01(zoom) * 14) * widthScale
    const hitX = x + sway
    const grad = ctx.createLinearGradient(x, y, hitX, floorY)
    grad.addColorStop(0, rgba(rgb, 0.64 * dim))
    grad.addColorStop(0.7, rgba(rgb, 0.22 * dim))
    grad.addColorStop(1, rgba(rgb, 0.02 * dim))

    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.moveTo(x - 2, y + 1.5)
    ctx.lineTo(x + 2, y + 1.5)
    ctx.lineTo(hitX + spread, floorY)
    ctx.lineTo(hitX - spread, floorY)
    ctx.closePath()
    ctx.fill()

    ctx.fillStyle = rgba(rgb, 0.36 * dim)
    ctx.beginPath()
    ctx.ellipse(hitX, floorY, spread * 0.85, Math.max(1.8, spread * 0.18), 0, 0, Math.PI * 2)
    ctx.fill()
}

const drawDeskPreview = (ctx, w, h, payload) => {
    const frame = payload.dmxFrame
    const master = clamp01(payload.master ?? 0)
    const blackout = Boolean(payload.blackout)
    const bpm = Number.isFinite(payload.bpm) ? Math.round(payload.bpm) : 120
    const look = fitText(payload.look || 'no look', 18)

    // Top telemetry strip
    ctx.font = MONO
    ctx.textBaseline = 'top'
    ctx.fillStyle = blackout ? '#ff5555' : (frame ? '#4df9ff' : 'rgba(255,255,255,0.45)')
    ctx.fillText(blackout ? 'BLACKOUT' : (frame ? 'LIVE RO' : 'OFFLINE'), 6, 4)

    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)'
    const rightMeta = `${bpm} BPM · M${Math.round(master * 100)}%`
    const mw = ctx.measureText(rightMeta).width
    ctx.fillText(rightMeta, w - mw - 6, 4)

    // Stage outline
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)'
    ctx.lineWidth = 1
    ctx.strokeRect(8, 16, w - 16, h - 35)

    let litCount = 0
    if (frame && frame.universes) {
        for (const pt of DESK_RIG_POINTS) {
            const state = decodeFixtureFromDmx(frame, pt)
            const cx = pt.nx * w
            const cy = 14 + pt.ny * (h - 28)
            const rgb = parseHexRgb(state.color)
            if (state.dimmer > 0.01) {
                litCount += 1
                const r = 3 + state.dimmer * 8
                const rad = ctx.createRadialGradient(cx, cy, 0.5, cx, cy, r)
                rad.addColorStop(0, rgba(rgb, 0.95 * state.dimmer))
                rad.addColorStop(1, rgba(rgb, 0))
                ctx.fillStyle = rad
                ctx.beginPath()
                ctx.arc(cx, cy, r, 0, Math.PI * 2)
                ctx.fill()
            }
            ctx.fillStyle = state.dimmer > 0.01 ? rgba(rgb, 0.92) : 'rgba(255, 255, 255, 0.16)'
            ctx.fillRect(cx - 1.5, cy - 1.5, 3, 3)
        }
    }

    // Active look + lit fixture count above master meter
    ctx.font = MONO_SM
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)'
    ctx.fillText(look, 8, h - 16)
    const countTxt = `${litCount}/33`
    ctx.fillStyle = litCount > 0 ? '#f5a623' : 'rgba(255, 255, 255, 0.4)'
    ctx.fillText(countTxt, w - ctx.measureText(countTxt).width - 8, h - 16)

    // Bottom master meter bar
    ctx.fillStyle = 'rgba(255, 255, 255, 0.10)'
    ctx.fillRect(8, h - 6, w - 16, 3)
    ctx.fillStyle = blackout ? '#ff5555' : (frame ? '#4df9ff' : 'rgba(255, 255, 255, 0.2)')
    ctx.fillRect(8, h - 6, Math.round((w - 16) * (blackout ? 0 : master)), 3)
}

const drawApc40Preview = (ctx, w, h, payload) => {
    const apc = payload.apc || {}
    ctx.textBaseline = 'top'

    if (!apc.connected) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)'
        ctx.strokeRect(6, 6, w - 12, h - 12)
        ctx.font = MONO
        ctx.fillStyle = 'rgba(255, 255, 255, 0.45)'
        ctx.fillText('APC40 · WIRE DESK', 14, h / 2 - 4)
        return
    }

    // Header strip: Page badge + active pad look name
    ctx.font = MONO
    ctx.fillStyle = '#4df9ff'
    ctx.fillText(`P${apc.page}/${apc.totalPages}`, 6, 4)

    ctx.fillStyle = apc.activePad ? '#f5a623' : 'rgba(255, 255, 255, 0.65)'
    const headLook = fitText(apc.look || 'no pad', 20)
    ctx.fillText(headLook, 34, 4)

    // 8×5 real APC40 clip matrix
    const cols = 8
    const rows = 5
    const gx = 6
    const gy = 16
    const gw = w - 12
    const gh = 66
    const gap = 2
    const cellW = Math.floor((gw - gap * (cols - 1)) / cols)
    const cellH = Math.floor((gh - gap * (rows - 1)) / rows)

    const padMap = new Map()
    for (const p of (apc.pagePads || [])) {
        padMap.set(`${p.row}:${p.column}`, p)
    }

    for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
            const px = gx + c * (cellW + gap)
            const py = gy + r * (cellH + gap)
            const pad = padMap.get(`${r}:${c}`)
            const isActive = Boolean(pad && apc.activePad && pad.id === apc.activePad.id && pad.slot === apc.activePad.slot)

            if (isActive) {
                ctx.fillStyle = '#f5a623'
                ctx.fillRect(px, py, cellW, cellH)
                ctx.strokeStyle = '#ffffff'
                ctx.lineWidth = 1
                ctx.strokeRect(px + 0.5, py + 0.5, cellW - 1, cellH - 1)
            } else if (pad) {
                const norm = Math.max(0.14, Math.min(0.88, (Number(pad.brightness) || 0) / 40))
                ctx.fillStyle = `rgba(77, 249, 255, ${(0.12 + norm * 0.36).toFixed(3)})`
                ctx.fillRect(px, py, cellW, cellH)
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)'
                ctx.lineWidth = 1
                ctx.strokeRect(px + 0.5, py + 0.5, cellW - 1, cellH - 1)
            } else {
                ctx.fillStyle = 'rgba(255, 255, 255, 0.03)'
                ctx.fillRect(px, py, cellW, cellH)
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)'
                ctx.lineWidth = 1
                ctx.strokeRect(px + 0.5, py + 0.5, cellW - 1, cellH - 1)
            }
        }
    }

    // Bottom MIDI telemetry bar (real counts from /light/api/midi)
    const counts = apc.counts || {}
    const kn = Number(counts.kn) || 0
    const grp = Number(counts.grp) || 0
    const hit = Number(counts.hit) || 0
    ctx.font = MONO_SM
    ctx.fillStyle = 'rgba(255, 255, 255, 0.62)'
    ctx.fillText(`${apc.maps} MIDI · ${kn} KN · ${grp} GRP · ${hit} HIT`, 6, h - 14)

    if (payload.midiInConnected) {
        ctx.fillStyle = '#4df9ff'
        ctx.fillRect(w - 10, h - 12, 4, 4)
    }
}

const drawCuesPreview = (ctx, w, h, payload) => {
    const cues = payload.cues || {}
    ctx.textBaseline = 'top'

    if (!cues.connected) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)'
        ctx.strokeRect(6, 6, w - 12, h - 12)
        ctx.font = MONO
        ctx.fillStyle = 'rgba(255, 255, 255, 0.45)'
        ctx.fillText('CUES · WIRE DESK', 14, h / 2 - 4)
        return
    }

    // Top bar: Cue count + active layer merge badge
    ctx.font = MONO
    ctx.fillStyle = '#4df9ff'
    ctx.fillText(`CUE ${cues.index || 0}/${cues.count || 0}`, 6, 4)

    const layerTxt = fitText((cues.layer || 'cue · LTP').toUpperCase(), 14)
    ctx.fillStyle = '#f5a623'
    ctx.fillText(layerTxt, w - ctx.measureText(layerTxt).width - 6, 4)

    // 4-row cue window centered on current cue
    const list = Array.isArray(cues.list) ? cues.list : []
    const curIdx = Math.max(0, (cues.index || 1) - 1)
    const start = Math.max(0, Math.min(Math.max(0, list.length - 4), curIdx - 1))
    const rows = list.slice(start, start + 4)

    const rowH = 15
    for (let i = 0; i < rows.length; i += 1) {
        const c = rows[i]
        const ry = 17 + i * rowH
        const isCur = c.index === cues.index
        if (isCur) {
            ctx.fillStyle = 'rgba(245, 166, 35, 0.20)'
            ctx.fillRect(6, ry, w - 12, rowH - 1)
            ctx.fillStyle = '#f5a623'
            ctx.fillRect(6, ry, 2, rowH - 1)
        }
        ctx.font = MONO_SM
        ctx.fillStyle = isCur ? '#ffffff' : 'rgba(255, 255, 255, 0.56)'
        ctx.fillText(fitText(c.name, 20), 11, ry + 3)

        const timing = `${c.fade || 0}s`
        ctx.fillStyle = isCur ? '#f5a623' : 'rgba(255, 255, 255, 0.34)'
        ctx.fillText(timing, w - ctx.measureText(timing).width - 8, ry + 3)
    }

    // On-air look + progress bar
    ctx.font = MONO_SM
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)'
    ctx.fillText(`ON AIR · ${fitText(cues.look || '—', 18)}`, 6, h - 16)

    ctx.fillStyle = 'rgba(255, 255, 255, 0.10)'
    ctx.fillRect(6, h - 6, w - 12, 3)
    ctx.fillStyle = cues.running ? '#4df9ff' : '#f5a623'
    ctx.fillRect(6, h - 6, Math.round((w - 12) * clamp01(cues.progress || 0)), 3)
}

export function drawRigPreview(ctx, payload) {
    if (!ctx || !payload) return
    const w = ctx.canvas.width
    const h = ctx.canvas.height
    ctx.fillStyle = '#05070a'
    ctx.fillRect(0, 0, w, h)

    if (payload.mode === 'desk') {
        drawDeskPreview(ctx, w, h, payload)
        return
    }
    if (payload.mode === 'apc40') {
        drawApc40Preview(ctx, w, h, payload)
        return
    }
    if (payload.mode === 'cues') {
        drawCuesPreview(ctx, w, h, payload)
        return
    }

    // Subtle floor reference line (native di hairline)
    const floorY = h - 18
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(6, floorY)
    ctx.lineTo(w - 6, floorY)
    ctx.stroke()

    if (payload.mode === 'group') {
        const fixtures = Array.isArray(payload.fixtures) ? payload.fixtures : []
        const n = fixtures.length
        if (!n) return
        const railY = 18
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)'
        ctx.beginPath()
        ctx.moveTo(12, railY)
        ctx.lineTo(w - 12, railY)
        ctx.stroke()

        let lit = 0
        let sumDim = 0
        const span = Math.max(1, w - 28)
        const widthScale = n > 10 ? 0.52 : 0.72
        for (let i = 0; i < n; i += 1) {
            const fx = fixtures[i]
            const d = clamp01(fx?.dimmer ?? 0)
            if (d > 0.01) lit += 1
            sumDim += d
            const x = n === 1 ? w / 2 : 14 + (i / (n - 1)) * span
            drawBeam(ctx, x, railY, floorY, fx, widthScale)
        }

        const avgPct = Math.round((sumDim / n) * 100)
        ctx.font = MONO_SM
        ctx.textBaseline = 'top'
        ctx.fillStyle = lit > 0 ? '#f5a623' : 'rgba(255, 255, 255, 0.42)'
        ctx.fillText(lit > 0 ? `${lit}/${n} LIT` : `${n}× DARK`, 8, h - 12)
        const pctTxt = `${avgPct}%`
        ctx.fillStyle = lit > 0 ? 'rgba(255, 255, 255, 0.78)' : 'rgba(255, 255, 255, 0.36)'
        ctx.fillText(pctTxt, w - ctx.measureText(pctTxt).width - 8, h - 12)
        return
    }

    // Single lamp / fixture decode preview
    const fx = payload.fixture || {}
    const railY = 16
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)'
    ctx.beginPath()
    ctx.moveTo(w / 2 - 22, railY)
    ctx.lineTo(w / 2 + 22, railY)
    ctx.stroke()
    drawBeam(ctx, w / 2, railY, floorY, fx, 1.25)

    const pct = Math.round(clamp01(fx.dimmer ?? 0) * 100)
    ctx.font = MONO_SM
    ctx.textBaseline = 'top'
    ctx.fillStyle = pct > 0 ? 'rgba(255, 255, 255, 0.78)' : 'rgba(255, 255, 255, 0.36)'
    ctx.fillText(pct > 0 ? `${pct}% · ${String(fx.color || '').toUpperCase()}` : '0% · DARK', 8, h - 12)
}
