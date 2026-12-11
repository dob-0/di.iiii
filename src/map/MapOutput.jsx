import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import MapStage from './MapStage.jsx'
import { OnTheWall } from './MapSourceView.jsx'
import { useMapDocument, useMapChannelListener } from './useMapDocument.js'
import useDeskClock from './useDeskClock.js'
import { mapOutputReason } from './mapOutputReason.js'
import { toTopNetwork, useTopNetwork } from '../project/tops/useTopNetwork.js'
import { useMachinePresence } from '../project/tops/useMachinePresence.js'
import RigBlackout from '../rig/RigBlackout.jsx'
import useScreenWakeLock from '../hooks/useScreenWakeLock.js'
import useDocumentTitle from '../hooks/useDocumentTitle.js'
import { isPreviewRequest, signalPreviewReady } from '../utils/previewMode.js'
import { WallErrorBoundary } from '../components/quietSurface.jsx'
import './mapSurface.css'

// THE SIGNAL.
//
// Nothing on this page but the surfaces. No chrome, no title, no cursor, no
// words, and a background that is actually black — because on a projector every
// non-black pixel is light thrown at a wall somebody is standing in front of.
//
// FULL SCREEN, NOTHING AT ALL (2026-12-11, Emily: "we can't have this on
// projector"). Once the window fills its display — full screen, kiosk, F11 — no
// control is drawn and no cursor is shown, whatever the mouse does: a pointer
// that wanders onto the projector mid-show changes nothing there. Only a window
// that is still a window, being carried to its display, answers the mouse with
// the Full screen button. Double-click or F goes full screen and back.
//
// It renders through the same MapStage the desk previews with, at the window's
// own size, so what was aligned is what projects.
const IDLE_CURSOR_MS = 2000
// Chrome tells a page the pointer "moved" when the page moved under it (a load,
// a resize). Only a real travel of a few pixels counts as somebody's hand.
const HAND_TRAVEL_PX = 6

/** Does this window fill its display? Full screen by the page, F11 or --kiosk. */
export const fillsDisplay = (scope = globalThis) => {
    if (scope.document?.fullscreenElement) return true
    if (scope.matchMedia?.('(display-mode: fullscreen)')?.matches) return true
    const screen = scope.screen
    return Boolean(screen?.width) && Math.abs(scope.innerWidth - screen.width) <= 1 && Math.abs(scope.innerHeight - screen.height) <= 1
}
const NO_NETWORK = { nodes: [], wires: [] }

