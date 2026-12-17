import React, { useMemo } from 'react'
import {
    CUE_BLOCK_OPTIONS,
    UNIVERSE_OPTIONS,
    filterCues,
    filterUniverses,
} from '../../project/nodes/light.mirror/lightMirrorModel.js'
import { useLightMirrorSnapshot } from '../../project/nodes/light.mirror/lightMirrorStore.js'
import './lightMirrorCards.css'

const stopCardPointer = (event) => {
    event.stopPropagation()
}

const shortPadLabel = (name = '') => {
    const clean = String(name || '').replace(/^\d+\s+/, '').trim()
    return clean.length > 14 ? `${clean.slice(0, 13)}…` : clean
}

function LightDeskCard({ node, inside = false }) {
    const snap = useLightMirrorSnapshot(node.values?.pollMs ?? 1000, true)
    const ok = Boolean(snap?.ok)
    const showTelemetry = node.values?.showTelemetry !== false
    const masterRaw = ok ? Number(snap.summary?.master) || 0 : 0
    const masterPct = Math.round((masterRaw / 255) * 100)
    const blackout = Boolean(snap?.clock?.blackout ?? snap?.summary?.blackout)
    const bpm = ok ? Number(snap.clock?.bpm) || 120 : 120
    const beatsPerBar = ok ? Number(snap.clock?.beatsPerBar) || 4 : 4
    const artnetOk = Boolean(snap?.summary?.output?.connected)
    const packets = Number(snap?.summary?.output?.packetsSent) || 0
    const fxMode = snap?.summary?.fx?.mode || 'none'

    return (
        <div className={`lm-card lm-desk${inside ? ' is-inside' : ''}`} data-light-mirror-card="light.desk" onPointerDown={stopCardPointer}>
            <div className="lm-head">
                <span className={`lm-dot${ok ? (blackout ? ' is-warn' : ' is-live') : ' is-off'}`} />
                <span className="lm-show-title">{ok ? snap.show?.label : 'Connecting to light desk…'}</span>
                <span className="lm-lock-badge" title="Visual mirror only — no GO, no load, no writes">READ-ONLY</span>
            </div>

            {!ok ? (
                <div className="lm-empty">
                    {snap?.error || 'Waiting for local light desk (/light/api/summary)…'}
                </div>
            ) : (
                <>
                    <div className="lm-onair-box">
                        <div className="lm-label-row">
                            <span className="lm-kicker">ON AIR · {snap.onAir?.layerName || 'Cues'}</span>
                            {snap.onAir?.padSlot ? (
                                <span className="lm-pill is-cyan">
                                    R{snap.onAir.padRow}·C{snap.onAir.padCol} (#{snap.onAir.padSlot})
                                </span>
                            ) : null}
                        </div>
                        <div className="lm-onair-name">{snap.onAir?.lookName || 'None'}</div>
                        <div className="lm-subline">
                            <span>id: {snap.onAir?.lookId || '—'}</span>
                            <span>prev: {snap.onAir?.fromLookName || '—'}</span>
                        </div>
                    </div>

                    <div className="lm-meter-block">
                        <div className="lm-label-row">
                            <span className="lm-kicker">MASTER</span>
                            <span className="lm-mono">{masterRaw}/255 ({masterPct}%)</span>
                        </div>
                        <div className="lm-bar-track">
                            <div
                                className={`lm-bar-fill${blackout ? ' is-blackout' : ''}`}
                                style={{ width: `${blackout ? 0 : masterPct}%` }}
                            />
                        </div>
                    </div>

                    <div className="lm-stats-grid">
                        <div className="lm-stat">
                            <span className="lm-kicker">TEMPO</span>
                            <span className="lm-val">{bpm} BPM · {beatsPerBar}/4</span>
                        </div>
                        <div className="lm-stat">
                            <span className="lm-kicker">BLACKOUT</span>
                            <span className={`lm-val${blackout ? ' is-danger' : ' is-ok'}`}>{blackout ? 'ON' : 'OFF'}</span>
                        </div>
                        {showTelemetry ? (
                            <>
                                <div className="lm-stat">
                                    <span className="lm-kicker">ART-NET</span>
                                    <span className={`lm-val${artnetOk ? ' is-ok' : ' is-warn'}`}>
                                        {artnetOk ? 'OK' : 'OFF'} · {packets.toLocaleString()}
                                    </span>
                                </div>
                                <div className="lm-stat">
                                    <span className="lm-kicker">FX / RIG</span>
                                    <span className="lm-val">{fxMode} · {snap.summary?.fixtures || 0} fix</span>
                                </div>
                            </>
                        ) : null}
                    </div>
                </>
            )}
        </div>
    )
}

function LightApc40Card({ node, onChange = null, inside = false }) {
    const snap = useLightMirrorSnapshot(1000, true)
    const ok = Boolean(snap?.ok)
    const pads = Array.isArray(snap?.pads) ? snap.pads : []
    const showNames = node.values?.showNames !== false
    const highlightOnAir = node.values?.highlightOnAir !== false
    const inspectedSlot = Number(node.values?.inspectedSlot) || 0

    const inspectedPad = inspectedSlot >= 1 && inspectedSlot <= 40 ? pads[inspectedSlot - 1] : null
    const livePad = pads.find((p) => p.active) || null
    const footerPad = inspectedPad && !inspectedPad.empty ? inspectedPad : livePad

    const pickPad = (slotOneBased) => {
        if (!onChange) return
        const next = inspectedSlot === slotOneBased ? 0 : slotOneBased
        onChange({ inspectedSlot: next })
    }

    return (
        <div className={`lm-card lm-apc${inside ? ' is-inside' : ''}`} data-light-mirror-card="light.apc40" onPointerDown={stopCardPointer}>
            <div className="lm-head">
                <span className={`lm-dot${ok ? ' is-live' : ' is-off'}`} />
                <span className="lm-show-title">APC40 mkII · Page {node.values?.page || 1}</span>
                <span className="lm-meta">{ok ? `${pads.filter((p) => !p.empty).length}/40 pads · ${snap.groups?.midiMapCount || 0} maps` : 'offline'}</span>
            </div>

            <div className="lm-pad-grid" role="grid" aria-label="APC40 5 by 8 pad matrix (read-only)">
                {(pads.length ? pads : Array.from({ length: 40 }, (_, slot) => ({ slot, empty: true, active: false, name: '' }))).map((pad) => {
                    const slotNum = pad.slot + 1
                    const isLive = highlightOnAir && pad.active
                    const isInspected = inspectedSlot === slotNum
                    return (
                        <button
                            key={pad.slot}
                            type="button"
                            className={`lm-pad${pad.empty ? ' is-empty' : ''}${isLive ? ' is-onair' : ''}${isInspected ? ' is-inspected' : ''}`}
                            disabled={pad.empty}
                            title={pad.empty ? `Empty slot ${slotNum}` : `#${slotNum} R${pad.row + 1}·C${pad.col + 1} — ${pad.name} (click to inspect only)`}
                            onClick={() => pickPad(slotNum)}
                        >
                            <span className="lm-pad-idx">{slotNum}</span>
                            {showNames && !pad.empty ? <span className="lm-pad-name">{shortPadLabel(pad.name)}</span> : null}
                        </button>
                    )
                })}
            </div>

            <div className="lm-foot">
                {footerPad ? (
                    <>
                        <span className={`lm-pill${inspectedPad ? ' is-amber' : ' is-cyan'}`}>
                            {inspectedPad ? 'INSPECT' : 'ON AIR'} R{footerPad.row + 1}·C{footerPad.col + 1}
                        </span>
                        <span className="lm-foot-text">{footerPad.name}</span>
                        {inspectedSlot ? (
                            <button type="button" className="lm-clear-btn" onClick={() => onChange?.({ inspectedSlot: 0 })}>
                                Follow live
                            </button>
                        ) : null}
                    </>
                ) : (
                    <span className="lm-foot-text">Click any pad to inspect locally (zero writes to desk)</span>
                )}
            </div>
        </div>
    )
}

function LightCuesCard({ node, onChange = null, inside = false }) {
    const snap = useLightMirrorSnapshot(1000, true)
    const ok = Boolean(snap?.ok)
    const block = node.values?.block || 'all'
    const showTiming = node.values?.showTiming !== false
    const cues = useMemo(() => filterCues(snap?.cues, block), [snap?.cues, block])
    const activeLookId = snap?.onAir?.lookId || ''

    return (
        <div className={`lm-card lm-cues${inside ? ' is-inside' : ''}`} data-light-mirror-card="light.cues" onPointerDown={stopCardPointer}>
            <div className="lm-head">
                <span className={`lm-dot${ok ? ' is-live' : ' is-off'}`} />
                <span className="lm-show-title">Cue Stack ({cues.length})</span>
                <span className="lm-meta">{snap?.summary?.cuesProgress?.running ? 'RUNNING' : 'MANUAL'}</span>
            </div>

            <div className="lm-chips">
                {CUE_BLOCK_OPTIONS.map((opt) => (
                    <button
                        key={opt.value}
                        type="button"
                        className={`lm-chip${block === opt.value ? ' is-active' : ''}`}
                        onClick={() => onChange?.({ block: opt.value })}
                    >
                        {opt.label.replace(' blocks', '').replace(' / Safe', '')}
                    </button>
                ))}
            </div>

            <div className="lm-cue-list" onWheel={stopCardPointer}>
                {!cues.length ? (
                    <div className="lm-empty">{ok ? 'No cues in this block' : 'Waiting for cue list…'}</div>
                ) : (
                    cues.map((cue) => {
                        const isActive = Boolean(activeLookId && cue.lookId === activeLookId)
                        return (
                            <div key={cue.id} className={`lm-cue-row${isActive ? ' is-onair' : ''}`}>
                                <span className="lm-cue-idx">{String(cue.index).padStart(2, '0')}</span>
                                <span className="lm-cue-name">{cue.name.replace(/^\d+\s+/, '')}</span>
                                {showTiming ? (
                                    <span className="lm-cue-timing">{cue.fade}s</span>
                                ) : null}
                            </div>
                        )
                    })
                )}
            </div>
        </div>
    )
}

function LightGroupsCard({ node, onChange = null, inside = false }) {
    const snap = useLightMirrorSnapshot(1000, true)
    const ok = Boolean(snap?.ok)
    const universe = node.values?.universe || 'all'
    const showMidi = node.values?.showMidi !== false
    const universes = useMemo(
        () => filterUniverses(snap?.groups?.universes, universe),
        [snap?.groups?.universes, universe]
    )
    const buses = Array.isArray(snap?.groups?.buses) ? snap.groups.buses : []
    const routes = Array.isArray(snap?.summary?.output?.routes) ? snap.summary.output.routes : []

    return (
        <div className={`lm-card lm-groups${inside ? ' is-inside' : ''}`} data-light-mirror-card="light.groups" onPointerDown={stopCardPointer}>
            <div className="lm-head">
                <span className={`lm-dot${snap?.summary?.output?.connected ? ' is-live' : ' is-off'}`} />
                <span className="lm-show-title">Rig · {snap?.groups?.fixtures || 0} Fixtures</span>
                <span className="lm-meta">No laser</span>
            </div>

            <div className="lm-chips">
                {UNIVERSE_OPTIONS.map((opt) => (
                    <button
                        key={opt.value}
                        type="button"
                        className={`lm-chip${universe === opt.value ? ' is-active' : ''}`}
                        onClick={() => onChange?.({ universe: opt.value })}
                    >
                        {opt.value === 'all' ? 'All U' : opt.label}
                    </button>
                ))}
            </div>

            <div className="lm-universes-bar">
                {universes.length ? universes.map((u) => (
                    <span key={u} className="lm-pill is-cyan">U{u}</span>
                )) : <span className="lm-meta">No matching universe</span>}
            </div>

            {showMidi ? (
                <div className="lm-bus-list">
                    {buses.length ? buses.map((bus) => (
                        <div key={bus.id} className="lm-bus-row">
                            <span className="lm-bus-name">{bus.label}</span>
                            <span className="lm-bus-map">
                                {[bus.dim && `Dim ${bus.dim}`, bus.on && `On ${bus.on}`, bus.hit && `Hit ${bus.hit}`].filter(Boolean).join(' · ')}
                            </span>
                        </div>
                    )) : <div className="lm-meta">Waiting for MIDI group buses…</div>}
                </div>
            ) : null}

            <div className="lm-routes">
                {routes.length ? routes.map((r) => (
                    <div key={r.id || r.name} className="lm-route-row">
                        <span className={`lm-dot${r.status === 'ok' ? ' is-live' : ' is-off'}`} />
                        <span className="lm-route-name">{r.name || r.driver}</span>
                        <span className="lm-meta">{r.status.toUpperCase()}</span>
                    </div>
                )) : (
                    <div className="lm-meta">{ok ? 'Art-Net bus active' : 'Offline'}</div>
                )}
            </div>
        </div>
    )
}

export default function LightMirrorCard({ node, onChange = null, inside = false }) {
    if (!node) return null
    if (node.typeId === 'light.desk') return <LightDeskCard node={node} inside={inside} />
    if (node.typeId === 'light.apc40') return <LightApc40Card node={node} onChange={onChange} inside={inside} />
    if (node.typeId === 'light.cues') return <LightCuesCard node={node} onChange={onChange} inside={inside} />
    if (node.typeId === 'light.groups') return <LightGroupsCard node={node} onChange={onChange} inside={inside} />
    return null
}
