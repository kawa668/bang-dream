import { describe, expect, it } from 'vitest'
import { isVoiceId, VOICE_IDS } from '../../src/shared/voice'

describe('isVoiceId', () => {
  it('accepts only known voice ids', () => {
    expect(isVoiceId('白祥')).toBe(true)
    expect(isVoiceId('白祥!')).toBe(false)
    expect(isVoiceId(undefined)).toBe(false)
  })

  it('exposes a stable voice id list', () => {
    expect(VOICE_IDS).toEqual(['若叶睦', '千早爱音', '白祥', '黑祥', '墨提斯'])
  })
})
