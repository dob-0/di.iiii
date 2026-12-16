import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import MonitorUsage, { hoursOf, readWeek } from './MonitorUsage.jsx'

// the shape `di-usage page` gives (tools/usage in di-atlas), cut to what the tab reads
const DAY = 86400
const NOW = Math.floor(Date.UTC(2026, 11, 16, 13, 0) / 1000)
const hour = (t) => Math.floor(t / 3600) * 3600
// a week that began 4 days ago (pace 57 %), read every 6 hours, rising to `top`
const weekOf = (reset, top, n = 16) => ({ reset, start: reset - 7 * DAY, end: reset, points: Array.from({ length: n }, (_, i) => [reset - 7 * DAY + (i + 1) * 6 * 3600, 5, Math.round(((i + 1) / n) * top)]) })
const chat = (over) => ({ id: 'aaaaaaaa', title: 'Usage page build', folder: 'work', login: 'dob', machine: 'aylmo', model: 'opus', helpers: 2, units: 10, helperUnits: 4, first: NOW - 7200, last: NOW - 600, hours: [[hour(NOW - 7200), 6], [hour(NOW - 600), 4]], ...over })
const page = (over = {}) => ({
    ok: true, madeAt: NOW, hub: 'main-server', unknownShare: 0, creditsAt: NOW - 120,
    logins: [
        { nick: 'dob', lastRead: NOW - 60, weeks: [weekOf(NOW - 4 * DAY, 40), weekOf(NOW + 3 * DAY, 70)] },
        // di: last week ended early (its reset moved), nothing read since
        { nick: 'di', lastRead: NOW - 2 * DAY, weeks: [{ ...weekOf(NOW + 1 * DAY, 47), end: NOW - 2 * DAY, moved: true }] }
    ],
    chats: [chat(), chat({ id: 'bbbbbbbb', title: null, folder: 'serverXR', login: 'di', machine: 'di-work', model: 'haiku', helpers: 0, units: 1, helperUnits: 0, hours: [[hour(NOW - 3600), 1]] })],
    chatCount: 2,
    machines: [{ name: 'aylmo', madeAt: NOW - 300, chats: 1 }, { name: 'di-work', madeAt: NOW - 1200, chats: 1 }],
    credits: [{ name: 'colab', ok: true, what: '1795.4 units left', have: 'login', note: '' }, { name: 'plan:di', ok: false, what: 'n/a', have: 'token FAILED', note: 'FAILED: probe failed (real call 0s ago)' }, { name: 'api:studio', ok: false, what: '', have: 'key INVALID', note: 'INVALID: 401 key/token refused' }],
    ...over
})

describe('readWeek', () => {
    it('reads pace, the over-pace start and the forecast of a running week', () => {
        const w = weekOf(NOW + 3 * DAY, 70)
        const info = readWeek(w, null, NOW)
        expect(info.live).toBe(true)
        expect(Math.round(info.pace)).toBe(57)
        expect(info.used).toBe(70)
        expect(info.over).toBe(true)
        expect(info.overFrom).not.toBe(null)
    })
    it('a week whose reset moved ends at its end, not at its old reset', () => {
        const w = { ...weekOf(NOW + DAY, 47), end: NOW - 2 * DAY, moved: true }
        expect(readWeek(w, null, NOW).live).toBe(false)
        expect(readWeek(w, null, NOW - 3 * DAY).live).toBe(true)
    })
})

describe('hoursOf', () => {
    it('adds every chat\'s hours into one sorted list', () => {
        expect(hoursOf([{ hours: [[7200, 1], [3600, 2]] }, { hours: [[3600, 3]] }])).toEqual([[3600, 5], [7200, 1]])
    })
})

describe('MonitorUsage', () => {
    it('shows each login, the over-pace warning, credits, chats of every machine and where the data came from', async () => {
        render(<MonitorUsage load={async () => page()} />)
        expect(await screen.findByText('The week, and where it is going')).toBeTruthy()
        const dob = document.querySelector('[data-usage-login="dob"]')
        expect(dob.textContent).toContain('70%')
        expect(dob.textContent).toContain('Over pace')
        const di = document.querySelector('[data-usage-login="di"]')
        expect(di.textContent).toContain('Not read')
        expect(di.textContent).toContain('Its sign-in check fails.')
        expect(document.querySelector('[data-credit="api:studio"]').textContent).toContain('Refused')
        expect(document.querySelector('[data-credit="colab"]').textContent).toContain('Works')
        const chats = document.querySelector('[data-usage-chats]').textContent
        expect(chats).toContain('Usage page build')
        expect(chats).toContain('No title · in serverXR')
        expect(chats).toContain('di-work')
        expect(chats).toContain('2 chats this week on 2 machines')
        expect(document.querySelector('[data-usage-source]').textContent).toMatch(/aylmo \(1 chat, read 5 min ago\), di-work \(1 chat, read 20 min ago\)/)
        expect(document.querySelector('[data-usage-weeks]').textContent).toContain('reset moved')
        expect(document.querySelector('[data-usage-warnings]').textContent).toContain('status line')
    })

    it('the login pick switches the chart; the first login is the newest reading', async () => {
        render(<MonitorUsage load={async () => page()} />)
        const tab = await screen.findByRole('tab', { name: 'di' })
        expect(screen.getByRole('tab', { name: 'dob' }).getAttribute('aria-selected')).toBe('true')
        fireEvent.click(tab)
        expect(tab.getAttribute('aria-selected')).toBe('true')
        expect(document.querySelector('[data-usage-week]').textContent).toContain('(reset moved)')
    })

    it('says why when the door refuses, and keeps nothing invented', async () => {
        render(<MonitorUsage load={async () => ({ ok: false, said: 'di-server did not answer (ssh exit 255)' })} />)
        expect((await screen.findByText(/di-server did not answer/)).getAttribute('data-usage-loading')).toBe('')
        expect(document.querySelector('[data-usage-tab]')).toBe(null)
    })
})
