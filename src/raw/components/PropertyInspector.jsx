import { useMidiOutput } from '../utils/midiCapture.js'
import { Fragment, useEffect, useState, useSyncExternalStore } from 'react'
import { allowLightNetwork, lightEngineVersion, lightLookOptions, lightNetwork, subscribeLightEngine } from '../../project/nodes/light.engine/lightEngineStore.js'
import { cloneValue } from '../../shared/projectSchema.js'
import { detectAssetMediaKind } from '../../utils/mediaAssetTypes.js'
import { panTiltFromRotation, rotationFromPanTilt } from '../../project/viewport/spotLightAim.js'
import ScrubNumberInput from './ScrubNumberInput.jsx'

const setNestedValue = (value, path, nextValue) => {
    const draft = cloneValue(value)
    let cursor = draft
    for (let index = 0; index < path.length - 1; index += 1) {
        const key = path[index]
        cursor[key] = cloneValue(cursor[key])
        cursor = cursor[key]
    }
    cursor[path[path.length - 1]] = nextValue
    return draft
}

const readNestedValue = (value, path = []) => path.reduce((current, key) => current?.[key], value)

// Narrows the phone's file chooser to what the port can actually take.
const ASSET_FIELD_ACCEPT = {
    model: '.glb,.gltf,.obj,.stl,.fbx,model/*',
    image: 'image/*',
    video: 'video/*',
    audio: 'audio/*'
}

const getAssetOptionsForField = (field, assetOptions = []) => {
    if (!field?.assetKind) return assetOptions
    return assetOptions.filter((asset) => detectAssetMediaKind(asset) === field.assetKind)
}

// `disabled` is the wired case: the port reads its wire, so the box shows the
// stored value but takes nothing — the input is disabled rather than hidden,
// because a field that vanishes when a wire lands reads as a bug.
export const textareaRows = (value) => {
    const text = String(value || '')
    // Hard lines plus soft wraps at ~42 characters, the box's width in this panel.
    const lines = text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / 42)), 0)
    return Math.min(16, Math.max(4, lines + 1))
}

const WIRE_IN_HINTS = {
    geometry: 'Wire a shape in',
    texture: 'Wire a picture in',
    signal: 'Wire a trigger in',
}
export const wireInHint = (portType) => WIRE_IN_HINTS[portType] || 'Wire something in'