export default function MapOutput({ projectId, spaceId }) {
    const { mapping, document: doc, receiveCourierOps } = useMapDocument(projectId, { role: 'out' })
    // LFOs swing to the same beat as the desk, drawn a little ahead like the show's windows.
    useDeskClock(mapping?.tempo, { out: true })
    // The project's picture operators, for a surface whose source is Pictures.
    const network = useMemo(() => toTopNetwork(doc), [doc])
    // This page is its machine on the desk: a kiosk with a camera and a
    // projector is exactly what the other machines need to see.
    // 'poll': the wall's connections belong to its pictures — no held-open NDI feed here.
    //
    // ?preview=1 — a PICTURE of the wall on another page (a Kit card on
    // /tools): it draws the surfaces and follows them, but is no machine on
    // the desk, so it joins no machine link and shows no controls.
    const [isPreview] = useState(() => isPreviewRequest())
    const { machine } = useMachinePresence(isPreview ? null : spaceId, { ndi: 'poll' })
    useEffect(() => {
        if (isPreview && doc) signalPreviewReady(spaceId)
    }, [isPreview, doc, spaceId])
    // Nothing mapped yet, but a Picture Out runs on this machine: the screen
    // shows it, whole. Mapping corners is a refinement, not a precondition.
    const ownOut = useMemo(() => {
        if (!machine?.id || (mapping?.surfaces || []).length) return null
        return network.nodes.find((node) => node.type === 'top.out' && node.values?.machine === machine.id)?.id || null
    }, [machine, mapping, network])
    const fallbackMapping = useMemo(() => (ownOut
        ? { ...(mapping || {}), surfaces: [{ id: 'desk-out', name: '', enabled: true, corners: [[0, 0], [1, 0], [1, 1], [0, 1]], mask: [], source: { kind: 'network', ref: ownOut }, resolution: [1280, 720], opacity: 1, brightness: 1, contrast: 1, saturation: 1, hue: 0, blend: 'normal' }] }
        : mapping), [ownOut, mapping])
    // A machine on the desk computes its operators whether or not this screen
    // shows one: a camera here can be analysed on another machine with nothing
    // projected at all. When a surface draws Pictures it runs them itself, so
    // this stands down — one engine, one camera open, per page.
    const drawsPictures = (fallbackMapping?.surfaces || []).some((surface) => surface.enabled !== false && surface.source?.kind === 'network' && surface.source?.ref)
    useTopNetwork({ network: drawsPictures ? NO_NETWORK : network, spaceId, assets: doc?.assets || null, projectId })
    useMapChannelListener(projectId, receiveCourierOps)

    // A projector output must survive unattended, the same as Raw's (see
    // src/hooks/useScreenWakeLock.js) — a two-display rig going black 15
    // minutes in because the OS blanked the screen is the bug this fixes.
    useScreenWakeLock()

    // Mirrored into the tab title, not the picture: a black wall is
    // ambiguous from a screenshot alone (nothing mapped? everything
    // disabled? working as intended, just dark right now?), and the title is
    // readable over the Chrome DevTools protocol without ever touching what
    // the audience sees.
    useDocumentTitle(`out · ${projectId} · ${mapOutputReason({ mapping: fallbackMapping })}`)

    const [viewport, setViewport] = useState(() => ({
        width: typeof window === 'undefined' ? 0 : window.innerWidth,
        height: typeof window === 'undefined' ? 0 : window.innerHeight
    }))
    const [full, setFull] = useState(() => fillsDisplay())
    // Asleep from the start: opening or reloading the wall shows no button.
    const [awake, setAwake] = useState(false)

    useEffect(() => {
        const look = () => {
            // A minimised window measures 0 × 0: keep the picture's size, so it
            // is there at once when the window comes back.
            if (window.innerWidth > 0 && window.innerHeight > 0) setViewport({ width: window.innerWidth, height: window.innerHeight })
            setFull(fillsDisplay())
        }
        window.addEventListener('resize', look)
        document.addEventListener('fullscreenchange', look)
        look()
        return () => {
            window.removeEventListener('resize', look)
            document.removeEventListener('fullscreenchange', look)
        }
    }, [])

    useEffect(() => {
        if (full || isPreview) { setAwake(false); return undefined }
        let timer = null
        let from = null
        const onMove = (event) => {
            if (!from) { from = [event.screenX, event.screenY]; return }
            if (Math.hypot(event.screenX - from[0], event.screenY - from[1]) < HAND_TRAVEL_PX) return
            from = [event.screenX, event.screenY]
            setAwake(true)
            clearTimeout(timer)
            timer = setTimeout(() => setAwake(false), IDLE_CURSOR_MS)
        }
        window.addEventListener('pointermove', onMove)
        return () => {
            clearTimeout(timer)
            window.removeEventListener('pointermove', onMove)
        }
    }, [full, isPreview])

    // What a browser does with a stray hand: a right click opens its menu over
    // the picture, a file let go here replaces the whole page with that file,
    // Ctrl+wheel zooms it. None of that belongs on a wall.
    useEffect(() => {
        const stop = (event) => event.preventDefault()
        const noZoom = (event) => { if (event.ctrlKey) event.preventDefault() }
        window.addEventListener('contextmenu', stop)
        window.addEventListener('dragover', stop)
        window.addEventListener('drop', stop)
        window.addEventListener('wheel', noZoom, { passive: false })
        return () => {
            window.removeEventListener('contextmenu', stop)
            window.removeEventListener('dragover', stop)
            window.removeEventListener('drop', stop)
            window.removeEventListener('wheel', noZoom)
        }
    }, [])

    // The output frame fills the window and keeps the mapping's aspect. A
    // projector running 16:9 and a browser window that is not 16:9 would
    // otherwise stretch every surface — the one error in a mapping chain that
    // looks like a bad alignment and is not.
    const stage = useMemo(() => {
        const aspect = (mapping?.output?.width || 16) / (mapping?.output?.height || 9)
        if (!(viewport.width > 0) || !(viewport.height > 0)) return { width: 0, height: 0 }
        const width = Math.min(viewport.width, viewport.height * aspect)
        return { width: Math.round(width), height: Math.round(width / aspect) }
    }, [viewport, mapping])

    return (
        <div className={`map-output${awake ? ' is-awake' : ''}`}>
            {stage.width > 0 ? (
                <OnTheWall.Provider value>
                    {/* A crash in one picture costs the stage, not the page: the
                        document, the connections and the beat stay, and the stage
                        is drawn again a moment later. */}
                    <WallErrorBoundary>
                    <MapStage mapping={fallbackMapping} spaceId={spaceId} width={stage.width} height={stage.height} network={network} assets={doc?.assets || null} projectId={projectId} live />
                    </WallErrorBoundary>
                </OnTheWall.Provider>
            ) : null}
            {isPreview ? null : <MapOutputControls awake={awake && !full} />}
            <RigBlackout />
        </div>
    )
}

