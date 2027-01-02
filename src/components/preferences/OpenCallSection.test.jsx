import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import OpenCallSection, { buildCsv, picturesOf, readable } from './OpenCallSection.jsx'
import { listOpenCallApplications, listOpenCalls } from '../../services/openCallApi.js'

vi.mock('../../services/openCallApi.js', () => ({
    deleteOpenCallApplication: vi.fn(),
    listOpenCallApplications: vi.fn(),
    listOpenCalls: vi.fn(),
    updateOpenCallApplication: vi.fn()
}))
afterEach(cleanup)

const makeApp = (overrides = {}) => ({
    id: 'app-1',
    createdAt: Date.parse('2026-07-16T00:00:00Z'),
    status: 'new',
    name: 'Test Applicant',
    email: 'test@example.am',
    phone: '+374 00 000000',
    city: 'Gyumri',
    payload: {},
    notes: '',
    ...overrides
})

// Regression test for audit finding #15: a submitted field value starting
// with =, +, -, or @ is interpreted as a formula by Excel/Google Sheets when
// the exported CSV is opened there — a public open-call form is a direct
// attacker-controlled input into this export. csvEscape must neutralize
// that by prefixing a leading apostrophe (the standard mitigation).
describe('buildCsv (CSV formula injection guard)', () => {
    it('prefixes a leading apostrophe on fields starting with =, +, -, or @', () => {
        const app = makeApp({
            name: '=cmd|/c calc!A1',
            payload: { about: '+1+1', idea: '-2+3', portfolio: '@SUM(1,2)' }
        })
        const csv = buildCsv([app])
        const dataRow = csv.split('\n')[1]

        expect(dataRow).toContain('"\'=cmd|/c calc!A1"')
        expect(dataRow).toContain('"\'+1+1"')
        expect(dataRow).toContain('"\'-2+3"')
        expect(dataRow).toContain('"\'@SUM(1,2)"')
    })

    // Phone numbers legitimately start with '+' (international format) —
    // still gets the apostrophe prefix, same as any other leading '+'. This
    // is correct, not a false positive: Excel needs it to avoid mangling the
    // leading '+' as arithmetic, and the apostrophe itself never displays.
    it('also guards a legitimate leading-plus phone number the same way', () => {
        const app = makeApp({ phone: '+374 00 000000' })
        const csv = buildCsv([app])
        const dataRow = csv.split('\n')[1]
        expect(dataRow).toContain('"\'+374 00 000000"')
    })

    it('leaves ordinary field values untouched', () => {
        const app = makeApp({ name: 'Jane Doe', payload: { about: 'A regular sentence.' } })
        const csv = buildCsv([app])
        const dataRow = csv.split('\n')[1]

        expect(dataRow).toContain('"Jane Doe"')
        expect(dataRow).toContain('"A regular sentence."')
        expect(dataRow).not.toContain("'Jane")
    })

    it('still quote-escapes double quotes as before', () => {
        const app = makeApp({ name: 'Jane "JD" Doe' })
        const csv = buildCsv([app])
        const dataRow = csv.split('\n')[1]
        expect(dataRow).toContain('"Jane ""JD"" Doe"')
    })
})

const PIC = 'data:image/webp;base64,UklGRg=='

describe('a call the board has no labels for', () => {
    it('exports every field it was sent, and leaves pictures out', () => {
        const csv = buildCsv([makeApp({ payload: { order: 'T1', items: [{ toy: 'Fox', count: 2 }], pictures: [PIC] } })])
        const [header, row] = csv.split('\n')
        expect(header).toContain('"order"')
        expect(row).toContain('"T1"')
        expect(row).toContain('"toy: Fox, count: 2"')
        expect(row).not.toContain('base64')
    })

    it('guards a formula behind a space or a newline, and a field named like an object method', () => {
        const csv = buildCsv([
            makeApp({ payload: { '=1+1': ' =2+2', constructor: '\n=3' } }),
            makeApp({ id: 'app-2' })
        ])
        expect(csv).toContain('"\'=1+1"')
        expect(csv).toContain('"\' =2+2"')
        expect(csv).toContain('"\'\n=3"')
        expect(csv).not.toContain('native code')
    })

    it('draws only inline raster pictures', () => {
        expect(picturesOf([PIC, 'https://evil.example/x.png', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:text/html;base64,PGI+'])).toEqual([PIC])
        expect(readable('https://evil.example/x.png')).toBe('https://evil.example/x.png')
    })

    it('can be chosen, and shows its fields and its pictures', async () => {
        listOpenCalls.mockResolvedValue([{ callId: 'small-shop', total: 1, fresh: 1, latestAt: 1 }])
        listOpenCallApplications.mockImplementation(async (id) => id === 'small-shop'
            ? [makeApp({ name: 'Buyer', payload: { order: 'T1', pictures: [PIC, PIC] } })]
            : [])
        render(<OpenCallSection />)
        fireEvent.click(await screen.findByRole('button', { name: 'small-shop (1 new)' }))
        fireEvent.click(await screen.findByRole('button', { name: /Buyer/ }))
        expect(screen.getByText('T1')).toBeTruthy()
        expect(screen.getAllByRole('img')).toHaveLength(2)
    })

    it('says so when the list of calls cannot be read', async () => {
        listOpenCalls.mockRejectedValue(new Error('no list'))
        listOpenCallApplications.mockResolvedValue([])
        render(<OpenCallSection />)
        await waitFor(() => expect(screen.getByText('no list')).toBeTruthy())
    })
})
