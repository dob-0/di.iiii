/*
 * The TV remote on your phone — /tv. SKETCH v2 (owner 2026-12-15, N9716 "sketch is ugly",
 * N9719 "we need to smart ui"): search on the phone, see the pictures, tap one, it plays on the TV.
 *
 * What the TV can do (read 2026-12-15, Samsung UA32J4303, 32" of 2015):
 *   - the YouTube door (DIAL, port 8080): plays a YouTube video by its link; the TV lets the phone stop it;
 *   - the media door (UPnP, port 7676): plays a video or music file sent to it;
 *   - no remote-key door (8001/8002/55000 closed): no volume, input or power from the phone;
 *   - its own browser is too weak (Wikipedia did not load, his eyes): no web pages on the TV.
 * The search answers are real (YouTube Data API, 10 Dec). Nothing is wired yet.
 */
import { useState } from 'react'
import { QUERY, ASKED, RESULTS } from './tvSample'
import './tvSurface.css'

const TV = { name: 'Samsung 32″ TV', model: '2015', network: 'Wi-Fi' }
const thumb = (id) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`

export default function TvSurface() {
    const [q, setQ] = useState(QUERY)
    // The sketch shows the page while one answer plays: picked here as the example.
    const [playing, setPlaying] = useState(RESULTS[2].id)
    const now = RESULTS.find((r) => r.id === playing)

    return (
        <main className="tv" data-sketch="tv-remote-v2">
            <header className="tv-top">
                <span className="tv-mark">di<span className="tv-dot">.</span>iiii</span>
                <span className="tv-sep">·</span>
                <span className="tv-where">TV</span>
                <span className="tv-chip" data-live="false">
                    <span className="tv-chip-sq" aria-hidden="true" />
                    SAMSUNG 32″ · WI-FI
                </span>
            </header>

            <p className="tv-sketch-line">SKETCH · REAL YOUTUBE SEARCH OF {ASKED} · THE PLAYING ONE IS AN EXAMPLE · NOT WIRED YET</p>

            <form className="tv-search" role="search" onSubmit={(e) => e.preventDefault()}>
                <input
                    className="tv-input"
                    type="search"
                    aria-label="Search YouTube or paste a link"
                    placeholder="Search or paste a link"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                />
                <button type="submit" className="tv-btn tv-btn-go">Search</button>
            </form>

            <p className="tv-count">{RESULTS.length} ANSWERS · YOUTUBE · TAP ONE, IT PLAYS ON THE TV</p>

            <section className="tv-results" aria-label="Search answers">
                {RESULTS.map((r) => (
                    <button
                        key={r.id}
                        type="button"
                        className="tv-hit"
                        data-on={r.id === playing}
                        onClick={() => setPlaying(r.id)}
                    >
                        <span className="tv-hit-pic">
                            <img src={thumb(r.id)} alt="" loading="lazy" />
                            <span className="tv-hit-len">{r.length}</span>
                        </span>
                        <span className="tv-hit-text">
                            <span className="tv-hit-title">{r.title}</span>
                            <span className="tv-hit-meta">{r.channel.trim()} · {r.year}</span>
                            {r.id === playing && <span className="tv-hit-on">ON THE TV</span>}
                        </span>
                    </button>
                ))}
            </section>

            <div className="tv-info">
                <section className="tv-links" aria-label="A link works too">
                    <p className="tv-eyebrow">A LINK WORKS TOO · PASTE IT IN THE SEARCH BOX</p>
                    <ul className="tv-routes">
                        <li><span className="tv-route-what">YouTube link</span><span className="tv-route-how">plays in YouTube on the TV</span></li>
                        <li><span className="tv-route-what">Link to a video or music file</span><span className="tv-route-how">may play · not checked yet</span></li>
                    </ul>
                </section>
                <section className="tv-cant" aria-label="What stays on the TV remote">
                    <p className="tv-eyebrow">ON THE TV&apos;S OWN REMOTE</p>
                    <p className="tv-cant-text">
                        Volume, input and power. This TV has no network remote, so the phone cannot reach them.
                    </p>
                    <p className="tv-cant-text tv-cant-web">
                        Web pages stay on the phone: the TV&apos;s own browser could not even load Wikipedia.
                    </p>
                </section>
            </div>

            <footer className="tv-foot">
                <span>{TV.name.toUpperCase()} · {TV.model}</span>
                <span>{TV.network.toUpperCase()}</span>
            </footer>

            {now && (
                <section className="tv-now" aria-label="On the TV now">
                    <img className="tv-now-pic" src={thumb(now.id)} alt="" />
                    <span className="tv-now-text">
                        <span className="tv-eyebrow tv-now-eyebrow">ON THE TV NOW</span>
                        <span className="tv-now-title">{now.title}</span>
                    </span>
                    <button type="button" className="tv-btn tv-btn-plain" onClick={() => setPlaying(null)}>Stop</button>
                </section>
            )}
        </main>
    )
}
