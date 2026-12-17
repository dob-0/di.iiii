// Pure 2D canvas preview renderer for lighting cards (`kind: 'rig'`) inside CardPreview.
// Zero WebGL contexts, zero DOM/HTML overlay clutter — draws real live light, beams,
// colours, pan/tilt and rig layout directly onto the card's native 184×104 preview canvas.

import { decodeFixtureFromDmx } from '../../../project/nodes/light.mirror/lightMirrorModel.js'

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

// Standard Hayfilm Main Room 33-fixture patch summary for the Desk overview canvas
// (15 Back Arc BAR1240PIX57 on U2/U3, 9 Right Truss MovingBar43 on U4, 9 Left Truss MovingBar43 on U5).
const DESK_RIG_POINTS = [
    // Back arc U2 (1..8) + U3 (9..15)
    ...Array.from({ length: 8 }, (_, i) => ({
        profile: 'BAR1240PIX57', universe: 2, address: 1 + i * 57,
        nx: 0.16 + (i / 14) * 0.68, ny: i < 3 ? 0.34 - i * 0.06 : 0.16,
    })),
    ...Array.from({ length: 7 }, (_, i) => ({
        profile: 'BAR1240PIX57', universe: 3, address: 1 + i * 57,
        nx: 0.16 + ((i + 8) / 14) * 0.68, ny: i > 3 ? 0.16 + (i - 3) * 0.06 : 0.16,
    })),
    // Left truss U5 (1..9)
    ...Array.from({ length: 9 }, (_, i) => ({
        profile: 'MovingBar43', universe: 5, address: 1 + i * 43,
        nx: 0.09, ny: 0.36 + (i / 8) * 0.46,
    })),
    // Right truss U4 (1..9)
    ...Array.from({ length: 9 }, (_, i) => ({
        profile: 'MovingBar43', universe: 4, address: 1 + i * 43,
        nx: 0.91, ny: 0.36 + (i / 8) * 0.46,
    })),
]

const drawBeam = (ctx, x, y, floorY, { dimmer = 0, color = '#000000', pan = 0.5, tilt = 0.5, zoom = 0.4 }, widthScale = 1) => {
    const dim = clamp01(dimmer)
    const rgb = parseHexRgb(color)
    // Fixture housing dot
    ctx.fillStyle = dim > 0.02 ? rgba(rgb, 0.45 + 0.55 * dim) : 'rgba(255, 255, 255, 0.22)'
    ctx.fillRect(x - 2, y - 1.5, 4, 3)

    if (dim <= 0.01 || (rgb[0] === 0 && rgb[1] === 0 && rgb[2] === 0)) return

    const sway = (clamp01(pan) - 0.5) * 34 + (clamp01(tilt) - 0.5) * 16
    const spread = (6 + clamp01(zoom) * 14) * widthScale
    const hitX = x + sway
    const grad = ctx.createLinearGradient(x, y, hitX, floorY)
    grad.addColorStop(0, rgba(rgb, 0.62 * dim))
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

    // Floor pool
    ctx.fillStyle = rgba(rgb, 0.35 * dim)
    ctx.beginPath()
    ctx.ellipse(hitX, floorY, spread * 0.85, Math.max(1.8, spread * 0.18), 0, 0, Math.PI * 2)
    ctx.fill()
}

export function drawRigPreview(ctx, payload) {
    if (!ctx || !payload) return
    const w = ctx.canvas.width
    const h = ctx.canvas.height
    ctx.fillStyle = '#05070a'
    ctx.fillRect(0, 0, w, h)

    // Subtle floor reference line (native di hairline)
    const floorY = h - 14
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(6, floorY)
    ctx.lineTo(w - 6, floorY)
    ctx.stroke()

    if (payload.mode === 'desk') {
        const frame = payload.dmxFrame
        // Stage outline
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)'
        ctx.strokeRect(10, 10, w - 20, h - 26)

        if (frame && frame.universes) {
            for (const pt of DESK_RIG_POINTS) {
                const state = decodeFixtureFromDmx(frame, pt)
                const cx = pt.nx * w
                const cy = pt.ny * (h - 14) + 2
                const rgb = parseHexRgb(state.color)
                if (state.dimmer > 0.01) {
                    const r = 3 + state.dimmer * 8
                    const rad = ctx.createRadialGradient(cx, cy, 0.5, cx, cy, r)
                    rad.addColorStop(0, rgba(rgb, 0.95 * state.dimmer))
                    rad.addColorStop(1, rgba(rgb, 0))
                    ctx.fillStyle = rad
                    ctx.beginPath()
                    ctx.arc(cx, cy, r, 0, Math.PI * 2)
                    ctx.fill()
                }
                ctx.fillStyle = state.dimmer > 0.01 ? rgba(rgb, 0.9) : 'rgba(255, 255, 255, 0.16)'
                ctx.fillRect(cx - 1.5, cy - 1.5, 3, 3)
            }
        }

        // Bottom master meter bar (flat square di bar)
        const master = clamp01(payload.master ?? 0)
        const blackout = Boolean(payload.blackout)
        ctx.fillStyle = 'rgba(255, 255, 255, 0.10)'
        ctx.fillRect(8, h - 7, w - 16, 3)
        ctx.fillStyle = blackout ? '#ff5555' : (frame ? '#4df9ff' : 'rgba(255, 255, 255, 0.2)')
        ctx.fillRect(8, h - 7, Math.round((w - 16) * (blackout ? 0 : master)), 3)
        return
    }

    if (payload.mode === 'group') {
        const fixtures = Array.isArray(payload.fixtures) ? payload.fixtures : []
        const n = fixtures.length
        if (!n) return
        // Truss rail line
        const railY = 18
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)'
        ctx.beginPath()
        ctx.moveTo(12, railY)
        ctx.lineTo(w - 12, railY)
        ctx.stroke()

        const span = Math.max(1, w - 28)
        const widthScale = n > 10 ? 0.52 : 0.72
        for (let i = 0; i < n; i += 1) {
            const x = n === 1 ? w / 2 : 14 + (i / (n - 1)) * span
            drawBeam(ctx, x, railY, floorY, fixtures[i], widthScale)
        }
        return
    }

    // Single lamp / fixture decode preview
    const railY = 16
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)'
    ctx.beginPath()
    ctx.moveTo(w / 2 - 22, railY)
    ctx.lineTo(w / 2 + 22, railY)
    ctx.stroke()
    drawBeam(ctx, w / 2, railY, floorY, payload.fixture || {}, 1.25)
}
