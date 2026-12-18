import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import MapTestPattern, { DEFAULT_TEST_PATTERN } from './mapTestPattern.jsx'
import { startMotionGlow } from './motionGlow.js'
import { startLiveAiRestyle } from './liveAiRestyle.js'
import { useTopNetwork } from '../project/tops/useTopNetwork.js'
import { buildPublicProjectPath } from '../utils/spaceRouting.js'
import { createPreviewBootQueue } from '../utils/previewBootQueue.js'
import { PREVIEW_READY_MESSAGE } from '../utils/previewMode.js'
import { mountRelativeApiUrl } from '../services/assetSources.js'
import { useRetryingMedia } from './useRetryingMedia.js'
import { pickByLabel } from '../shared/nameMatch.js'
import { ndiStreamUrl, ndiTrouble } from './ndiLink.js'

// A brought-in file's ref is recorded exactly as the manifest stores it — a
// project-relative `/api/projects/.../assets/...` path, written once and read
// on whichever machine opens the mapping next. Each machine mounts it onto
// its OWN deployed API base at render time; used verbatim, a path written on
// one host 404s (or hits the SPA fallback) on every other one. A typed web
// address is already absolute and is returned untouched.
export const resolveMapSourceRef = (ref = '') => mountRelativeApiUrl(ref) || ref

// One surface's content, unwarped. Everything here draws into a plain
// width x height box at the surface's own resolution; the corner-pin above it
// does the geometry. Nothing in this file knows the wall exists.
//
// WHY A PROJECT IS AN IFRAME AND NOT A MOUNTED SCENE
//
// The first build mounted <LiveProjectScene> directly. It rendered — at about
// a third of its surface, anchored top-left. @react-three/fiber sizes its
// drawing surface from getBoundingClientRect(), and a rect measured under a
// corner-pin is the TRANSFORMED rect: a 1600x900 surface pinned into a 509x208
// patch of wall made a 509x208 canvas and then laid it out inside the
// untransformed 1600x900 box.
//
// An iframe has its own layout viewport, so the page inside it is laid out at
// the surface's real size and the transform scales the finished picture as one
// piece. It is also what the platform already does for a project in a box —
// SpaceHub's space cards embed `?preview=1` for its static camera, absent
// chrome and low-power render loop — and it collapses project and url onto one
// code path, which is one fewer thing to be wrong about on a show night.
const projectPreviewUrl = (spaceId, projectId) =>
    `${buildPublicProjectPath(spaceId, projectId)}?preview=1`

// Page surfaces boot through a queue. Five project surfaces asked to start at
// the same moment ALL stalled on "Loading live experience" and the output
// stayed black indefinitely; one at a time they are up in seconds. Measured on
// the real output route, not reasoned about.
const requestSurfaceBoot = createPreviewBootQueue()

// A page that never fires `load` must not hold the queue shut behind it — the
// surfaces after it would never start at all. The slot is given back either
// way; a slow page keeps loading, it just stops blocking its neighbours.
const BOOT_SLOT_TIMEOUT_MS = 15000

// Kinds that take a moment before they have a picture. Everything else is
// ready as soon as it mounts. `onReady` is how a crossfade (MapCrossfade.jsx)
// knows when the next visual can start to come up over the last one.
const LOADING_KINDS = new Set(['image', 'video', 'url', 'html', 'project', 'ndi'])

