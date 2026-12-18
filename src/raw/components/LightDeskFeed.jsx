import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createThrottledSender, deskApiBase, toDmxByte } from '../utils/dmxRigClient.js'
import { signalFired } from '../../project/nodes/edge.js'
import { createFlashHold, namesByLane } from '../utils/flashHold.js'

// The graph's hand on the lighting desk (/light) — no window, one per Light
// Desk node (the MidiOutFeed shape; 2026-12-17, the Hayfilm studio: one node
// graph playing the screen and the light together).
//
// - It sends only what CHANGES after it starts. A graph opened in the middle of
//   a show reads the desk and leaves it alone: no master, group or scene goes
//   out until a wire or a hand moves it.
// - Scene N = the Nth scene of the Container (its order on the desk), or of the
//   whole desk when Container is empty. A new N recalls; Go recalls N again.
//   At most one recall every 340 ms (the latest wins).
// - Master and Group 1–4 (0..1) go out at most every 100 ms each (the latest
//   wins), and never faster than Flash Limit flashes a second (flashHold.js).
// - Blackout is a state: truthy turns the desk's blackout on, falsy off.
// Only scenes, master, blackout and group faders: it never writes a channel,
// so a desk's own rules (a master dimmer channel, its patch) stay the desk's.
const REFRESH_MS = 20000
const SEND_MS = 100
// A scene change is a change of the whole room: at most one every 340 ms (under three a
// second, the latest wins), so a dragged Look slider never strobes the rig through scenes.
export const SCENE_MS = 340
export const GROUP_PORTS = ['group1', 'group2', 'group3', 'group4']

// The scenes a number counts through: the container's, in its order, or the
// whole desk's. null = no container of that name.
export const sceneListOf = (desk, container) => {
    const scenes = Array.isArray(desk?.scenes) ? desk.scenes : []
    const want = String(container ?? '').trim()
    if (!want) return scenes
    const lower = want.toLowerCase()
    const bank = (Array.isArray(desk?.banks) ? desk.banks : [])
        .find((b) => String(b?.id ?? '') === want || String(b?.name ?? '').trim().toLowerCase() === lower)
    if (!bank) return null
    const byId = new Map(scenes.map((s) => [s.id, s]))
    return (Array.isArray(bank.sceneIds) ? bank.sceneIds : []).map((id) => byId.get(id)).filter(Boolean)
}

// A group fader by its id or the name on the desk.
export const groupIdOf = (desk, name) => {
    const want = String(name ?? '').trim()
    if (!want) return null
    const lower = want.toLowerCase()
    const subs = Array.isArray(desk?.submasters) ? desk.submasters : []
    const hit = subs.find((s) => String(s?.id ?? '').toLowerCase() === lower)
        || subs.find((s) => String(s?.name ?? '').trim().toLowerCase() === lower)
    return hit ? hit.id : null
}

const unit = (value) => Math.min(1, Math.max(0, Number(value)))

