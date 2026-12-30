import type {
  GptSoVITSProcess,
  SpeechToTextProvider,
  SttProcessLauncher
} from './interfaces'
import type { SttRuntimeState, SttStateMessage } from '../../shared/voice'
import { killQuietly, waitForAtMost, waitForDelay } from './voiceLifecycle'

export interface STTManagerOptions {
  endpoint: string
  gptSovitsDir: string
  model: string
  precision: string
  timeoutMs: number
  transcriptionTimeoutMs: number
  scriptPath: string
  launcher: SttProcessLauncher
  provider: SpeechToTextProvider
  onState: (message: SttStateMessage) => void
  onResult?: (requestId: string, text: string) => void
  pollIntervalMs?: number
  shutdownTimeoutMs?: number
}

export class STTManager {
  private readonly config: STTManagerOptions
  private readonly pollIntervalMs: number
  private readonly shutdownTimeoutMs: number
  private runtimeState: SttRuntimeState = 'idle'
  private process: GptSoVITSProcess | null = null
  private managed = false
  private startPromise: Promise<void> | null = null
  private stopPromise: Promise<void> = Promise.resolve()
  private disposed = false
  private activeRequestId: string | null = null
  private activeController: AbortController | null = null

  constructor(options: STTManagerOptions) {
    this.config = options
    this.pollIntervalMs = options.pollIntervalMs ?? 2000
    this.shutdownTimeoutMs = options.shutdownTimeoutMs ?? 5000
  }

  stateMessage(requestId?: string): SttStateMessage {
    return {
      requestId,
      state: { runtimeState: this.runtimeState }
    }
  }

  async transcribe(audio: Uint8Array, requestId: string): Promise<string> {
    if (this.disposed || this.activeRequestId) return ''
    this.activeRequestId = requestId
    const controller = new AbortController()
    this.activeController = controller
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      await this.ensureStarted(requestId, controller.signal)
      if (this.disposed || controller.signal.aborted) return ''
      this.setRuntimeState('transcribing', requestId)
      timer = setTimeout(
        () => controller.abort(),
        this.config.transcriptionTimeoutMs
      )
      const text = await this.config.provider.transcribe(audio, 'auto', controller.signal)
      if (this.disposed || controller.signal.aborted) return ''
      this.setRuntimeState('idle', requestId)
      const normalized = text.trim()
      if (normalized) this.config.onResult?.(requestId, normalized)
      return normalized
    } catch (error) {
      if (!this.disposed) this.setRuntimeState('error', requestId, errorText(error))
      return ''
    } finally {
      if (timer) clearTimeout(timer)
      if (this.activeController === controller) this.activeController = null
      this.activeRequestId = null
    }
  }

  async dispose(): Promise<void> {
    this.disposed = true
    this.activeController?.abort()
    await waitForAtMost(this.startPromise ?? undefined, this.shutdownTimeoutMs)
    await this.stopService()
  }

  private async ensureStarted(requestId?: string, signal?: AbortSignal): Promise<void> {
    if (this.startPromise) return this.startPromise
    if (!this.disposed) this.setRuntimeState('starting', requestId)
    let start!: Promise<void>
    start = (async () => {
      await this.stopPromise
      if (this.disposed || signal?.aborted) throw new Error('语音识别服务启动已取消')
      if (await this.resolveReadyState(signal)) return
      if (this.disposed || signal?.aborted) throw new Error('语音识别服务启动已取消')
      const port = new URL(this.config.endpoint).port || '9881'
      const launched = this.config.launcher.launch({
        gptSovitsDir: this.config.gptSovitsDir,
        port: Number(port),
        model: this.config.model,
        precision: this.config.precision,
        scriptPath: this.config.scriptPath
      })
      this.process = launched
      this.managed = true
      const deadline = Date.now() + this.config.timeoutMs
      while (Date.now() < deadline) {
        const remaining = deadline - Date.now()
        if (remaining <= 0) break
        const waited = await waitForDelay(
          Math.min(this.pollIntervalMs, remaining),
          signal
        )
        if (!waited) throw new Error('语音识别服务启动已取消')
        if (launched.hasExited?.()) {
          const details = launched.errorOutput?.().trim()
          throw new Error(`语音识别服务启动失败${details ? `：${details}` : ''}`)
        }
        if (await this.config.provider.probeReady()) return
      }
      if (this.disposed || signal?.aborted) throw new Error('语音识别服务启动已取消')
      throw new Error('语音识别服务启动超时，请检查模型与运行环境')
    })().catch((error) => {
      const launched = this.process
      this.clearProcessTracking()
      killQuietly(launched)
      throw error
    }).finally(() => {
      if (this.startPromise === start) this.startPromise = null
    })
    this.startPromise = start
    return start
  }

  private async resolveReadyState(signal?: AbortSignal): Promise<boolean> {
    if (this.managed && this.process) {
      if (!this.process.hasExited?.()) {
        if (await this.config.provider.probeReady()) {
          if (this.disposed || signal?.aborted) throw new Error('语音识别服务启动已取消')
          return true
        }
      }
      if (this.disposed || signal?.aborted) throw new Error('语音识别服务启动已取消')
      await this.terminateCurrentProcess()
    }
    if (await this.config.provider.probeReady()) {
      if (this.disposed || signal?.aborted) throw new Error('语音识别服务启动已取消')
      this.managed = false
      return true
    }
    return false
  }

  private async stopService(): Promise<void> {
    const stop = this.stopPromise.then(() => this.terminateCurrentProcess())
    this.stopPromise = stop.catch(() => {})
    await stop
  }

  private async terminateCurrentProcess(): Promise<void> {
    const process = this.process
    const owned = this.managed && process !== null
    this.clearProcessTracking()
    if (!owned || !process) return
    if (!process.hasExited?.()) {
      await waitForAtMost(this.config.provider.requestExit(), this.shutdownTimeoutMs)
    }
    if (!process.hasExited?.()) killQuietly(process)
  }

  private clearProcessTracking(): void {
    this.process = null
    this.managed = false
  }

  private setRuntimeState(
    state: SttRuntimeState,
    requestId?: string,
    message?: string
  ): void {
    this.runtimeState = state
    const payload = this.stateMessage(requestId)
    if (message) payload.state.message = message
    this.config.onState(payload)
  }

}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
