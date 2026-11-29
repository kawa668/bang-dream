import { describe, expect, it, vi } from 'vitest'
import { handleModelReport } from '../../src/main/chat/modelChangeRouter'

describe('handleModelReport', () => {
  it('does not switch character for the initial model report', async () => {
    const switchToModel = vi.fn()
    const trackModel = vi.fn()

    await handleModelReport(
      { id: 'casual', initial: true },
      { switchToModel } as never,
      { trackModel } as never
    )

    expect(switchToModel).not.toHaveBeenCalled()
    expect(trackModel).toHaveBeenCalledWith('casual')
  })

  it('switches character for a user model report', async () => {
    const switchToModel = vi.fn().mockResolvedValue(true)
    const trackModel = vi.fn()

    await handleModelReport(
      { id: '037_casual-2023', initial: false },
      { switchToModel } as never,
      { trackModel } as never
    )

    expect(switchToModel).toHaveBeenCalledWith(
      '037_casual-2023',
      expect.stringMatching(/^model-change-/)
    )
    expect(trackModel).toHaveBeenCalledWith('037_casual-2023')
  })
})
