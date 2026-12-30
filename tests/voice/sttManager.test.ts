import { describe, expect, it, vi } from 'vitest'
import { STTManager } from '../../src/main/voice/sttManager'
import type {
  GptSoVITSProcess,
  SpeechToTextProvider,
  SttProcessLauncher
} from '../../src/main/voice/interfaces'
import type { SttStateMessage } from '../../src/shared/voice'

class FakeProvider implements SpeechToTextProvider {
  probeResults: boolean[] = []
  probeCalls = 0
  transcribeCalls: Array<{
    audio: Uint8Array
    language?: string
    signal?: AbortSignal
  }> = []
  exitCalls = 0
  transcribeError: Error | null = null

  async probeReady(): Promise<boolean> {
    this.probeCalls += 1
    return this.probeResults.shift() ?? true
  }

  async transcribe(
    audio: Uint8Array,
    language?: string,
    signal?: AbortSignal
  ): Promise<string> {
    this.transcribeCalls.push({ audio, language, signal })
    if (this.transcribeError) throw this.transcribeError
    return '识别文本'
  }

  async requestExit(): Promise<void> {
    this.exitCalls += 1
  }
}

class FakeLauncher implements SttProcessLauncher {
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
  timeoutMs = 2000,
  transcriptionTimeoutMs = 120000,
  shutdownTimeoutMs = 20
) {
  const states: SttStateMessage[] = []
  const results: Array<{ requestId: string; text: string }> = []
  const manager = new STTManager({
    endpoint: 'http://127.0.0.1:9881',
    gptSovitsDir: 'D:/gpt',
    model: 'large-v3-turbo',
    precision: 'auto',
    timeoutMs,
    transcriptionTimeoutMs,
    scriptPath: 'D:/app/scripts/asr_api.py',
    launcher,
    provider,
    onState: (message) => states.push(message),
    onResult: (requestId, text) => results.push({ requestId, text }),
    pollIntervalMs: 1,
    shutdownTimeoutMs
  })
  return { manager, states, results }
}

