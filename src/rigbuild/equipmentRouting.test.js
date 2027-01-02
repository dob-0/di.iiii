import { describe, expect, it } from 'vitest'
import { buildEquipmentPath, getEquipmentLocationState, isEquipmentLocation } from './equipmentRouting.js'
import { RESERVED_APP_SEGMENTS } from '../utils/spaceRouting.js'

describe('/{space}/equipment/{project}', () => {
    it('reads the three segments and builds the path', () => {
        expect(getEquipmentLocationState({ pathname: '/molen/equipment/molen-hall' })).toEqual({ isEquipment: true, spaceId: 'molen', projectId: 'molen-hall' })
        expect(isEquipmentLocation(getEquipmentLocationState({ pathname: '/molen/equipment' }))).toBe(false)
        expect(isEquipmentLocation(getEquipmentLocationState({ pathname: '/molen/cards/molen-hall' }))).toBe(false)
        expect(buildEquipmentPath('molen', 'molen-hall')).toMatch(/\/molen\/equipment\/molen-hall$/)
    })
    it('is a reserved word, so no space or project can take it', () => {
        expect(RESERVED_APP_SEGMENTS).toContain('equipment')
    })
})
