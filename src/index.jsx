import './style.css'
import React from 'react'
import ReactDOM from 'react-dom/client'
import RootApp from './RootApp.jsx'
import { ensureRuntimeConsole } from './services/runtimeConsole.js'
import { suppressNativeDrag } from './utils/suppressNativeDrag.js'
import { trackEvent } from './utils/track.js'
import { isPreviewRequest, watchPreviewPaint } from './utils/previewMode.js'
import { getInitialSpaceIdFromLocation, getPlatformRedirect } from './utils/spaceRouting.js'
import { resolveHostSpace } from './utils/hostSpace.js'
import { installPreloadRecovery } from './utils/preloadRecovery.js'

ensureRuntimeConsole()
suppressNativeDrag()
installPreloadRecovery()

// A space on its own domain (docs/architecture/SPEC_space_own_domain.md): on
// yokozo.xyz the page must know it IS the space `taronx` before anything
// routes. On di.iiii's own addresses this returns at once, without a request.
// An editor path opened on the domain goes to the same place on the platform,
// where the session lives, before anything renders.
const boot = async () => {
    await resolveHostSpace()
    const platformRedirect = getPlatformRedirect()
    if (platformRedirect) {
        window.location.replace(platformRedirect)
        return
    }

    // `?preview=1` inside a frame: tell the host the moment this surface has
    // painted, so the space grid's boot queue frees the slot then instead of on
    // the iframe's `load` (which fires long before an SPA has anything to show).
    // Mounted here rather than in a component so every embeddable route — the
    // published viewer, a code page, the generic <App /> a space without a project
    // falls back to — reports without knowing it does.
    try {
        watchPreviewPaint({ spaceId: getInitialSpaceIdFromLocation() })
    } catch { /* a thumbnail that cannot report must still render */ }
    // A thumbnail is a picture, never scrolled: its scroll bars drew a white
    // stripe down the right edge of every card that showed a page.
    try {
        if (isPreviewRequest(window.location.search)) {
            const style = document.createElement('style')
            style.textContent = '*{scrollbar-width:none !important}*::-webkit-scrollbar{display:none !important}'
            document.head.appendChild(style)
        }
    } catch { /* cosmetic only */ }

    // One anonymous 'view' per page load (no SPA route tracking on purpose).
    // The 'signup' marker must be read HERE: AuthReturnNotice strips ?auth=ok in
    // its mount effect, and AuthGate is lazy-loaded — reading it anywhere inside
    // the React tree races that strip. No new-vs-returning signal exists in the
    // OAuth redirect, so 'signup' counts every completed sign-in (known overcount).
    trackEvent('view')
    try {
        if (new URLSearchParams(window.location.search).get('auth') === 'ok') {
            trackEvent('signup')
        }
    } catch { /* tracking must never break the app */ }

    ReactDOM.createRoot(document.querySelector('#root')).render(
        <React.StrictMode>
            <RootApp />
        </React.StrictMode>
    )
}

boot()
