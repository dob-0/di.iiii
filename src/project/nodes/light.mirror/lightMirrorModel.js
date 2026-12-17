// Pure model & output evaluation for the 4 read-only Visual Light-Desk nodes (N10194).
// Zero writes, zero side effects, zero undefined outputs (every port always carries a typed value).

export const LIGHT_MIRROR_TYPE_IDS = new Set([
    'light.desk',
    'light.apc40',
    'light.cues',
    'light.groups',
])

export const CUE_BLOCK_OPTIONS = [
    { value: 'all',        label: 'All blocks' },
    { value: 'doors',      label: 'Doors' },
    { value: 'form',       label: 'FÖRM' },
    { value: 'total',      label: 'TØTAL' },
    { value: 'fenimore',   label: 'FENIM0RE' },
    { value: 'kamavosian', label: 'KAMAVOSIAN' },
    { value: 'closing',    label: 'Closing / Safe' },
]

export const UNIVERSE_OPTIONS = [
    { value: 'all', label: 'All universes' },
    { value: '2',   label: 'U2' },
    { value: '3',   label: 'U3' },
    { value: '4',   label: 'U4' },
    { value: '5',   label: 'U5' },
]

export const clampPollMs = (raw) => {
    const n = Number(raw)
    if (!Number.isFinite(n)) return 1000
    return Math.max(500, Math.min(10000, Math.round(n)))
}

export const filterCues = (cues = [], block = 'all') => {
    const list = Array.isArray(cues) ? cues : []
    if (!block || block === 'all') return list
    return list.filter((c) => c?.block === block)
}

export const filterUniverses = (universes = [], universe = 'all') => {
    const list = Array.isArray(universes) ? universes : []
    if (!universe || universe === 'all') return list
    const num = Number(universe)
    return list.filter((u) => Number(u) === num)
}

export const computeDeskOutputs = (snapshot) => {
    const ok = Boolean(snapshot?.ok)
    const show = ok ? String(snapshot.show?.label || snapshot.show?.space || 'Light Desk') : 'Offline'
    const lookId = ok ? String(snapshot.onAir?.lookId || '') : ''
    const lookName = ok ? String(snapshot.onAir?.lookName || 'None') : 'Offline'
    const rawMaster = ok && Number.isFinite(snapshot.summary?.master) ? snapshot.summary.master : 0
    const master = Math.round((Math.max(0, Math.min(255, rawMaster)) / 255) * 1000) / 1000
    const bpm = ok && Number.isFinite(snapshot.clock?.bpm) ? Number(snapshot.clock.bpm) : 120
    const blackout = ok ? Boolean(snapshot.clock?.blackout ?? snapshot.summary?.blackout) : false
    const artnetOk = ok ? Boolean(snapshot.summary?.output?.connected) : false
    const packets = ok && Number.isFinite(snapshot.summary?.output?.packetsSent) ? Number(snapshot.summary.output.packetsSent) : 0
    const desk = ok
        ? `${snapshot.show?.space || 'desk'} · ${lookName} · ${bpm} BPM · M${rawMaster}${blackout ? ' · BLACKOUT' : ''}`
        : 'Light desk offline (read-only)'
    return { desk, show, lookId, lookName, master, bpm, blackout, artnetOk, packets }
}

export const computeApc40Outputs = (snapshot, values = {}) => {
    const ok = Boolean(snapshot?.ok)
    const pads = Array.isArray(snapshot?.pads) ? snapshot.pads : []
    const inspectedSlot = Number(values?.inspectedSlot)
    const inspectedPad = Number.isFinite(inspectedSlot) && inspectedSlot >= 1 && inspectedSlot <= 40
        ? pads[inspectedSlot - 1]
        : null
    const useInspected = Boolean(inspectedPad && !inspectedPad.empty)
    const slot = useInspected
        ? inspectedPad.slot + 1
        : (ok ? Number(snapshot.onAir?.padSlot) || 0 : 0)
    const row = useInspected
        ? inspectedPad.row + 1
        : (ok ? Number(snapshot.onAir?.padRow) || 0 : 0)
    const col = useInspected
        ? inspectedPad.col + 1
        : (ok ? Number(snapshot.onAir?.padCol) || 0 : 0)
    const lookId = useInspected
        ? String(inspectedPad.id || '')
        : (ok ? String(snapshot.onAir?.lookId || '') : '')
    const lookName = useInspected
        ? String(inspectedPad.name || '')
        : (ok ? String(snapshot.onAir?.lookName || 'None') : 'Offline')
    const mapped = ok ? Number(snapshot.groups?.midiMapCount) || 0 : 0
    return { slot, row, col, lookId, lookName, mapped }
}

