import { existsSync } from 'node:fs'
import type { OutfitId } from '../../shared/types'
import type { VoiceConfig } from '../../shared/chat'
import type { VoiceId, VoiceRuntimeState, VoiceStateMessage } from '../../shared/voice'
import { isVoiceId } from '../../shared/voice'
import type { GptSoVITSProcess, TextToSpeechProvider, VoiceProcessLauncher, VoiceProfile } from './interfaces'
import { killQuietly, waitForAtMost, waitForDelay } from './voiceLifecycle'

export interface TTSManagerOptions {
  voiceConfig: VoiceConfig
  catalog: Record<VoiceId, VoiceProfile>
  provider: TextToSpeechProvider
  launcher: VoiceProcessLauncher
  persist: (changes: {
    enabled?: boolean
    selectedVoice?: VoiceId
    voiceConversationEnabled?: boolean
  }) => void
  onState: (message: VoiceStateMessage) => void
  play: (requestId: string, audio: Uint8Array) => Promise<void>
  stopPlayback: () => void
  voiceFileExists?: (path: string) => boolean
  pollIntervalMs?: number
  shutdownTimeoutMs?: number
}

export class TTSManager {
  private readonly config: VoiceConfig
  private readonly catalog: Record<VoiceId, VoiceProfile>
  private readonly provider: TextToSpeechProvider
  private readonly launcher: VoiceProcessLauncher
  private readonly persist: TTSManagerOptions['persist']
  private readonly onState: TTSManagerOptions['onState']
  private readonly play: TTSManagerOptions['play']
  private readonly stopPlayback: TTSManagerOptions['stopPlayback']
  private readonly voiceFileExists: (path: string) => boolean
  private readonly pollIntervalMs: number
  private readonly shutdownTimeoutMs: number

  private enabled: boolean
  private selectedVoice: VoiceId
  private voiceConversationEnabled: boolean
  private modelId: OutfitId | null = null
  private runtimeState: VoiceRuntimeState
  private process: GptSoVITSProcess | null = null
  private managed = false
  private startPromise: Promise<void> | null = null
  private startGeneration = -1
  private startAbort: AbortController | null = null
  private stopPromise: Promise<void> = Promise.resolve()
  private loadedVoice: VoiceId | null = null
  private voiceLoadPromise: Promise<void> | null = null
  private speechTail: Promise<void> = Promise.resolve()
  private speechGeneration = 0
  private enabledGeneration = 0
  private processEpoch = 0
  private disposed = false

  constructor(options: TTSManagerOptions) {
    this.config = options.voiceConfig
    this.catalog = options.catalog
    this.provider = options.provider
    this.launcher = options.launcher
    this.persist = options.persist
    this.onState = options.onState
    this.play = options.play
    this.stopPlayback = options.stopPlayback
    this.voiceFileExists = options.voiceFileExists ?? existsSync
    this.pollIntervalMs = options.pollIntervalMs ?? 2000
    this.shutdownTimeoutMs = options.shutdownTimeoutMs ?? 5000
    this.enabled = options.voiceConfig.enabled
    this.selectedVoice = options.voiceConfig.selectedVoice
    this.voiceConversationEnabled = options.voiceConfig.voiceConversationEnabled
    this.runtimeState = this.enabled ? 'idle' : 'off'
  }

  stateMessage(requestId?: string): VoiceStateMessage {
    return {
      requestId,
      state: {
        enabled: this.enabled,
        selectedVoice: this.selectedVoice,
        modelId: this.modelId,
        runtimeState: this.runtimeState,
        voiceConversationEnabled: this.voiceConversationEnabled
      }
    }
  }

  setVoiceConversation(enabled: boolean): void {
    if (this.voiceConversationEnabled === enabled) return
    this.voiceConversationEnabled = enabled
    this.persist({
      enabled: this.enabled,
      selectedVoice: this.selectedVoice,
      voiceConversationEnabled: enabled
    })
    this.emitState()
  }

  trackModel(modelId: OutfitId): void {
    this.modelId = modelId
    this.emitState()
  }

  setVoice(voiceId: VoiceId, requestId?: string): void {
    if (!isVoiceId(voiceId) || this.selectedVoice === voiceId) return
    this.selectedVoice = voiceId
    this.persist({ enabled: this.enabled, selectedVoice: voiceId })
    this.cancelSpeech()
    this.setRuntimeState(this.enabled ? 'idle' : 'off', requestId)
    if (this.enabled && !this.disposed) {
      void this.ensureStarted(requestId).then(async () => {
        if (!this.enabled || this.disposed || this.selectedVoice !== voiceId) return
        await this.ensureVoiceLoaded(voiceId, requestId)
        if (!this.enabled || this.disposed || this.selectedVoice !== voiceId) return
        if (this.loadedVoice === voiceId) this.setRuntimeState('idle', requestId)
      }).catch((error) => {
        if (!this.enabled || this.disposed || this.selectedVoice !== voiceId) return
        this.setRuntimeState('error', requestId, errorText(error))
      })
    }
  }

