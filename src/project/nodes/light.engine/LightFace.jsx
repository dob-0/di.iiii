import { useEffect, useRef } from 'react'
import { addLiveFace, faceScale } from '../liveFaces.js'
import { MAX_FLASH_HZ } from './lightEngine.js'
import { lampSeen, netAddress } from './handDmx.js'
import { channelAt, drawBeatBar, drawDmx, drawLamps, drawLevels, drawRoom, drawSay } from './lightDraw.js'
import { lightHeard, lightLineState, lightNetwork, lightNode, lightPhoto, lightResult, lightRig, lightRigState } from './lightEngineStore.js'

// The live face of a light node: it paints itself from the store, room and channel views at 30 a second and
// the small pictures at 15.

const DMX_TYPES = new Set(['light.patch', 'device.dmx.universe.out', 'device.dmx.universe.in', 'dmx.merge'])
const HAND_TYPES = new Set(['dmx.channels', 'dmx.fixture'])
const pct = (v) => `${Math.round(Number(v) * 100)} %`

const caption = (type, r, inputs) => {
    if (type === 'light.look') return r?.look ? `${r.look.name} · ${r.look.measure} beats · ${Math.round(r.bpm)} bpm` : r?.state === 'missing' ? 'this look is not in the show copy' : 'loading the look'
    if (!r?.light) return type === 'light.view' ? 'nothing arrives: wire DMX in' : 'wire a light in'
    if (type === 'light.colour') return inputs.colour || inputs.white ? `${[inputs.colour, inputs.white && `white ${inputs.white}`].filter(Boolean).join(' · ')} · ${pct(inputs.mix ?? 1)}` : 'as made: pick a colour'
    if (type === 'light.move') return `size ${pct(Math.max(0, Math.min(1, inputs.size ?? 1)))}`
    if (type === 'light.strobe') return r.on ? `strobe on · ${inputs.rate ?? 4} a beat · max ${MAX_FLASH_HZ} a second` : inputs.own === false ? 'own strobe cut' : 'strobe off'
    if (type === 'light.mix') return `A ${pct(1 - (inputs.mix ?? 0))} · B ${pct(inputs.mix ?? 0)} · level ${pct(inputs.level ?? 1)}`
    return ''
}

const dmxLine = (type, r, u) => {
    const h = lightHeard().get(u)
    const alive = Boolean(h && h.age < 1000)
    if (type === 'light.patch' || type === 'dmx.merge') return { text: r?.dmx ? type === 'dmx.merge' ? 'joined here' : 'made here' : 'nothing wired in', alive: Boolean(r?.dmx) }
    if (type === 'device.dmx.universe.in') return { text: alive ? `${h.rate} packets a second · ${h.packets} received` : h ? 'signal lost, last levels held' : 'no signal', alive }
    if (!r?.dmx) return { text: 'nothing wired in', alive: false }
    if (r.bypassed) return { text: 'bypassed, not sending', alive: false }
    if (!r.on) return { text: 'ready, not sending: turn On', alive: false }
    if (lightLineState() !== 'open') return { text: 'no way to the network here', alive: false }
    if (r.taken === u) return { text: 'another DMX Out sends this one: use DMX Merge', alive: false }
    if (h && !h.mine) return { text: 'another window is sending this one', alive: false }
    const net = lightNetwork()
    const rate = `${h?.rate || 0} a second`
    const dark = r.dark ? 'dark · ' : ''
    if (r.by === 'test') return { text: `${dark}sending · ${rate} · test line`, alive: Boolean(h?.mine) }
    const name = r.by === 'sacn' ? `sACN ${u + 1}` : `Art-Net ${netAddress(u)}`
    if (net.note) return { text: 'not going out', alive: false, why: net.note }
    if (!net.allowed) return { text: `${name} · not going out`, alive: false, why: 'real lights are off: see its settings' }
    return { text: `${dark}${name} to ${r.to || 'every box'} · up to ${r.rate}/s`, alive: Boolean(h?.mine) }
}

