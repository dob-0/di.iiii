import { useMachinePresence } from '../../project/tops/useMachinePresence.js'
import { ndiScanLine } from '../../map/ndiLink.js'
import { describeRigRows, useRigVisibility } from '../../rig/rigVisibility.js'

// The desk: every machine in this space, and what each one has.
//
// Two di.iiii installs linked by `di follow` are one desk. This is the window
// that shows it — a card per machine with its cameras, microphones, speakers
// and screens — and places the operator that uses a device, already set to run
// on the machine the device is plugged into. A machine appears while a di.iiii
// page is open on it (an editor, or the projector page of a kiosk).

// Cameras, mics, speakers and one screen come from the page; everything a
// browser cannot see (every screen output, capture cards, MIDI, USB, graphics,
// keyboards, mice, the clipboard) from the machine's own di.iiii
// (serverXR/src/machines/things.js, docs/architecture/SPEC_machine_share.md).
const GROUPS = [
    // Picture Out is one per machine (the output page picks the screen), so its
    // button sits on the heading, not beside each screen as if it chose one.
    { kind: 'screen', label: 'Screens', place: 'top.out', action: 'Picture Out', once: true },
    { kind: 'camera', label: 'Cameras and capture cards', place: 'top.camera', action: 'Camera In' },
    { kind: 'gpu', label: 'Graphics' },
    { kind: 'speaker', label: 'Sound out' },
    { kind: 'mic', label: 'Sound in' },
    { kind: 'midi-in', label: 'MIDI in' },
    { kind: 'midi-out', label: 'MIDI out' },
    { kind: 'keyboard', label: 'Keyboards' },
    { kind: 'mouse', label: 'Mice and touchpads' },
    { kind: 'usb', label: 'USB devices' },
    { kind: 'clipboard', label: 'Clipboard' },
    // What each machine's own di.iiii can see on the network, kept current by its
    // autoscan. Not hardware, but the same question: can that machine show it?
    { kind: 'ndi', label: 'NDI sources' }
]

const describe = (device) => [
    device.label,
    device.kind === 'screen' && device.width ? `${device.width}×${device.height}` : null,
    device.detail || null
].filter(Boolean).join(' · ')

// A camera the machine listed (/dev/video0) is not one this page can open; its
// Camera In button waits for the page's own entry for the same device.
const canPlace = (group, device) => Boolean(group.place) && !group.once && !(group.kind === 'camera' && String(device.id).startsWith('/dev/'))

export default function DeskPanelWindow({ spaceId, onPlace }) {
    const { machine, machines, ndiScan } = useMachinePresence(spaceId)
    const ndiLine = ndiScanLine(ndiScan)
    // Whether the other di.iiii on this network can see this one — said on the
    // desk, where a person looks for the machines, and in the same quiet hint
    // style as the line under it (src/rig/rigVisibility.js).
    const rigRows = describeRigRows(useRigVisibility())

    if (!machine) {
        return (
            <div className="raw-desk-panel is-empty">
                <p>Finding the machines on this desk…</p>
            </div>
        )
    }

    return (
        <div className="raw-desk-panel">
            {rigRows.map((row) => (
                <p key={row.key} className="raw-desk-hint" data-rig-visibility={row.key}>{row.text}</p>
            ))}
            {machine.away ? (
                <p className="raw-desk-hint" data-desk-away="true">
                    This browser is on another computer, looking at {machine.name || 'this'}&apos;s di.iiii — so its own camera and screen are not listed here. To add them, open this space in this computer&apos;s own di.iiii.
                </p>
            ) : machines.length < 2 ? (
                <p className="raw-desk-hint">
                    Only this machine so far. Another machine joins while a di.iiii page of this space is open on it.
                </p>
            ) : null}
            {ndiLine ? <p className="raw-desk-hint" role="status">{ndiLine}</p> : null}
            <div className="raw-desk-machines">
                {machines.map((entry) => (
                    <section key={entry.id} className={`raw-desk-machine${entry.self ? ' is-self' : ''}`}>
                        <header>
                            <strong>{entry.name}</strong>
                            <span>{entry.self ? 'this machine' : `${entry.pages} page${entry.pages === 1 ? '' : 's'} open`}</span>
                        </header>
                        <div className="raw-desk-groups">
                            {GROUPS.map((group) => {
                                const devices = (entry.devices || []).filter((device) => device.kind === group.kind)
                                if (!devices.length) return null
                                return (
                                    <div key={group.kind} className="raw-desk-group">
                                        <h4>
                                            {group.label}
                                            {group.once ? (
                                                <button type="button" onClick={() => onPlace?.(group.place, { machine: entry.id })}>
                                                    + {group.action}
                                                </button>
                                            ) : null}
                                        </h4>
                                        <ul>
                                            {devices.map((device) => (
                                                <li key={`${device.kind}:${device.id}`} data-desk-thing={device.kind}>
                                                    <span>{describe(device)}</span>
                                                    {canPlace(group, device) ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => onPlace?.(group.place, {
                                                                machine: entry.id,
                                                                ...(group.kind === 'camera' ? { device: device.id, deviceLabel: device.label } : {})
                                                            })}
                                                        >
                                                            + {group.action}
                                                        </button>
                                                    ) : null}
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                )
                            })}
                        </div>
                    </section>
                ))}
            </div>
        </div>
    )
}