export default function MapSourceView({ surface, spaceId = '', live = true, network = null, assets = null, projectId = null, label = '', onReady = null }) {
    const [width, height] = surface.resolution
    const kind = surface.source?.kind || 'test'
    const ref = surface.source?.ref || ''
    const readyRef = useRef(onReady)
    useEffect(() => { readyRef.current = onReady })
    const ready = useCallback(() => readyRef.current?.(), [])
    const waits = LOADING_KINDS.has(kind) && Boolean(ref) && (live || kind === 'image' || kind === 'video' || kind === 'ndi')
    useEffect(() => {
        if (!waits) readyRef.current?.()
    }, [waits, kind, ref])

    if (kind === 'colour') {
        return <div className="map-source-fill" style={{ background: ref || '#ffffff' }} />
    }

    if (kind === 'network') {
        if (!ref) return <MapSourcePlaceholder label={label} detail="no Picture Out chosen" width={width} height={height} />
        // Off the output, a network runs only when Live is on — the desk and
        // the wall would otherwise each open the camera and run every operator.
        if (!live) return <MapSourcePlaceholder label={label} detail="pictures — turn Live on to run them here" width={width} height={height} />
        return <MapNetworkSource network={network} spaceId={spaceId} assets={assets} projectId={projectId} outNodeId={ref} label={label} width={width} height={height} />
    }

    if (kind === 'camera') {
        return <MapCameraSource deviceId={ref} effect={surface.effect} label={label} width={width} height={height} />
    }

    if (kind === 'stream') {
        return <MapStreamSource name={ref} effect={surface.effect} label={label} width={width} height={height} />
    }

    if (kind === 'ndi') {
        return <MapNdiSource name={ref} label={label} width={width} height={height} onReady={ready} />
    }

    // Only the kinds that are MEANINGLESS without a reference fall back to a
    // test pattern. An earlier version tested `!ref` against everything, which
    // quietly swallowed the ordinary camera surface — kind 'camera' with an
    // empty ref IS the default camera, not an unfinished surface — and made
    // that whole branch unreachable.
    // Video and image are carved out of that fallback on purpose: the test
    // pattern is a bright grid, meant to be seen and aligned against on a
    // wall — the opposite of what an unfinished brought-in file should show.
    // Until a file is chosen they get the same dim placeholder every other
    // empty source already uses (no Picture Out chosen, no project chosen),
    // so the wall stays dark instead of lighting up white while someone is
    // mid-way through picking a file. `url` keeps the test pattern: an empty
    // web address is still something to align geometry against, same as
    // before.
    if (!ref && (kind === 'video' || kind === 'image')) {
        return <MapSourcePlaceholder label={label} detail="no file yet" width={width} height={height} />
    }

    // A test source with no pattern named is a surface nobody has finished
    // yet — the state a brand-new surface is born in. It draws the dim
    // identification card, NOT the bright grid: on a two-machine rig the
    // projector is already showing whatever this returns, and the owner's
    // standing rule is that white never goes on it. The grid is still one
    // choice away in the Pattern picker, at full brightness, because a person
    // aiming a projector needs it bright.
    // `url` with no address keeps the grid on purpose: an empty web address
    // is still something to align geometry against, same as before.
    if (kind === 'test' || (!ref && kind === 'url')) {
        return <MapTestPattern pattern={kind === 'test' ? (ref || DEFAULT_TEST_PATTERN) : 'grid'} width={width} height={height} label={label} />
    }

    if (kind === 'image') {
        return <MapImageSource fileRef={ref} onReady={ready} />
    }

    if (kind === 'video') {
        return <MapVideoSource fileRef={ref} onReady={ready} />
    }

    // A brought-in HTML page: one file, uploaded to the project, served by
    // serverXR under its own `Content-Security-Policy: sandbox allow-scripts`
    // (serverXR/src/spaceStore.js). The frame here is sandboxed the same way
    // and WITHOUT allow-same-origin: the file lives on our own origin, and
    // allow-same-origin would hand it our session. It runs as nobody, which is
    // all a visual needs.
    if (kind === 'html') {
        if (!live) return <MapSourcePlaceholder label={label} detail="page — turn Live on to run it here" width={width} height={height} />
        return (
            <MapPageSource
                src={resolveMapSourceRef(ref)}
                isProject={false}
                sandbox="allow-scripts allow-pointer-lock"
                label={label}
                width={width}
                height={height}
                onReady={ready}
            />
        )
    }

    if (kind === 'project' && !ref) {
        return <MapSourcePlaceholder label={label} detail="no project chosen" width={width} height={height} />
    }

    if (kind === 'project' || kind === 'url') {
        // Off the output, a page surface stays a card unless Live is on: the
        // desk and the wall would otherwise each run every source, and the
        // wall is the one that matters. Geometry gets aligned against a test
        // pattern anyway, which is what test patterns are for.
        if (!live) {
            return <MapSourcePlaceholder label={label} detail={ref} width={width} height={height} />
        }
        const isProject = kind === 'project'
        const src = isProject ? projectPreviewUrl(spaceId, ref) : ref
        return (
            <MapPageSource
                src={src}
                isProject={isProject}
                label={label}
                width={width}
                height={height}
                onReady={ready}
            />
        )
    }

    return <MapSourcePlaceholder label={label} detail={kind} width={width} height={height} />
}

