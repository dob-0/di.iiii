import React from 'react'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import MonitorHealth, { healthHeadline } from './MonitorHealth.jsx'

const panel = (over = {}) => ({
    ok: true, configured: 1, days: 7, generated: '2026-11-28T22:37:11.000Z', at: Date.parse('2026-11-29T00:00:00Z'),
    rows: [
        { id: 'avg_ctx_k', name: 'avg_ctx_k', label: 'Context per call (k tokens)', this: 145.8, last: 117.4, verdict: 'RED' },
        { id: 'compactions', name: 'compactions', label: 'Compactions', this: 112, last: 255, verdict: 'better' }
    ],
    calls: { this: 18545, last: 26068 },
    ...over
})

describe('Workflow health box', () => {
    it('one plain line on top names the worse numbers; RED rows are marked', () => {
        const { container } = render(<MonitorHealth panel={panel({ from: 'laptop' })} />)
        expect(screen.getByText('Worse this week (1 of 2): context per call.')).toBeTruthy()
        expect(container.querySelector('[data-health-row="avg_ctx_k"]').className).toBe('is-red')
        expect(container.querySelector('[data-health-row="compactions"]').className).toBe('is-ok')
        expect(container.querySelector('[data-health-row="avg_ctx_k"]').textContent).toBe('Context per call (k tokens)145.8117.4+24 %RED')
        expect(container.querySelector('[data-health-when]').textContent).toMatch(/from laptop/)
    })

    it('all better: the line says so; no data or no panel: "No data yet", never a crash', () => {
        expect(healthHeadline(panel({ rows: [{ ...panel().rows[0], label: '"Not what I asked" prompts' }] }))).toBe('Worse this week (1 of 1): "not what I asked" prompts.')
        expect(healthHeadline(panel({ rows: [panel().rows[1]] }))).toBe('All 1 numbers are the same or better than last week.')
        const { container, rerender } = render(<MonitorHealth panel={{ ok: true, configured: 0, rows: [] }} />)
        expect(container.querySelector('[data-health="none"]').textContent).toMatch(/^No data yet/)
        rerender(<MonitorHealth panel={undefined} />)
        expect(container.querySelector('[data-health="none"]').textContent).toMatch(/^No data yet/)
        rerender(<MonitorHealth panel={{ ok: false, error: 'the workflow health file is not JSON', rows: [] }} />)
        expect(container.querySelector('[data-health="error"]').textContent).toMatch(/not JSON/)
    })
})
