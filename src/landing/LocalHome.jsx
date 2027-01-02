/* global __APP_VERSION__ */
import { useEffect, useState } from 'react'
import './localHome.css'
import SpaceHub from '../studio/components/SpaceHub.jsx'
import JoinMachine from '../sync/JoinMachine.jsx'
import StudioThemeProvider from '../studio/StudioThemeProvider.jsx'
import { listServerSpaces } from '../services/serverSpaces.js'
import WifiPanel from './WifiPanel.jsx'
import usePhone from '../hooks/usePhone.js'
import { JOIN_MACHINE_HASH, WIFI_HASH } from '../components/phoneParts.js'
import { HomeDoorLinks, HomeDoorsPanel, useHomeDoors } from '../components/HomeDoors.jsx'

// `#join` opens the Wifi panel and `#machine` the form that joins another di.iiii, straight away: an address that can be
// handed to a screen (di-show http://diiii.localhost/#join), a wiki link, or the phone's More.
const hashIs = (hash) => typeof window !== 'undefined' && window.location.hash === hash
// Closed is closed: the address lets go too, so asking for the same panel again opens it again.
const letGoOf = (hash) => { if (hashIs(hash)) window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search) }

/**
 * What `di up` opens on your own machine.
 *
 * It used to open the landing page — a tour of a hosted product, to somebody
 * who had just finished installing it, with their own spaces two clicks away
 * behind "Already have spaces?". The first question on a local install is not
 * "what is di.iiii", it is "what have I got and where do I go", and that is
 * the surface that already answers it.
 *
 * The tour is not deleted, only moved: /?tour=1 still shows it.
 *
 * No lane is declared primary here. Studio and Nodes are both doors on the same
 * bar, deliberately — MANIFESTO non-negotiable 6 says not to force that choice
 * before the unification that resolves it has landed.
 */
export default function LocalHome() {
    const [count, setCount] = useState(null)
    const [joining, setJoining] = useState(() => hashIs(JOIN_MACHINE_HASH))
    const [joinOpen, setJoinOpen] = useState(() => hashIs(WIFI_HASH))
    const onPhone = usePhone()
    const homeDoors = useHomeDoors()

    useEffect(() => {
        const follow = () => {
            if (hashIs(WIFI_HASH)) setJoinOpen(true)
            if (hashIs(JOIN_MACHINE_HASH)) setJoining(true)
        }
        window.addEventListener('hashchange', follow)
        return () => window.removeEventListener('hashchange', follow)
    }, [])
    const closeWifi = () => { letGoOf(WIFI_HASH); setJoinOpen(false) }
    const closeJoining = () => { letGoOf(JOIN_MACHINE_HASH); setJoining(false) }

    useEffect(() => {
        let alive = true
        listServerSpaces()
            .then((spaces) => { if (alive) setCount(Array.isArray(spaces) ? spaces.length : null) })
            .catch(() => { /* SpaceHub below says it louder and with a retry */ })
        return () => { alive = false }
    }, [])

    return (
        <StudioThemeProvider>
            <div className="lh-bar">
                {/* On a phone the version, the address and every door stand behind More on the bar below (PhoneBar.jsx). */}
                <span><strong>di.iiii</strong>{onPhone ? null : ` v${__APP_VERSION__}`}</span>
                <span className="lh-sep">·</span>
                <span className="lh-here">on this machine</span>
                {!onPhone && (
                    <>
                        <span className="lh-sep">·</span>
                        <span>{window.location.host}</span>
                    </>
                )}
                {count !== null && (
                    <>
                        <span className="lh-sep">·</span>
                        <span>{count} {count === 1 ? 'space' : 'spaces'}</span>
                    </>
                )}
                {!onPhone && <span className="lh-doors">
                    <button
                        type="button"
                        className="lh-door-button"
                        aria-expanded={joinOpen}
                        aria-controls="lh-guest"
                        onClick={() => (joinOpen ? closeWifi() : setJoinOpen(true))}
                    >
                        Wifi
                    </button>
                    <a href="/tools">Tools</a>
                    <a href="/studio">Studio</a>
                    <a href="/raw">Nodes</a>
                    <a href="/wiki">Wiki</a>
                    {/* The other half of "Invite a machine": four words from another di.iiii. */}
                    <button type="button" className="lh-join" aria-expanded={joining} onClick={() => (joining ? closeJoining() : setJoining(true))}>Join</button>
                    <a href="/?tour=1">What is di.iiii?</a>
                    <HomeDoorLinks home={homeDoors} className="lh-door-button" />
                </span>}
            </div>
            {joining && (
                <div className="sjoin-wrap">
                    <JoinMachine onClose={closeJoining} />
                </div>
            )}
            {joinOpen && (
                <div id="lh-guest">
                    <WifiPanel onClose={closeWifi} />
                </div>
            )}
            <HomeDoorsPanel home={homeDoors} />
            <SpaceHub homeDoors={homeDoors} />
        </StudioThemeProvider>
    )
}