// A live input, found by NAME on the machine that shows it.
//
// A camera surface stores a device id, and a device id is minted per browser
// profile: the id the desk's picker sees is not the id the wall's browser sees,
// even for the same physical device, and the desk cannot list the wall
// machine's devices at all. So a mapping made on one machine could never point
// at an input on another — which is the whole job of a stage machine.
//
// A stream surface stores what the input is CALLED instead — "OBS Virtual
// Camera" for an NDI®/capture/Spout bridge, "Cam Link" for a capture card —
// and each machine resolves that to its own device when it draws. The match is
// src/shared/nameMatch.js, shared with the NDI source and with the desk's own
// warning, so all three agree by construction. Labels are only readable after
// permission, hence the throwaway stream opened first.
export const matchStreamDevice = (devices = [], name = '') => pickByLabel(
    (Array.isArray(devices) ? devices : []).filter((device) => device.kind === 'videoinput'),
    name
)

function MapStreamSource({ name, effect = null, label, width, height }) {
    const [state, setState] = useState({ deviceId: '', problem: '' })

    useEffect(() => {
        let cancelled = false
        const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : null
        if (!name) {
            setState({ deviceId: '', problem: 'no input named' })
            return undefined
        }
        if (!media?.getUserMedia || !media?.enumerateDevices) {
            setState({ deviceId: '', problem: 'no camera access in this browser' })
            return undefined
        }
        const resolve = async () => {
            try {
                let devices = await media.enumerateDevices()
                // Before permission every label is '', so nothing can match yet.
                if (!devices.some((device) => device.kind === 'videoinput' && device.label)) {
                    const probe = await media.getUserMedia({ video: true, audio: false })
                    probe.getTracks().forEach((track) => track.stop())
                    devices = await media.enumerateDevices()
                }
                if (cancelled) return
                const found = matchStreamDevice(devices, name)
                setState(found
                    ? { deviceId: found.deviceId, problem: '' }
                    : { deviceId: '', problem: `no input called "${name}" on this machine` })
            } catch (error) {
                if (!cancelled) setState({ deviceId: '', problem: error?.name === 'NotAllowedError' ? 'camera not permitted' : 'inputs unavailable' })
            }
        }
        resolve()
        // An input that appears later (the bridge starting after the page, a
        // capture card plugged in mid-show) is picked up without a reload.
        media.addEventListener?.('devicechange', resolve)
        return () => {
            cancelled = true
            media.removeEventListener?.('devicechange', resolve)
        }
    }, [name])

    if (state.problem) return <MapSourcePlaceholder label={label} detail={state.problem} width={width} height={height} />
    if (!state.deviceId) return <MapSourcePlaceholder label={label} detail={`looking for "${name}"…`} width={width} height={height} />
    return <MapCameraSource deviceId={state.deviceId} effect={effect} label={label} width={width} height={height} />
}