export default function LightDeskFeed({ node, inputs, onLiveOutput, fetchImpl = fetch, base = deskApiBase(), clock = Date.now }) {
    const container = node.values?.container ?? ''
    const groupNames = useMemo(() => namesByLane(node.values?.groups, GROUP_PORTS.length), [node.values?.groups])
    const flashLimit = node.values?.flashLimit

    const [desk, setDesk] = useState(null)
    const [reach, setReach] = useState('reading')
    const [note, setNote] = useState('')
    const deskRef = useRef(null)
    useEffect(() => { deskRef.current = desk }, [desk])

    // Read the desk now and then: its scenes, containers and group faders (names only).
    useEffect(() => {
        let live = true
        const read = async () => {
            try {
                const res = await fetchImpl(`${base}/state`)
                const json = /^application\/json\b/i.test(res?.headers?.get?.('content-type') || '')
                if (!res?.ok || !json) throw new Error('no desk')
                const st = await res.json()
                if (!live) return
                setDesk({
                    scenes: (Array.isArray(st?.scenes) ? st.scenes : []).map((s) => ({ id: s.id, name: s.name })),
                    banks: (Array.isArray(st?.banks) ? st.banks : []).map((b) => ({ id: b.id, name: b.name, sceneIds: b.sceneIds })),
                    submasters: (Array.isArray(st?.submasters) ? st.submasters : []).map((s) => ({ id: s.id, name: s.name })),
                })
                setReach('answering')
            } catch {
                if (live) setReach('absent')
            }
        }
        read()
        const timer = setInterval(read, REFRESH_MS)
        return () => { live = false; clearInterval(timer) }
    }, [base, fetchImpl])

    const post = useCallback(async (path, body) => {
        try {
            const res = await fetchImpl(`${base}${path}`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify(body),
            })
            let payload = null
            try { payload = await res.json() } catch { payload = null }
            return Boolean(res?.ok) && payload?.ok !== false
        } catch {
            return false
        }
    }, [base, fetchImpl])

    // One throttled lane per fader; cancelled when the node goes.
    const senders = useMemo(() => ({
        master: createThrottledSender((body) => post('/master', body), SEND_MS),
        groups: GROUP_PORTS.map(() => createThrottledSender((body) => post('/submaster', body), SEND_MS)),
    }), [post])
    useEffect(() => () => {
        senders.master.cancel()
        senders.groups.forEach((send) => send.cancel())
    }, [senders])

    // ---- scenes: a new number, or Go
    const recall = useCallback(async (n) => {
        const k = Math.round(Number(n))
        if (!Number.isFinite(k) || k < 1) return
        const d = deskRef.current
        // Not read yet (the first second after opening): the latest number waits for the desk.
        if (!d) { waitingScene.current = k; setNote(`Scene ${k} waits for the desk to answer`); return }
        const list = sceneListOf(d, container)
        if (!list) { setNote(`No container "${container}" on the desk`); return }
        const scene = list[k - 1]
        if (!scene) { setNote(`No scene ${k}: ${container || 'the desk'} has ${list.length}`); return }
        const ok = await post('/scenes/recall', { id: scene.id })
        if (ok) {
            onLiveOutput?.(node.id, 'scene', scene.name || scene.id)
            setNote(`Scene ${k} · ${scene.name || scene.id}`)
        } else {
            setNote(`Scene ${k} was not recalled: the desk said no`)
        }
    }, [container, post, onLiveOutput, node.id])

    const recallRef = useRef(recall)
    useEffect(() => { recallRef.current = recall }, [recall])
    // A scene asked for before the desk first answered goes out as soon as it does.
    const waitingScene = useRef(null)
    useEffect(() => {
        if (!desk || waitingScene.current === null) return
        const k = waitingScene.current
        waitingScene.current = null
        recallRef.current(k)
    }, [desk])
    const sceneSender = useRef(null)
    useEffect(() => {
        const send = createThrottledSender((n) => recallRef.current(n), SCENE_MS)
        sceneSender.current = send
        return () => { send.cancel(); sceneSender.current = null }
    }, [])

    const scene = inputs?.scene
    const go = inputs?.go
    const lastScene = useRef(scene)
    const lastGo = useRef(go)
    useEffect(() => {
        const sceneWas = lastScene.current
        const goWas = lastGo.current
        lastScene.current = scene
        lastGo.current = go
        const changed = scene !== sceneWas && scene !== undefined && scene !== null
        if (changed || signalFired(goWas, go)) sceneSender.current?.(scene)
    }, [scene, go])

    // ---- master
    const master = inputs?.master
    const lastMaster = useRef(master)
    const masterHold = useRef(createFlashHold())
    useEffect(() => {
        const was = lastMaster.current
        lastMaster.current = master
        if (master === was || master === undefined || master === null || !Number.isFinite(Number(master))) return
        const v = unit(master)
        if (!masterHold.current.accept(v, clock(), flashLimit)) {
            setNote('Master held: it would flash faster than the limit')
            return
        }
        senders.master({ master: toDmxByte(v) })
    }, [master, senders, flashLimit, clock])

    // ---- group faders
    const groupValues = GROUP_PORTS.map((port) => inputs?.[port])
    const lastGroups = useRef(groupValues)
    const groupHolds = useRef(GROUP_PORTS.map(() => createFlashHold()))
    const groupKey = groupValues.map((v) => String(v)).join('|')
    useEffect(() => {
        const was = lastGroups.current
        lastGroups.current = groupValues
        groupValues.forEach((value, i) => {
            if (value === was[i] || value === undefined || value === null || !Number.isFinite(Number(value))) return
            const name = groupNames[i]
            if (!name) return
            const id = groupIdOf(deskRef.current, name)
            if (!id) { setNote(`No group "${name}" on the desk`); return }
            const v = unit(value)
            if (!groupHolds.current[i].accept(v, clock(), flashLimit)) {
                setNote(`${name} held: it would flash faster than the limit`)
                return
            }
            senders.groups[i]({ id, level: toDmxByte(v) })
        })
        // groupKey stands for the four values (a new array every render)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [groupKey, groupNames, senders, flashLimit, clock])

    // ---- blackout (a state on the desk: both edges go out)
    const blackout = Boolean(inputs?.blackout)
    const lastBlackout = useRef(blackout)
    useEffect(() => {
        const was = lastBlackout.current
        lastBlackout.current = blackout
        if (blackout === was) return
        post('/master', { blackout })
    }, [blackout, post])

    // ---- what the node says
    const list = desk ? sceneListOf(desk, container) : null
    const status = reach === 'absent'
        ? 'The light desk is not answering at /light (a local di.iiii only)'
        : !desk
            ? 'Reading the light desk…'
            : note || (container
                ? (list ? `${container}: ${list.length} scenes` : `No container "${container}" on the desk`)
                : `Desk: ${desk.scenes.length} scenes`)
    useEffect(() => {
        onLiveOutput?.(node.id, 'status', status)
    }, [node.id, status, onLiveOutput])
    useEffect(() => () => {
        onLiveOutput?.(node.id, 'status', null)
        onLiveOutput?.(node.id, 'scene', null)
    }, [node.id, onLiveOutput])

    return null
}
