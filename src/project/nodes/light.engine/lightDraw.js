import { lampSeen } from './handDmx.js'
import { seenCells } from './lightEngine.js'

// What a light card shows. Every operator draws its own output, live: the rig in its room for a light wire,
// every channel of every light for a DMX wire. The room itself (where each light hangs, the photo) is data that
// comes with the rig; nothing here knows a venue.

const D2R = Math.PI / 180
const FONT = '"JetBrains Mono", ui-monospace, monospace'
const TEXT = '#d7dee3', MUTED = '#8b979e', LINE = 'rgba(255,255,255,.12)', CYAN = '#4df9ff', RED = '#f25f5c'
const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a < 0 ? 0 : a > 1 ? 1 : a.toFixed(3)})`

const camera = (V) => {
    const sp = Math.sin(V.pitch * D2R), cp = Math.cos(V.pitch * D2R)
    const cam = ([x, y, z]) => [x, -y * sp + z * cp, y * cp + z * sp]
    const scr = ([a, b, c]) => [V.W / 2 + V.f * a / c, V.H / 2 - V.f * b / c]
    const near = 0.05
    const cut = (a, b) => a.map((v, i) => v + (b[i] - v) * (near - a[2]) / (b[2] - a[2]))
    return {
        depth: (P) => cam(P)[2],
        at: (P) => { const c = cam(P); return c[2] > near ? scr(c) : null },
        line: (A, B) => {
            let a = cam(A), b = cam(B)
            if (a[2] < near && b[2] < near) return null
            if (a[2] < near) a = cut(a, b)
            else if (b[2] < near) b = cut(b, a)
            return [scr(a), scr(b)]
        },
    }
}
const land = (box, O, d) => {
    let s = 40
    const hit = (v) => { if (v > 1e-3 && v < s) s = v }
    if (d[2] < -1e-6) hit((box.z0 - O[2]) / d[2])
    if (d[2] > 1e-6) hit((box.z1 - O[2]) / d[2])
    if (Math.abs(d[0]) > 1e-6) hit(((d[0] > 0 ? box.x : -box.x) - O[0]) / d[0])
    if (d[1] > 1e-6) hit((box.y1 - O[1]) / d[1])
    if (d[1] < -1e-6) hit((box.y0 - O[1]) / d[1])
    return [O[0] + d[0] * s, O[1] + d[1] * s, O[2] + d[2] * s]
}
const cellColour = (c) => {
    const top = Math.max(c[0], c[1], c[2])
    return top < 2 ? null : { rgb: [c[0] * 255 / top, c[1] * 255 / top, c[2] * 255 / top], a: 0.2 + 0.8 * Math.pow(top / 255, 0.7) }
}

/** The rig in its room, `w` x `h` at 0,0. `fine` draws every cell's own beam; otherwise one beam per head. */
export const drawRoom = (g, rig, frame, ms, w, h, { photo = null, fine = false } = {}) => {
    const V = rig.view
    g.save()
    g.beginPath(); g.rect(0, 0, w, h); g.clip()
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h)
    if (!V) { g.restore(); return }
    const k = Math.max(w / V.W, h / V.H)
    g.translate((w - V.W * k) / 2, (h - V.H * k) / 2)
    g.scale(k, k)
    if (photo) g.drawImage(photo, 0, 0, V.W, V.H)
    if (!frame) { g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(0, 0, V.W, V.H); g.restore(); return }
    const cam = camera(V)
    const seen = rig.fixtures.map((f) => seenCells(f, frame.v, ms).map(cellColour))
    g.globalCompositeOperation = 'lighter'
    let sum = 0
    const mean = [0, 0, 0]
    for (const cells of seen) for (const c of cells) if (c) { sum += c.a; for (let i = 0; i < 3; i++) mean[i] += c.rgb[i] * c.a }
    if (sum) { g.fillStyle = rgba(mean.map((x) => x / sum), Math.min(0.3, sum / 260)); g.fillRect(0, 0, V.W, V.H) }
    V.BACK.forEach((P, b) => {
        const cells = seen[V.pixel[b + 3]]
        const up = V.ceiling - P[2], half = up * Math.tan(5 * D2R)
        cells.forEach((c, i) => {
            const x = P[0] + 0.5 - (i + 0.5) / cells.length
            const o = cam.at([x, P[1], P[2]])
            if (!o) return
            if (c) {
                const l = cam.at([x - half, P[1], P[2] + up]), r = cam.at([x + half, P[1], P[2] + up])
                const gr = g.createLinearGradient(0, o[1], 0, l[1])
                gr.addColorStop(0, rgba(c.rgb, 0.95 * c.a)); gr.addColorStop(1, rgba(c.rgb, 0.2 * c.a))
                g.fillStyle = gr
                g.beginPath(); g.moveTo(o[0] - 0.6, o[1]); g.lineTo(l[0], l[1]); g.lineTo(r[0], r[1]); g.lineTo(o[0] + 0.6, o[1]); g.fill()
            }
            g.fillStyle = c ? rgba(c.rgb, 0.95) : 'rgba(110,116,120,.45)'
            g.fillRect(o[0] - 0.8, o[1] - 1.5, 1.7, 3)
        })
    })
    const heads = [...V.LT.map((at, i) => [at, 1, V.left[i], 1]), ...V.RT.map((at, i) => [at, -1, V.right[i], -1])]
    g.lineCap = 'round'
    for (const [at, inward, index, side] of heads) {
        const f = rig.fixtures[index]
        const v = frame.v
        const turn = (((v[f.at.pan] << 8) | v[f.at.pan_fine]) - 32768) * V.panDeg / 65535 * side * D2R
        const tilt = (((v[f.at.tilt] << 8) | v[f.at.tilt_fine]) - 32768) * V.tiltDeg / 65535 * D2R
        const d = [inward * Math.sin(tilt) * Math.cos(turn), -Math.sin(tilt) * Math.sin(turn), -Math.cos(tilt)]
        const cells = seen[index]
        const beams = fine ? cells : [cells.reduce((a, c) => (!a || (c && c.a > a.a) ? c : a), null)]
        beams.forEach((c, i) => {
            const O = [at[0], at[1] + V.spacing * (fine ? i - (cells.length - 1) / 2 : 0) * 0.12, at[2]]
            const p = cam.at(O)
            if (c) {
                const E = land(V.box, O, d)
                const s = cam.line(O, E)
                if (s) {
                    const [[x0, y0], [x1, y1]] = s
                    const gr = g.createLinearGradient(x0, y0, x1, y1)
                    gr.addColorStop(0, rgba(c.rgb, c.a)); gr.addColorStop(1, rgba(c.rgb, c.a * 0.25))
                    g.strokeStyle = gr
                    for (const [lw, al] of fine ? [[7, 0.07], [2.6, 0.16], [0.9, 0.5]] : [[7, 0.2], [2.4, 0.6]]) {
                        g.globalAlpha = al; g.lineWidth = lw
                        g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke()
                    }
                    g.globalAlpha = 1
                }
            }
            if (p) { g.fillStyle = c ? rgba(c.rgb, 0.95) : 'rgba(110,116,120,.55)'; g.fillRect(p[0] - 1.2, p[1] - 1.2, 2.6, 2.6) }
        })
    }
    V.SIDE.forEach(([A, B], s) => {
        const a = cam.at(A), b = cam.at(B)
        const cells = seen[V.pixel[s < 3 ? s : s + 9]]
        cells.forEach((c, i) => {
            const t = (i + 0.5) / cells.length, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t
            if (c) { g.fillStyle = rgba(c.rgb, 0.18 * c.a); g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill() }
            g.fillStyle = c ? rgba(c.rgb, 0.95) : 'rgba(110,116,120,.5)'
            g.fillRect(x - 1, y - 1, 2.2, 2.2)
        })
    })
    g.restore()
}

// One channel's own colour, by what it does: a red channel is red, a head's place is amber, a dimmer is white.
const roleTint = (role) => {
    if (/^(r\d*|red)$/.test(role)) return [255, 60, 70]
    if (/^(g\d*|green)$/.test(role)) return [70, 235, 110]
    if (/^(b\d*|blue)$/.test(role)) return [80, 130, 255]
    if (/^(w\d*|white|dimmer.*)$/.test(role)) return [240, 244, 246]
    if (/^(pan|tilt)/.test(role)) return [255, 179, 71]
    if (/^(strobe|shutter)/.test(role)) return [242, 95, 92]
    return [77, 249, 255]
}

// Where every channel sits on the face: a row per light, a column per channel, a block per universe. A universe
// with no known light in it is a plain 32 x 16 field.
export const dmxLayout = (rig, universes, w, h, used = null) => {
    const head = 13, gap = 5, name = 24
    const blocks = universes.map((u) => {
        const lights = (rig?.fixtures || []).filter((f) => f.universe === u).sort((a, b) => a.address - b.address)
        const marks = used?.get(u)
        // a channel in use that belongs to no known light: show all 512, so nothing sent is out of sight
        const loose = marks && lights.length && marks.some((m, i) => m && !lights.some((f) => i >= f.address - 1 && i < f.address - 1 + f.channels.length))
        return lights.length && !loose ? { u, lights, rows: lights.length, cols: Math.max(...lights.map((f) => f.channels.length)) } : { u, lights: null, rows: 16, cols: 32 }
    })
    const across = w > 460 && blocks.length > 1 ? 2 : 1
    const bw = (w - gap * (across - 1)) / across
    const lines = []
    for (let i = 0; i < blocks.length; i += across) lines.push(blocks.slice(i, i + across))
    const rows = lines.reduce((n, l) => n + Math.max(...l.map((b) => b.rows)), 0)
    const ch = Math.max(2, (h - lines.length * head - gap * (lines.length - 1)) / Math.max(1, rows))
    let y = 0
    for (const l of lines) {
        l.forEach((b, i) => Object.assign(b, { x: i * (bw + gap), y, w: bw, ch, cw: (bw - (b.lights ? name : 0)) / b.cols, x0: i * (bw + gap) + (b.lights ? name : 0), y0: y + head }))
        y += head + ch * Math.max(...l.map((b) => b.rows)) + gap
    }
    return blocks
}
export const channelAt = (blocks, x, y) => {
    for (const b of blocks) {
        const col = Math.floor((x - b.x0) / b.cw), row = Math.floor((y - b.y0) / b.ch)
        if (col < 0 || row < 0 || row >= b.rows || col >= b.cols) continue
        if (!b.lights) return { u: b.u, channel: row * 32 + col + 1, name: '', role: '' }
        const f = b.lights[row]
        if (col < f.channels.length) return { u: b.u, channel: f.address + col, name: f.name, role: f.channels[col].replace(/_/g, ' ') }
    }
    return null
}

/** Every channel, live. `line(u)` = { text, alive } is what the face says beside the universe's number. */
export const drawDmx = (g, rig, dmx, universes, w, h, { line, pick = null, px = 1, used = null } = {}) => {
    g.fillStyle = '#05080a'; g.fillRect(0, 0, w, h)
    const blocks = dmxLayout(rig, universes, w, h, used)
    g.textBaseline = 'middle'
    for (const b of blocks) {
        const data = dmx?.get(b.u)
        const say = line?.(b.u) || { text: '', alive: Boolean(data) }
        g.font = `600 9px ${FONT}`; g.textAlign = 'left'
        g.fillStyle = say.alive ? '#50fa7b' : '#5b666c'; g.fillRect(b.x, b.y + 3, 6, 6)
        g.fillStyle = TEXT; g.fillText(`U${b.u}`, b.x + 10, b.y + 6.5)
        g.fillStyle = MUTED; g.font = `500 8.5px ${FONT}`
        g.fillText(say.text, b.x + 30, b.y + 6.5, b.w - 32)
        const digits = b.cw * px >= 17 && b.ch * px >= 9
        const size = Math.min(b.ch * 0.75, b.cw * 0.42)
        for (let row = 0; row < b.rows; row++) {
            const f = b.lights?.[row]
            const y = b.y0 + row * b.ch
            if (f) { g.font = `600 ${Math.min(8.5, b.ch * 0.85)}px ${FONT}`; g.textAlign = 'left'; g.fillStyle = MUTED; g.fillText(f.name, b.x, y + b.ch / 2, 22) }
            const cols = f ? f.channels.length : b.cols
            for (let col = 0; col < cols; col++) {
                const v = data ? data[(f ? f.address - 1 : row * 32) + col] : 0
                const tint = f ? roleTint(f.channels[col]) : [77, 249, 255]
                const x = b.x0 + col * b.cw
                g.fillStyle = 'rgba(255,255,255,.05)'; g.fillRect(x, y, b.cw - 0.6, b.ch - 0.6)
                if (v) { g.fillStyle = rgba(tint, 0.18 + 0.82 * v / 255); g.fillRect(x, y, b.cw - 0.6, b.ch - 0.6) }
                if (digits) {
                    g.font = `600 ${size}px ${FONT}`; g.textAlign = 'center'
                    g.fillStyle = v > 120 ? '#05080a' : TEXT; g.fillText(String(v), x + (b.cw - 0.6) / 2, y + b.ch / 2)
                }
                if (pick && pick.u === b.u && pick.channel === (f ? f.address : row * 32 + 1) + col) { g.strokeStyle = CYAN; g.lineWidth = 1.4; g.strokeRect(x - 0.4, y - 0.4, b.cw + 0.2, b.ch + 0.2) }
            }
        }
    }
    return blocks
}

export const drawSay = (g, text, w, h, { warn = false } = {}) => {
    g.font = `600 9px ${FONT}`; g.textAlign = 'left'; g.textBaseline = 'middle'
    g.fillStyle = 'rgba(5,8,10,.78)'; g.fillRect(0, h - 15, w, 15)
    g.fillStyle = warn ? RED : TEXT; g.fillText(text, 5, h - 7, w - 10)
}
export const drawBeatBar = (g, at, w, h) => {
    g.fillStyle = LINE; g.fillRect(0, h - 17, w, 2)
    g.fillStyle = CYAN; g.fillRect(0, h - 17, w * at, 2)
}

/** The channels one card makes: a fader per channel with its number, its name and its level 0..255. */
export const drawLevels = (g, rows, w, h, { swatch = null } = {}) => {
    g.fillStyle = '#05080a'; g.fillRect(0, 0, w, h)
    if (!rows.length) return
    const left = swatch ? 26 : 0
    if (swatch) { g.fillStyle = `rgb(${swatch.map((c) => Math.round(c)).join(',')})`; g.fillRect(4, 5, 16, h - 26); g.strokeStyle = LINE; g.lineWidth = 1; g.strokeRect(4.5, 5.5, 15, h - 27) }
    const lines = rows.length > 16 ? 2 : 1
    const per = Math.ceil(rows.length / lines)
    const cw = Math.min(34, (w - left - 6) / per), lh = (h - 17) / lines
    rows.forEach((row, i) => {
        const x = left + 4 + (i % per) * cw, y = Math.floor(i / per) * lh
        const top = y + 12, bottom = y + lh - 10
        const tint = roleTint(row.role.replace(/ /g, '_'))
        g.fillStyle = 'rgba(255,255,255,.06)'; g.fillRect(x, top, cw - 2, bottom - top)
        const up = (bottom - top) * row.level / 255
        g.fillStyle = rgba(tint, 0.9); g.fillRect(x, bottom - up, cw - 2, up)
        if (cw < 11) return
        g.textAlign = 'center'; g.textBaseline = 'middle'
        g.font = `600 ${cw < 16 ? 6.5 : 8.5}px ${FONT}`; g.fillStyle = TEXT; g.fillText(String(row.level), x + (cw - 2) / 2, y + 6.5)
        g.font = `500 ${cw < 16 ? 6 : 7.5}px ${FONT}`; g.fillStyle = MUTED; g.fillText(String(row.channel), x + (cw - 2) / 2, bottom + 5.5)
    })
}

/** Lamps made by hand, seen from the front: colour and level, and where a head points. */
export const drawLamps = (g, lamps, dmx, w, h) => {
    g.fillStyle = '#05080a'; g.fillRect(0, 0, w, h)
    const across = Math.max(1, Math.min(lamps.length, Math.ceil(Math.sqrt(lamps.length * w / Math.max(1, h)))))
    const down = Math.ceil(lamps.length / across)
    const cw = w / across, ch = (h - 15) / down
    const r = Math.max(2, Math.min(cw, ch) * 0.2)
    lamps.forEach((lamp, i) => {
        const x = (i % across + 0.5) * cw, y = Math.floor(i / across) * ch + ch * 0.32
        const { rgb, pan, tilt } = lampSeen(lamp, dmx)
        const lit = Math.max(...rgb) / 255
        const dx = pan === null ? 0 : (pan / 255 - 0.5) * cw * 0.8, dy = ch * (tilt === null ? 0.42 : 0.2 + 0.3 * Math.abs(tilt / 255 - 0.5) * 2)
        if (lit > 0.01) {
            const beam = g.createLinearGradient(x, y, x + dx, y + dy)
            beam.addColorStop(0, rgba(rgb.map((c) => c / lit), 0.55 * lit)); beam.addColorStop(1, rgba(rgb.map((c) => c / lit), 0))
            g.fillStyle = beam
            g.beginPath(); g.moveTo(x - r * 0.6, y); g.lineTo(x + r * 0.6, y); g.lineTo(x + dx + r * 1.7, y + dy); g.lineTo(x + dx - r * 1.7, y + dy); g.fill()
        }
        g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = `rgb(${rgb.map((c) => Math.round(c)).join(',')})`; g.fill()
        g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1; g.stroke()
        if (cw > 34 && ch > 34) { g.font = `600 8px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = MUTED; g.fillText(`${lamp.name} · ${lamp.address}`, x, y + ch * 0.6, cw - 4) }
    })
}
