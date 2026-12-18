import { useEffect, useRef, useState } from 'react'
import '../../perform/perform.css'
import { VIEW_NAME_MAX } from '../utils/brickViewsStore.js'

// VIEWS — the saved ways of looking at the brick canvas (brickViewsStore.js),
// at the end of the zoom strip beside Names / Output. Pick one to switch to
// it; ✎ renames it in place; × deletes it; the field at the foot saves what is
// on screen now under a name (the same name again updates that view). It wears
// Perform's menu classes, one menu look, and opens UPWARD: the strip sits at
// the bottom of the canvas.
//
//   views     [{ id, name, lens }]   activeId   the view last switched to
export default function BrickViewsMenu({ views = [], activeId = null, onSave, onSwitch, onRename, onDelete }) {
    const [open, setOpen] = useState(false)
    const [draft, setDraft] = useState('')
    const [renaming, setRenaming] = useState(null) // { id, name }
    // Delete takes two taps: × turns into "Delete?" and only that deletes.
    const [confirming, setConfirming] = useState(null)
    const menuRef = useRef(null)
    const anchor = useRef(null)
    const renameInput = useRef(null)
    // The rename field takes the keys as soon as it opens.
    useEffect(() => { if (renaming) renameInput.current?.select() }, [renaming?.id])
    useEffect(() => {
        if (!open) return undefined
        const close = (refocus) => {
            setOpen(false)
            setRenaming(null)
            setConfirming(null)
            if (refocus) anchor.current?.querySelector('button')?.focus()
        }
        const onKey = (event) => { if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); close(true) } }
        const onDown = (event) => { if (anchor.current && !anchor.current.contains(event.target)) close(false) }
        window.addEventListener('keydown', onKey, true)
        window.addEventListener('pointerdown', onDown)
        return () => {
            window.removeEventListener('keydown', onKey, true)
            window.removeEventListener('pointerdown', onDown)
        }
    }, [open])
    // The canvas zooms on the wheel anywhere on it (a native listener that
    // prevents the default); over the menu the wheel scrolls the list instead.
    useEffect(() => {
        const menu = menuRef.current
        if (!open || !menu) return undefined
        const keep = (event) => event.stopPropagation()
        menu.addEventListener('wheel', keep, { passive: true })
        return () => menu.removeEventListener('wheel', keep)
    }, [open])
    const save = (event) => {
        event.preventDefault()
        if (!draft.trim()) return
        onSave?.(draft)
        setDraft('')
    }
    const commitRename = (event) => {
        event.preventDefault()
        if (renaming?.name.trim()) onRename?.(renaming.id, renaming.name)
        setRenaming(null)
    }
    return (
        <span className="perform-menu-anchor raw-brick-views" ref={anchor}>
            <button
                type="button"
                className={`raw-zoom-cell raw-zoom-views${open ? ' is-active' : ''}`}
                aria-haspopup="true"
                aria-expanded={open}
                title="Saved views: keep a way of looking under a name and switch back to it"
                onClick={() => setOpen((value) => !value)}
            >Views{views.length ? ` · ${views.length}` : ''}</button>
            {open ? (
                <div ref={menuRef} className="perform-menu raw-brick-views-menu" role="dialog" aria-label="Saved views">
                    <div className="perform-menu-group">
                        {views.length ? views.map((view) => (
                            renaming?.id === view.id ? (
                                <form key={view.id} className="perform-save" onSubmit={commitRename}>
                                    <input
                                        ref={renameInput}
                                        aria-label={`New name for ${view.name}`}
                                        value={renaming.name}
                                        maxLength={VIEW_NAME_MAX}
                                        onChange={(event) => setRenaming({ id: view.id, name: event.target.value })}
                                    />
                                    <button type="submit" className="perform-menu-item raw-brick-views-ok">Rename</button>
                                </form>
                            ) : (
                                <div key={view.id} className="perform-menu-row">
                                    <button
                                        type="button"
                                        role="menuitemradio"
                                        aria-checked={view.id === activeId}
                                        className={`perform-menu-item raw-brick-views-item${view.id === activeId ? ' is-on' : ''}`}
                                        onClick={() => { onSwitch?.(view.id); setOpen(false) }}
                                    >
                                        <span className="raw-brick-views-name">{view.name}</span>
                                        <span className="perform-menu-note">{view.lens === 'output' ? 'Output' : 'Names'}</span>
                                    </button>
                                    <button
                                        type="button"
                                        className="perform-menu-remove"
                                        aria-label={`Rename ${view.name}`}
                                        title="Rename"
                                        onClick={() => setRenaming({ id: view.id, name: view.name })}
                                    >✎</button>
                                    <button
                                        type="button"
                                        className="perform-menu-remove"
                                        aria-label={confirming === view.id ? `Yes, delete ${view.name}` : `Delete ${view.name}`}
                                        title={confirming === view.id ? 'Tap again to delete' : 'Delete'}
                                        onClick={() => {
                                            if (confirming === view.id) { onDelete?.(view.id); setConfirming(null) } else setConfirming(view.id)
                                        }}
                                    >{confirming === view.id ? 'Delete?' : '×'}</button>
                                </div>
                            )
                        )) : <p className="perform-menu-empty">No saved views yet.</p>}
                    </div>
                    <div className="perform-menu-group perform-menu-sep">
                    <form className="perform-save" onSubmit={save}>
                        <input
                            aria-label="Name for this view"
                            placeholder="Name this view"
                            value={draft}
                            maxLength={VIEW_NAME_MAX}
                            onChange={(event) => setDraft(event.target.value)}
                        />
                        <button type="submit" className="perform-menu-item raw-brick-views-ok" disabled={!draft.trim()}>Save</button>
                    </form>
                    </div>
                </div>
            ) : null}
        </span>
    )
}
