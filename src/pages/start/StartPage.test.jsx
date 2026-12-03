import React from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../../services/aiChatApi.js', () => ({
    getAiProviders: vi.fn(async () => null),
    createAiChat: vi.fn(async () => ({ id: 'c1' })),
    sendAiChatMessage: vi.fn(async (id, text, { onDelta }) => { onDelta('Try a new terminal.') })
}))

import StartPage, { START_TITLE } from './StartPage.jsx'
import { PROGRESS_KEY } from './startSteps.js'
import { APP_PAGE_START, getAppLocationState, isReservedAppSegment } from '../../utils/spaceRouting.js'

const MAC = { platform: 'MacIntel', userAgent: 'Mozilla/5.0 (Macintosh)' }
const WIN = { platform: 'Win32', userAgent: 'Mozilla/5.0 (Windows NT 10.0)' }
const memoryStorage = () => {
    const data = new Map()
    return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), data }
}
const noProviders = async () => null

describe('/start — the address', () => {
    it('is its own page, and no space can take the word "start"', () => {
        expect(getAppLocationState({ pathname: '/start', search: '' }).page).toBe(APP_PAGE_START)
        expect(getAppLocationState({ pathname: '/start/', search: '' }).page).toBe(APP_PAGE_START)
        expect(isReservedAppSegment('start')).toBe(true)
    })
})

describe('/start — the page', () => {
    it('shows both columns: by hand on the left, the helper on the right', async () => {
        render(<StartPage nav={MAC} storage={memoryStorage()} providersLoader={noProviders} />)
        expect(screen.getByRole('region', { name: 'By hand' })).toBeTruthy()
        expect(screen.getByRole('region', { name: 'Helper' })).toBeTruthy()
        expect(screen.getByText('Install di on your Mac')).toBeTruthy()
        expect(screen.getByText('curl -fsSL https://diiii.xyz/get | sh')).toBeTruthy()
        expect(screen.getByText('Or just tell me')).toBeTruthy()
        expect(document.title).toBe(START_TITLE)
        expect(screen.queryByText(/Download for/)).toBeNull()
    })

    it('names the open source on GitHub and says plainly what is sent (N8314, N8315)', () => {
        render(<StartPage nav={MAC} storage={memoryStorage()} providersLoader={noProviders} />)
        expect(screen.getByRole('link', { name: 'GitHub' }).getAttribute('href')).toBe('https://github.com/dob-0/di.iiii')
        expect(screen.getByTestId('start-privacy').textContent).toMatch(/sends nothing about you/)
    })

    it('starts on the detected system, and the switcher changes the line', () => {
        render(<StartPage nav={WIN} storage={memoryStorage()} providersLoader={noProviders} />)
        expect(screen.getByText('irm https://diiii.xyz/get.ps1 | iex')).toBeTruthy()
        fireEvent.click(screen.getByRole('button', { name: 'Linux' }))
        expect(screen.getByText('Install di on your Linux')).toBeTruthy()
        expect(screen.getByText('curl -fsSL https://diiii.xyz/get | sh')).toBeTruthy()
    })

    it('"I did it" lights the next step, keeps it, and Back returns', () => {
        const storage = memoryStorage()
        const { unmount } = render(<StartPage nav={MAC} storage={storage} providersLoader={noProviders} />)
        expect(screen.getByTestId('start-helper-step').textContent).toContain('step 1')
        fireEvent.click(screen.getByRole('button', { name: 'I did it' }))
        expect(screen.getByTestId('start-helper-step').textContent).toContain('step 2: Open a new terminal')
        expect(JSON.parse(storage.data.get(PROGRESS_KEY)).step).toBe(1)
        unmount()

        render(<StartPage nav={MAC} storage={storage} providersLoader={noProviders} />)
        expect(screen.getByTestId('start-helper-step').textContent).toContain('step 2')
        fireEvent.click(screen.getByRole('button', { name: 'Back' }))
        expect(screen.getByTestId('start-helper-step').textContent).toContain('step 1')
    })

    it('the helper answers a known problem with its fix and its step', () => {
        render(<StartPage nav={MAC} storage={memoryStorage()} providersLoader={noProviders} />)
        fireEvent.change(screen.getByLabelText('What your screen says'), { target: { value: 'zsh: command not found: di' } })
        fireEvent.click(screen.getByRole('button', { name: 'send' }))
        expect(screen.getByText(/You are still in the window you installed from/)).toBeTruthy()
        expect(screen.getByText(/This belongs to step 2/)).toBeTruthy()
        fireEvent.click(screen.getByRole('button', { name: 'Go to step 2' }))
        expect(screen.getByTestId('start-helper-step').textContent).toContain('step 2')
    })

    it('asks nothing about the visitor on load; only after send with no guide answer (N8315)', async () => {
        let asked = 0
        render(<StartPage nav={MAC} storage={memoryStorage()} providersLoader={async () => { asked += 1; return null }} />)
        await act(async () => {})
        expect(asked).toBe(0)
        fireEvent.change(screen.getByLabelText('What your screen says'), { target: { value: 'curl: command not found' } })
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'send' })) })
        expect(asked).toBe(0)
        fireEvent.change(screen.getByLabelText('What your screen says'), { target: { value: 'the screen went purple' } })
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'send' })) })
        expect(asked).toBe(1)
    })

    it('something unknown: a person from us, with the real address', async () => {
        render(<StartPage nav={MAC} storage={memoryStorage()} providersLoader={noProviders} />)
        fireEvent.change(screen.getByLabelText('What your screen says'), { target: { value: 'the screen went purple' } })
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'send' })) })
        expect(screen.getByText(/A person from us can help/)).toBeTruthy()
        expect(screen.getByRole('link', { name: /Write to/ }).getAttribute('href')).toMatch(/^mailto:/)
    })

    it('something unknown, signed in with a Claude connected: offers Ask my Claude, and it answers', async () => {
        render(<StartPage nav={MAC} storage={memoryStorage()} providersLoader={async () => ({ keyConnected: true })} />)
        await waitFor(() => {})
        fireEvent.change(screen.getByLabelText('What your screen says'), { target: { value: 'the screen went purple' } })
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'send' })) })
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Ask my Claude' })) })
        expect(screen.getByText('Try a new terminal.')).toBeTruthy()
    })
})
