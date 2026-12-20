import { describe, expect, it, vi } from 'vitest'
import { TTSManager } from '../../src/main/voice/ttsManager'
import { buildVoiceCatalog } from '../../src/main/voice/voiceCatalog'
import type { GptSoVITSProcess, TextToSpeechProvider, VoiceProcessLauncher, VoiceProfile } from '../../src/main/voice/interfaces'
import type { VoiceConfig } from '../../src/shared/chat'
import type { VoiceStateMessage } from '../../src/shared/voice'

const voiceConfig: VoiceConfig = {
  enabled: false,
  selectedVoice: '若叶睦',
  ttsEndpoint: 'http://127.0.0.1:9880',
  sttEndpoint: 'http://127.0.0.1:9881',
  whisperModel: 'large-v3-turbo',
  sttPrecision: 'auto',
  sttTimeoutMs: 600000,
  sttTranscriptionTimeoutMs: 120000,
  gptSovitsDir: 'D:/gpt',
  trainingAudioDir: 'D:/audio',
  startupTimeoutMs: 2000,
  voiceConversationEnabled: false
}

const catalog = buildVoiceCatalog({
  gptSovitsDir: voiceConfig.gptSovitsDir,
  trainingAudioDir: voiceConfig.trainingAudioDir
})

class FakeProvider implements TextToSpeechProvider {
  probeResults: boolean[] = []
  probeCalls = 0
  loadCalls: VoiceProfile[] = []
  synthCalls = 0
  exitCalls = 0
  synthError: Error | null = null

  async probeReady(): Promise<boolean> {
    this.probeCalls += 1
    return this.probeResults.shift() ?? true
  }

  async loadVoice(profile: VoiceProfile): Promise<void> {
    this.loadCalls.push(profile)
  }

  async synthesize(): Promise<Uint8Array> {
    this.synthCalls += 1
    if (this.synthError) throw this.synthError
    return new Uint8Array([1, 2, 3])
  }

  async requestExit(): Promise<void> {
    this.exitCalls += 1
  }
}

class FakeLauncher implements VoiceProcessLauncher {
  launchCalls = 0
  processes: FakeProcess[] = []
  onLaunch: ((process: FakeProcess) => void) | null = null

  launch(): GptSoVITSProcess {
    this.launchCalls += 1
    const process = new FakeProcess()
    this.processes.push(process)
    this.onLaunch?.(process)
    return process
  }
}

class FakeProcess {
  killed = false
  exited = false
  stderr = ''

  kill(): void {
    this.killed = true
  }

  hasExited(): boolean {
    return this.exited
  }

  errorOutput(): string {
    return this.stderr
  }
}

function createManager(
  provider: FakeProvider,
  launcher: FakeLauncher,
  config = voiceConfig,
  stopPlayback = () => {},
  voiceFileExists: (path: string) => boolean = () => true,
  playImpl?: (requestId: string) => Promise<void>,
  shutdownTimeoutMs = 20
) {
  const states: VoiceStateMessage[] = []
  const persisted: Array<{
    enabled?: boolean
    selectedVoice?: string
    voiceConversationEnabled?: boolean
  }> = []
  const played: string[] = []
  const manager = new TTSManager({
    voiceConfig: config,
    catalog,
    provider,
    launcher,
    persist: (changes) => persisted.push(changes),
    onState: (message) => states.push(message),
    play: async (requestId) => {
      played.push(requestId)
      if (playImpl) await playImpl(requestId)
    },
    stopPlayback,
    voiceFileExists,
    pollIntervalMs: 1,
    shutdownTimeoutMs
  })
  return { manager, states, persisted, played }
}

