import { useCallback, useEffect, useRef, useState } from 'react'
import { apiFetch } from '../services/apiClient.js'
import '../sync/syncLight.css'
import './homeDoors.css'

/**
 * The buttons a person adds to di's home page: a name and an address each
 * (serverXR/src/homeDoors.js; `di door` from a terminal).
 *
 * One state, two pieces, drawn the same on both homes: HomeDoorLinks stands in
 * the page's own row (LocalHome's bar, the top row of Spaces) and takes that
 * row's classes; HomeDoorsPanel is the small form under it. The server decides
 * who may see them, and until it has answered with a list nothing is drawn.
 */
const PATH = '/api/home-doors'
const NAME_MAX = 24

// async, so a missing client is a refusal like any other.
const fetchDoors = async () => await apiFetch(PATH)
const addDoor = async (door) => (await apiFetch(PATH, { method: 'POST', body: door })).doors
const removeDoor = async (id) => (await apiFetch(`${PATH}/${encodeURIComponent(id)}`, { method: 'DELETE' })).doors

/** An address without what can be a secret: its query and its fragment. */
const plainAddress = (address) => {
    try {
        const url = new URL(address)
        return `${url.origin}${url.pathname}${url.search || url.hash ? '?…' : ''}`
    } catch { return '' }
}

export function useHomeDoors(allowed = true) {
    const [doors, setDoors] = useState(null)
    const [shared, setShared] = useState(false)
    const [open, setOpen] = useState(false)

    useEffect(() => {
        if (!allowed) return undefined
        let alive = true
        fetchDoors()
            .then((answer) => {
                if (!alive) return
                setDoors(Array.isArray(answer?.doors) ? answer.doors : null)
                setShared(answer?.shared === true)
            })
            .catch(() => { if (alive) setDoors(null) })
        return () => { alive = false }
    }, [allowed])

    const toggle = useCallback(() => setOpen((now) => !now), [])
    const close = useCallback(() => setOpen(false), [])
    return { doors: allowed ? doors : null, setDoors, shared, open, toggle, close }
}

export function HomeDoorLinks({ home, className = '' }) {
    if (!home.doors) return null
    const look = `home-door ${className}`.trim()
    return (
        <>
            {home.doors.map((door) => (
                <a key={door.id} className={look} href={door.address} rel="noreferrer">{door.name}</a>
            ))}
            <button
                type="button"
                className={look}
                title="Add a button"
                aria-label="Add a button"
                aria-expanded={home.open}
                onClick={home.toggle}
            >
                +
            </button>
        </>
    )
}

/** The same buttons for a phone: rows behind More on its bar (PhoneBar.jsx), the last one opens the form. */
export const homeDoorParts = ({ doors, open, toggle }) => (doors ? [
    ...doors.map((door) => ({ key: `door-${door.id}`, label: door.name, href: door.address, rel: 'noreferrer' })),
    { key: 'add-button', label: 'Add a button', on: open, onPress: toggle }
] : [])

function HomeDoorsForm({ home }) {
    const [name, setName] = useState('')
    const [address, setAddress] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    // Remove asks twice, in place: the first press arms it.
    const [armedId, setArmedId] = useState(null)
    const nameRef = useRef(null)

    // Ready to type, except on a touch screen, where the keyboard would cover the list.
    useEffect(() => {
        if (!window.matchMedia?.('(pointer: coarse)')?.matches) nameRef.current?.focus()
    }, [])

    const run = async (work, then) => {
        setBusy(true)
        setError('')
        try {
            home.setDoors(await work())
            then()
        } catch (e) {
            setError(e?.data?.message || e?.message || 'That did not work.')
        } finally {
            setBusy(false)
        }
    }

    const submit = (event) => {
        event.preventDefault()
        run(() => addDoor({ name, address }), home.close)
    }

    return (
        <section className="sjoin" aria-label="Add a button">
            <h2>Add a button</h2>
            {home.shared && <p className="sdim">Every admin of this di sees these buttons and their addresses.</p>}
            <form onSubmit={submit}>
                <label className="sfield">
                    <span>Name</span>
                    <input
                        className="sinput"
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        placeholder="Lamp"
                        maxLength={NAME_MAX}
                        autoComplete="off"
                        ref={nameRef}
                    />
                </label>
                <label className="sfield">
                    <span>Address</span>
                    <input
                        className="sinput"
                        value={address}
                        onChange={(event) => setAddress(event.target.value)}
                        placeholder="https://example.com/"
                        inputMode="url"
                        autoComplete="off"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck="false"
                    />
                </label>
                {error && <p className="spanel-error" role="alert">{error}</p>}
                <div className="spanel-actions">
                    <button type="submit" className="sbtn" disabled={busy || !name.trim() || !address.trim()}>Add</button>
                    <button type="button" className="sbtn sbtn--quiet" onClick={home.close}>Close</button>
                </div>
            </form>
            {home.doors.length > 0 && (
                <div className="home-door-list">
                    {home.doors.map((door) => (
                        <div key={door.id} className="spanel-row">
                            <div>
                                {door.name}
                                <span className="saddress sdim">{plainAddress(door.address)}</span>
                            </div>
                            <button
                                type="button"
                                className="sbtn sbtn--quiet"
                                disabled={busy}
                                aria-label={armedId === door.id ? `Yes, remove ${door.name}` : `Remove ${door.name}`}
                                onClick={() => (armedId === door.id
                                    ? run(() => removeDoor(door.id), () => setArmedId(null))
                                    : setArmedId(door.id))}
                            >
                                {armedId === door.id ? 'Yes, remove' : 'Remove'}
                            </button>
                        </div>
                    ))}
                </div>
            )}
        </section>
    )
}

const intoView = (node) => node?.scrollIntoView?.({ block: 'nearest' })

export function HomeDoorsPanel({ home }) {
    if (!home.doors || !home.open) return null
    // More can be pressed far down the page: the form comes into view.
    return <div className="sjoin-wrap" ref={intoView}><HomeDoorsForm home={home} /></div>
}
