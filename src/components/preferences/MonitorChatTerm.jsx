import { useEffect, useRef, useState } from 'react'
import '@xterm/xterm/css/xterm.css'
import { apiBaseUrl } from '../../services/apiClient.js'

// One chat's own screen, live: a web terminal (xterm.js, MIT) fed by the local door
// (serverXR/src/routes/chatTermRoutes.js), which is one more tmux client of that chat. What shows here
// IS the chat, and keys typed here go into it (arrows, Esc, Enter: its menus work too).
// Size: when nobody else looks at the chat, this screen gives the size; when a terminal window of yours
// shows it, that window keeps its size and this screen draws the chat at that size.

const MIN_FONT = 9
const MAX_FONT = 14
const fromBase64 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))

export default function MonitorChatTerm({ name, title, onEnded }) {
    const boxRef = useRef(null)
    const [state, setState] = useState({ phase: 'connecting', why: '' })
    const [round, setRound] = useState(0)
    const endedRef = useRef(onEnded)
    useEffect(() => { endedRef.current = onEnded }) // a new callback each render must not reopen the watch

    useEffect(() => {
        let alive = true
        let es = null
        let term = null
        let fit = null
        let watchId = null
        let lead = null
        let queue = ''
        let flush = null
        let observer = null
        let sized = null
        let chain = Promise.resolve()
        const post = (path, body) => fetch(`${apiBaseUrl}/api/monitor/term/${encodeURIComponent(name)}/${path}`, {
            method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
        }).catch(() => null)

        // the page leaves this chat (another chat, the tab closes): say so, because a proxy between the page and di
        // may keep the closed stream open (12-14: six stuck watches, the seventh refused)
        const unwatch = () => {
            if (!watchId) return
            const id = watchId
            watchId = null
            fetch(`${apiBaseUrl}/api/monitor/term/${encodeURIComponent(name)}/unwatch`, { method: 'POST', credentials: 'include', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) }).catch(() => null)
        }
        window.addEventListener('pagehide', unwatch)
        const fitFont = (cols) => {
            const width = boxRef.current?.clientWidth || 600
            const size = Math.max(MIN_FONT, Math.min(MAX_FONT, Math.floor((width - 16) / (cols * 0.62))))
            if (term && term.options.fontSize !== size) term.options.fontSize = size
        }
        const askSize = () => {
            if (!lead || !fit || !watchId) return
            const dims = fit.proposeDimensions()
            if (!dims?.cols || !dims?.rows) return
            const key = `${dims.cols}x${dims.rows}`
            if (key === sized) return
            sized = key
            post('size', { id: watchId, cols: dims.cols, rows: dims.rows })
        }

        ;(async () => {
            const [{ Terminal }, { FitAddon }] = await Promise.all([import('@xterm/xterm'), import('@xterm/addon-fit')])
            if (!alive || !boxRef.current) return
            const css = getComputedStyle(boxRef.current)
            term = new Terminal({
                fontFamily: css.getPropertyValue('--di-mono').trim() || 'monospace',
                fontSize: 13,
                cursorBlink: true,
                scrollback: 2000,
                theme: { background: '#000000', foreground: css.color || '#e8e8e8' }
            })
            fit = new FitAddon()
            term.loadAddon(fit)
            term.open(boxRef.current)
            const dims = fit.proposeDimensions() || { cols: 100, rows: 30 }
            term.onData((data) => {
                if (!watchId) return
                queue += data
                if (flush) return
                // one POST after the other: a later batch (an Enter) never overtakes the text before it
                flush = setTimeout(() => { const d = queue; queue = ''; flush = null; chain = chain.then(() => post('keys', { id: watchId, data: d })) }, 12)
            })
            es = new EventSource(`${apiBaseUrl}/api/monitor/term/${encodeURIComponent(name)}/watch?cols=${dims.cols}&rows=${dims.rows}`, { withCredentials: true })
            es.onmessage = (event) => {
                let msg
                try { msg = JSON.parse(event.data) } catch { return }
                if (msg.t === 'hello') { watchId = msg.id; sized = null; setState({ phase: 'live', why: '' }) }
                else if (msg.t === 'out') term.write(fromBase64(msg.d))
                else if (msg.t === 'size') {
                    lead = msg.lead !== false
                    if (!lead) fitFont(msg.cols)
                    else if (term.options.fontSize !== 13) term.options.fontSize = 13
                    term.resize(msg.cols, msg.rows)
                    boxRef.current?.classList.toggle('is-follow', !lead)
                    setState((s) => ({ ...s, follows: !lead, cols: msg.cols, rows: msg.rows }))
                } else if (msg.t === 'end') {
                    es.close()
                    setState({ phase: 'ended', why: msg.why || 'the watch ended' })
                    endedRef.current?.(name)
                }
            }
            es.onerror = () => {
                if (!alive) return
                if (es.readyState === EventSource.CLOSED) setState({ phase: 'ended', why: 'the watch could not open (the chat is gone, too many are open, or this is not your own di at http://diiii.localhost/)' })
                else setState((s) => (s.phase === 'live' ? { ...s, phase: 'reconnecting' } : s))
            }
            observer = new ResizeObserver(() => { if (lead) askSize(); else if (term) fitFont(term.cols) })
            observer.observe(boxRef.current)
            term.focus()
        })().catch(() => { if (alive) setState({ phase: 'ended', why: 'the terminal could not load' }) })

        return () => {
            alive = false
            clearTimeout(flush)
            observer?.disconnect()
            es?.close()
            window.removeEventListener('pagehide', unwatch)
            unwatch()
            term?.dispose()
        }
    }, [name, round])

    return (
        <div className="orch2-xterm-wrap" data-orch2-term={name} data-term-phase={state.phase}>
            <div ref={boxRef} className="orch2-term orch2-xterm" role="application" aria-label={`The screen of ${title}: what you type here goes into it`} />
            {state.phase !== 'live' ? (
                <p className={`monitor-note orch2-term-note${state.phase === 'ended' ? ' is-down' : ''}`} data-orch2-term-note="">
                    {state.phase === 'connecting' ? 'Opening the chat…' : state.phase === 'reconnecting' ? 'The link dropped; it comes back by itself…' : `Closed: ${state.why}.`}
                    {state.phase === 'ended' ? <button type="button" className="preferences-inline-action orch-act" onClick={() => { setState({ phase: 'connecting', why: '' }); setRound((r) => r + 1) }}>Open again</button> : null}
                </p>
            ) : state.follows ? (
                <p className="monitor-meta orch2-term-note" data-orch2-follows="">Shown at {state.cols}×{state.rows}: a terminal window of yours also shows this chat, so it keeps that size; scroll sideways for the rest.</p>
            ) : null}
        </div>
    )
}