describe('TTSManager', () => {
  it('does not start or synthesize while voice is disabled', async () => {
    const provider = new FakeProvider()
    const launcher = new FakeLauncher()
    const { manager, played } = createManager(provider, launcher)

    await manager.speak('你好', 'req-1')

    expect(provider.probeCalls).toBe(0)
    expect(provider.synthCalls).toBe(0)
    expect(launcher.launchCalls).toBe(0)
    expect(played).toEqual([])
  })

  it('lazily starts GPT-SoVITS and plays audio after enabling', async () => {
    const provider = new FakeProvider()
    provider.probeResults = [false, true]
    const launcher = new FakeLauncher()
    const { manager, played } = createManager(provider, launcher)

    await manager.setEnabled(true)
    await manager.speak('你好', 'req-1')

    expect(launcher.launchCalls).toBe(1)
    expect(provider.synthCalls).toBe(1)
    expect(played).toEqual(['req-1'])
  })

  it('tracks a model without changing the selected voice or persisting', () => {
    const provider = new FakeProvider()
    const launcher = new FakeLauncher()
    const { manager, persisted, states } = createManager(provider, launcher)

    manager.trackModel('037_casual-2023')

    expect(manager.stateMessage().state.modelId).toBe('037_casual-2023')
    expect(manager.stateMessage().state.selectedVoice).toBe('若叶睦')
    expect(states.at(-1)?.state.modelId).toBe('037_casual-2023')
    expect(persisted).toEqual([])
  })

  it('kills the managed process when voice is disabled', async () => {
    const provider = new FakeProvider()
    provider.probeResults = [false, true]
    const launcher = new FakeLauncher()
    const { manager } = createManager(provider, launcher)

    await manager.setEnabled(true)
    await manager.setEnabled(false)

    expect(provider.exitCalls).toBe(1)
    expect(launcher.processes[0]?.killed).toBe(true)
  })

  it('keeps ownership of a launched service across later readiness probes', async () => {
    const provider = new FakeProvider()
    provider.probeResults = [false, true, true]
    const launcher = new FakeLauncher()
    const { manager } = createManager(provider, launcher)

    await manager.setEnabled(true)
    await manager.speak('你好', 'req-1')
    await manager.setEnabled(false)

    expect(launcher.launchCalls).toBe(1)
    expect(provider.exitCalls).toBe(1)
    expect(launcher.processes[0]?.killed).toBe(true)
  })

  it('cancels an in-flight start when voice is disabled', async () => {
    const provider = new FakeProvider()
    provider.probeReady = vi.fn(async () => false)
    const launcher = new FakeLauncher()
    const { manager, states } = createManager(provider, launcher)

    const enabling = manager.setEnabled(true)
    await vi.waitFor(() => expect(launcher.launchCalls).toBe(1))
    const disabling = manager.setEnabled(false)
    await Promise.all([enabling, disabling])

    expect(launcher.processes[0]?.killed).toBe(true)
    expect(states.at(-1)?.state.runtimeState).toBe('off')
  })

  it('starts a fresh process when enabled again before disable settles', async () => {
    const provider = new FakeProvider()
    provider.probeReady = vi.fn(async () => launcher.launchCalls >= 2)
    const launcher = new FakeLauncher()
    const { manager, states } = createManager(provider, launcher)

    const enabling = manager.setEnabled(true, 'tts-enable')
    await vi.waitFor(() => expect(launcher.launchCalls).toBe(1))
    const disabling = manager.setEnabled(false, 'tts-disable')
    const reenabling = manager.setEnabled(true, 'tts-reenable')
    await Promise.all([enabling, disabling, reenabling])

    expect(launcher.launchCalls).toBe(2)
    expect(launcher.processes[0]?.killed).toBe(true)
    expect(launcher.processes[1]?.killed).toBe(false)
    const reenableStates = states.filter((message) => message.requestId === 'tts-reenable')
    expect(reenableStates.at(-1)?.state.runtimeState).toBe('idle')
    expect(reenableStates.some((message) => message.state.runtimeState === 'error')).toBe(false)
  })

  it('does not wait for the shutdown timeout when re-enabled during an active stop', async () => {
    const provider = new FakeProvider()
    provider.probeResults = [false, true, false, true]
    const launcher = new FakeLauncher()
    const { manager, states } = createManager(
      provider,
      launcher,
      voiceConfig,
      () => {},
      () => true,
      undefined,
      500
    )

    await manager.setEnabled(true)
    const startedAt = Date.now()
    const disabling = manager.setEnabled(false, 'tts-active-disable')
    const reenabling = manager.setEnabled(true, 'tts-active-reenable')
    await Promise.all([disabling, reenabling])
    const elapsedMs = Date.now() - startedAt

    expect(elapsedMs).toBeLessThan(250)
    expect(launcher.launchCalls).toBe(2)
    expect(launcher.processes[0]?.killed).toBe(true)
    expect(launcher.processes[1]?.killed).toBe(false)
    expect(states.at(-1)?.state.runtimeState).toBe('idle')
  })

  it('stops active playback when voice is disabled', async () => {
    const provider = new FakeProvider()
    const launcher = new FakeLauncher()
    let stopCalls = 0
    let resolvePlay!: () => void
    let markStarted!: () => void
    const playStarted = new Promise<void>((resolve) => {
      markStarted = resolve
    })
    const { manager, states } = createManager(
      provider,
      launcher,
      voiceConfig,
      () => {
        stopCalls += 1
        resolvePlay?.()
      },
      () => true,
      async () => {
        markStarted()
        await new Promise<void>((resolve) => {
          resolvePlay = resolve
        })
      }
    )

    await manager.setEnabled(true)
    const speaking = manager.speak('正在播放', 'req-play')
    await playStarted
    await manager.setEnabled(false)
    await speaking

    expect(stopCalls).toBeGreaterThanOrEqual(1)
    expect(states.at(-1)?.state.runtimeState).toBe('off')
  })

  it('restarts an exited managed service and reloads the selected voice', async () => {
    const provider = new FakeProvider()
    provider.probeResults = [false, true, false, true]
    const launcher = new FakeLauncher()
    const { manager, played } = createManager(provider, launcher)

    await manager.setEnabled(true)
    if (launcher.processes[0]) launcher.processes[0].exited = true
    await manager.speak('重新连接', 'req-restart')

    expect(launcher.launchCalls).toBe(2)
    expect(provider.loadCalls).toHaveLength(2)
    expect(played).toEqual(['req-restart'])
  })

  it('does not stop a service it did not launch', async () => {
    const provider = new FakeProvider()
    const launcher = new FakeLauncher()
    const { manager } = createManager(provider, launcher)

    await manager.setEnabled(true)
    await manager.setEnabled(false)

    expect(launcher.launchCalls).toBe(0)
    expect(provider.exitCalls).toBe(0)
  })

  it('fails immediately when the managed process exits during startup', async () => {
    const provider = new FakeProvider()
    provider.probeResults = [false]
    const launcher = new FakeLauncher()
    launcher.onLaunch = (process) => {
      process.exited = true
      process.stderr = 'python path missing'
    }
    const { manager, states } = createManager(
      provider,
      launcher,
      { ...voiceConfig, startupTimeoutMs: 60000 }
    )

    await manager.setEnabled(true, 'req')

    expect(states.at(-1)?.state.runtimeState).toBe('error')
    expect(states.at(-1)?.state.message).toContain('python path missing')
    expect(launcher.processes[0]?.killed).toBe(true)
  })

  it('keeps synth failures inside the voice layer', async () => {
    const provider = new FakeProvider()
    provider.synthError = new Error('tts down')
    const launcher = new FakeLauncher()
    const { manager, states } = createManager(provider, launcher)

    await manager.setEnabled(true)
    await expect(manager.speak('你好', 'req-1')).resolves.toBeUndefined()

    const last = states.at(-1)
    expect(last?.state.runtimeState).toBe('error')
    expect(last?.state.message).toContain('tts down')
  })

  it('reports a missing reference audio file before starting the service', async () => {
    const provider = new FakeProvider()
    const launcher = new FakeLauncher()
    const missingPath = catalog['若叶睦'].referenceAudioPath
    const { manager, states } = createManager(
      provider,
      launcher,
      voiceConfig,
      () => {},
      (path) => path !== missingPath
    )

    await manager.setEnabled(true)

    expect(provider.probeCalls).toBe(0)
    expect(launcher.launchCalls).toBe(0)
    expect(states.at(-1)?.state.runtimeState).toBe('error')
    expect(states.at(-1)?.state.message).toBe(`参考音频不存在：${missingPath}`)
  })

  it('exposes and persists voiceConversationEnabled', async () => {
    const provider = new FakeProvider()
    const launcher = new FakeLauncher()
    const { manager, persisted } = createManager(provider, launcher)

    expect(manager.stateMessage().state.voiceConversationEnabled).toBe(false)
    manager.setVoiceConversation(true)

    expect(manager.stateMessage().state.voiceConversationEnabled).toBe(true)
    expect(persisted.at(-1)).toMatchObject({ voiceConversationEnabled: true })
  })

  it('cancels playback without entering the error state', () => {
    const provider = new FakeProvider()
    const launcher = new FakeLauncher()
    let stopCalls = 0
    const { manager, states } = createManager(provider, launcher, voiceConfig, () => {
      stopCalls += 1
    })

    manager.cancelSpeech()

    expect(stopCalls).toBe(1)
    expect(states.at(-1)?.state.runtimeState).toBe('off')
  })
})
