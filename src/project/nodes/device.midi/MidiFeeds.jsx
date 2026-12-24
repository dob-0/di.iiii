import { useEffect, useRef } from 'react'
import { fromWanted, isControl, midiHub } from './midiHub.js'

// The hands of MIDI In and MIDI Control: mounted with the project, not with a window, so a controller works
// the moment the board is open (TouchDesigner's rule: an operator runs, its viewer is only a view).

export function MidiInFeed({ node, onLiveOutput, hub = midiHub }) {
    const { deviceId = '', deviceName = '', channel = 0 } = node.values || {}
    const { id } = node
    useEffect(() => hub.use(id), [hub, id])
    useEffect(() => {
        const held = new Set()
        let count = 0
        const put = (port, value) => onLiveOutput?.(id, port, value)
        const off = hub.onMessage((m) => {
            if (!fromWanted(m, { deviceId, deviceName, channel })) return
            count += 1
            if (m.kind === 'note') {
                const key = `${m.device}:${m.channel}:${m.number}`
                if (m.on) held.add(key); else held.delete(key)
                put('note', m.number); put('velocity', m.raw); put('gate', held.size ? 1 : 0)
            } else if (m.kind === 'cc') { put('cc', m.number); put('value', m.raw) }
            else if (m.kind === 'bend') put('bend', m.value)
            else if (m.kind === 'pressure') put('pressure', m.value)
            else if (m.kind === 'program') put('program', m.number)
            put('trigger', count)
        })
        return () => { off(); for (const port of ['note', 'velocity', 'gate', 'cc', 'value', 'bend', 'pressure', 'program', 'trigger']) put(port, null) }
    }, [hub, id, deviceId, deviceName, channel, onLiveOutput])
    return null
}

export const controlOutput = (message, { min = 0, max = 1 } = {}) => {
    const at = message.kind === 'bend' ? (message.value + 1) / 2 : message.value
    return Number(min) + at * (Number(max) - Number(min))
}

export function MidiControlFeed({ node, inputs, onLiveOutput, onLearned, hub = midiHub }) {
    const { id } = node
    const control = node.values?.control || null
    const key = JSON.stringify(control)
    const min = Number(inputs?.min ?? 0)
    const max = Number(inputs?.max ?? 1)
    const start = Number(inputs?.start ?? 0)
    const last = useRef(null)
    const taught = useRef(null)
    useEffect(() => hub.use(id), [hub, id])
    // the touch that taught it counts too: the lamp is where the knob is, not at 0 until the next move
    useEffect(() => { last.current = taught.current; taught.current = null }, [key])
    useEffect(() => {
        const wanted = JSON.parse(key)
        const put = (m) => {
            onLiveOutput?.(id, 'value', m ? controlOutput(m, { min, max }) : start)
            onLiveOutput?.(id, 'on', Boolean(m?.on))
            onLiveOutput?.(id, 'count', m?.count || 0)
        }
        put(last.current)
        return hub.onMessage((m) => { if (isControl(m, wanted)) { last.current = m; put(m) } })
    }, [hub, id, key, min, max, start, onLiveOutput])
    useEffect(() => () => { for (const port of ['value', 'on', 'count']) onLiveOutput?.(id, port, null) }, [id, onLiveOutput])
    // the card's Learn button asks through the hub; what was touched becomes part of the node, saved with the project
    useEffect(() => { learners.set(id, (m) => { taught.current = m; onLearned?.(id, { kind: m.kind, channel: m.channel, number: m.number, deviceId: m.device, deviceName: m.deviceName }) }); return () => learners.delete(id) }, [id, onLearned])
    return null
}
const learners = new Map()
export const toggleLearn = (id, hub = midiHub) => { const done = learners.get(id); if (done) hub.learn(id, hub.isLearning(id) ? null : done) }
