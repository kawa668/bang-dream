import { afterEach, describe, expect, it, vi } from 'vitest'
import { wireOutputWindow } from '../../src/main/outputWindowWiring'

class FakeEvents {
  private readonly handlers = new Map<string, Array<(...args: unknown[]) => void>>()

  readonly on = (event: string, handler: (...args: unknown[]) => void): void => {
    const handlers = this.handlers.get(event) ?? []
    handlers.push(handler)
    this.handlers.set(event, handlers)
  }

  emit(event: string, ...args: unknown[]): void {
    for (const handler of this.handlers.get(event) ?? []) handler(...args)
  }
}

function createWindow() {
  const windowEvents = new FakeEvents()
  const contentsEvents = new FakeEvents()
  return {
    windowEvents,
    contentsEvents,
    win: {
      isDestroyed: () => false,
      on: windowEvents.on,
      webContents: {
        on: contentsEvents.on,
        reload: vi.fn(),
        setWindowOpenHandler: vi.fn()
      }
    }
  }
}

function createOptions(overrides: Record<string, unknown> = {}) {
  return {
    rendererEntryUrl: 'file:///D:/AGENT/live/out/renderer/index.html',
    isQuitting: () => false,
    onInteractionReset: vi.fn(),
    onClosed: vi.fn(),
    onRecoveryExhausted: vi.fn(),
    ...overrides
  }
}

describe('wireOutputWindow', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('blocks untrusted navigation, denies new windows, and reloads after a crash', async () => {
    vi.useFakeTimers()
    const { win, contentsEvents } = createWindow()
    const options = createOptions()

    wireOutputWindow(win as never, options)

    const blocked = { preventDefault: vi.fn() }
    contentsEvents.emit('will-navigate', blocked, 'https://example.com')
    expect(blocked.preventDefault).toHaveBeenCalledOnce()

    const allowed = { preventDefault: vi.fn() }
    contentsEvents.emit(
      'will-navigate',
      allowed,
      'file:///D:/AGENT/live/out/renderer/index.html'
    )
    expect(allowed.preventDefault).not.toHaveBeenCalled()
    expect(win.webContents.setWindowOpenHandler).toHaveBeenCalledOnce()

    contentsEvents.emit('render-process-gone', {}, { reason: 'crashed' })
    await vi.advanceTimersByTimeAsync(500)

    expect(win.webContents.reload).toHaveBeenCalledOnce()
    expect(options.onInteractionReset).toHaveBeenCalledWith(win)
  })

  it('ignores clean exits and cancels recovery when the window closes', async () => {
    vi.useFakeTimers()
    const { win, contentsEvents, windowEvents } = createWindow()
    const options = createOptions()

    wireOutputWindow(win as never, options)

    contentsEvents.emit('render-process-gone', {}, { reason: 'clean-exit' })
    await vi.advanceTimersByTimeAsync(500)
    expect(win.webContents.reload).not.toHaveBeenCalled()

    contentsEvents.emit('render-process-gone', {}, { reason: 'crashed' })
    windowEvents.emit('closed')
    await vi.advanceTimersByTimeAsync(500)

    expect(win.webContents.reload).not.toHaveBeenCalled()
    expect(options.onClosed).toHaveBeenCalledWith(win)
  })
})
