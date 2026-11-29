import { describe, expect, it } from 'vitest'
import {
  loadModelPreference,
  saveModelPreference,
  MODEL_PREFERENCE_KEY
} from '../../src/renderer/src/modelPreference'

describe('modelPreference', () => {
  it('loads a saved model id', () => {
    const storage = {
      getItem: (key: string) => key === MODEL_PREFERENCE_KEY ? '037_casual-2023' : null,
      setItem: () => {}
    }

    expect(loadModelPreference(storage)).toBe('037_casual-2023')
  })

  it('returns null for malformed storage', () => {
    const storage = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {}
    }

    expect(loadModelPreference(storage)).toBeNull()
  })

  it('saves the selected model', () => {
    let saved = ''

    saveModelPreference({
      getItem: () => null,
      setItem: (_key, value) => {
        saved = value
      }
    }, 'casual')

    expect(saved).toBe('casual')
  })
})
