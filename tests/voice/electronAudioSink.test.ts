import { afterEach, describe, expect, it, vi } from 'vitest'
import { ElectronAudioSink } from '../../src/main/voice/electronAudioSink'

function writeAscii(view: DataView, offset: number, value: string): void {
  for (let index = 0; index < value.length; index++) {
    view.setUint8(offset + index, value.charCodeAt(index))
  }
}

function createWav(durationMs: number): Uint8Array {
  const byteRate = 1000
  const dataSize = Math.round(byteRate * durationMs / 1000)
  const buffer = new ArrayBuffer(44 + dataSize)
  const view = new DataView(buffer)
  writeAscii(view, 0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeAscii(view, 8, 'WAVE')
  writeAscii(view, 12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, byteRate, true)
  view.setUint32(28, byteRate, true)
  view.setUint16(32, 1, true)
  view.setUint16(34, 8, true)
  writeAscii(view, 36, 'data')
  view.setUint32(40, dataSize, true)
  return new Uint8Array(buffer)
}

function createWindow() {
  return {
    isDestroyed: () => false,
    webContents: {
      send: vi.fn()
    }
  }
}

function observe(promise: Promise<void>): () => string {
  let state = 'pending'
  void promise.then(
    () => {
      state = 'resolved'
    },
    (error: unknown) => {
      state = `rejected:${error instanceof Error ? error.message : String(error)}`
    }
  )
  return () => state
}

describe('ElectronAudioSink', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('does not time out a 45-second WAV after only 30 seconds', async () => {
    vi.useFakeTimers()
    const window = createWindow()
    const sink = new ElectronAudioSink(() => window as never)
    const state = observe(sink.play('req-1', 'playback-1', createWav(45000)))

    expect(window.webContents.send).toHaveBeenCalledWith('voice:play', {
      requestId: 'req-1',
      playbackId: 'playback-1',
      audio: expect.any(Uint8Array)
    })
    await vi.advanceTimersByTimeAsync(30000)
    expect(state()).toBe('pending')

    await vi.advanceTimersByTimeAsync(29999)
    expect(state()).toBe('pending')

    await vi.advanceTimersByTimeAsync(1)
    expect(state()).toBe('rejected:音频播放超时')
  })

  it('resolves and clears the duration-based timer when playback ends', async () => {
    vi.useFakeTimers()
    const sink = new ElectronAudioSink(() => createWindow() as never)
    const state = observe(sink.play('req-1', 'playback-1', createWav(45000)))

    sink.handlePlaybackEnded('playback-1')
    await Promise.resolve()

    expect(state()).toBe('resolved')
    await vi.advanceTimersByTimeAsync(120000)
    expect(state()).toBe('resolved')
  })

  it('rejects with the renderer playback error and clears the timer', async () => {
    vi.useFakeTimers()
    const sink = new ElectronAudioSink(() => createWindow() as never)
    const state = observe(sink.play('req-1', 'playback-1', createWav(45000)))

    sink.handlePlaybackError('playback-1', '音频解码失败')
    await Promise.resolve()

    expect(state()).toBe('rejected:音频解码失败')
    await vi.advanceTimersByTimeAsync(120000)
    expect(state()).toBe('rejected:音频解码失败')
  })

  it('rejects and clears the timer when playback is stopped', async () => {
    vi.useFakeTimers()
    const window = createWindow()
    const sink = new ElectronAudioSink(() => window as never)
    const state = observe(sink.play('req-1', 'playback-1', createWav(45000)))

    sink.stop('req-1', 'playback-1')
    await Promise.resolve()

    expect(window.webContents.send).toHaveBeenLastCalledWith('voice:stop', {
      requestId: 'req-1',
      playbackId: 'playback-1'
    })
    expect(state()).toBe('rejected:语音播放已停止')
    await vi.advanceTimersByTimeAsync(120000)
    expect(state()).toBe('rejected:语音播放已停止')
  })

  it('falls back to the 30-second timeout for an invalid WAV', async () => {
    vi.useFakeTimers()
    const sink = new ElectronAudioSink(() => createWindow() as never)
    const state = observe(sink.play('req-1', 'playback-1', new Uint8Array([1, 2, 3])))

    await vi.advanceTimersByTimeAsync(29999)
    expect(state()).toBe('pending')

    await vi.advanceTimersByTimeAsync(1)
    expect(state()).toBe('rejected:音频播放超时')
  })

  it('sends voice:stop when playback times out', async () => {
    vi.useFakeTimers()
    const window = createWindow()
    const sink = new ElectronAudioSink(() => window as never)
    const state = observe(
      sink.play('req-timeout', 'playback-timeout', new Uint8Array([1, 2, 3]))
    )

    await vi.advanceTimersByTimeAsync(30000)

    expect(state()).toBe('rejected:音频播放超时')
    expect(window.webContents.send).toHaveBeenLastCalledWith('voice:stop', {
      requestId: 'req-timeout',
      playbackId: 'playback-timeout'
    })
  })
})