// The looks of the show this di holds, by name, once the rig has loaded.
function LookSelect({ value, disabled, onChange }) {
    useSyncExternalStore(subscribeLightEngine, lightEngineVersion, lightEngineVersion)
    const options = lightLookOptions()
    return (
        <select value={value || ''} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
            <option value="">First look</option>
            {value && !options.some((o) => o.value === value) ? <option value={value}>{value}</option> : null}
            {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
    )
}

// Where MIDI Out sends, by name; a name that is not plugged in stays chosen.
function MidiOutSelect({ value, disabled, onChange }) {
    const { devices } = useMidiOutput()
    const names = [...new Set([...devices.map((d) => d.name), ...(value ? [value] : [])])]
    return (
        <select value={value || ''} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
            <option value="">Every instrument</option>
            {names.map((name) => <option key={name} value={name}>{devices.some((d) => d.name === name) ? name : `${name} (not plugged in)`}</option>)}
        </select>
    )
}

// May this computer send to real lamps? A switch on the computer, off at every start, never saved in the
// project. Two presses: the second one says what happens.
function DmxNetworkSwitch() {
    useSyncExternalStore(subscribeLightEngine, lightEngineVersion, lightEngineVersion)
    const [asking, setAsking] = useState(false)
    const { allowed, note } = lightNetwork()
    return (
        <span className="raw-inspector-network">
            {allowed ? <button type="button" onClick={() => allowLightNetwork(false)}>On: turn off</button>
                : asking ? (
                    <>
                        <em>A light desk on the same lamps will fight with this.</em>
                        <button type="button" onClick={() => { setAsking(false); allowLightNetwork(true) }}>Send to real lights</button>
                        <button type="button" onClick={() => setAsking(false)}>Not now</button>
                    </>
                ) : <button type="button" onClick={() => setAsking(true)}>Off on this computer</button>}
            {note ? <em>{note}</em> : null}
        </span>
    )
}

function PropertyField({ field, value, onChange, assetOptions = [], onPickAssetFile = null, disabled = false }) {
    if (field.type === 'textarea') {
        // Grows with what it holds, 4 to 16 lines: a fixed 4 rows showed two and
        // a half lines of a long note and a scrollbar (owner, 2026-10-02).
        return <textarea value={value || ''} disabled={disabled} onChange={(event) => onChange(event.target.value)} rows={textareaRows(value)} />
    }
    if (field.type === 'color') {
        // The port's real default, not white: an unset Colour on a blue cube
        // showed a white swatch while the cube stood there blue (phone audit).
        if (field.optional) {
            return (
                <span className="raw-inspector-optional-colour">
                    <input type="color" value={value || '#ffffff'} disabled={disabled} onChange={(event) => onChange(event.target.value)} />
                    <button type="button" disabled={disabled || !value} onClick={() => onChange('')}>{value ? 'As made' : 'As made now'}</button>
                </span>
            )
        }
        return <input type="color" value={value || field.default || '#ffffff'} disabled={disabled} onChange={(event) => onChange(event.target.value)} />
    }
    if (field.type === 'checkbox') {
        return <input type="checkbox" checked={Boolean(value)} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
    }
    if (field.type === 'select' && field.optionsFrom === 'light-looks') return <LookSelect value={value} disabled={disabled} onChange={onChange} />
    if (field.optionsFrom === 'dmx-network') return <DmxNetworkSwitch />
    if (field.type === 'select' && field.optionsFrom === 'midi-outs') return <MidiOutSelect value={value} disabled={disabled} onChange={onChange} />
    if (field.type === 'select') {
        return (
            <select value={value || ''} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
                {(field.options || []).map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                ))}
            </select>
        )
    }
    if (field.type === 'asset') {
        // The picker alone only offers files that are already here, so on a
        // phone — where there is no drag-and-drop — a fresh workspace has no
        // route to a file at all. The button is that route.
        //
        // It sits on the LEFT because the floating scope button is pinned to
        // the workspace's bottom-right and, on a 390px phone, lands exactly on
        // top of a right-hand button in this row — measured, not guessed.
        return (
            <div className="raw-inspector-asset-field">
                {onPickAssetFile ? (
                    <label className="raw-inspector-asset-add" title="Bring in a file">
                        <span aria-hidden="true">＋</span>
                        <span className="raw-visually-hidden">Bring in a file</span>
                        <input
                            type="file"
                            accept={ASSET_FIELD_ACCEPT[field.assetKind] || undefined}
                            disabled={disabled}
                            onChange={(event) => {
                                const file = event.target.files?.[0]
                                event.target.value = ''
                                if (file) onPickAssetFile(file, field)
                            }}
                        />
                    </label>
                ) : null}
                <select value={value || ''} disabled={disabled} onChange={(event) => onChange(event.target.value || null)}>
                    <option value="">Unassigned</option>
                    {getAssetOptionsForField(field, assetOptions).map((asset) => (
                        <option key={asset.id} value={asset.id}>{asset.name}</option>
                    ))}
                </select>
            </div>
        )
    }
    if (field.type === 'number') {
        return (
            <ScrubNumberInput
                value={value}
                fallback={Number.isFinite(Number(field.default)) ? field.default : 0}
                min={field.min}
                max={field.max}
                step={field.step}
                onChange={onChange}
                disabled={disabled}
            />
        )
    }
    if (field.type === 'vec3') {
        // A node whose values never stored this field must show — and, on a
        // single-axis edit, keep — the port's real default, not zeros. The
        // zeros were live: editing one Scale axis on such a node committed
        // [x, 0, 0] and flattened the thing to nothing ("i can't change
        // size", 2026-08-20).
        const fallback = Array.isArray(field.default) ? field.default : [0, 0, 0]
        const arr = Array.isArray(value) ? value : fallback
        return (
            <div style={{ display: 'flex', gap: 4 }}>
                {[0, 1, 2].map((axis) => (
                    <ScrubNumberInput
                        key={axis}
                        value={Number.isFinite(Number(arr[axis])) ? arr[axis] : (fallback[axis] ?? 0)}
                        fallback={fallback[axis] ?? 0}
                        min={field.min}
                        max={field.max}
                        step={field.step}
                        disabled={disabled}
                        onChange={(committed) => {
                            const next = [
                                Number.isFinite(Number(arr[0])) ? arr[0] : (fallback[0] ?? 0),
                                Number.isFinite(Number(arr[1])) ? arr[1] : (fallback[1] ?? 0),
                                Number.isFinite(Number(arr[2])) ? arr[2] : (fallback[2] ?? 0)
                            ]
                            next[axis] = committed
                            onChange(next)
                        }}
                    />
                ))}
            </div>
        )
    }
    if (field.type === 'spotAim') {
        // Pan and tilt over the entity's rotation — same conversion as the
        // Studio's, same single source (src/project/viewport/spotLightAim.js),
        // in Raw's own scrub input. A whole rotation triple goes back, because
        // aiming a lamp is one move.
        const aim = panTiltFromRotation(value)
        const shown = field.axis === 'pan' ? aim.pan : aim.tilt
        return (
            <ScrubNumberInput
                value={Math.round(shown * 10) / 10}
                fallback={0}
                min={field.min}
                max={field.max}
                step={field.step}
                disabled={disabled}
                onChange={(committed) => onChange(rotationFromPanTilt(
                    field.axis === 'pan' ? { pan: committed, tilt: aim.tilt } : { pan: aim.pan, tilt: committed }
                ))}
            />
        )
    }
    if (field.type === 'presets' || field.type === 'modelClips') {
        // Studio-only widgets (multi-key patch / clip registry); Raw skips them
        return null
    }
    if (field.type === 'connection') {
        // A port only a wire can fill. It used to read "—", which says nothing:
        // now it says what to wire in, or that the wire is doing it.
        return (
            <span className="raw-property-connection">
                {disabled || value != null ? 'comes in by its wire' : wireInHint(field.portType)}
            </span>
        )
    }
    return <input type="text" value={typeof value === 'string' || typeof value === 'number' ? value : ''} maxLength={field.maxLength} disabled={disabled} onChange={(event) => onChange(event.target.value)} />
}

