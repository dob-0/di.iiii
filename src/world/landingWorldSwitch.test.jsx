import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

// The switch only: ?world=new hands the whole front page to the new world, and
// without it the page renders exactly as before (the room behind it untouched).
vi.mock('../world/NewWorld.jsx', () => ({ default: () => <div data-testid="new-world" /> }))
vi.mock('../world/StartWalk.jsx', () => ({ default: () => <div data-testid="start-walk" /> }))
vi.mock('../components/GridFloorBackground.jsx', () => ({ default: () => <div data-testid="old-room" /> }))
vi.mock('../services/serverSpaces.js', () => ({ getServerConfig: () => Promise.resolve({}), listServerSpaces: () => Promise.resolve([]) }))
vi.mock('../hooks/useAuthSession.js', () => ({ default: () => ({ authenticated: false, type: null }) }))
vi.mock('../services/apiClient.js', () => ({ getApiSession: vi.fn(() => Promise.resolve({ type: 'guest' })) }))

window.matchMedia = window.matchMedia || (() => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }))

import LandingPage from '../landing/LandingPage.jsx'

const at = (search) => window.history.replaceState({}, '', `/${search}`)

describe('the front page world switch', () => {
    afterEach(() => at(''))

    it('?world=new shows the new world in place of the page', async () => {
        at('?tour=1&world=new')
        render(<LandingPage />)
        expect(await screen.findByTestId('new-world')).toBeTruthy()
        expect(screen.queryByRole('link', { name: /Step inside/ })).toBeNull()
    })

    it('?world=start shows the start walk in place of the page, not the 3D world', async () => {
        at('?world=start')
        render(<LandingPage />)
        expect(await screen.findByTestId('start-walk')).toBeTruthy()
        expect(screen.queryByTestId('new-world')).toBeNull()
        expect(screen.queryByRole('link', { name: /Step inside/ })).toBeNull()
    })

    it('without it, the page and its door are as they were', async () => {
        at('?tour=1')
        render(<LandingPage />)
        expect(screen.getAllByRole('link', { name: /Step inside/ }).length).toBeGreaterThan(0)
        expect(screen.queryByTestId('new-world')).toBeNull()
        expect(screen.queryByTestId('start-walk')).toBeNull()
    })
})