// NDI® in, on the machine that draws. The same problem the `stream` surface
// solves, one chain shorter.
//
// A `stream` surface reaches a TouchDesigner output through OBS + DistroAV +
// "OBS Virtual Camera": four moving parts and a colour conversion in the
// middle, all of which have to be running before the wall has a picture. An
// `ndi` surface names the NDI source itself and the machine's own serverXR
// receives it (serverXR/src/ndi), hands over JPEG frames as
// multipart/x-mixed-replace, and this draws them in an <img>.
//
// The ref is the source's NAME — "AYLMO (td_out_windows)", or any fragment of
// it — for exactly the reason the stream surface stores a label: the mapping
// is made on the desk and resolved on the wall's machine, and an address
// belongs to whichever interface the SENDER decided to advertise that night.
//
// WHY THE PROBE. The receiver only exists on a LOCAL di.iiii; every /ndi route
// is behind requireLocalRuntime. A hosted tier answers its own index.html to
// anything it does not know, so a 200 is not an answer — ndiLink.js checks the
// content type, the same guard the lighting desk needed.
//
// NOTHING HERE EVER GOES WHITE. Until a frame has painted the surface shows
// the dim placeholder every other unfinished source shows, and what it says is
// the server's own sentence: the `how` from /ndi/api/summary when no runtime
// is installed, and the receiver's own `detail` — which names the address it
// dialled and whether the session was ever opened — when a source resolved and
// then stayed silent.
const NDI_RECHECK_MS = 4000

// ONE NDI PICTURE = ONE <img>, AND IT LETS GO WHEN IT GOES.
// The stream never finishes loading, and Chrome does not let go of it on its
// own. Measured 2026-12-11 on the studio desk: typing "ponyo" into the source
// field re-pointed ONE <img> at "p", "po", "pon"… The receiver was still
// holding "p" (a full 1080p stream nobody showed) and the new address was
// never asked for, so the Preview said "looking for it…" and the wall stayed
// black. Her own desk had collected p / po / pony / ponyo, four 1080p encodes
// and four of the six connections a page gets. So: a new address is a new
// element, made and pointed here (never a JSX src: under StrictMode, the dev
// desk, React mounts → cleans up → mounts, and a JSX src stayed on the blank
// pixel), and an element that is not kept is pointed at a blank pixel, which
// is what makes Chrome close the connection. Its listeners go first, so the
// blank pixel's own load never tells the parent "painted".
const BLANK_PIXEL = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=='

// THE WARM PICTURE. Switching clips unmounted the NDI picture, and switching
// back paid for all of it again: three probe requests, a new connection, after
// 5 s away a new receiver on the server (its linger), and "looking for it…" on
// the wall meanwhile ("so much lag", her desk, 2026-12-11). Now the picture that
// leaves with a frame on it is KEPT, still streaming, in a 1 px holder for
// NDI_WARM_MS, and the next mount of the same address takes that very element
// back: same connection, a frame already there, nothing to wait for. At most
// NDI_MAX_WARM wait per page (the desk shares six connections with its
// monitors); past the count or the time the oldest is closed.
const NDI_WARM_MS = 60000
const NDI_MAX_WARM = 1
const warmPictures = []
let warmHolder = null
const warmHost = () => {
    if (warmHolder?.isConnected) return warmHolder
    warmHolder = document.createElement('div')
    warmHolder.setAttribute('aria-hidden', 'true')
    warmHolder.dataset.ndiWarm = ''
    warmHolder.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none'
    document.body.appendChild(warmHolder)
    return warmHolder
}
const closePicture = (img) => { img.src = BLANK_PIXEL; img.remove() }
const dropWarm = (entry) => {
    const at = warmPictures.indexOf(entry)
    if (at === -1) return
    warmPictures.splice(at, 1)
    clearTimeout(entry.timer)
    closePicture(entry.img)
}
const keepWarm = (src, img) => {
    warmHost().appendChild(img)
    const entry = { src, img, timer: null }
    entry.timer = setTimeout(() => dropWarm(entry), NDI_WARM_MS)
    warmPictures.push(entry)
    while (warmPictures.length > NDI_MAX_WARM) dropWarm(warmPictures[0])
}
const takeWarm = (src) => {
    const entry = warmPictures.find((candidate) => candidate.src === src)
    if (!entry) return null
    warmPictures.splice(warmPictures.indexOf(entry), 1)
    clearTimeout(entry.timer)
    return entry.img
}
const hasFrame = (img) => Boolean(img) && img.naturalWidth > 1 && !String(img.src).startsWith('data:')
// Names that have painted on this page. A later mount starts the stream at once;
// the probe (for a page that never had a picture: hosted, no runtime, a wrong
// name) only runs if no frame comes.
const ndiPainted = new Set()

