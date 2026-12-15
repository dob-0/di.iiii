/*
 * The TV remote on your phone — /tv. SKETCH (owner 2026-12-15, N9703/N9704):
 * "a mobile UI where in local network you can open the browser", the Pi does no work.
 *
 * The phone page talks to the TV over the home network. What the TV answers
 * (read 2026-12-15, Samsung 32" of 2015):
 *   - the YouTube door (DIAL, port 8080): answered, started YouTube "201 Created" → "running";
 *   - the media door (UPnP, port 7676): open — plays a video or music link sent to it;
 *   - the remote-key door (port 8001): closed — so no volume, input or power from here.
 * Nothing on this page is wired yet: every button is the sketch of what it will do.
 * The data below is real (the TV's answers, your di's clips and music of 14-15 Dec).
 */
import { useState } from 'react'
import './tvSurface.css'

const SKETCH_ASSETS = `${import.meta.env.BASE_URL || '/'}tv-sketch/`.replace(/\/{2,}/g, '/')

const TV = {
    name: 'Living room TV',
    model: 'Samsung 32″ · 2015',
    state: 'on',
    network: 'Wi-Fi now · cable next',
    answered: '10 ms'
}

const NOW_ON = { app: 'YouTube', detail: 'Started from di · 19:13' }

const FROM_DI = [
    { id: 'clip-1', kind: 'Video', title: 'Laser hall, from words', facts: '5 s · 15 Dec', still: 'kind-video.jpg' },
    { id: 'clip-2', kind: 'Video', title: 'Laser hall, moving', facts: '5 s · 15 Dec', still: 'made-1.jpg' },
    { id: 'music-1', kind: 'Music', title: 'Music track', facts: '30 s · 14 Dec', still: 'kind-music.png' }
]

const SENT = [
    { what: 'YouTube', when: '19:13', how: 'opened' }
]

export default function TvSurface() {
    const [link, setLink] = useState('')
    const [picked, setPicked] = useState('youtube')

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

            <section className="tv-tiles" aria-label="Send to the TV">
                <button type="button" className="tv-tile" aria-pressed={picked === 'youtube'} onClick={() => setPicked('youtube')}>
                    <span className="tv-tile-name">YouTube</span>
                    <span className="tv-tile-line">Open it on the TV</span>
                </button>
                <button type="button" className="tv-tile" aria-pressed={picked === 'link'} onClick={() => setPicked('link')}>
                    <span className="tv-tile-name">A link</span>
                    <span className="tv-tile-line">Video or music from the web</span>
                </button>
                <button type="button" className="tv-tile" aria-pressed={picked === 'di'} onClick={() => setPicked('di')}>
                    <span className="tv-tile-name">From your di</span>
                    <span className="tv-tile-line">Your clips, pictures, music</span>
                </button>
                <button type="button" className="tv-tile" aria-pressed={picked === 'browse'} onClick={() => setPicked('browse')}>
                    <span className="tv-tile-name">Browse</span>
                    <span className="tv-tile-line">Search on the phone, watch on the TV</span>
                </button>
            </section>

            <section className="tv-cant" aria-label="What stays on the TV remote">
                <p className="tv-eyebrow">ON THE TV&apos;S OWN REMOTE</p>
                <p className="tv-cant-text">
                    Volume, input and power. This TV has no network remote, so the phone cannot reach them.
                </p>
            </section>
            </div>

            <div className="tv-side">
            <section className="tv-send" aria-label="Play a link on the TV">
                <label className="tv-eyebrow" htmlFor="tv-link">PLAY A LINK ON THE TV</label>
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
                    <button type="button" className="tv-btn tv-btn-go">Send to TV</button>
                </div>
            </section>

            <section className="tv-di" aria-label="From your di">
                <p className="tv-eyebrow">FROM YOUR DI <span className="tv-count">{FROM_DI.length}</span></p>
                <ul className="tv-list">
                    {FROM_DI.map((item) => (
                        <li key={item.id} className="tv-item">
                            <img className="tv-still" src={`${SKETCH_ASSETS}${item.still}`} alt="" />
                            <span className="tv-item-text">
                                <span className="tv-item-title">{item.title}</span>
                                <span className="tv-item-facts">{item.kind} · {item.facts}</span>
                            </span>
                            <button type="button" className="tv-btn tv-btn-small">Play on TV</button>
                        </li>
                    ))}
                </ul>
            </section>

            <section className="tv-sent" aria-label="Sent to the TV">
                <p className="tv-eyebrow">SENT TODAY</p>
                <ul className="tv-sent-list">
                    {SENT.map((s) => (
                        <li key={s.what + s.when} className="tv-sent-row">
                            <span className="tv-sent-when">{s.when}</span>
                            <span>{s.what}</span>
                            <span className="tv-sent-how">{s.how}</span>
                        </li>
                    ))}
                </ul>
            </section>


            </div>

            <footer className="tv-foot">
                <span>{TV.name.toUpperCase()}</span>
                <span>{TV.model.toUpperCase()}</span>
                <span>ANSWERED {TV.answered.toUpperCase()}</span>
                <span>{TV.network.toUpperCase()}</span>
            </footer>
        </main>
    )
}
