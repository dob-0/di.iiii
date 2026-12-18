import { useState } from 'react'
import { ClipThumb, VISUAL_DRAG_TYPE, clipName } from './MapDeskDock.jsx'
import { LAYER_BLENDS, MAX_EXTRA_LAYERS } from './mapLayers.js'

// The LAYERS strip over the clips (mapLayers.js), Resolume's layer column:
// one row per layer, the top row the top layer. Click a row to select it;
// a clip's picture (or its number key) then plays on the selected layer.
// Each row: its clip, B (bypass), × (clear), blend, fader. Dropping a clip
// tile on a row plays it there.
export default function MapLayerStrip({
    layers, visuals, selectedLayerId, onSelect, onPlay, onChange, onAdd, onRemove
}) {
    const [dropOn, setDropOn] = useState(null)
    const byId = new Map(visuals.map((visual) => [visual.id, visual]))
    const full = layers.length - 1 >= MAX_EXTRA_LAYERS
    return (
        <section className="map-layers" aria-label="Layers">
            {[...layers].reverse().map((layer) => {
                const visual = byId.get(layer.playing) || null
                const selected = layer.id === selectedLayerId
                const base = layer.number === 1
                const level = Math.round((layer.opacity ?? 1) * 100)
                return (
                    <div
                        key={layer.id}
                        className={[
                            'map-layer',
                            selected ? 'is-selected' : '',
                            layer.bypass ? 'is-bypassed' : '',
                            visual ? 'has-clip' : '',
                            dropOn === layer.id ? 'is-drop' : ''
                        ].filter(Boolean).join(' ')}
                        data-layer-id={layer.id}
                        onClick={() => onSelect(layer.id)}
                        onDragOver={(event) => {
                            if (!Array.from(event.dataTransfer?.types || []).includes(VISUAL_DRAG_TYPE)) return
                            event.preventDefault()
                            if (dropOn !== layer.id) setDropOn(layer.id)
                        }}
                        onDragLeave={() => setDropOn((value) => (value === layer.id ? null : value))}
                        onDrop={(event) => {
                            setDropOn(null)
                            const visualId = event.dataTransfer.getData(VISUAL_DRAG_TYPE)
                            if (!visualId) return
                            event.preventDefault()
                            onSelect(layer.id)
                            onPlay(layer.id, visualId)
                        }}
                    >
                        <button
                            type="button"
                            className="map-layer-name"
                            aria-pressed={selected}
                            title={selected ? `Layer ${layer.number}: clips you click play here` : `Select Layer ${layer.number}: clips you click then play here`}
                        >
                            L{layer.number}
                        </button>
                        <span className="map-layer-clip" title={visual ? clipName(visual) : 'Nothing on this layer'}>
                            <span className="map-layer-thumb">{visual ? <ClipThumb visual={visual} /> : null}</span>
                            <span className="map-layer-label">{visual ? clipName(visual) : '—'}</span>
                        </span>
                        <button
                            type="button"
                            className={`map-mini map-layer-b${layer.bypass ? ' is-on' : ''}`}
                            aria-pressed={layer.bypass === true}
                            title={layer.bypass ? 'Bypassed: this layer is hidden. Click to show it again.' : 'Bypass: hide this layer for a moment (its clip keeps running)'}
                            onClick={(event) => { event.stopPropagation(); onChange(layer.id, { bypass: !layer.bypass }) }}
                        >
                            B
                        </button>
                        <button
                            type="button"
                            className="map-mini map-layer-x"
                            disabled={!visual}
                            title="Clear: nothing on this layer"
                            onClick={(event) => { event.stopPropagation(); onPlay(layer.id, '') }}
                        >
                            ×
                        </button>
                        {base ? (
                            <span className="map-layer-blend is-static" title="Layer 1 is the bottom layer, on black">Bottom</span>
                        ) : (
                            <select
                                className="map-layer-blend"
                                value={layer.blend}
                                title="How this layer mixes with the layers under it"
                                onClick={(event) => event.stopPropagation()}
                                onChange={(event) => onChange(layer.id, { blend: event.target.value })}
                            >
                                {LAYER_BLENDS.map((blend) => <option key={blend.id} value={blend.id}>{blend.label}</option>)}
                            </select>
                        )}
                        <input
                            type="range"
                            className="map-layer-fader"
                            min="0"
                            max="100"
                            step="1"
                            value={level}
                            aria-label={`Layer ${layer.number} opacity`}
                            title="Opacity (double-click = 100)"
                            onClick={(event) => event.stopPropagation()}
                            onDoubleClick={() => onChange(layer.id, { opacity: 1 })}
                            onChange={(event) => onChange(layer.id, { opacity: Number(event.target.value) / 100 })}
                        />
                        <span className="map-layer-level">{level}</span>
                        {base ? <span className="map-layer-remove is-static" /> : (
                            <button
                                type="button"
                                className="map-mini map-layer-remove"
                                title={`Remove Layer ${layer.number}`}
                                onClick={(event) => { event.stopPropagation(); onRemove(layer.id) }}
                            >
                                −
                            </button>
                        )}
                    </div>
                )
            })}
            <div className="map-layers-foot">
                <button type="button" className="map-mini map-layers-add" disabled={full} onClick={onAdd}
                    title={full ? 'Four layers is the most' : 'Add a layer on top'}>
                    + Layer
                </button>
                <span className="map-layers-hint">Click a layer, then a clip: it plays on that layer. Screen / Add mix black-background clips.</span>
            </div>
        </section>
    )
}