function NdiPicture({ src, className, onLoad, onError }) {
    const box = useRef(null)
    const picture = useRef(null)
    const calls = useRef({ onLoad, onError })
    useLayoutEffect(() => { calls.current = { onLoad, onError } })
    useLayoutEffect(() => {
        const host = box.current
        if (!host) return undefined
        const warm = takeWarm(src)
        const img = warm || document.createElement('img')
        let failed = false
        const loaded = () => calls.current.onLoad()
        const broke = () => { failed = true; calls.current.onError() }
        img.addEventListener('load', loaded)
        img.addEventListener('error', broke)
        img.alt = ''
        img.draggable = false
        if (!warm) img.src = src
        host.appendChild(img)
        picture.current = img
        if (warm && hasFrame(warm)) calls.current.onLoad()
        return () => {
            img.removeEventListener('load', loaded)
            img.removeEventListener('error', broke)
            picture.current = null
            if (!failed && hasFrame(img)) keepWarm(src, img)
            else closePicture(img)
        }
    }, [src])
    useLayoutEffect(() => { if (picture.current) picture.current.className = className })
    return <span ref={box} className="map-ndi-picture" style={{ display: 'contents' }} />
}

function MapNdiSource({ name, label, width, height, onReady = null }) {
    // A source that appears later — the sender started after the page, a
    // machine rebooted mid-show — comes back without a reload: the <img> is
    // remounted on the same schedule every brought-in file uses.
    const { attempt, onError, onLoaded } = useRetryingMedia(`${name}|${width}`)
    // Painted FOR a name and width, not just painted: a different source is a
    // different question, so a new name is unpainted the moment it renders. (A
    // reset effect on [name] ran after the warm picture had already said
    // "painted" on mount, and a reused stream never fires load again: the
    // picture stayed hidden behind "looking for it…", the first warm test.)
    const pictureKey = `${name}|${width}`
    const [paintedFor, setPaintedFor] = useState('')
    const painted = paintedFor === pictureKey
    const [link, setLink] = useState(() => ({ ready: ndiPainted.has(name), detail: 'looking for it…' }))
    // The crossfade keeps the clip before on the wall until this says it has a
    // frame (MapSourceView passes its ready() for 'ndi', a LOADING kind).
    const readyRef = useRef(onReady)
    useEffect(() => { readyRef.current = onReady })

    useEffect(() => {
        if (!name || painted) return undefined
        let cancelled = false
        let timer = null
        const ask = () => {
            ndiTrouble({ name })
                .then((result) => {
                    if (cancelled) return
                    setLink({ ready: result.ready, detail: result.detail })
                    // A hosted di.iiii will never grow a receiver; everything
                    // else is worth asking again, because a person installing
                    // the runtime or starting a sender must not have to reload.
                    if (!result.settled) timer = setTimeout(ask, NDI_RECHECK_MS)
                })
                .catch(() => { if (!cancelled) timer = setTimeout(ask, NDI_RECHECK_MS) })
        }
        if (ndiPainted.has(name)) timer = setTimeout(ask, NDI_RECHECK_MS)
        else ask()
        return () => { cancelled = true; clearTimeout(timer) }
    }, [name, painted])

    if (!name) return <MapSourcePlaceholder label={label} detail="no NDI source named" width={width} height={height} />

    return (
        <>
            {link.ready || ndiPainted.has(name) ? (
                <NdiPicture
                    key={`${name}|${width}|${attempt}`}
                    className={painted ? 'map-source-media' : 'map-source-hidden-video'}
                    src={ndiStreamUrl({ name, maxWidth: width })}
                    onError={() => { setPaintedFor(''); onError() }}
                    onLoad={() => {
                        ndiPainted.add(name)
                        setPaintedFor(pictureKey)
                        onLoaded()
                        readyRef.current?.()
                    }}
                />
            ) : null}
            {painted ? null : <MapSourcePlaceholder label={label} detail={link.detail} width={width} height={height} />}
        </>
    )
}