describe('STTManager', () => {
  it('lazily launches the service and transcribes audio', async () => {
    const provider = new FakeProvider()
    provider.probeResults = [false, true]
    const launcher = new FakeLauncher()
    const { manager, results } = createManager(provider, launcher)

    const text = await manager.transcribe(new Uint8Array([1, 2, 3]), 'req-1')

    expect(launcher.launchCalls).toBe(1)
    expect(text).toBe('识别文本')
    expect(results[0]).toEqual({ requestId: 'req-1', text: '识别文本' })
    expect(provider.transcribeCalls[0]?.language).toBe('auto')
  })

  it('skips launching when the service is already ready', async () => {
    const provider = new FakeProvider()
    const launcher = new FakeLauncher()
    const { manager } = createManager(provider, launcher)

    await manager.transcribe(new Uint8Array([9]), 'req-2')

    expect(launcher.launchCalls).toBe(0)
  })

  it('keeps transcription failures inside the stt layer', async () => {
    const provider = new FakeProvider()
    provider.transcribeError = new Error('stt down')
    const launcher = new FakeLauncher()
    const { manager, states } = createManager(provider, launcher)

    await expect(manager.transcribe(new Uint8Array([1]), 'req-3')).resolves.toBe('')

    const last = states.at(-1)
    expect(last?.state.runtimeState).toBe('error')
    expect(last?.state.message).toContain('stt down')
  })

  it('does not start a second transcription while one is active', async () => {
    let resolveFirst!: (text: string) => void
    const provider = new FakeProvider()
    const launcher = new FakeLauncher()
    const transcribe = vi.spyOn(provider, 'transcribe')
      .mockImplementationOnce(() => new Promise<string>((resolve) => {
        resolveFirst = resolve
      }))
      .mockResolvedValue('second')
    const { manager } = createManager(provider, launcher)

    const first = manager.transcribe(new Uint8Array([1]), 'first')
    const second = await manager.transcribe(new Uint8Array([2]), 'second')
    await vi.waitFor(() => expect(transcribe).toHaveBeenCalledTimes(1))
    resolveFirst('first')

    expect(second).toBe('')
    expect(transcribe).toHaveBeenCalledTimes(1)
    await expect(first).resolves.toBe('first')
  })

  it('aborts a transcription after the request timeout', async () => {
    const provider = new FakeProvider()
    const launcher = new FakeLauncher()
    vi.spyOn(provider, 'transcribe').mockImplementation(
      (_audio, _language, signal?: AbortSignal) => new Promise<string>((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(new Error('aborted')))
      })
    )
    const { manager, states } = createManager(provider, launcher, 2000, 20)

    await expect(manager.transcribe(new Uint8Array([1]), 'timeout')).resolves.toBe('')

    expect(states.at(-1)?.state.runtimeState).toBe('error')
    expect(states.at(-1)?.state.message).toContain('aborted')
  })

  it('starts the transcription timeout only after a slow service is ready', async () => {
    const provider = new FakeProvider()
    const probeReady = vi.spyOn(provider, 'probeReady')
      .mockImplementationOnce(async () => {
        await new Promise((resolve) => setTimeout(resolve, 40))
        return false
      })
      .mockResolvedValueOnce(true)
    const launcher = new FakeLauncher()
    const { manager } = createManager(provider, launcher, 2000, 10)

    await expect(manager.transcribe(new Uint8Array([1]), 'slow-startup'))
      .resolves.toBe('识别文本')

    expect(probeReady).toHaveBeenCalledTimes(2)
    expect(launcher.launchCalls).toBe(1)
  })

  it('reports a process startup error without waiting for the timeout', async () => {
    const provider = new FakeProvider()
    provider.probeResults = [false]
    const launcher = new FakeLauncher()
    launcher.onLaunch = (process) => {
      process.exited = true
      process.stderr = "RuntimeError: Unable to open file 'model.bin'"
    }
    const { manager, states } = createManager(provider, launcher, 50)

    await manager.transcribe(new Uint8Array([1]), 'req-error')

    const last = states.at(-1)
    expect(last?.state.runtimeState).toBe('error')
    expect(last?.state.message).toBe(
      "语音识别服务启动失败：RuntimeError: Unable to open file 'model.bin'"
    )
    expect(provider.probeCalls).toBe(1)
  })

  it('dispose kills the managed process', async () => {
    const provider = new FakeProvider()
    provider.probeResults = [false, true]
    const launcher = new FakeLauncher()
    const { manager } = createManager(provider, launcher)

    await manager.transcribe(new Uint8Array([1]), 'req-4')
    await manager.dispose()

    expect(provider.exitCalls).toBe(1)
    expect(launcher.processes[0]?.killed).toBe(true)
  })

  it('keeps ownership of a launched service across later readiness probes', async () => {
    const provider = new FakeProvider()
    provider.probeResults = [false, true, true]
    const launcher = new FakeLauncher()
    const { manager } = createManager(provider, launcher)

    await manager.transcribe(new Uint8Array([1]), 'first')
    await manager.transcribe(new Uint8Array([2]), 'second')
    await manager.dispose()

    expect(launcher.launchCalls).toBe(1)
    expect(provider.exitCalls).toBe(1)
    expect(launcher.processes[0]?.killed).toBe(true)
  })

  it('cancels startup polling promptly when disposed', async () => {
    const provider = new FakeProvider()
    provider.probeReady = vi.fn(async () => false)
    const launcher = new FakeLauncher()
    const { manager } = createManager(provider, launcher, 1000, 120000, 20)

    const pending = manager.transcribe(new Uint8Array([1]), 'startup')
    await vi.waitFor(() => expect(launcher.launchCalls).toBe(1))
    const startedAt = Date.now()
    await manager.dispose()

    expect(Date.now() - startedAt).toBeLessThan(500)
    await expect(pending).resolves.toBe('')
    expect(launcher.processes[0]?.killed).toBe(true)
  })

  it('restarts an exited managed service before the next transcription', async () => {
    const provider = new FakeProvider()
    provider.probeResults = [false, true, false, true]
    const launcher = new FakeLauncher()
    const { manager } = createManager(provider, launcher)

    await manager.transcribe(new Uint8Array([1]), 'first')
    if (launcher.processes[0]) launcher.processes[0].exited = true
    await manager.transcribe(new Uint8Array([2]), 'second')

    expect(launcher.launchCalls).toBe(2)
  })

  it('does not stop a service it did not launch', async () => {
    const provider = new FakeProvider()
    const launcher = new FakeLauncher()
    const { manager } = createManager(provider, launcher)

    await manager.transcribe(new Uint8Array([1]), 'external')
    await manager.dispose()

    expect(launcher.launchCalls).toBe(0)
    expect(provider.exitCalls).toBe(0)
  })
})
