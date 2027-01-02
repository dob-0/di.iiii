import { describe, expect, it } from 'vitest'
import { buildCardsPath, getCardsLocationState, isCardsLocation } from './cardsRouting.js'
import { RESERVED_APP_SEGMENTS } from '../utils/spaceRouting.js'

describe('/{space}/cards/{project}', () => {
    it('reads exactly three segments with "cards" in the middle', () => {
        expect(getCardsLocationState({ pathname: '/molen/cards/molen-hall' })).toEqual({ isCards: true, spaceId: 'molen', projectId: 'molen-hall' })
        expect(isCardsLocation(getCardsLocationState({ pathname: '/molen/cards' }))).toBe(false)
        expect(isCardsLocation(getCardsLocationState({ pathname: '/molen/cards/a/b' }))).toBe(false)
        expect(isCardsLocation(getCardsLocationState({ pathname: '/molen/patch/molen-hall' }))).toBe(false)
    })

    it('builds the path and reserves the word', () => {
        expect(buildCardsPath('molen', 'molen-hall')).toMatch(/\/molen\/cards\/molen-hall$/)
        expect(RESERVED_APP_SEGMENTS).toContain('cards')
    })
})