// A brought-in image. `key={attempt}` is what actually retries: the src stays
// the same content address, so only remounting the element makes the browser
// ask again. Nothing else changes while it is failing — no placeholder, no
// text — the element itself is what MapSourceView already shows for a source
// that has not loaded yet, and a wall must never go white or gain new text.
function MapImageSource({ fileRef, onReady = null }) {
    const { attempt, onError, onLoaded } = useRetryingMedia(fileRef)
    return (
        <img
            key={attempt}
            className="map-source-media map-source-file"
            src={resolveMapSourceRef(fileRef)}
            alt=""
            draggable="false"
            onError={onError}
            onLoad={() => { onLoaded(); onReady?.() }}
        />
    )
}

// A brought-in video. Same retry as the image above. muted is not a style
// choice: a wall plays several things at once and autoplay is refused
// outright for anything with sound.
function MapVideoSource({ fileRef, onReady = null }) {
    const { attempt, onError, onLoaded } = useRetryingMedia(fileRef)
    return (
        <video
            key={attempt}
            className="map-source-media map-source-file"
            src={resolveMapSourceRef(fileRef)}
            autoPlay
            loop
            muted
            playsInline
            disablePictureInPicture
            onError={onError}
            onLoadedData={() => { onLoaded(); onReady?.() }}
        />
    )
}