  async setEnabled(enabled: boolean, requestId?: string): Promise<void> {
    if (enabled === this.enabled) return
    this.enabled = enabled
    const generation = ++this.enabledGeneration
    this.persist({ enabled, selectedVoice: this.selectedVoice })

    if (enabled) {
      try {
        this.assertVoiceFiles(this.catalog[this.selectedVoice])
        await this.ensureStarted(requestId)
        if (generation !== this.enabledGeneration || !this.enabled || this.disposed) return
        await this.ensureVoiceLoaded(this.selectedVoice, requestId)
        if (generation !== this.enabledGeneration || !this.enabled || this.disposed) return
        if (this.loadedVoice !== this.selectedVoice) return
        this.setRuntimeState('idle', requestId)
      } catch (error) {
        if (generation !== this.enabledGeneration || !this.enabled || this.disposed) return
        this.setRuntimeState('error', requestId, errorText(error))
      }
    } else {
      this.cancelSpeech()
      this.setRuntimeState('stopping', requestId)
      await this.stopService()
      if (generation !== this.enabledGeneration || this.enabled || this.disposed) return
      this.setRuntimeState('off', requestId)
    }
  }

  speak(text: string, requestId: string): Promise<void> {
    const generation = this.speechGeneration
    const task = this.speechTail.then(async () => {
      if (!this.enabled || this.disposed || generation !== this.speechGeneration) return
      const voiceId = this.selectedVoice
      this.assertVoiceFiles(this.catalog[voiceId])
      await this.ensureStarted(requestId)
      if (generation !== this.speechGeneration) return
      await this.ensureVoiceLoaded(voiceId, requestId)
      if (
        generation !== this.speechGeneration
        || this.selectedVoice !== voiceId
        || this.loadedVoice !== voiceId
      ) return
      const profile = this.catalog[voiceId]
      this.setRuntimeState('synthesizing', requestId)
      const audio = await this.provider.synthesize(profile, text)
      if (generation !== this.speechGeneration || this.selectedVoice !== voiceId) return
      this.setRuntimeState('playing', requestId)
      await this.play(requestId, audio)
      if (generation !== this.speechGeneration || this.selectedVoice !== voiceId) return
      this.setRuntimeState('idle', requestId)
    })
    const wrapped = task.catch((error) => {
      if (!this.disposed && generation === this.speechGeneration) {
        this.setRuntimeState('error', requestId, errorText(error))
      }
    })
    this.speechTail = wrapped
    return wrapped
  }

  cancelSpeech(): void {
    this.speechGeneration += 1
    this.stopPlayback()
    this.setRuntimeState(this.enabled ? 'idle' : 'off')
  }

  async dispose(): Promise<void> {
    this.disposed = true
    this.enabledGeneration += 1
    this.speechGeneration += 1
    this.startAbort?.abort()
    this.stopPlayback()
    await waitForAtMost(this.startPromise ?? undefined, this.shutdownTimeoutMs)
    await this.stopService()
    await waitForAtMost(this.speechTail, this.shutdownTimeoutMs)
  }

