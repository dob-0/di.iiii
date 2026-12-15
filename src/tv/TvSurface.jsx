/*
 * The TV remote on your phone — /tv. SKETCH (owner 2026-12-15, N9703/N9704):
 * "a mobile UI where in local network you can open the browser", the Pi does no work.
 *
 * The phone page talks to the TV over the home network. What the TV answers
 * (read 2026-12-15, Samsung 32" of 2015):
 *   - the YouTube door (DIAL, port 8080): answered, started YouTube "201 Created" → "running";
 *   - the media door (UPnP, port 7676): open — plays a video or music link sent to it;
 *   - the remote-key door (port 8001): closed — so no volume, input or power from here;
 *   - the TV's own browser (DIAL WebBrowser): answered "201 Created" to a page link.
 * Nothing on this page is wired yet: every button is the sketch of what it will do.
 * The data below is real (the TV's answers, your di's clips and music of 14-15 Dec).
 */
import { useState } from 'react'
import './tvSurface.css'

const TV = {
    name: 'Samsung 32″ TV',
    model: '2015',
    state: 'on',
    network: 'Wi-Fi now · cable next',
    answered: '10 ms on 15 Dec'
}

// The TV's own answer (DIAL state); allowStop="true" — the TV lets the phone close it.
const NOW_ON = { app: 'YouTube', detail: 'Opened from this page · 19:13' }

// One tap each. Both are DIAL apps the TV answered for on 15 Dec (YouTube "running"
// after the test; WebBrowser "201 Created", the page on screen not yet confirmed).
const OPEN = [
    { id: 'youtube', name: 'YouTube', line: 'Open it on the TV' },
    { id: 'browser', name: 'Browser', line: 'Open the TV’s own browser' }
]

export default function TvSurface() {
    const [link, setLink] = useState('')

    return (
        <main className="tv" data-sketch="tv-remote">
            <header className="tv-top">
                <span className="tv-mark">di<span className="tv-dot">.</span>iiii</span>
                <span className="tv-sep">·</span>
                <span className="tv-where">TV</span>
                <span className="tv-chip" data-live={TV.state === 'on'}>
                    <span className="tv-chip-sq" aria-hidden="true" />
                    {TV.state === 'on' ? 'ON' : 'OFF'} · HOME NETWORK
                </span>
            </header>

            <p className="tv-sketch-line">
                SKETCH · real answers of the TV on 15 Dec · buttons not wired yet
            </p>

            <div className="tv-main">
                <section className="tv-now" aria-label="On the TV now">
                    <p className="tv-eyebrow">ON THE TV NOW</p>
                    <h1 className="tv-now-app">{NOW_ON.app}</h1>
                    <p className="tv-now-detail">{NOW_ON.detail}</p>
                    <button type="button" className="tv-btn tv-btn-plain">Close it</button>
                </section>

                <section className="tv-tiles" aria-label="Open on the TV">
                    {OPEN.map((o) => (
                        <button key={o.id} type="button" className="tv-tile" data-on={NOW_ON.app === o.name}>
                            <span className="tv-tile-name">{o.name}</span>
                            <span className="tv-tile-line">{NOW_ON.app === o.name ? 'On the TV now' : o.line}</span>
                        </button>
                    ))}
                </section>
            </div>

            <div className="tv-side">
                <section className="tv-send" aria-label="Send a link to the TV">
                    <label className="tv-eyebrow" htmlFor="tv-link">SEND A LINK TO THE TV</label>
                    <div className="tv-send-row">
                        <input
                            id="tv-link"
                            className="tv-input"
                            type="url"
                            inputMode="url"
                            placeholder="Paste a link"
                            value={link}
                            onChange={(e) => setLink(e.target.value)}
                        />
                        <button type="button" className="tv-btn tv-btn-go">Send</button>
                    </div>
                    <ul className="tv-routes">
                        <li><span className="tv-route-what">YouTube link</span><span className="tv-route-how">plays in YouTube</span></li>
                        <li><span className="tv-route-what">Web page</span><span className="tv-route-how">opens in the TV’s browser</span></li>
                        <li><span className="tv-route-what">Video or music file</span><span className="tv-route-how">plays straight on the TV</span></li>
                    </ul>
                </section>

                <section className="tv-cant" aria-label="What stays on the TV remote">
                    <p className="tv-eyebrow">ON THE TV&apos;S OWN REMOTE</p>
                    <p className="tv-cant-text">
                        Volume, input and power. This TV has no network remote, so the phone cannot reach them.
                    </p>
                </section>
            </div>

            <footer className="tv-foot">
                <span>{TV.name.toUpperCase()} · {TV.model}</span>
                <span>ANSWERED {TV.answered.toUpperCase()}</span>
                <span>{TV.network.toUpperCase()}</span>
            </footer>
        </main>
    )
}
