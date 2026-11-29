import { describe, expect, it } from 'vitest'
import { characterFamilyForModel } from '../../src/shared/characterProfiles'

describe('characterFamilyForModel', () => {
  it('maps model prefixes to character families', () => {
    expect(characterFamilyForModel('037_casual-2023')).toBe('anon')
    expect(characterFamilyForModel('341_casual-2023')).toBe('sakiko')
    expect(characterFamilyForModel('casual')).toBe('mutsumi')
  })
})
