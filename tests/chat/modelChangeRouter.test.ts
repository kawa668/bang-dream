import { describe, expect, it, vi } from 'vitest'
import {
  commitModelSwitch,
  trackInitialModel
} from '../../src/main/chat/modelChangeRouter'

describe('model change routing', () => {
  it('only tracks the initial model without switching character', () => {
    const trackModel = vi.fn()

    trackInitialModel('casual', { trackModel })

    expect(trackModel).toHaveBeenCalledWith('casual')
  })

  it('commits a user model switch and reports the authoritative character', async () => {
    const switchToModel = vi.fn().mockResolvedValue(true)
    const trackModel = vi.fn()
    const getCurrent = vi.fn().mockReturnValue({
      currentCharacter: 'sakiko-black',
      currentModel: '341_school_winter-2023'
    })

    const result = await commitModelSwitch(
      '341_school_winter-2023',
      { switchToModel },
      { getCurrent } as never,
      { trackModel }
    )

    expect(switchToModel).toHaveBeenCalledWith(
      '341_school_winter-2023',
      expect.stringMatching(/^model-switch-/)
    )
    expect(trackModel).toHaveBeenCalledWith('341_school_winter-2023')
    expect(result).toEqual({
      model: '341_school_winter-2023',
      characterId: 'sakiko-black',
      characterName: '黑祥'
    })
  })

  it('rejects when the session controller refuses the commit', async () => {
    const trackModel = vi.fn()

    await expect(commitModelSwitch(
      'casual',
      { switchToModel: vi.fn().mockResolvedValue(false) },
      { getCurrent: vi.fn() } as never,
      { trackModel }
    )).rejects.toThrow('模型切换提交失败')
    expect(trackModel).not.toHaveBeenCalled()
  })
})
