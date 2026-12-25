import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import MonitorBrain from './MonitorBrain.jsx'

const at = '2026-12-16T19:00:00.000Z'
const brain = (over = {}) => ({
    ok: true, configured: 1, at: Date.parse(at), hub: 'main-server', measuredAt: '2026-12-16T18:58:00.000Z',
    rows: [
        { id: 'machine:main-server', group: 'machine', name: 'main-server (always on)', state: 'ok', text: 'on · this machine' },
        { id: 'machine:box-a', group: 'machine', name: 'box-a (portable)', state: 'off', text: 'off · memory sent 2 h ago' },
        { id: 'memory', group: 'part', name: 'Memory', state: 'late', text: 'server synced 40 min ago (every 10 min)' },
        { id: 'rules', group: 'part', name: 'Rules', state: 'bad', text: 'NOT his approved text (1234abcd)' }
    ],
    ...over
})

describe('MonitorBrain', () => {
    it('not installed on this machine: nothing is drawn', () => {
        const { container } = render(<MonitorBrain brain={{ ok: true, configured: 0, rows: [] }} />)
        expect(container.innerHTML).toBe('')
        expect(render(<MonitorBrain brain={undefined} />).container.innerHTML).toBe('')
    })

    it('draws the machines first, then the parts, in one grid, each state as its tone', () => {
        const { container } = render(<MonitorBrain brain={brain()} />)
        expect(screen.getByText(/measured on main-server 2m ago/)).toBeTruthy()
        expect([...container.querySelectorAll('[data-brain-row]')].map((e) => e.dataset.brainGroup)).toEqual(['machine', 'machine', 'part', 'part'])
        const tone = (id) => container.querySelector(`[data-brain-row="${id}"]`).className
        expect(tone('machine:main-server')).toMatch(/tone-success/)
        expect(tone('machine:box-a')).toMatch(/tone-muted/)
        expect(tone('memory')).toMatch(/tone-warning/)
        expect(tone('rules')).toMatch(/tone-danger/)
        expect(screen.getByText('off · memory sent 2 h ago')).toBeTruthy()
        // reading only: no button, nothing to press
        expect(container.querySelector('button')).toBeNull()
    })

    it('a failed read says why, never an empty green block', () => {
        const { container } = render(<MonitorBrain brain={{ ok: false, error: 'the main server did not answer (it holds the brain)', rows: [] }} />)
        expect(screen.getByText(/The brain was not read: the main server did not answer/)).toBeTruthy()
        expect(container.querySelector('[data-brain]').dataset.brain).toBe('down')
    })

    it('checking, and an older answer whose renewal failed, are both said', () => {
        render(<MonitorBrain brain={{ ok: true, configured: 1, rows: [], checking: true }} />)
        expect(screen.getByText(/Checking the brain now/)).toBeTruthy()
        render(<MonitorBrain brain={brain({ refreshError: 'ssh: no route' })} />)
        expect(screen.getByText(/the latest one failed: ssh: no route/)).toBeTruthy()
    })
})
