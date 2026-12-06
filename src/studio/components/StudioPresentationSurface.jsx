import { useEffect, useRef, useState } from 'react'
import StudioViewport from './StudioViewport.jsx'
import { useViewportMode } from '../utils/viewportMode.js'
import { buildPresentationPreviewDocument } from '../../utils/presentationPreviewDocument.js'
import { bundleCodeFiles } from '../../utils/codeFilesBundle.js'
import { pageAllow } from '../../utils/pageFramePermissions.js'
import { createCodePageReadBridge } from '../../components/codePageReadBridge.js'
import { createCodePageStoreBridge, createQueuedStoreCommitter } from '../../components/codePageStoreBridge.js'
import { createBridgeSecret, pageUsesBridgeSecret } from '../../components/codePageFrameSecret.js'

const overlayCardStyle = {
    position: 'absolute',
    inset: 0,
    display: 'grid',
    placeItems: 'center',
    padding: '2rem'
}

const overlayInnerStyle = {
    background: 'rgba(6, 9, 13, 0.82)',
    border: '1px solid rgba(255,255,255,0.1)',
    color: '#f5f7fa',
    borderRadius: 'var(--di-radius)',
    padding: '1rem 1.1rem',
    maxWidth: '28rem',
    boxShadow: '0 20px 60px rgba(0,0,0,0.35)',
    backdropFilter: 'blur(12px)'
}

// deviceAccess (owner opt-in in presentationState) adds allow-same-origin so the
// page has a real security origin — getUserMedia is impossible in an opaque one
const PAGE_SANDBOX = 'allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation allow-modals'

const resolveStudioPreviewCamera = (document, cameraView) => {
    return cameraView || document.worldState?.savedView || null
}

// The smart view in the editor (docs/architecture/SMART_VIEW.md): the fade, the cutaway,
// the presets and x-ray — but no floor or distance limits: an author may need to look up
// from under a thing, and the pane's own Bottom view stands under the floor.
const STUDIO_SMART_VIEW = { bar: 'studio', constraints: false, deepLink: false }