// A camera, on the wall. The room beside the work, or the work being made.
//
// The stream is opened by THIS component rather than shared, because a surface
// can be switched off and on and must not leave a camera light burning; the
// track is stopped on unmount. A refused or missing camera shows the reason on
// the surface instead of going black, because a black rectangle on a wall is
// indistinguishable from a mapping mistake.
function MapCameraSource({ deviceId, effect = null, label, width, height }) {
    const videoRef = useRef(null)
    const canvasRef = useRef(null)
    const glowRef = useRef(null)
    const restyleRef = useRef(null)
    const [problem, setProblem] = useState('')
    const motion = effect?.kind === 'motion'
    const ai = effect?.kind === 'ai'
    // The AI picture replaces the placeholder only once a frame has actually
    // been drawn — until then the surface says what the engine is doing.
    const [aiPainted, setAiPainted] = useState(false)
    const [aiStatus, setAiStatus] = useState('reaching the live-AI engine…')

    useEffect(() => {
        let stream = null
        let cancelled = false
        const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : null
        if (!media?.getUserMedia) {
            setProblem('no camera access in this browser')
            return undefined
        }
        setProblem('')
        media.getUserMedia({
            video: deviceId ? { deviceId: { exact: deviceId } } : true,
            audio: false
        })
            .then((result) => {
                if (cancelled) {
                    result.getTracks().forEach((track) => track.stop())
                    return
                }
                stream = result
                if (videoRef.current) videoRef.current.srcObject = result
            })
            .catch((error) => {
                if (!cancelled) setProblem(error?.name === 'NotAllowedError' ? 'camera not permitted' : 'camera unavailable')
            })
        return () => {
            cancelled = true
            if (stream) stream.getTracks().forEach((track) => track.stop())
        }
    }, [deviceId])

    // The glow runs while the effect is on; its knobs change without restarting
    // it, so dragging a slider on the desk never blinks the wall.
    useEffect(() => {
        if (!motion || !canvasRef.current || !videoRef.current) return undefined
        try {
            glowRef.current = startMotionGlow({ canvas: canvasRef.current, video: videoRef.current, params: effect })
        } catch (error) {
            setProblem(String(error?.message || error))
            return undefined
        }
        return () => {
            glowRef.current?.stop()
            glowRef.current = null
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [motion, width, height])

    useEffect(() => {
        glowRef.current?.setParams({ threshold: effect?.threshold, trail: effect?.trail, gain: effect?.gain })
    }, [effect?.threshold, effect?.trail, effect?.gain])

    // Live AI: frames to the image model on this machine and back. Like the
    // glow, the prompt and strength change in place without a reconnect.
    useEffect(() => {
        if (!ai || !canvasRef.current || !videoRef.current) return undefined
        setAiPainted(false)
        try {
            restyleRef.current = startLiveAiRestyle({
                canvas: canvasRef.current,
                video: videoRef.current,
                params: { prompt: effect?.prompt, strength: effect?.strength },
                onStatus: ({ state, detail }) => {
                    if (state !== 'live') setAiPainted(false)
                    if (detail) setAiStatus(detail)
                },
                onFrame: () => setAiPainted(true)
            })
        } catch (error) {
            setProblem(String(error?.message || error))
            return undefined
        }
        return () => {
            restyleRef.current?.stop()
            restyleRef.current = null
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ai, width, height])

    useEffect(() => {
        restyleRef.current?.setParams({ prompt: effect?.prompt, strength: effect?.strength })
    }, [effect?.prompt, effect?.strength])

    if (problem) return <MapSourcePlaceholder label={label} detail={problem} width={width} height={height} />
    // One <video> in the same place either way: switching the effect on must
    // not remount it, or it loses the stream the effect above attached. With
    // the glow on it still has to PLAY for its frames to reach the GPU — it is
    // just not what the wall sees. Processed at up to 640 wide; the corner-pin
    // scales the result, and an old laptop keeps its frame rate.
    const scale = Math.min(1, 640 / width)
    const processed = motion || ai
    return (
        <>
            <video className={processed ? 'map-source-hidden-video' : 'map-source-media'} ref={videoRef} autoPlay muted playsInline />
            {processed ? (
                <canvas
                    // Keyed by effect: the glow takes a WebGL context and the AI
                    // picture a 2D one, and a canvas can only ever give one kind.
                    key={ai ? 'ai' : 'motion'}
                    className={ai && !aiPainted ? 'map-source-hidden-video' : 'map-source-media'}
                    ref={canvasRef}
                    width={Math.max(1, Math.round(width * scale))}
                    height={Math.max(1, Math.round(height * scale))}
                />
            ) : null}
            {ai && !aiPainted ? <MapSourcePlaceholder label={label} detail={aiStatus} width={width} height={height} /> : null}
        </>
    )
}

// The project's picture operators, run on this page and drawn from one Picture
// Out. Processed at up to 640 wide like the camera glow; the corner-pin scales
// the result onto the wall.
const NO_NETWORK = { nodes: [], wires: [] }

function MapNetworkSource({ network, spaceId, assets, projectId, outNodeId, label, width, height }) {
    const [canvas, setCanvas] = useState(null)
    const scale = Math.min(1, 640 / width)
    const w = Math.max(1, Math.round(width * scale))
    const h = Math.max(1, Math.round(height * scale))
    const present = Boolean(network?.nodes?.some((node) => node.id === outNodeId))
    // Nothing to show → nothing to run; an empty network starts no engine.
    const { error } = useTopNetwork({ network: present ? network : NO_NETWORK, spaceId, assets, projectId, canvas, show: outNodeId, width: w, height: h })
    if (!present) return <MapSourcePlaceholder label={label} detail="that Picture Out is gone" width={width} height={height} />
    if (error) return <MapSourcePlaceholder label={label} detail={error} width={width} height={height} />
    return <canvas className="map-source-media" ref={setCanvas} width={w} height={h} />
}

// One page surface: waits for a boot slot, then mounts its iframe.
function MapPageSource({ src, isProject, label, width, height, sandbox = 'allow-scripts allow-same-origin', onReady = null }) {
    const [booting, setBooting] = useState(true)
    const releaseRef = useRef(null)
    const frameRef = useRef(null)

    // A PROJECT surface is our own page in preview mode, so it can say when it
    // has actually painted — `load` fires on the shell HTML, seconds before
    // the scene is anywhere, which is what let the whole wall boot at once.
    // A URL surface is somebody else's page and can only ever offer `load`.
    useEffect(() => {
        if (booting || !isProject) return undefined
        const onMessage = (event) => {
            if (event.origin !== window.location.origin) return
            if (event.data?.type !== PREVIEW_READY_MESSAGE) return
            if (event.source !== frameRef.current?.contentWindow) return
            releaseRef.current?.()
            onReady?.()
        }
        window.addEventListener('message', onMessage)
        return () => window.removeEventListener('message', onMessage)
    }, [booting, isProject, onReady])

    useEffect(() => {
        setBooting(true)
        let timer = null
        const release = requestSurfaceBoot(() => {
            setBooting(false)
            timer = setTimeout(() => releaseRef.current?.(), BOOT_SLOT_TIMEOUT_MS)
        })
        releaseRef.current = release
        return () => {
            clearTimeout(timer)
            release()
            releaseRef.current = null
        }
    }, [src])

    if (booting) return <MapSourcePlaceholder label={label} detail="waiting to start" width={width} height={height} />

    return (
        <iframe
            className="map-source-frame"
            ref={frameRef}
            src={src}
            title={label || 'Surface source'}
            onLoad={isProject ? undefined : () => { releaseRef.current?.(); onReady?.() }}
                // A PROJECT surface is our own page on our own origin, and it
                // is not sandboxed. `allow-scripts allow-same-origin` on a
                // same-origin frame is the combination the browser itself
                // warns means nothing — and it cost something real: the app
                // inside booted, could not reach its own session, and sat on
                // "Loading live experience" forever while the wall stayed
                // black. Seen, not reasoned about.
                //
                // A URL surface is somebody else's page and keeps the sandbox.
                // allow-same-origin there hands THAT page its own origin back,
                // never ours, and without it a three.js page cannot read its
                // own assets and projects black.
            sandbox={isProject ? undefined : sandbox}
            referrerPolicy={isProject ? 'same-origin' : 'no-referrer'}
            allow="autoplay; fullscreen; xr-spatial-tracking"
            scrolling="no"
        />
    )
}

export function MapSourcePlaceholder({ label = '', detail = '', width = 1280, height = 720 }) {
    // Sized in SOURCE pixels, like the test patterns: a placeholder is drawn
    // into the surface's own box and then pinned, so a fixed CSS size would
    // shrink to nothing on a surface that lands small on the wall.
    const scale = Math.min(width, height)
    return (
        <div className="map-source-placeholder" style={{ width, height }}>
            <span
                className="map-source-placeholder-label"
                style={{ fontSize: Math.max(18, Math.round(scale / 9)) }}
            >
                {label || 'Surface'}
            </span>
            {detail ? (
                <span
                    className="map-source-placeholder-detail"
                    style={{ fontSize: Math.max(11, Math.round(scale / 26)) }}
                >
                    {detail}
                </span>
            ) : null}
        </div>
    )
}
