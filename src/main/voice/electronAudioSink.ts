import type { BrowserWindow } from 'electron'
import type { RequestId } from '../../shared/requestId'
import type { PlaybackSink } from './audioPlayer'

interface PendingPlayback {
  resolve: () => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout
}

const PLAYBACK_GRACE_MS = 15000

export class ElectronAudioSink implements PlaybackSink {
  private readonly pending = new Map<string, PendingPlayback>()

  constructor(
    private readonly getWindow: () => BrowserWindow | null,
    private readonly timeoutMs = 30000,
    private readonly graceMs = PLAYBACK_GRACE_MS
  ) {}

  play(requestId: RequestId, playbackId: string, audio: Uint8Array): Promise<void> {
    const window = this.getWindow()
    if (!window || window.isDestroyed()) {
      return Promise.reject(new Error('输出窗口不可用，无法播放语音'))
    }
    return new Promise((resolve, reject) => {
      const durationMs = wavDurationMs(audio)
      const timeoutMs = durationMs === null
        ? this.timeoutMs
        : Math.max(this.timeoutMs, Math.ceil(durationMs) + this.graceMs)
      const timer = setTimeout(() => {
        if (!this.pending.has(playbackId)) return
        this.pending.delete(playbackId)
        this.sendStop(requestId, playbackId)
        reject(new Error('音频播放超时'))
      }, timeoutMs)
      this.pending.set(playbackId, { resolve, reject, timer })
      window.webContents.send('voice:play', {
        requestId,
        playbackId,
        audio
      })
    })
  }

  stop(requestId: RequestId, playbackId: string): void {
    this.sendStop(requestId, playbackId)
    this.settle(playbackId, new Error('语音播放已停止'))
  }

  private sendStop(requestId: RequestId, playbackId: string): void {
    const window = this.getWindow()
    if (window && !window.isDestroyed()) {
      window.webContents.send('voice:stop', { requestId, playbackId })
    }
  }

  handlePlaybackEnded(playbackId: string): void {
    const pending = this.pending.get(playbackId)
    if (!pending) return
    this.pending.delete(playbackId)
    clearTimeout(pending.timer)
    pending.resolve()
  }

  handlePlaybackError(
    playbackId: string,
    message: string
  ): void {
    const pending = this.pending.get(playbackId)
    if (!pending) return
    this.pending.delete(playbackId)
    clearTimeout(pending.timer)
    pending.reject(new Error(message))
  }

  private settle(playbackId: string, error: Error): void {
    const pending = this.pending.get(playbackId)
    if (!pending) return
    this.pending.delete(playbackId)
    clearTimeout(pending.timer)
    pending.reject(error)
  }
}

function wavDurationMs(audio: Uint8Array): number | null {
  if (audio.byteLength < 12) return null
  const view = new DataView(audio.buffer, audio.byteOffset, audio.byteLength)
  if (readAscii(view, 0, 4) !== 'RIFF' || readAscii(view, 8, 4) !== 'WAVE') {
    return null
  }

  let byteRate = 0
  let offset = 12
  while (offset + 8 <= view.byteLength) {
    const chunkId = readAscii(view, offset, 4)
    const chunkSize = view.getUint32(offset + 4, true)
    const bodyOffset = offset + 8
    if (chunkId === 'fmt ' && chunkSize >= 12 && bodyOffset + 12 <= view.byteLength) {
      byteRate = view.getUint32(bodyOffset + 8, true)
    } else if (chunkId === 'data') {
      const availableBytes = Math.min(chunkSize, view.byteLength - bodyOffset)
      if (byteRate <= 0 || availableBytes <= 0) return null
      const durationMs = availableBytes / byteRate * 1000
      return Number.isFinite(durationMs) ? durationMs : null
    }

    const nextOffset = bodyOffset + chunkSize + (chunkSize % 2)
    if (nextOffset <= offset || nextOffset > view.byteLength) return null
    offset = nextOffset
  }
  return null
}

function readAscii(view: DataView, offset: number, length: number): string {
  let value = ''
  for (let index = 0; index < length; index++) {
    value += String.fromCharCode(view.getUint8(offset + index))
  }
  return value
}
