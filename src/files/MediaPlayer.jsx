import { useEffect, useRef, useState } from 'react'

// Sound and video play in a bar of our own: the browser's built-in controls are a
// rounded grey pill (owner, on earlier pages: "its all round and ugly"). Square
// buttons, a 1px seek line, the time in mono.
const clock = (s) => {
    if (!Number.isFinite(s) || s < 0) return '0:00'
    const whole = Math.floor(s)
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

export default function MediaPlayer({ kind = 'sound', src, name }) {
    const mediaRef = useRef(null)
    const [playing, setPlaying] = useState(false)
    const [time, setTime] = useState(0)
    const [length, setLength] = useState(0)
    const [muted, setMuted] = useState(false)
    const [failed, setFailed] = useState(false)

    useEffect(() => {
        const media = mediaRef.current
        if (!media) return undefined
        const onTime = () => setTime(media.currentTime)
        const onLength = () => setLength(Number.isFinite(media.duration) ? media.duration : 0)
        const onPlay = () => setPlaying(true)
        const onPause = () => setPlaying(false)
        const onError = () => setFailed(true)
        const events = { timeupdate: onTime, loadedmetadata: onLength, durationchange: onLength, play: onPlay, pause: onPause, ended: onPause, error: onError }
        Object.entries(events).forEach(([event, fn]) => media.addEventListener(event, fn))
        return () => Object.entries(events).forEach(([event, fn]) => media.removeEventListener(event, fn))
    }, [src])

    const toggle = () => {
        const media = mediaRef.current
        if (!media) return
        if (media.paused) media.play()?.catch?.(() => setFailed(true))
        else media.pause()
    }
    const seek = (value) => {
        const media = mediaRef.current
        if (media) media.currentTime = Number(value)
        setTime(Number(value))
    }
    const mute = () => {
        const media = mediaRef.current
        if (media) media.muted = !media.muted
        setMuted((m) => !m)
    }
    const fullScreen = () => mediaRef.current?.requestFullscreen?.()

    // a space's own recording brings no caption track, and none can be made up here
    /* eslint-disable jsx-a11y/media-has-caption */
    const media = kind === 'video'
        ? <video ref={mediaRef} className="fe-media" src={src} preload="metadata" playsInline onClick={toggle} aria-label={name} />
        : <audio ref={mediaRef} src={src} preload="metadata" aria-label={name} />
    /* eslint-enable jsx-a11y/media-has-caption */

    return (
        <div className={`fe-player fe-player--${kind}`} data-testid={`player-${kind}`}>
            {media}
            <div className="fe-player-bar">
                <button type="button" className={`fe-btn${playing ? ' fe-btn--live' : ''}`} onClick={toggle} disabled={failed} aria-label={playing ? 'Pause' : 'Play'}>
                    {playing ? 'Pause' : 'Play'}
                </button>
                <input
                    type="range"
                    className="fe-seek"
                    min={0}
                    max={length || 0}
                    step="any"
                    value={Math.min(time, length || 0)}
                    onChange={(e) => seek(e.target.value)}
                    disabled={!length}
                    aria-label="Position"
                />
                <span className="fe-fact fe-player-time">{clock(time)} / {clock(length)}</span>
                <button type="button" className="fe-btn" aria-pressed={muted} onClick={mute}>{muted ? 'Sound on' : 'Mute'}</button>
                {kind === 'video' ? <button type="button" className="fe-btn" onClick={fullScreen}>Full screen</button> : null}
            </div>
            {failed ? <p className="fe-note fe-note--danger">This browser cannot play this file. Download it to play it on your machine.</p> : null}
        </div>
    )
}