export default function StudioPresentationSurface({
    document,
    selectedEntityId,
    selectedEntityIds = [],
    onSelectEntity,
    onToggleSelectEntity,
    cursors = {},
    onCursorMove,
    onCursorLeave,
    cameraView,
    controlsRef,
    xrStore,
    onCameraChange,
    onRotateStart,
    editMode,
    boxSelect = false,
    onSelectEntities,
    gizmoMode,
    gizmoAxis = null,
    gizmoVisible = true,
    transformOp = null,
    setEditMode,
    setGizmoMode,
    onTransformCommit,
    onTransformCommitMany,
    onTransformCancel,
    showHelp = false,
    onShowHelp,
    onCloseHelp,
    overlays,
    rigMirror = false,
    // What Nodes made, for the room (StudioGraphNodes.jsx) — passed through.
    graphRoom = null,
    onSceneOps = null,
    onPlayScene = null,
    // The code page's kept values (codePageStoreBridge.js): ops through the Studio's
    // sync queue, outside the undo history. Absent = the page is told this view keeps nothing.
    onPageStoreOps = null,
    // true, or { ok: false, reason } for a viewer who may not edit (StudioShell decides from the session)
    pageStoreAccess = { ok: false, reason: 'who may edit is not known here' },
}) {
    // The scene the Studio shows while editing (ScenePicker.jsx): undefined = follow the show clock,
    // '' = work light (no look), an id = that look.
    const [rigLook, setRigLook] = useState(undefined)
    const [laserTest, setLaserTest] = useState(false)
    const presentationState = document.presentationState || {}
    const viewportMode = useViewportMode(document)
    // The Studio view of a code page reads the desk like the public view does
    // (codePageReadBridge, #1380): the owner opened the Sample Night page here and its
    // live tiles stayed empty (2026-11-27).
    const codeFrameRef = useRef(null)
    const codeViewOn = viewportMode === 'code'
    // The secret the code page shows its bridges (components/codePageFrameSecret.js): one per mount.
    const [bridgeSecret] = useState(() => createBridgeSecret())
    // a page whose code uses the secret gets no secretless status reads (set below, once its code is known)
    const readStrictRef = useRef(false)
    useEffect(() => {
        if (!codeViewOn) return undefined
        const bridge = createCodePageReadBridge({
            getFrameWindow: () => codeFrameRef.current?.contentWindow,
            getSecret: () => bridgeSecret,
            requireSecret: () => readStrictRef.current
        })
        window.addEventListener('message', bridge)
        return () => window.removeEventListener('message', bridge)
    }, [codeViewOn, bridgeSecret])
    // page -> host kept values, in the project document (codePageStoreBridge.js). Only someone
    // who may edit the project writes; the server's editor gate stays the final word.
    const storeDocumentRef = useRef(document)
    const storeOpsRef = useRef(onPageStoreOps)
    const storeCanWriteRef = useRef(() => false)
    useEffect(() => {
        storeDocumentRef.current = document
        storeOpsRef.current = onPageStoreOps
        storeCanWriteRef.current = () => pageStoreAccess
    })
    const hasPageStore = typeof onPageStoreOps === 'function'
    useEffect(() => {
        if (!codeViewOn) return undefined
        const bridge = createCodePageStoreBridge({
            getFrameWindow: () => codeFrameRef.current?.contentWindow,
            getSecret: () => bridgeSecret,
            getDocument: () => storeDocumentRef.current,
            canWrite: () => storeCanWriteRef.current(),
            // no ops (a ?preview=1 card): the page still READS its kept values, so the
            // thumbnail draws with them; set and merge answer 'read only'
            commit: hasPageStore ? createQueuedStoreCommitter((ops) => storeOpsRef.current?.(ops)) : null
        })
        window.addEventListener('message', bridge)
        return () => window.removeEventListener('message', bridge)
    }, [codeViewOn, hasPageStore, bridgeSecret])
    const previewMode = viewportMode
    const isFixedCamera = previewMode === 'fixed-camera'
    // The composed shot is where the camera STARTS; it holds the camera still only when
    // the author locked it (`fixedCamera.locked === true`) — the published viewer's own
    // rule (PublicProjectSceneSurface). It used to lock on the mode alone, so a room
    // whose opening shot was set by a script (MOXIR, locked: false) opened a Studio in
    // which nothing moved the camera: the owner's "when i enter studio can't move".
    const isLockedCamera = isFixedCamera && presentationState.fixedCamera?.locked === true
    const showCodeView = previewMode === 'code'
    const resolvedCamera = isFixedCamera
        ? (presentationState.fixedCamera || resolveStudioPreviewCamera(document, cameraView))
        : resolveStudioPreviewCamera(document, cameraView)
    const hasFiles = Array.isArray(presentationState.codeFiles) && presentationState.codeFiles.length > 0
    const rawHtml = hasFiles
        ? bundleCodeFiles(presentationState.codeFiles)
        : (presentationState.codeHtml || '')
    // The page's own host, as the public view passes it (PublicProjectViewer):
    // a page that loads its assets from `${diiPageOrigin}/serverXR/...` got an
    // empty origin here and hung on its loader in Studio (di.laser's chapter,
    // owner's screenshot 2026-10-05). The sandbox's opaque origin cannot supply it.
    const readStrict = pageUsesBridgeSecret(rawHtml)
    useEffect(() => {
        readStrictRef.current = readStrict
    }, [readStrict])
    const previewDocument = buildPresentationPreviewDocument(
        rawHtml,
        '',
        typeof window !== 'undefined' ? window.location.origin : '',
        '',
        bridgeSecret
    )

    if (showCodeView) {
        const isUrlSource = presentationState.codeSourceType === 'url'
        const codeUrl = (presentationState.codeUrl || '').trim()

        if (isUrlSource) {
            if (!codeUrl) {
                return (
                    <div style={overlayCardStyle}>
                        <div style={overlayInnerStyle}>
                            <strong>No URL set.</strong> Add a public link in the Code window (Embed external URL).
                        </div>
                    </div>
                )
            }
            return (
                <iframe
                    title={document.projectMeta?.title || document.projectMeta?.id || 'Studio URL preview'}
                    src={codeUrl}
                    loading="lazy"
                    sandbox={presentationState.deviceAccess ? `${PAGE_SANDBOX} allow-same-origin` : PAGE_SANDBOX}
                    allow={pageAllow(presentationState.deviceAccess)}
                    referrerPolicy="strict-origin-when-cross-origin"
                    style={{
                        border: 0,
                        width: '100%',
                        height: '100%',
                        display: 'block',
                        background: '#05070a'
                    }}
                />
            )
        }

        if (!rawHtml) {
            return (
                <div style={overlayCardStyle}>
                    <div style={overlayInnerStyle}>
                        <strong>Code preview is empty.</strong> Open the Code window to add files.
                    </div>
                </div>
            )
        }

        return (
            <iframe
                title={document.projectMeta?.title || document.projectMeta?.id || 'Studio code preview'}
                ref={codeFrameRef}
                srcDoc={previewDocument}
                sandbox={presentationState.deviceAccess ? `${PAGE_SANDBOX} allow-same-origin` : PAGE_SANDBOX}
                    allow={pageAllow(presentationState.deviceAccess)}
                style={{
                    border: 0,
                    width: '100%',
                    height: '100%',
                    display: 'block',
                    background: '#05070a'
                }}
            />
        )
    }

    return (
        <StudioViewport
            document={document}
            rigLook={rigLook}
            onRigLook={setRigLook}
            onSceneOps={onSceneOps}
            onPlayScene={onPlayScene}
            laserTest={laserTest}
            onLaserTest={setLaserTest}
            selectedEntityId={selectedEntityId}
            selectedEntityIds={selectedEntityIds}
            onSelectEntity={onSelectEntity}
            onToggleSelectEntity={onToggleSelectEntity}
            cursors={cursors}
            onCursorMove={onCursorMove}
            onCursorLeave={onCursorLeave}
            cameraView={resolvedCamera}
            controlsRef={controlsRef}
            xrStore={xrStore}
            onCameraChange={onCameraChange}
            onRotateStart={onRotateStart}
            editMode={editMode}
            boxSelect={boxSelect}
            onSelectEntities={onSelectEntities}
            gizmoMode={gizmoMode}
            gizmoAxis={gizmoAxis}
            gizmoVisible={gizmoVisible}
            transformOp={transformOp}
            setEditMode={setEditMode}
            // No view bar on the Studio surface (brief 2026-10-13 item 2): each pane already has the
            // axis widget (top-right: Front/Back/Left/Right/Top/Bottom) and the keys run the same
            // commands (Numpad or Shift+1/3/7, F, Home — studioGuide.js, View rows). A third way to the same
            // six views, as 44 px buttons over the bottom of every pane, is a new shape on the
            // owner's screen; the bar stays for a surface without that widget.
            viewBar={false}
            setGizmoMode={setGizmoMode}
            onTransformCommit={onTransformCommit}
            onTransformCommitMany={onTransformCommitMany}
            onTransformCancel={onTransformCancel}
            enableNavigation={isLockedCamera ? false : undefined}
            showHelp={showHelp}
            onShowHelp={onShowHelp}
            onCloseHelp={onCloseHelp}
            overlays={overlays}
            rigMirror={rigMirror}
            smartView={STUDIO_SMART_VIEW}
            graphRoom={graphRoom}
        />
    )
}