export default function LightFace({ node, top, width, height, zoom = 1 }) {
    const ref = useRef(null)
    const pick = useRef(null)
    const type = node.typeId
    const isDmx = DMX_TYPES.has(type)
    const scale = faceScale(zoom)
    useEffect(() => {
        const canvas = ref.current
        const g = canvas?.getContext?.('2d')
        if (!g) return undefined
        let blocks = []
        const paint = () => {
            const rig = lightRig()
            const r = lightResult(node.id)
            const inputs = lightNode(node.id)?.inputs || {}
            g.setTransform(scale, 0, 0, scale, 0, 0)
            if (!rig) { g.fillStyle = '#05080a'; g.fillRect(0, 0, width, height); drawSay(g, lightRigState() === 'missing' ? 'no show copy on this di' : 'loading the rig', width, height, { warn: lightRigState() === 'missing' }); return }
            const now = performance.now()
            if (HAND_TYPES.has(type)) {
                const rows = r?.rows || []
                const lamp = type === 'dmx.fixture' ? r?.lamps?.[r.lamps.length - r.copies] : null
                drawLevels(g, rows, width, height, { swatch: lamp ? lampSeen(lamp, r.dmx).rgb : null })
                const last = type === 'dmx.fixture' ? ` · ${r?.copies || 0} ${r?.copies === 1 ? 'lamp' : 'lamps'}` : ''
                const text = !rows.length ? 'write the channel list in the settings' : r.over ? 'does not fit: a universe ends at 512' : r.clash ? `channel ${r.clash.channel} is already used` : `universe ${r.universe} · Art-Net ${netAddress(r.universe)}${last}`
                drawSay(g, text, width, height, { warn: !rows.length || r.over || Boolean(r.clash) })
                return
            }
            if (isDmx) {
                const only = r?.universe
                const all = r?.dmx?.size ? [...r.dmx.keys()].sort((a, b) => a - b).slice(0, 8) : type === 'light.patch' ? rig.universes : []
                if (!only && !all.length) { g.fillStyle = '#05080a'; g.fillRect(0, 0, width, height); drawSay(g, type === 'device.dmx.universe.in' ? 'no signal yet' : 'wire DMX in: a number works too', width, height); blocks = []; return }
                blocks = drawDmx(g, rig, r?.dmx, only ? [only] : all, width, height - 15, { used: type === 'device.dmx.universe.in' ? null : r?.used, line: (u) => dmxLine(type, r, u), pick: pick.current, px: scale })
                const p = pick.current
                const why = !p && type === 'device.dmx.universe.out' && blocks.length ? dmxLine(type, r, blocks[0].u).why : ''
                if (why) drawSay(g, why, width, height, { warn: true })
                else drawSay(g, p ? `${p.name ? `${p.name} ${p.role} · ` : ''}U${p.u} channel ${p.channel} = ${r?.dmx?.get(p.u)?.[p.channel - 1] ?? 0}` : 'point at a channel to read it', width, height)
                return
            }
            if (type === 'light.view' && r?.lamps) { drawLamps(g, r.lamps, r.dmx, width, height); drawSay(g, `${r.lamps.length} ${r.lamps.length === 1 ? 'lamp' : 'lamps'} made by hand`, width, height); return }
            if (!rig.view) { g.fillStyle = '#05080a'; g.fillRect(0, 0, width, height); drawSay(g, type === 'light.view' ? 'wire DMX in: lamps you make show here' : 'no show copy on this di', width, height, { warn: type !== 'light.view' }); return }
            drawRoom(g, rig, r?.light || null, now, width, height, { photo: lightPhoto(), fine: width > 300 })
            const say = caption(type, r, inputs)
            if (say) drawSay(g, say, width, height, { warn: type === 'light.look' && r?.state === 'missing' })
            if (type === 'light.look' && r?.look) drawBeatBar(g, (((r.beats / r.look.measure) % 1) + 1) % 1, width, height)
        }
        const point = (event) => {
            const box = canvas.getBoundingClientRect()
            pick.current = event.type === 'pointerleave' ? null : channelAt(blocks, (event.clientX - box.left) / box.width * width, (event.clientY - box.top) / box.height * height)
        }
        if (isDmx) { canvas.addEventListener('pointermove', point); canvas.addEventListener('pointerleave', point) }
        const remove = addLiveFace(canvas, isDmx || type === 'light.view' ? 33 : 66, paint)
        return () => { remove(); canvas.removeEventListener('pointermove', point); canvas.removeEventListener('pointerleave', point) }
    }, [node.id, type, isDmx, width, height, scale])
    return <canvas ref={ref} className="raw-card-preview raw-light-face" width={Math.round(width * scale)} height={Math.round(height * scale)} style={{ top, width, height }} data-light-face={type} aria-hidden="true" />
}
