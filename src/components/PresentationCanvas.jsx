import { useEffect, useMemo, useRef, useState } from 'react'
import {
    buildPresentationPreviewDocument,
    getPreviewIssueMessage,
    normalizePreviewIssues,
    PREVIEW_HOST_MESSAGE_TYPE
} from '../utils/presentationPreviewDocument.js'
import { createCodePageReadBridge } from './codePageReadBridge.js'
import { createCodePageStoreBridge } from './codePageStoreBridge.js'
import { createBridgeSecret, pageUsesBridgeSecret } from './codePageFrameSecret.js'

export default function PresentationCanvas({
    presentation,
    onCanvasPointerMove,
    onCanvasPointerLeave
}) {
    const iframeRef = useRef(null)
    const sourceType = presentation?.sourceType === 'url' ? 'url' : 'html'
    const url = (presentation?.url || '').trim()
    const html = presentation?.html || ''
    const hasUrl = Boolean(url)
    const hasHtml = Boolean(html.trim())
    // The secret the code page shows its bridges (codePageFrameSecret.js): one per mount.
    const [bridgeSecret] = useState(() => createBridgeSecret())
    // a page whose code uses the secret gets no secretless status reads
    const readStrictRef = useRef(false)
    const readStrict = pageUsesBridgeSecret(html)
    useEffect(() => {
        readStrictRef.current = readStrict
    }, [readStrict])
    const previewDocument = useMemo(
        // the page's own host, as Studio and the public view pass it
        () => (hasHtml ? buildPresentationPreviewDocument(html, '', typeof window !== 'undefined' ? window.location.origin : '', '', bridgeSecret) : ''),
        [hasHtml, html, bridgeSecret]
    )
    const [previewIssues, setPreviewIssues] = useState([])

    useEffect(() => {
        setPreviewIssues([])
    }, [sourceType, url, html])

    useEffect(() => {
        const handleMessage = (event) => {
            if (event.source !== iframeRef.current?.contentWindow) return
            if (event.data?.type !== PREVIEW_HOST_MESSAGE_TYPE) return
            if (event.data?.kind !== 'issues') return
            setPreviewIssues(normalizePreviewIssues(event.data?.issues))
        }

        window.addEventListener('message', handleMessage)
        return () => window.removeEventListener('message', handleMessage)
    }, [])

    // page -> host read-only status reads (allowlisted GETs), see codePageReadBridge.js
    useEffect(() => {
        const bridge = createCodePageReadBridge({
            getFrameWindow: () => iframeRef.current?.contentWindow,
            getSecret: () => bridgeSecret,
            requireSecret: () => readStrictRef.current
        })
        window.addEventListener('message', bridge)
        return () => window.removeEventListener('message', bridge)
    }, [bridgeSecret])

    // page -> host kept values (codePageStoreBridge.js): this canvas has no project to keep
    // them in, so a page is told { ok: false, error: 'no store' } instead of waiting forever.
    useEffect(() => {
        const bridge = createCodePageStoreBridge({
            getFrameWindow: () => iframeRef.current?.contentWindow,
            getSecret: () => bridgeSecret
        })
        window.addEventListener('message', bridge)
        return () => window.removeEventListener('message', bridge)
    }, [bridgeSecret])

    const previewIssueMessage = previewIssues.length > 0
        ? getPreviewIssueMessage(previewIssues[0])
        : ''

    const renderEmptyState = () => (
        <div className="presentation-empty-state">
            <div className="presentation-empty-eyebrow">Code View</div>
            <h2>Design a deployable 2D space</h2>
            <p>
                Use the View panel to load a studio starter, import a single HTML file,
                paste a custom microsite, or point the space at a public link.
            </p>
        </div>
    )

    return (
        <div
            className="presentation-canvas-shell"
            onPointerMove={onCanvasPointerMove}
            onPointerLeave={onCanvasPointerLeave}
        >
            {sourceType === 'url' ? (
                hasUrl ? (
                    <>
                        <iframe
                            ref={iframeRef}
                            className="presentation-frame"
                            title="Space link preview"
                            src={url}
                            loading="lazy"
                            sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation allow-modals"
                            allow="camera; microphone; fullscreen; xr-spatial-tracking; accelerometer; gyroscope; magnetometer"
                            referrerPolicy="strict-origin-when-cross-origin"
                        />
                        <div className="presentation-frame-note-stack">
                            <div className="presentation-frame-note">
                                This preview stays sandboxed. Same-origin storage, cookies, or iframe-restricted sites may need Open Link for full behavior.
                            </div>
                        </div>
                    </>
                ) : renderEmptyState()
            ) : (
                hasHtml ? (
                    <>
                        <iframe
                            ref={iframeRef}
                            className="presentation-frame"
                            title="Space code preview"
                            srcDoc={previewDocument}
                            sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation allow-modals"
                            allow="camera; microphone; fullscreen; xr-spatial-tracking; accelerometer; gyroscope; magnetometer"
                        />
                        <div className="presentation-frame-note-stack">
                            {previewIssueMessage && (
                                <div
                                    className="presentation-frame-status"
                                    aria-live="polite"
                                >
                                    {previewIssueMessage}
                                </div>
                            )}
                        </div>
                    </>
                ) : renderEmptyState()
            )}
        </div>
    )
}
