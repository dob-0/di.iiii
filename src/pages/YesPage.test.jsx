// @vitest-environment node
// The approve tap's page (/yes, docs/architecture/APPROVE_TAP.md): what it shows is cleaned and counted before it is drawn.

import { describe, expect, it } from 'vitest'
import { answerToAsk, normaliseAsks, timeLeft } from './YesPage.jsx'

describe('the asks the page draws', () => {
    it('drops rows it cannot answer and strips hidden marks from the words', () => {
        const rows = normaliseAsks([
            null,
            { id: 'a', what: 'no hash' },
            { id: 'b', intentHash: 'h', what: 'Put ‮iki‬ "Old wiki" in the trash', askedBy: { label: 'studio-laptop​' }, status: 'pending' }
        ])
        expect(rows).toHaveLength(1)
        expect(rows[0].what).toBe('Put iki "Old wiki" in the trash')
        expect(rows[0].askedBy).toBe('studio-laptop')
        expect(normaliseAsks('not a list')).toEqual([])
    })

    it('fills what is missing with honest words, never a blank', () => {
        const [row] = normaliseAsks([{ id: 'c', intentHash: 'h' }])
        expect(row.what).toBe('A step with no description')
        expect(row.askedBy).toBe('a terminal login')
        expect(row.status).toBe('pending')
    })

    it('says how long an ask still waits, and "ended" once it is over', () => {
        const now = 1_000_000
        expect(timeLeft(now + 52 * 60000, now)).toBe('in 52 min')
        expect(timeLeft(now + 3 * 3600000, now)).toBe('in 3 h')
        expect(timeLeft(now - 1, now)).toBe('ended')
        expect(timeLeft('garbage', now)).toBe('unknown')
    })

    it('shows each server answer honestly: done, waiting for the terminal, failed, said no', () => {
        expect(answerToAsk({ status: 'approved', executed: true, outcome: 'In the trash. Restore it within 30 days.' }))
            .toEqual({ ask: { status: 'approved', waitsForPickup: false, outcome: 'In the trash. Restore it within 30 days.' }, note: 'In the trash. Restore it within 30 days.' })
        const later = answerToAsk({ status: 'approved', executed: null, outcome: 'Yes given; the terminal picks it up next.' })
        expect(later.ask).toMatchObject({ status: 'approved', waitsForPickup: true })
        expect(answerToAsk({ status: 'approved', executed: false, error: 'disk full' }).ask).toMatchObject({ status: 'failed', waitsForPickup: false, outcome: 'disk full' })
        expect(answerToAsk({ status: 'denied' })).toMatchObject({ ask: { status: 'denied' }, note: 'Said no. Nothing ran.' })
        expect(answerToAsk({ status: 'approved', executed: true }).note).toBe('Done.')
    })

    it('keeps the server\'s "waits for the terminal" mark, and only a real true counts', () => {
        expect(normaliseAsks([{ id: 'd', intentHash: 'h', status: 'approved', waitsForPickup: true }])[0].waitsForPickup).toBe(true)
        expect(normaliseAsks([{ id: 'e', intentHash: 'h', status: 'approved', waitsForPickup: 'yes' }])[0].waitsForPickup).toBe(false)
    })
})
