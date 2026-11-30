import { afterEach, describe, expect, it, vi } from 'vitest'
import { RendererRecoveryPolicy } from '../../src/main/rendererRecovery'

describe('RendererRecoveryPolicy', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('reloads with capped exponential backoff and reports exhaustion', async () => {
    vi.useFakeTimers()
    const reload = vi.fn()
    const onExhausted = vi.fn()
    const recovery = new RendererRecoveryPolicy(reload, { onExhausted })

    recovery.handleGone()
    await vi.advanceTimersByTimeAsync(499)
    expect(reload).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(reload).toHaveBeenLastCalledWith(1)

    recovery.handleLoaded()
    recovery.handleGone()
    await vi.advanceTimersByTimeAsync(1000)
    expect(reload).toHaveBeenLastCalledWith(2)

    recovery.handleLoaded()
    recovery.handleGone()
    await vi.advanceTimersByTimeAsync(2000)
    expect(reload).toHaveBeenLastCalledWith(3)

    recovery.handleLoaded()
    recovery.handleGone()
    expect(onExhausted).toHaveBeenCalledTimes(1)

    recovery.handleGone()
    expect(onExhausted).toHaveBeenCalledTimes(1)
  })

  it('resets attempts only after the renderer stays stable for 30 seconds', async () => {
    vi.useFakeTimers()
    const reload = vi.fn()
    const onExhausted = vi.fn()
    const recovery = new RendererRecoveryPolicy(reload, { onExhausted })

    recovery.handleGone()
    await vi.advanceTimersByTimeAsync(500)
    recovery.handleLoaded()
    await vi.advanceTimersByTimeAsync(29999)

    recovery.handleGone()
    await vi.advanceTimersByTimeAsync(1000)
    recovery.handleLoaded()
    recovery.handleGone()
    await vi.advanceTimersByTimeAsync(2000)
    recovery.handleGone()

    expect(reload.mock.calls.map(([attempt]) => attempt)).toEqual([1, 2, 3])
    expect(onExhausted).toHaveBeenCalledTimes(1)
  })

  it('cancels a pending reload when disposed', async () => {
    vi.useFakeTimers()
    const reload = vi.fn()
    const recovery = new RendererRecoveryPolicy(reload)

    recovery.handleGone()
    recovery.dispose()
    await vi.advanceTimersByTimeAsync(5000)

    expect(reload).not.toHaveBeenCalled()
  })

  it('reports exhaustion when reload itself throws', async () => {
    vi.useFakeTimers()
    const onExhausted = vi.fn()
    const recovery = new RendererRecoveryPolicy(() => {
      throw new Error('reload failed')
    }, { onExhausted })

    recovery.handleGone()
    await vi.advanceTimersByTimeAsync(500)
    recovery.handleGone()

    expect(onExhausted).toHaveBeenCalledTimes(1)
  })
})
