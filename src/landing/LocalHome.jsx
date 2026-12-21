/* global __APP_VERSION__ */
import { lazy, Suspense, useEffect, useState } from 'react'
import './localHome.css'
import SpaceHub from '../studio/components/SpaceHub.jsx'
import JoinMachine from '../sync/JoinMachine.jsx'
import StudioThemeProvider from '../studio/StudioThemeProvider.jsx'
import { listServerSpaces } from '../services/serverSpaces.js'
import WifiPanel from './WifiPanel.jsx'

// The default is the real brick surface (every card from this di's own spaces). The hand-typed
// explorer (DiNodeExplorer) is kept behind ?view=di only: its cards were made up (audit 12-21, N10948).
const SpaceBrickSurface = lazy(() => import('../raw/components/SpaceBrickSurface.jsx'))
const DiNodeExplorer = lazy(() => import('../raw/components/DiNodeExplorer.jsx'))

// `#join` opens the Wifi panel straight away, so the address can
// be handed to a screen (di-show http://diiii.localhost/#join) or a wiki link.
const JOIN_HASH = '#join'

const homeView = () => {
    if (typeof window === 'undefined') return 'bricks'
    try {
        return new URLSearchParams(window.location.search).get('view') || 'bricks'
    } catch {
        return 'bricks'
    }
}

export default function LocalHome() {
    const [count, setCount] = useState(null)
    const [joining, setJoining] = useState(false)
    const [joinOpen, setJoinOpen] = useState(() => typeof window !== 'undefined' && window.location.hash === JOIN_HASH)
    const view = homeView()
    // only the bricks fill the window under the bar; the list scrolls as a page, the explorer draws over all
    const bricksHome = view !== 'list' && view !== 'di'

    useEffect(() => {
        let alive = true
        listServerSpaces()
            .then((spaces) => { if (alive) setCount(Array.isArray(spaces) ? spaces.length : null) })
            .catch(() => { /* SpaceHub below says it louder and with a retry */ })
        return () => { alive = false }
    }, [])

    return (
        <StudioThemeProvider>
            <div className={bricksHome ? 'lh-home' : undefined}>
            <div className="lh-bar">
                <span><strong>di.iiii</strong> v{__APP_VERSION__}</span>
                <span className="lh-sep">·</span>
                <span className="lh-here">on this machine</span>
                <span className="lh-sep">·</span>
                <span>{window.location.host}</span>
                {count !== null && (
                    <>
                        <span className="lh-sep">·</span>
                        <span>{count} {count === 1 ? 'space' : 'spaces'}</span>
                    </>
                )}
                <span className="lh-doors">
                    <button
                        type="button"
                        className="lh-door-button"
                        aria-expanded={joinOpen}
                        aria-controls="lh-guest"
                        onClick={() => setJoinOpen((open) => !open)}
                    >
                        Wifi
                    </button>
                    <a href="/tools">Tools</a>
                    <a href="/studio">Studio</a>
                    <a href="/raw">Nodes</a>
                    <a href="/wiki">Wiki</a>
                    {/* The other half of "Invite a machine": four words from another di.iiii. */}
                    <button type="button" className="lh-join" aria-expanded={joining} onClick={() => setJoining((open) => !open)}>Join</button>
                    <a href="/?tour=1">What is di.iiii?</a>
                </span>
            </div>
            {joining && (
                <div className="sjoin-wrap">
                    <JoinMachine onClose={() => setJoining(false)} />
                </div>
            )}
            {joinOpen && (
                <div id="lh-guest">
                    <WifiPanel onClose={() => setJoinOpen(false)} />
                </div>
            )}
            {view === 'list' ? (
                <SpaceHub />
            ) : view === 'di' ? (
                <Suspense fallback={<SpaceHub />}>
                    <DiNodeExplorer embedded />
                </Suspense>
            ) : (
                <div className="lh-home-stage">
                    <Suspense fallback={<SpaceHub />}>
                        <SpaceBrickSurface level="root" embedded />
                    </Suspense>
                </div>
            )}
            </div>
        </StudioThemeProvider>
    )
}