  private async ensureStarted(requestId?: string): Promise<void> {
    while (this.startPromise) {
      if (this.startGeneration === this.enabledGeneration) return this.startPromise
      await this.startPromise.then(() => undefined, () => undefined)
    }
    const generation = this.enabledGeneration
    const controller = new AbortController()
    this.setRuntimeState('starting', requestId)
    let start!: Promise<void>
    start = (async () => {
      await this.stopPromise
      if (
        this.disposed
        || controller.signal.aborted
        || generation !== this.enabledGeneration
      ) throw new Error('GPT-SoVITS 启动已取消')
      this.startAbort = controller
      if (await this.resolveReadyState(controller.signal)) return
      if (this.disposed || controller.signal.aborted) throw new Error('GPT-SoVITS 启动已取消')
      const port = new URL(this.config.ttsEndpoint).port || '9880'
      const launched = this.launcher.launch({
        gptSovitsDir: this.config.gptSovitsDir,
        port: Number(port)
      })
      this.process = launched
      this.managed = true
      this.loadedVoice = null
      this.processEpoch += 1
      const deadline = Date.now() + this.config.startupTimeoutMs
      while (!this.disposed && Date.now() < deadline) {
        const remaining = deadline - Date.now()
        if (remaining <= 0) break
        const waited = await waitForDelay(
          Math.min(this.pollIntervalMs, remaining),
          controller.signal
        )
        if (!waited) throw new Error('GPT-SoVITS 启动已取消')
        if (launched.hasExited?.()) {
          const details = launched.errorOutput?.().trim()
          throw new Error(`GPT-SoVITS 启动失败${details ? `：${details}` : ''}`)
        }
        if (await this.provider.probeReady()) return
      }
      if (this.disposed || controller.signal.aborted) {
        throw new Error('GPT-SoVITS 启动已取消')
      }
      throw new Error('GPT-SoVITS 启动超时，请检查路径和运行环境')
    })().catch((error) => {
      const launched = this.process
      this.clearProcessTracking()
      killQuietly(launched)
      throw error
    }).finally(() => {
      if (this.startPromise === start) {
        this.startPromise = null
        this.startGeneration = -1
        if (this.startAbort === controller) this.startAbort = null
      }
    })
    this.startPromise = start
    this.startGeneration = generation
    return start
  }

  private async resolveReadyState(signal: AbortSignal): Promise<boolean> {
    if (this.managed && this.process) {
      if (!this.process.hasExited?.() && await this.provider.probeReady()) {
        if (this.disposed || signal.aborted) throw new Error('GPT-SoVITS 启动已取消')
        return true
      }
      if (this.disposed || signal.aborted) throw new Error('GPT-SoVITS 启动已取消')
      await this.terminateCurrentProcess()
    }
    if (await this.provider.probeReady()) {
      if (this.disposed || signal.aborted) throw new Error('GPT-SoVITS 启动已取消')
      this.managed = false
      return true
    }
    return false
  }

  private assertVoiceFiles(profile: VoiceProfile): void {
    const files = [
      { label: 'GPT 权重', path: profile.gptWeightsPath },
      { label: 'SoVITS 权重', path: profile.sovitsWeightsPath },
      { label: '参考音频', path: profile.referenceAudioPath }
    ]
    const missing = files.find((file) => !this.voiceFileExists(file.path))
    if (missing) throw new Error(`${missing.label}不存在：${missing.path}`)
  }

  private ensureVoiceLoaded(voiceId: VoiceId, requestId?: string): Promise<void> {
    if (this.loadedVoice === voiceId) return Promise.resolve()
    const epoch = this.processEpoch
    const previous = this.voiceLoadPromise ?? Promise.resolve()
    const task = previous.then(async () => {
      if (this.disposed || epoch !== this.processEpoch) return
      if (this.loadedVoice === voiceId || this.selectedVoice !== voiceId) return
      this.setRuntimeState('loading-voice', requestId)
      await this.provider.loadVoice(this.catalog[voiceId])
      if (epoch !== this.processEpoch) return
      this.loadedVoice = voiceId
    })
    this.voiceLoadPromise = task.catch(() => {})
    return task
  }

  private async stopService(): Promise<void> {
    const pendingStart = this.startPromise
    const startAbort = this.startAbort
    const stop = this.stopPromise.then(() => (
      this.performStopService(pendingStart, startAbort)
    ))
    this.stopPromise = stop.catch(() => {})
    await stop
  }

  private async performStopService(
    pendingStart: Promise<void> | null,
    startAbort: AbortController | null
  ): Promise<void> {
    startAbort?.abort()
    await waitForAtMost(pendingStart ?? undefined, this.shutdownTimeoutMs)
    await this.terminateCurrentProcess()
  }

  private async terminateCurrentProcess(): Promise<void> {
    const process = this.process
    const owned = this.managed && process !== null
    this.clearProcessTracking()
    if (!owned || !process) return
    if (!process.hasExited?.()) {
      await waitForAtMost(this.provider.requestExit(), this.shutdownTimeoutMs)
    }
    if (!process.hasExited?.()) killQuietly(process)
  }

  private clearProcessTracking(): void {
    this.process = null
    this.managed = false
    this.loadedVoice = null
    this.processEpoch += 1
  }

  private setRuntimeState(
    state: VoiceRuntimeState,
    requestId?: string,
    message?: string
  ): void {
    this.runtimeState = state
    const payload = this.stateMessage(requestId)
    if (message) payload.state.message = message
    this.onState(payload)
  }

  private emitState(): void {
    this.onState(this.stateMessage())
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
