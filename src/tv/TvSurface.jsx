/*
 * Home on your phone — /tv. SKETCH v3 (2026-12-22, N11237 "asus mini connected to samsung tv so now we can
 * build the home-mobile UI where we can use it fully"; before it N9751 "more things than only youtube").
 *
 * What changed since v2: a small computer (ASUS X202EV, Arch) now sits on the TV's HDMI, so the TV is a
 * normal screen (1366x768, read 22 Dec). The phone drives THAT, not the TV's own weak apps:
 *   - anything a browser opens can be on the TV: YouTube, web pages, di.iiii spaces, files from the phone;
 *   - the phone is also its touchpad and keyboard;
 *   - volume = the mini's own sound over HDMI (not checked yet); TV power and input stay on the TV's remote.
 * The search answers are real (YouTube Data API, 10 Dec). Nothing is wired yet.
 */
import { useState } from 'react'
import { QUERY, ASKED, RESULTS } from './tvSample'
import './tvSurface.css'

const thumb = (id, size = 'mqdefault') => `https://i.ytimg.com/vi/${id}/${size}.jpg`
const MODES = ['Home', 'Touchpad', 'Keyboard']
const DOORS = [
    ['YouTube', 'search, tap, it plays'],
    ['Web', 'any page, on the TV'],
    ['di.iiii', 'your spaces, big'],
    ['From phone', 'photos, video, music'],
]

// ?phones = the sketch view: two phone screens side by side (Home and Touchpad), both live to the tap.
export default function TvSurface() {
    const phones = new URLSearchParams(window.location.search).has('phones')
    if (!phones) return <div className="tv-host"><HomeRemote /></div>
    return (
        <div className="tv-phones">
            <div className="tv-host"><HomeRemote /></div>
            <div className="tv-host"><HomeRemote start="Touchpad" /></div>
        </div>
    )
}

function HomeRemote({ start = 'Home' }) {
    const [mode, setMode] = useState(start)
    const [q, setQ] = useState(QUERY)
    const [door, setDoor] = useState('YouTube')
    // The sketch shows the page while one answer plays: picked here as the example.
    const [playing, setPlaying] = useState(RESULTS[2].id)
    const [paused, setPaused] = useState(false)
    const now = RESULTS.find((r) => r.id === playing)

    return (
        <main className="tv" data-sketch="home-remote-v3">
            <header className="tv-top">
                <span className="tv-mark">di<span className="tv-dot">.</span>iiii</span>
                <span className="tv-sep">·</span>
                <span className="tv-where">Home</span>
                <span className="tv-chip" data-live="false">
                    <span className="tv-chip-sq" aria-hidden="true" />
                    TV · ASUS MINI
                </span>
            </header>
            <p className="tv-sketch-line">SKETCH · NOT WIRED YET</p>

            <div className="tv-body">
                <section className="tv-screen" aria-label="On the TV now">
                    <div className="tv-glass">
                        {now ? <img src={thumb(now.id, 'hqdefault')} alt="" /> : <span className="tv-glass-off">Nothing on the TV</span>}
                    </div>
                    <div className="tv-now" data-on={Boolean(now)}>
                        <span className="tv-eyebrow tv-now-eyebrow">{now ? 'ON THE TV NOW' : 'THE TV IS FREE'}</span>
                        <span className="tv-now-title">{now ? now.title : 'Pick something below'}</span>
                    </div>
                    <div className="tv-keys" role="group" aria-label="Controls">
                        <button type="button" className="tv-btn" onClick={() => setPaused(!paused)}>{paused ? 'Play' : 'Pause'}</button>
                        <button type="button" className="tv-btn" aria-label="Volume down">Vol −</button>
                        <button type="button" className="tv-btn" aria-label="Volume up">Vol +</button>
                        <button type="button" className="tv-btn" onClick={() => setPlaying(null)}>Stop</button>
                    </div>
                </section>

                {mode === 'Home' && (
                    <section className="tv-pane tv-pane-home" aria-label="Put something on the TV">
                        <div className="tv-put">
                        <form className="tv-search" role="search" onSubmit={(e) => e.preventDefault()}>
                            <input
                                className="tv-input"
                                type="search"
                                aria-label="Search or paste any link"
                                placeholder="Search or paste a link"
                                value={q}
                                onChange={(e) => setQ(e.target.value)}
                            />
                            <button type="submit" className="tv-btn tv-btn-go">Search</button>
                        </form>
                        <div className="tv-doors">
                            {DOORS.map(([name, what]) => (
                                <button key={name} type="button" className="tv-door" aria-pressed={door === name} onClick={() => setDoor(name)}>
                                    <span className="tv-door-name">{name}</span>
                                    <span className="tv-door-what">{what}</span>
                                </button>
                            ))}
                        </div>
                        </div>
                        <div className="tv-answers">
                        <p className="tv-count">{RESULTS.length} ANSWERS · {ASKED} · TAP ONE</p>
                        <div className="tv-results" aria-label="Search answers">
                            {RESULTS.map((r) => (
                                <button key={r.id} type="button" className="tv-hit" data-on={r.id === playing} onClick={() => setPlaying(r.id)}>
                                    <span className="tv-hit-pic">
                                        <img src={thumb(r.id)} alt="" />
                                        <span className="tv-hit-len">{r.length}</span>
                                    </span>
                                    <span className="tv-hit-text">
                                        <span className="tv-hit-title">{r.title}</span>
                                        <span className="tv-hit-meta">{r.channel.trim()} · {r.year}</span>
                                        {r.id === playing && <span className="tv-hit-on">ON THE TV</span>}
                                    </span>
                                </button>
                            ))}
                        </div>
                        <p className="tv-cant-text">TV power and input stay on the TV&apos;s own remote.</p>
                        </div>
                    </section>
                )}

                {mode === 'Touchpad' && (
                    <section className="tv-pane tv-pane-full" aria-label="Touchpad for the TV">
                        <div className="tv-pad">
                            <span className="tv-pad-line">Slide to move the pointer</span>
                            <span className="tv-pad-line">Tap to click</span>
                            <span className="tv-pad-line">Two fingers to scroll</span>
                        </div>
                        <div className="tv-keys tv-keys-3">
                            <button type="button" className="tv-btn">Back</button>
                            <button type="button" className="tv-btn">Click</button>
                            <button type="button" className="tv-btn">Full screen</button>
                        </div>
                    </section>
                )}

                {mode === 'Keyboard' && (
                    <section className="tv-pane tv-pane-full" aria-label="Keyboard for the TV">
                        <textarea className="tv-input tv-type" aria-label="Type on the TV" placeholder="Type here, it appears on the TV" />
                        <div className="tv-keys tv-keys-3">
                            <button type="button" className="tv-btn">Esc</button>
                            <button type="button" className="tv-btn">Delete</button>
                            <button type="button" className="tv-btn">Enter</button>
                        </div>
                    </section>
                )}
            </div>

            <nav className="tv-nav" aria-label="Phone modes">
                {MODES.map((m) => (
                    <button key={m} type="button" className="tv-tab" aria-pressed={mode === m} onClick={() => setMode(m)}>{m}</button>
                ))}
            </nav>
        </main>
    )
}