// The only chrome the signal carries: getting this window onto the projector and
// filling it, which is otherwise a drag and an F11 in the dark. Drawn only while
// the window is still a window and a hand is moving over it.
//
// NOTHING HERE ASKS PERMISSION ON ITS OWN. The list of displays comes from the
// Window Management API, and the first call to it makes Chrome put up "…wants to
// manage windows on all your displays". It used to be called as the page opened,
// so that question stood on the projector (2026-12-11). Now the displays are
// listed only where the permission was given before, or after somebody presses
// "Displays".
function MapOutputControls({ awake }) {
    const [screens, setScreens] = useState([])
    const [canAsk, setCanAsk] = useState(false)
    const detailsRef = useRef(null)

    const listScreens = useCallback(async () => {
        try {
            const details = detailsRef.current || await window.getScreenDetails()
            if (!detailsRef.current) details.addEventListener?.('screenschange', () => setScreens([...(details.screens || [])]))
            detailsRef.current = details
            setScreens([...(details.screens || [])])
            setCanAsk(false)
        } catch {
            setCanAsk(false)
        }
    }, [])

    useEffect(() => {
        if (typeof window === 'undefined' || !window.getScreenDetails) return undefined
        let gone = false
        const asked = navigator.permissions?.query?.({ name: 'window-management' })
        Promise.resolve(asked).then((status) => {
            if (gone || !status) return
            if (status.state === 'granted') listScreens()
            else if (status.state === 'prompt') setCanAsk(true)
        }).catch(() => { /* a browser that cannot say: the plain button is all there is */ })
        return () => { gone = true }
    }, [listScreens])

    const goFullscreen = useCallback(async (screen = null) => {
        const element = document.documentElement
        try {
            if (document.fullscreenElement) {
                await document.exitFullscreen()
                return
            }
            // Moving the window first and THEN going fullscreen is the order
            // that works: a fullscreen request names no display, it fills
            // whichever one the window is already on.
            if (screen && window.moveTo) {
                window.moveTo(screen.availLeft, screen.availTop)
                window.resizeTo(screen.availWidth, screen.availHeight)
            }
            await element.requestFullscreen({ navigationUI: 'hide' })
        } catch {
            /* refused — the button simply does nothing rather than throwing
               an overlay across the projector */
        }
    }, [])

    // The way in and out without a button to aim at.
    useEffect(() => {
        const onKey = (event) => {
            if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return
            if (event.key === 'f' || event.key === 'F') goFullscreen()
        }
        const onDouble = (event) => { if (!event.target?.closest?.('button')) goFullscreen() }
        window.addEventListener('keydown', onKey)
        window.addEventListener('dblclick', onDouble)
        return () => {
            window.removeEventListener('keydown', onKey)
            window.removeEventListener('dblclick', onDouble)
        }
    }, [goFullscreen])

    if (!awake) return null
    return (
        <div className="map-output-controls">
            <button type="button" onClick={() => goFullscreen()} title="Fill this display (F, or double-click)">Full screen</button>
            {screens.length > 1 ? screens.map((screen, index) => (
                <button
                    key={`${screen.label}-${index}`}
                    type="button"
                    onClick={() => goFullscreen(screen)}
                    title={`${screen.width}x${screen.height}${screen.isPrimary ? ' (primary)' : ''}`}
                >
                    {screen.label || `Display ${index + 1}`}
                </button>
            )) : null}
            {canAsk ? <button type="button" onClick={listScreens} title="Pick which display to fill. Chrome asks once whether it may.">Displays…</button> : null}
        </div>
    )
}
