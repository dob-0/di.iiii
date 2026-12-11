import { Component, createContext, useContext, useEffect } from 'react'

// A PAGE THAT IS A PICTURE, NOT A PAGE.
//
// The mapping output (/{space}/map/{project}/out) is light on a wall in front of
// an audience. Everything a page normally says about itself is wrong there: a
// loading ring, "we can't reach the server — Retry", "This view stopped
// working", an input being looked for. Nobody stands at that screen to read it
// and nobody can press its buttons. Inside this context a surface has two
// states, its picture or black, and it mends itself:
//
//   LoadingScreen      draws plain black
//   AuthGate           a server that does not answer is asked again, quietly
//   WallErrorBoundary  a crash is black for a moment and then the wall again
//
// What went wrong is still said, to the console and on the desk. The one thing
// that still shows is a sign-in card, on a server that requires one: there a
// person has to act, and before the show.
export const QuietSurface = createContext(false)
export const useQuietSurface = () => useContext(QuietSurface)

const DARK = { position: 'fixed', inset: 0, background: '#000', cursor: 'none' }
export function QuietDark() {
    return <div data-testid="quiet-dark" style={DARK} aria-hidden="true" />
}

/** Black, and ask again every `everyMs` until this is no longer what is drawn. */
export function QuietRetry({ onRetry, everyMs = 1500 }) {
    useEffect(() => {
        const timer = setInterval(() => onRetry?.(), everyMs)
        return () => clearInterval(timer)
    }, [onRetry, everyMs])
    return <QuietDark />
}

// How soon a crashed wall is drawn again, and when drawing again has plainly not
// helped, so the page itself starts over (at most one reload in RELOAD_GAP_MS:
// a wall that cannot start must not flicker through reloads either).
const AGAIN_MS = [100, 500, 1500, 3000]
const CALM_MS = 20000
const RELOAD_GAP_MS = 30000
const RELOAD_KEY = 'di.map.wall.reloaded'

export class WallErrorBoundary extends Component {
    state = { failed: false, round: 0 }

    crashes = 0
    timer = null
    calm = null

    static getDerivedStateFromError() {
        return { failed: true }
    }

    componentDidCatch(error, info) {
        console.error('[wall] the output failed to draw and is starting again:', error, info?.componentStack)
        clearTimeout(this.calm)
        clearTimeout(this.timer)
        const turn = this.crashes
        this.crashes += 1
        if (turn >= AGAIN_MS.length && this.mayReload()) {
            this.timer = setTimeout(() => (this.props.reload || (() => window.location.reload()))(), AGAIN_MS.at(-1))
            return
        }
        this.timer = setTimeout(() => {
            this.setState(({ round }) => ({ failed: false, round: round + 1 }))
            // It has stood for a while: the next crash is a new one.
            this.calm = setTimeout(() => { this.crashes = 0 }, CALM_MS)
        }, AGAIN_MS[Math.min(turn, AGAIN_MS.length - 1)])
    }

    componentWillUnmount() {
        clearTimeout(this.timer)
        clearTimeout(this.calm)
    }

    mayReload() {
        try {
            const last = Number(window.sessionStorage.getItem(RELOAD_KEY)) || 0
            if (Date.now() - last < RELOAD_GAP_MS) return false
            window.sessionStorage.setItem(RELOAD_KEY, String(Date.now()))
            return true
        } catch {
            return false
        }
    }

    render() {
        if (this.state.failed) return <QuietDark />
        return <div key={this.state.round} style={{ display: 'contents' }}>{this.props.children}</div>
    }
}
