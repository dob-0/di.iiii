import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { useState } from 'react'
import LoadingScreen from './LoadingScreen.jsx'
import { QuietRetry, QuietSurface, WallErrorBoundary } from './quietSurface.jsx'

// THE WALL SAYS NOTHING (2026-12-11, Emily: "we can't have this on projector").
beforeEach(() => { vi.useFakeTimers(); vi.spyOn(console, 'error').mockImplementation(() => {}); window.sessionStorage.clear() })
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

describe('a quiet surface', () => {
    it('draws its loading moment as plain black, with no ring and no words', () => {
        const { container } = render(<QuietSurface.Provider value><LoadingScreen label="Loading" detail="Checking your session" /></QuietSurface.Provider>)
        expect(screen.getByTestId('quiet-dark')).toBeTruthy()
        expect(container.textContent).toBe('')
        expect(container.querySelector('.loading-screen-spinner')).toBeNull()
    })

    it('asks again by itself while it is dark', () => {
        const onRetry = vi.fn()
        render(<QuietRetry onRetry={onRetry} everyMs={1000} />)
        act(() => { vi.advanceTimersByTime(3000) })
        expect(onRetry).toHaveBeenCalledTimes(3)
    })
})

describe('WallErrorBoundary', () => {
    const Wall = ({ breaks }) => { if (breaks.current) throw new Error('boom'); return <p>picture</p> }

    it('turns a crash into black for a moment, then draws the wall again', () => {
        const breaks = { current: true }
        const { container } = render(<WallErrorBoundary><Wall breaks={breaks} /></WallErrorBoundary>)
        expect(container.textContent).toBe('')
        expect(screen.getByTestId('quiet-dark')).toBeTruthy()
        breaks.current = false
        act(() => { vi.advanceTimersByTime(100) })
        expect(container.textContent).toBe('picture')
    })

    it('starts the page again when drawing again does not help, and not twice in a row', () => {
        const reload = vi.fn()
        function Flaky() {
            const [, setN] = useState(0)
            window.__again = () => setN((n) => n + 1)
            throw new Error('always')
        }
        render(<WallErrorBoundary reload={reload}><Flaky /></WallErrorBoundary>)
        for (let step = 0; step < 40; step += 1) act(() => { vi.advanceTimersByTime(500) })
        expect(reload).toHaveBeenCalledTimes(1)
    })
})