export const computeCuesOutputs = (snapshot, values = {}) => {
    const ok = Boolean(snapshot?.ok)
    const filtered = filterCues(snapshot?.cues, values?.block || 'all')
    const activeLookId = ok ? String(snapshot.onAir?.lookId || '') : ''
    const active = filtered.find((c) => c.lookId && c.lookId === activeLookId)
        || (ok && snapshot.onAir?.cueIndex ? (snapshot.cues || []).find((c) => c.index === snapshot.onAir.cueIndex) : null)
        || filtered[0]
        || null
    return {
        index: active ? Number(active.index) || 0 : 0,
        count: filtered.length,
        name: active ? String(active.name || '') : '',
        lookId: active ? String(active.lookId || '') : '',
        fade: active ? Number(active.fade) || 0 : 0,
        running: ok ? Boolean(snapshot.summary?.cuesProgress?.running) : false,
    }
}

export const computeGroupsOutputs = (snapshot, values = {}) => {
    const ok = Boolean(snapshot?.ok)
    const fixtures = ok ? Number(snapshot.groups?.fixtures) || 0 : 0
    const universesList = filterUniverses(snapshot?.groups?.universes, values?.universe || 'all')
    const universes = universesList.length ? universesList.map((u) => `U${u}`).join(' · ') : 'None'
    const artnetOk = ok ? Boolean(snapshot.summary?.output?.connected) : false
    const packets = ok ? Number(snapshot.summary?.output?.packetsSent) || 0 : 0
    const status = ok
        ? `${artnetOk ? 'Art-Net OK' : 'Art-Net OFF'} · ${fixtures} fix · ${universes}`
        : 'Rig offline (read-only)'
    return { fixtures, universes, artnetOk, packets, status }
}

// Far-zoom readable lines (owner N10089: never an empty dark box when zoomed out).
export const getLightMirrorCardLines = (node, snapshot = null) => {
    if (!node) return null
    const ok = Boolean(snapshot?.ok)
    if (node.typeId === 'light.desk') {
        if (!ok) {
            return {
                lines: [
                    { kind: 'group', text: 'Read-only mirror' },
                    { kind: 'row', text: 'Waiting for local light desk' },
                ],
                more: 0,
            }
        }
        return {
            lines: [
                { kind: 'group', text: snapshot.show?.label || 'Light Desk' },
                { kind: 'row', text: `On Air: ${snapshot.onAir?.lookName || 'None'}` },
                { kind: 'row', text: `Master ${snapshot.summary?.master ?? 0}/255 · ${snapshot.clock?.bpm ?? 120} BPM` },
                { kind: 'row', text: `${snapshot.summary?.output?.connected ? 'Art-Net OK' : 'Art-Net OFF'} · READ-ONLY` },
            ],
            more: 0,
        }
    }
    if (node.typeId === 'light.apc40') {
        const padCount = (snapshot?.pads || []).filter((p) => !p.empty).length
        return {
            lines: [
                { kind: 'group', text: `APC40 Page ${node.values?.page || 1}` },
                { kind: 'row', text: ok ? `${padCount}/40 pads · ${snapshot.groups?.midiMapCount || 0} maps` : '5×8 pad mirror (read-only)' },
                { kind: 'row', text: ok && snapshot.onAir?.padSlot ? `Active: R${snapshot.onAir.padRow}·C${snapshot.onAir.padCol} ${snapshot.onAir.lookName}` : 'No active pad' },
            ],
            more: 0,
        }
    }
    if (node.typeId === 'light.cues') {
        const list = filterCues(snapshot?.cues, node.values?.block || 'all')
        const rows = list.slice(0, 4).map((c) => ({ kind: 'row', text: c.name }))
        return {
            lines: [
                { kind: 'group', text: `Cues (${list.length})` },
                ...(rows.length ? rows : [{ kind: 'row', text: 'Waiting for cue list' }]),
            ],
            more: Math.max(0, list.length - rows.length),
        }
    }
    if (node.typeId === 'light.groups') {
        const u = filterUniverses(snapshot?.groups?.universes, node.values?.universe || 'all')
        return {
            lines: [
                { kind: 'group', text: ok ? `${snapshot.groups?.fixtures || 0} fixtures` : 'Rig Groups' },
                { kind: 'row', text: u.length ? `Universes: ${u.map((x) => `U${x}`).join(' · ')}` : 'U2 · U3 · U4 · U5' },
                { kind: 'row', text: ok ? `${snapshot.summary?.output?.connected ? 'Art-Net OK' : 'Art-Net OFF'} · Left / Right / Back` : 'Read-only rig mirror' },
            ],
            more: 0,
        }
    }
    return null
}
