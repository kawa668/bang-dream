import { describe, expect, it } from 'vitest'
import {
  collectPrivatePersonaTexts,
  findPersonaTextMarkers
} from '../../scripts/rendererBundlePrivacy'

describe('renderer bundle privacy validation', () => {
  it('collects private persona text without treating public labels as secret', () => {
    const markers = collectPrivatePersonaTexts()
    const texts = markers.map((marker) => marker.text)

    expect(markers.some((marker) => (
      marker.profileId === 'mutsumi' && marker.field === 'background'
    ))).toBe(true)
    expect(texts.every((text) => text.length >= 8)).toBe(true)
    expect(texts).not.toContain('若叶睦')
    expect(markers.some((marker) => (
      marker.field === 'name' || marker.field === 'defaultVoice'
    ))).toBe(false)
  })

  it('detects leaked prompt text while accepting renderer output without it', () => {
    const markers = [{
      profileId: 'mutsumi',
      field: 'background',
      text: 'Ave Mujica 吉他手、前 CRYCHIC 成员'
    }]

    expect(findPersonaTextMarkers('const status = "就绪"', markers)).toEqual([])
    expect(findPersonaTextMarkers(
      'const hidden = "Ave Mujica 吉他手、前 CRYCHIC 成员"',
      markers
    )).toEqual(markers)
  })
})