// A sentence a field must be read with, drawn under the box, with a link
// where the field carries one. It is the field's data, not the inspector's:
// this file knows nothing of what the sentence is for. The one so far is a
// licence condition (a Send Out names an NDI® source; the attribution and the
// link to ndi.video are the terms on which di.iiii may name NDI at all —
// docs/architecture/NDI.md), so this must never be dropped to make a
// layout fit.
function FieldNote({ note }) {
    if (!note) return null
    return (
        <p className="raw-property-note raw-full-width-field">
            {note.text}
            {note.href ? <>{' '}<a href={note.href} target="_blank" rel="noreferrer">{note.label || note.href}</a>.</> : null}
            {note.after ? <>{' '}{note.after}</> : null}
        </p>
    )
}

// The rename verb. It did not exist anywhere in the UI (audit 08-21: the
// schema patches `label`, but no surface ever offered it — a graph full of
// nodes named Number had no way to tell them apart). The inspector title is
// the one element every selected node already shows its name on, so the name
// is edited exactly where it is read: click, type, Enter. Same edit-buffer
// manners as ScrubNumberInput's text-edit mode — Escape abandons, blur commits.
function TitleField({ title, onRename, renameRequest = 0 }) {
    const [draft, setDraft] = useState(null)
    // N / F2 on the canvas (input/keymap.js) opens the name for typing.
    useEffect(() => {
        if (renameRequest > 0 && onRename) setDraft(title || '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [renameRequest])
    if (!onRename) return <h4>{title}</h4>
    if (draft === null) {
        return (
            <h4>
                <button
                    type="button"
                    className="raw-property-title-button"
                    title="Rename"
                    onClick={() => setDraft(title || '')}
                >
                    {title}
                </button>
            </h4>
        )
    }
    return (
        <input
            className="raw-property-title-input"
            type="text"
            value={draft}
            ref={(element) => {
                // Caret at the end, not select-all: N then a key must add to the name,
                // not replace it (Bar -> "o"). Ctrl+A still selects everything.
                if (element && document.activeElement !== element) {
                    element.focus()
                    const end = element.value.length
                    element.setSelectionRange(end, end)
                }
            }}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={() => {
                const next = draft.trim()
                if (next && next !== title) onRename(next)
                setDraft(null)
            }}
            onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur()
                if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setDraft(null) }
            }}
        />
    )
}

