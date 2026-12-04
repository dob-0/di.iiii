import { describe, expect, it } from 'vitest'
import { keyId } from './follow-rekey.mjs'

describe('follow-rekey (a printed key is replaced, slip N8385)', () => {
    it('reads the key id from a sync token, and nothing from anything else', () => {
        expect(keyId('dii_sync_0123456789abcdef.secretpart')).toBe('0123456789abcdef')
        expect(keyId('not a key')).toBeNull()
        expect(keyId(undefined)).toBeNull()
    })
})
