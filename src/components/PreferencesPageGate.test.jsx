import React from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LOOK_STORAGE_KEY, resetLookMemory } from '../styles/look.js'
import PreferencesPage from './PreferencesPage.jsx'

// The non-admin gate is the one door /admin offers a signed-in non-admin.
// It shipped pointing at buildStudioHubPath() — which without a space id
// resolves to /main/studio, one restricted space's project list behind a
// second auth wall — while its copy promised "your spaces". Doors audit
// 2026-08-21.

vi.mock('../services/apiClient.js', async (importOriginal) => ({
    ...(await importOriginal()),
    hasServerApi: true
}))

const navigateToStudioPath = vi.fn()
vi.mock('../studio/utils/studioRouting.js', async (importOriginal) => ({
    ...(await importOriginal()),
    navigateToStudioPath: (...args) => navigateToStudioPath(...args)
}))

const session = { requireAuth: true, loading: false, role: null }
vi.mock('../hooks/useAuthSession.js', () => ({
    default: () => session
}))

// The gate returns before the console renders; the data hook only has to
// survive the destructure above the early return.
vi.mock('../hooks/usePreferencesData.js', () => ({
    usePreferencesData: () => ({
        managementButtons: [],
        runtimePreviewEntries: []
    })
}))

afterEach(() => {
    try { localStorage.removeItem(LOOK_STORAGE_KEY) } catch { /* none */ }
    resetLookMemory()
    session.authenticated = false
    session.type = null
})

describe('PreferencesPage non-admin gate', () => {
    it('classic: sends "Go to my spaces" to the Spaces page, not one space behind a wall', () => {
        localStorage.setItem(LOOK_STORAGE_KEY, 'classic')
        resetLookMemory()
        render(<PreferencesPage />)

        fireEvent.click(screen.getByRole('button', { name: 'Go to my spaces' }))
        expect(navigateToStudioPath).toHaveBeenCalledWith('/spaces')
    })

    // New look (2026-11-29, public.md B admin 1): the door fits who is here.
    it('new look: a guest is sent to sign in, as a word in a 44px door', () => {
        render(<PreferencesPage />)
        expect(screen.getByText('Admins only.')).toBeTruthy()
        const door = screen.getByText('Sign in', { selector: '.di-door-primary' })
        expect(door.getAttribute('href')).toBe('/login')
        expect(screen.queryByRole('button', { name: 'Go to my spaces' })).toBeNull()
    })

    it('new look: a signed-in member still gets "Go to my spaces"', () => {
        session.authenticated = true
        session.type = 'account'
        render(<PreferencesPage />)
        fireEvent.click(screen.getByRole('button', { name: 'Go to my spaces' }))
        expect(navigateToStudioPath).toHaveBeenCalledWith('/spaces')
    })
})