export default function PropertyInspector({
    title,
    onRename = null,
    renameRequest = 0,
    subtitle = '',
    sections = [],
    assetOptions = [],
    values = {},
    onSectionChange,
    onPickAssetFile = null,
    emptyMessage = 'Nothing selected yet.',
    // The settings column passes a close (button + Escape) and the field that
    // is edited in the card instead, so it is not shown twice.
    onClose = null,
    skipField = null,
    // The selection sheet passes this: something IS selected, it just has no
    // fields. `.raw-empty-state` is the canvas's centred, absolutely placed
    // hint — inside the sheet it left no in-flow content and the sheet
    // collapsed to a 2px teal stripe under the toolbar (Nodes audit F11).
    showHeaderWhenEmpty = false,
    // Opens the selected node's inside view. The same thing double-click and
    // Enter do (audit 2026-10-05 B2); on a phone it is the way in.
    onOpen = null,
    openKeyHint = '↵',
    // The column's own sections below the settings (the ports, §3.5), and its
    // footer, pinned to the bottom (Delete). Both optional.
    children = null,
    footer = null,
    openLabel = 'Open',
    hideHeader = false
}) {
    // A selected node with nothing to set (List, Timeline, Webcam…) used to show
    // the canvas's own empty message — "double-click the world…" — and no way
    // to rename it. It keeps its header and says where its settings live.
    if (!sections.length && !showHeaderWhenEmpty && !onRename) {
        return <div className="raw-empty-state">{emptyMessage}</div>
    }

    return (
        <div className="raw-property-sheet">
            {hideHeader ? null : <header className="raw-property-sheet-header">
                {onClose ? (
                    <button type="button" className="raw-property-close" aria-label="Close settings" title="Close (Esc)" onClick={onClose}>×</button>
                ) : null}
                <TitleField title={title} onRename={onRename} renameRequest={renameRequest} />
                {/* The type's name under a node's own name — once. "Scene / Scene"
                    read as two things (owner, 2026-10-02). */}
                {subtitle && subtitle !== title ? <p>{subtitle}</p> : null}
            </header>}
            {!sections.length && showHeaderWhenEmpty && !children ? <p className="raw-property-empty">{emptyMessage}</p> : null}
            <div className="raw-property-sections-scroll">
                {!sections.length && !showHeaderWhenEmpty ? (
                    <p className="raw-property-note raw-full-width-field">Open it to see everything it holds.</p>
                ) : null}
                {sections.filter((section) => !skipField || section.fields.some((field) => !skipField(field))).map((section) => {
                    const sectionValue = values[section.id] || values[section.component] || {}
                    return (
                        <section key={section.id} className="raw-property-section">
                            <h5>{section.label}</h5>
                            <div className="raw-property-grid">
                                {section.fields.filter((field) => !(skipField && skipField(field))).map((field) => {
                                    const value = readNestedValue(sectionValue, field.path)
                                    const isFullWidth = field.type === 'textarea' || field.type === 'select' || field.type === 'asset'
                                    const wired = field.wired === true
                                    return (
                                        <Fragment key={`${section.id}-${field.label}`}>
                                            <label
                                                className={`raw-property-field${field.type === 'checkbox' ? ' raw-checkbox-field' : ''}${isFullWidth ? ' raw-full-width-field' : ''}${wired ? ' is-wired' : ''}`}
                                                title={wired ? 'This port takes its value from the wire into it. Unplug the wire to type one.' : undefined}
                                            >
                                                <span>
                                                    {field.label}
                                                    {wired ? <em className="raw-property-wired">wired</em> : null}
                                                </span>
                                                <PropertyField
                                                    field={field}
                                                    value={value}
                                                    assetOptions={assetOptions}
                                                    onPickAssetFile={onPickAssetFile}
                                                    disabled={wired}
                                                    onChange={(nextValue) => {
                                                        const nextSectionValue = setNestedValue(sectionValue, field.path, nextValue)
                                                        onSectionChange?.(field.component || section.id, nextSectionValue)
                                                    }}
                                                />
                                            </label>
                                            <FieldNote note={field.note} />
                                        </Fragment>
                                    )
                                })}
                            </div>
                        </section>
                    )
                })}
                {children}
                {onOpen ? (
                    <button type="button" className="raw-property-open" onClick={onOpen}>
                        <span>{openLabel}</span>
                        <kbd aria-hidden="true">{openKeyHint}</kbd>
                    </button>
                ) : null}
            </div>
            {footer ? <footer className="raw-property-footer">{footer}</footer> : null}
        </div>
    )
}
