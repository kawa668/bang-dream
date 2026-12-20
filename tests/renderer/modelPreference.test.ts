import { describe, expect, it } from 'vitest'
import {
  clearLegacyModelPreference,
  LEGACY_MODEL_PREFERENCE_KEY
} from '../../src/renderer/src/modelPreference'

describe('legacy model preference cleanup', () => {
  it('removes the old localStorage authority without reading it', () => {
    const removed: string[] = []
    const storage = {
      removeItem: (key: string) => removed.push(key),
      getItem: () => {
        throw new Error('legacy preference must not be read')
      },
      setItem: () => {
        throw new Error('legacy preference must not be written')
      }
    }

    clearLegacyModelPreference(storage)

    expect(removed).toEqual([LEGACY_MODEL_PREFERENCE_KEY])
  })

  it('ignores unavailable storage', () => {
    expect(() => clearLegacyModelPreference({
      removeItem: () => {
        throw new Error('blocked')
      }
    })).not.toThrow()
  })
})
