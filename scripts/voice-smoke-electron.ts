import { execFile, spawn } from 'node:child_process'
import { access, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { parseArgs } from 'node:util'
import { DEFAULT_CONFIG } from '../src/main/config'
import { GPTSoVITSProvider } from '../src/main/voice/gptSoVITSProvider'
import { buildVoiceCatalog } from '../src/main/voice/voiceCatalog'
import type { AppConfig } from '../src/shared/chat'
import {
  DEFAULT_MODEL_FOR_CHARACTER,
  characterForVoice
} from '../src/shared/characterProfiles'
import { isVoiceId, type VoiceId } from '../src/shared/voice'
import {
  allocatePort,
  createTempUserData,
  delay,
  evaluate,
  isInteractiveRendererState,
  launchProductionElectron,
  removeTempUserData,
  type CdpClient,
  type ElectronInstance
} from './electronHarness'

const SPOKEN_TEXT = 'こんにちは。今日はとても良い天気ですね。一緒に練習しましょう。'
const CHAT_REQUEST_ID = 'voice-smoke-chat'
const ENABLE_REQUEST_ID = 'voice-smoke-enable'
const DISABLE_REQUEST_ID = 'voice-smoke-disable'
const STT_REQUEST_ID = 'voice-smoke-stt'
const STARTUP_TIMEOUT_MS = 30_000
const PROCESS_EXIT_TIMEOUT_MS = 20_000
const DEFAULT_TEST_TIMEOUT_MS = 600_000
const MAX_SOAK_ROUNDS = 100
type VoiceSmokeSource = 'engine' | 'microphone'

interface MicrophoneCaptureSnapshot {
  requests: number
  constraints: unknown[]
  grants: Array<{
    audioTracks: number
    liveTracks: number
    endedTracks: number
    settings: Array<{
      sampleRate: number | null
      channelCount: number | null
      echoCancellation: boolean | null
      noiseSuppression: boolean | null
      autoGainControl: boolean | null
    }>
    at: number
  }>
  rejects: Array<{ name: string; message: string; at: number }>
  events: Array<{ type: string; target: string; at: number }>
  trackStops: Array<{ at: number; stack: string }>
  recordings: Array<{
    mimeType: string
    chunks: number
    bytes: number
    chunkTypes: string[]
    startedAt: number | null
    stoppedAt: number | null
    finalState: string
    stopStacks: string[]
    analysis: {
      state: 'pending' | 'done' | 'error'
      durationSeconds: number | null
      peak: number | null
      rms: number | null
      activeWindows: number | null
      maxWindowRms: number | null
      error: string | null
    }
  }>
  instrumentationError: string | null
}

interface CaptureSnapshot {
  plays: Array<{
    requestId: string
    playbackId: string
    byteLength: number
    riff: string
    wave: string
    at: number
  }>
  sttRequested: boolean
  sttRequestedAt: number | null
  sttRequests: Array<{ requestId: string; at: number }>
  sttResults: Array<{ requestId: string; text: string; at: number }>
  voiceStates: Array<{
    requestId: string | null
    enabled: boolean
    selectedVoice: string
    runtimeState: string
    message?: string
    at: number
  }>
  sttStates: Array<{
    requestId: string | null
    runtimeState: string
    message?: string
    at: number
  }>
  chatCompletes: Array<{
    requestId: string
    message: string
    at: number
  }>
  chatErrors: Array<{ requestId: string; message: string; at: number }>
  microphone: MicrophoneCaptureSnapshot
}

interface VoiceStateSnapshot {
  requestId?: string
  state: {
    enabled: boolean
    selectedVoice: string
    runtimeState: string
    message?: string
  }
}

interface TrackedProcessMemory {
  pid: number
  name: string
  workingSetBytes: number
  privateBytes: number
}

interface ProcessMemorySample {
  at: number
  processes: TrackedProcessMemory[]
  workingSetBytes: number
  privateBytes: number
  gpuComputeMemoryMiB: number | null
}

interface ProcessMemorySampler {
  stop(): Promise<ProcessMemorySample[]>
}

interface EngineRoundResult {
  play: CaptureSnapshot['plays'][number]
  transcript: string
}

const execFileAsync = promisify(execFile)

function emptyCapture(): CaptureSnapshot {
  return {
    plays: [],
    sttRequested: false,
    sttRequestedAt: null,
    sttRequests: [],
    sttResults: [],
    voiceStates: [],
    sttStates: [],
    chatCompletes: [],
    chatErrors: [],
    microphone: {
      requests: 0,
      constraints: [],
      grants: [],
      rejects: [],
      events: [],
      trackStops: [],
      recordings: [],
      instrumentationError: null
    }
  }
}

function installCaptureExpression(source: VoiceSmokeSource): string {
  const microphoneMode = source === 'microphone'
  return String.raw`(() => {
  if (window.__voiceSmoke) return true
  const microphoneMode = ${microphoneMode}
  const microphone = {
    requests: 0,
    constraints: [],
    grants: [],
    rejects: [],
    events: [],
    trackStops: [],
    recordings: [],
    instrumentationError: null
  }
  const state = {
    plays: [],
    sttRequested: false,
    sttRequestedAt: null,
    sttRequests: [],
    sttResults: [],
    voiceStates: [],
    sttStates: [],
    chatCompletes: [],
    chatErrors: [],
    microphone
  }
  for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'pointerleave']) {
    document.addEventListener(type, (event) => {
      const target = event.target
      if (!(target instanceof Element) || !target.closest('#stt-button')) return
      microphone.events.push({ type, target: 'stt-button', at: Date.now() })
    }, true)
  }
  window.addEventListener('blur', () => {
    microphone.events.push({ type: 'blur', target: 'window', at: Date.now() })
  })
  window.api.onVoicePlay(({ requestId, playbackId, audio }) => {
    const bytes = audio instanceof Uint8Array ? audio : new Uint8Array(audio)
    const ascii = (offset, length) => {
      let value = ''
      for (let index = 0; index < length && offset + index < bytes.byteLength; index += 1) {
        value += String.fromCharCode(bytes[offset + index])
      }
      return value
    }
    state.plays.push({
      requestId,
      playbackId,
      byteLength: bytes.byteLength,
      riff: ascii(0, 4),
      wave: ascii(8, 4),
      at: Date.now()
    })
    if (!microphoneMode) {
      const sttRequestId = state.plays.length === 1
        ? 'voice-smoke-stt'
        : 'voice-smoke-stt-' + state.plays.length
      state.sttRequested = true
      if (state.sttRequestedAt === null) state.sttRequestedAt = Date.now()
      state.sttRequests.push({ requestId: sttRequestId, at: Date.now() })
      window.api.transcribeAudio(sttRequestId, bytes)
    }
  })
  window.api.onVoiceState((message) => {
    state.voiceStates.push({
      requestId: message.requestId ?? null,
      enabled: message.state.enabled,
      selectedVoice: message.state.selectedVoice,
      runtimeState: message.state.runtimeState,
      message: message.state.message,
      at: Date.now()
    })
  })
  window.api.onSttState((message) => {
    state.sttStates.push({
      requestId: message.requestId ?? null,
      runtimeState: message.state.runtimeState,
      message: message.state.message,
      at: Date.now()
    })
  })
  window.api.onSttResult((payload) => {
    state.sttResults.push({ ...payload, at: Date.now() })
  })
  window.api.onChatComplete((payload) => {
    state.chatCompletes.push({ ...payload, at: Date.now() })
  })
  window.api.onChatError((payload) => {
    state.chatErrors.push({ ...payload, at: Date.now() })
  })
  if (microphoneMode) {
    try {
      const mediaDevices = navigator.mediaDevices
      const NativeMediaRecorder = window.MediaRecorder
      if (!mediaDevices || typeof mediaDevices.getUserMedia !== 'function') {
        throw new Error('navigator.mediaDevices.getUserMedia is unavailable')
      }
      if (typeof NativeMediaRecorder !== 'function') {
        throw new Error('window.MediaRecorder is unavailable')
      }
      const nativeGetUserMedia = mediaDevices.getUserMedia.bind(mediaDevices)
      mediaDevices.getUserMedia = async (constraints) => {
        microphone.requests += 1
        try {
          microphone.constraints.push(JSON.parse(JSON.stringify(constraints ?? null)))
        } catch {
          microphone.constraints.push(String(constraints))
        }
        try {
          const stream = await nativeGetUserMedia(constraints)
          const tracks = typeof stream.getAudioTracks === 'function'
            ? stream.getAudioTracks()
            : stream.getTracks()
          const grant = {
            audioTracks: tracks.length,
            liveTracks: tracks.filter((track) => track.readyState === 'live').length,
            endedTracks: 0,
            settings: tracks.map((track) => {
              const settings = typeof track.getSettings === 'function'
                ? track.getSettings()
                : {}
              const optionalNumber = (value) => (
                typeof value === 'number' && Number.isFinite(value) ? value : null
              )
              const optionalBoolean = (value) => (
                typeof value === 'boolean' ? value : null
              )
              return {
                sampleRate: optionalNumber(settings.sampleRate),
                channelCount: optionalNumber(settings.channelCount),
                echoCancellation: optionalBoolean(settings.echoCancellation),
                noiseSuppression: optionalBoolean(settings.noiseSuppression),
                autoGainControl: optionalBoolean(settings.autoGainControl)
              }
            }),
            at: Date.now()
          }
          microphone.grants.push(grant)
          for (const track of tracks) {
            const nativeTrackStop = track.stop.bind(track)
            track.stop = () => {
              microphone.trackStops.push({
                at: Date.now(),
                stack: new Error('track stop').stack ?? ''
              })
              nativeTrackStop()
            }
            track.addEventListener?.('ended', () => {
              grant.endedTracks += 1
            })
          }
          return stream
        } catch (error) {
          microphone.rejects.push({
            name: error?.name ? String(error.name) : 'Error',
            message: error instanceof Error ? error.message : String(error),
            at: Date.now()
          })
          throw error
        }
      }
      function WrappedMediaRecorder(stream, options) {
        const recorder = options === undefined
          ? new NativeMediaRecorder(stream)
          : new NativeMediaRecorder(stream, options)
        const recording = {
          mimeType: recorder.mimeType || '',
          chunks: 0,
          bytes: 0,
          chunkTypes: [],
          startedAt: null,
          stoppedAt: null,
          finalState: recorder.state,
          stopStacks: [],
          analysis: {
            state: 'pending',
            durationSeconds: null,
            peak: null,
            rms: null,
            activeWindows: null,
            maxWindowRms: null,
            error: null
          }
        }
        const recordingBlobs = []
        microphone.recordings.push(recording)
        const nativeStop = recorder.stop.bind(recorder)
        recorder.stop = () => {
          recording.stopStacks.push(new Error('MediaRecorder stop').stack ?? '')
          nativeStop()
        }
        recorder.addEventListener('start', () => {
          recording.mimeType = recorder.mimeType || recording.mimeType
          recording.startedAt = Date.now()
          recording.finalState = recorder.state
        })
        recorder.addEventListener('dataavailable', (event) => {
          const chunk = event.data
          if (!chunk) return
          recordingBlobs.push(chunk)
          recording.chunks += 1
          recording.bytes += chunk.size
          if (chunk.type) recording.chunkTypes.push(chunk.type)
        })
        recorder.addEventListener('stop', () => {
          recording.mimeType = recorder.mimeType || recording.mimeType
          recording.stoppedAt = Date.now()
          recording.finalState = recorder.state
          const blob = new Blob(recordingBlobs, {
            type: recorder.mimeType || recording.mimeType
          })
          void blob.arrayBuffer().then(async (buffer) => {
            const context = new AudioContext()
            try {
              const decoded = await context.decodeAudioData(buffer.slice(0))
              const samples = decoded.getChannelData(0)
              let sumSquares = 0
              let peak = 0
              const windowSize = Math.max(1, Math.floor(decoded.sampleRate * 0.1))
              let activeWindows = 0
              let maxWindowRms = 0
              for (let offset = 0; offset < samples.length; offset += windowSize) {
                const end = Math.min(samples.length, offset + windowSize)
                let windowSquares = 0
                for (let index = offset; index < end; index += 1) {
                  const sample = samples[index]
                  const magnitude = Math.abs(sample)
                  if (magnitude > peak) peak = magnitude
                  windowSquares += sample * sample
                }
                const count = Math.max(1, end - offset)
                const windowRms = Math.sqrt(windowSquares / count)
                if (windowRms >= 0.005) activeWindows += 1
                if (windowRms > maxWindowRms) maxWindowRms = windowRms
                sumSquares += windowSquares
              }
              recording.analysis = {
                state: 'done',
                durationSeconds: decoded.duration,
                peak,
                rms: Math.sqrt(sumSquares / Math.max(1, samples.length)),
                activeWindows,
                maxWindowRms,
                error: null
              }
            } finally {
              void context.close()
            }
          }).catch((error) => {
            recording.analysis.state = 'error'
            recording.analysis.error = error instanceof Error
              ? error.message
              : String(error)
          })
        })
        return recorder
      }
      WrappedMediaRecorder.prototype = NativeMediaRecorder.prototype
      Object.setPrototypeOf(WrappedMediaRecorder, NativeMediaRecorder)
      window.MediaRecorder = WrappedMediaRecorder
    } catch (error) {
      microphone.instrumentationError = error instanceof Error
        ? error.message
        : String(error)
    }
  }
  window.__voiceSmoke = state
  return true
})()`
}

async function readCapture(page: CdpClient): Promise<CaptureSnapshot> {
  return await evaluate<CaptureSnapshot>(
    page,
    `window.__voiceSmoke ?? ${JSON.stringify(emptyCapture())}`
  )
}

async function readVoiceState(page: CdpClient): Promise<VoiceStateSnapshot | null> {
  return await evaluate<VoiceStateSnapshot | null>(
    page,
    `window.api.getVoiceState('voice-smoke-read')`
  )
}

async function waitFor<T>(
  read: () => Promise<T>,
  ready: (value: T) => boolean,
  label: string,
  timeoutMs: number
): Promise<T> {
  const deadline = Date.now() + timeoutMs
  let lastValue: T | undefined
  let lastError: unknown
  while (Date.now() < deadline) {
    let value: T
    try {
      value = await read()
    } catch (error) {
      lastError = error
      await delay(250)
      continue
    }
    lastValue = value
    if (ready(value)) return value
    await delay(250)
  }
  const detail = lastError instanceof Error
    ? lastError.message
    : JSON.stringify(lastValue ?? null)
  throw new Error(`Timed out waiting for ${label}: ${detail}`)
}

function voiceStateError(
  value: VoiceStateSnapshot | null,
  label: string
): VoiceStateSnapshot | null {
  if (!value) return null
  if (value.state.runtimeState === 'error') {
    throw new Error(`${label}: ${value.state.message ?? 'unknown voice error'}`)
  }
  return value
}

function assertSttState(snapshot: CaptureSnapshot): void {
  const error = snapshot.sttStates.find((state) => state.runtimeState === 'error')
  if (error) {
    throw new Error(`Faster Whisper failed: ${error.message ?? 'unknown STT error'}`)
  }
}

async function createMockLlmServer(reply: string): Promise<{
  url: string
  requests: string[]
  close(): Promise<void>
}> {
  const requests: string[] = []
  const server = createServer(async (request, response) => {
    if (request.method !== 'POST' || request.url !== '/v1/chat/completions') {
      response.writeHead(404, { 'Content-Type': 'application/json' })
      response.end('{"error":"not found"}')
      return
    }
    let body = ''
    for await (const chunk of request) {
      body += String(chunk)
    }
    requests.push(body)
    response.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive'
    })
    const chunk = JSON.stringify({
      choices: [{ index: 0, delta: { content: reply } }]
    })
    response.end(`data: ${chunk}\n\ndata: [DONE]\n\n`)
  })
  const port = await listen(server)
  return {
    url: `http://127.0.0.1:${port}/v1`,
    requests,
    close: () => closeServer(server)
  }
}

function listen(server: Server): Promise<number> {
  return new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (!address || typeof address === 'string') {
        rejectListen(new Error('Failed to allocate mock LLM port'))
        return
      }
      resolveListen(address.port)
    })
  })
}

function closeServer(server: Server): Promise<void> {
  server.closeAllConnections()
  return new Promise((resolveClose) => {
    server.close(() => resolveClose())
  })
}

async function allocateDistinctPorts(): Promise<[number, number]> {
  const ttsPort = await allocatePort()
  let sttPort = await allocatePort()
  while (sttPort === ttsPort) sttPort = await allocatePort()
  return [ttsPort, sttPort]
}

async function writeConfig(userDataDir: string, config: AppConfig): Promise<void> {
  await writeFile(
    join(userDataDir, 'config.json'),
    JSON.stringify(config, null, 2),
    'utf8'
  )
}

async function listeningPid(port: number): Promise<number | null> {
  const command = [
    '$connection = Get-NetTCPConnection -LocalPort', String(port),
    '-State Listen -ErrorAction SilentlyContinue |',
    'Select-Object -First 1 -ExpandProperty OwningProcess;',
    'if ($connection) { $connection }'
  ].join(' ')
  const { stdout } = await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', command],
    { timeout: 5_000, windowsHide: true }
  )
  const parsed = Number(stdout.trim())
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null
}

async function waitForListeningPid(port: number, timeoutMs: number): Promise<number> {
  return await waitFor(
    () => listeningPid(port),
    (pid) => pid !== null,
    `managed listener on port ${port}`,
    timeoutMs
  ) as number
}

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH'
  }
}

async function waitForProcessExit(pid: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (!processAlive(pid)) return true
    await delay(200)
  }
  return !processAlive(pid)
}

function killQuietly(pid: number | null): void {
  if (!pid || !processAlive(pid)) return
  try {
    process.kill(pid)
  } catch {
    // Best-effort cleanup after an already reported failure.
  }
}

function parseTrackedProcesses(raw: string): TrackedProcessMemory[] {
  const parsed = JSON.parse(raw.trim() || '[]') as unknown
  const rows = Array.isArray(parsed) ? parsed : [parsed]
  const processes: TrackedProcessMemory[] = []
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    const value = row as Record<string, unknown>
    const pid = Number(value.pid)
    const name = typeof value.name === 'string' ? value.name : ''
    const workingSetBytes = Number(value.workingSetBytes)
    const privateBytes = Number(value.privateBytes)
    if (
      Number.isInteger(pid)
      && pid > 0
      && name
      && Number.isFinite(workingSetBytes)
      && workingSetBytes >= 0
      && Number.isFinite(privateBytes)
      && privateBytes >= 0
    ) {
      processes.push({ pid, name, workingSetBytes, privateBytes })
    }
  }
  return processes
}

async function queryGpuComputeMemoryMiB(
  pids: Set<number>
): Promise<number | null> {
  try {
    const { stdout } = await execFileAsync(
      'nvidia-smi',
      [
        '--query-compute-apps=pid,used_memory',
        '--format=csv,noheader,nounits'
      ],
      {
        timeout: 5_000,
        windowsHide: true,
        maxBuffer: 1024 * 1024
      }
    )
    let totalMiB = 0
    let matchedTrackedProcess = false
    for (const line of stdout.split(/\r?\n/)) {
      const match = /^\s*(\d+)\s*,\s*(\d+(?:\.\d+)?)\s*$/.exec(line)
      if (!match) continue
      const pid = Number(match[1])
      const memoryMiB = Number(match[2])
      if (pids.has(pid) && Number.isFinite(memoryMiB)) {
        matchedTrackedProcess = true
        totalMiB += memoryMiB
      }
    }
    return matchedTrackedProcess ? totalMiB : null
  } catch {
    return null
  }
}

async function sampleProcessMemory(
  rootPid: number,
  ttsPid: number,
  sttPid: number
): Promise<ProcessMemorySample> {
  const command = [
    `$rootPid = ${rootPid}`,
    `$ttsPid = ${ttsPid}`,
    `$sttPid = ${sttPid}`,
    '$all = Get-CimInstance Win32_Process',
    '$childIds = @($all | Where-Object { $_.ParentProcessId -eq $rootPid } | ForEach-Object { [int]$_.ProcessId })',
    '$ids = @(@($rootPid, $ttsPid, $sttPid) + $childIds | Sort-Object -Unique)',
    '$rows = @(Get-Process -Id $ids -ErrorAction SilentlyContinue | ForEach-Object { [pscustomobject]@{ pid = [int]$_.Id; name = $_.ProcessName; workingSetBytes = [int64]$_.WorkingSet64; privateBytes = [int64]$_.PrivateMemorySize64 } })',
    'ConvertTo-Json -InputObject $rows -Compress'
  ].join('; ')
  const { stdout } = await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', command],
    {
      timeout: 10_000,
      windowsHide: true,
      maxBuffer: 1024 * 1024
    }
  )
  const processes = parseTrackedProcesses(stdout)
  if (!processes.some((process) => process.pid === rootPid)) {
    throw new Error(`Electron root process ${rootPid} was absent from memory sample`)
  }
  const workingSetBytes = processes.reduce(
    (total, process) => total + process.workingSetBytes,
    0
  )
  const privateBytes = processes.reduce(
    (total, process) => total + process.privateBytes,
    0
  )
  const gpuComputeMemoryMiB = await queryGpuComputeMemoryMiB(
    new Set(processes.map((process) => process.pid))
  )
  return {
    at: Date.now(),
    processes,
    workingSetBytes,
    privateBytes,
    gpuComputeMemoryMiB
  }
}

function startProcessMemorySampler(options: {
  rootPid: number
  ttsPid: number
  sttPid: number
  intervalMs: number
}): ProcessMemorySampler {
  const samples: ProcessMemorySample[] = []
  let stopped = false
  let samplingError: unknown = null
  let resolveStop!: () => void
  const stopSignal = new Promise<void>((resolveSignal) => {
    resolveStop = resolveSignal
  })
  const run = (async () => {
    while (!stopped) {
      try {
        samples.push(await sampleProcessMemory(
          options.rootPid,
          options.ttsPid,
          options.sttPid
        ))
      } catch (error) {
        samplingError = error
        return
      }
      if (stopped) return
      await Promise.race([delay(options.intervalMs), stopSignal])
    }
  })()
  return {
    async stop() {
      stopped = true
      resolveStop()
      await run
      if (samplingError) throw samplingError
      return samples
    }
  }
}

function summarizeMemorySamples(samples: ProcessMemorySample[]): string {
  if (samples.length === 0) throw new Error('Process memory sampler produced no samples')
  const mib = (bytes: number): string => (bytes / (1024 * 1024)).toFixed(1)
  const first = samples[0]!
  const last = samples[samples.length - 1]!
  const peakWorkingSet = Math.max(...samples.map((sample) => sample.workingSetBytes))
  const peakPrivate = Math.max(...samples.map((sample) => sample.privateBytes))
  const gpuValues = samples
    .map((sample) => sample.gpuComputeMemoryMiB)
    .filter((value): value is number => value !== null)
  const gpuSummary = gpuValues.length === 0
    ? 'n/a'
    : `${Math.max(...gpuValues).toFixed(1)}`
  return (
    `memorySamples=${samples.length}`
    + `, firstWorkingSetMiB=${mib(first.workingSetBytes)}`
    + `, peakWorkingSetMiB=${mib(peakWorkingSet)}`
    + `, firstPrivateMiB=${mib(first.privateBytes)}`
    + `, lastPrivateMiB=${mib(last.privateBytes)}`
    + `, peakPrivateMiB=${mib(peakPrivate)}`
    + `, deltaPrivateMiB=${mib(last.privateBytes - first.privateBytes)}`
    + `, peakGpuComputeMiB=${gpuSummary}`
  )
}

function normalizeTranscript(text: string): string {
  return text
    .replace(/[\s、。！？!?.,，]/g, '')
    .normalize('NFKC')
}

function parseTimeout(raw: string | undefined): number {
  if (raw === undefined) return DEFAULT_TEST_TIMEOUT_MS
  const parsed = Number(raw)
  if (!Number.isSafeInteger(parsed) || parsed < 30_000 || parsed > 1_800_000) {
    throw new Error('--timeout-ms must be a safe integer between 30000 and 1800000')
  }
  return parsed
}

function parseRounds(raw: string | undefined): number {
  if (raw === undefined) return 1
  const parsed = Number(raw)
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > MAX_SOAK_ROUNDS) {
    throw new Error(`--rounds must be an integer between 1 and ${MAX_SOAK_ROUNDS}`)
  }
  return parsed
}

function parseSampleInterval(raw: string | undefined): number {
  if (raw === undefined) return 0
  const parsed = Number(raw)
  if (!Number.isSafeInteger(parsed) || parsed < 1_000 || parsed > 60_000) {
    throw new Error('--sample-interval-ms must be an integer between 1000 and 60000')
  }
  return parsed
}

function parseSource(raw: string | undefined): VoiceSmokeSource {
  if (raw === undefined) return 'engine'
  if (raw === 'engine' || raw === 'microphone') return raw
  throw new Error('--source must be "engine" or "microphone"')
}

function roundRequestId(base: string, round: number): string {
  return round === 1 ? base : `${base}-${round}`
}

async function openChatPanel(page: CdpClient): Promise<void> {
  const opened = await evaluate<boolean>(
    page,
    `(() => {
      const panel = document.querySelector('#control-panel')
      const canvas = document.querySelector('#live2d-canvas')
      if (!panel || !canvas) return false
      const stepX = Math.max(24, Math.floor(window.innerWidth / 32))
      const stepY = Math.max(24, Math.floor(window.innerHeight / 32))
      for (let y = 0; y <= window.innerHeight; y += stepY) {
        for (let x = 0; x <= window.innerWidth; x += stepX) {
          canvas.dispatchEvent(new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
            button: 2,
            buttons: 2,
            clientX: x,
            clientY: y
          }))
          if (!panel.hidden) {
            const chatTab = panel.querySelector('[role="tab"][data-tab="chat"]')
            if (chatTab instanceof HTMLElement) chatTab.click()
            return true
          }
        }
      }
      return false
    })()`
  )
  if (!opened) throw new Error('Could not open the control panel by dispatching contextmenu on the model')
}

async function microphoneButtonPoint(page: CdpClient): Promise<{
  x: number
  y: number
  disabled: boolean
}> {
  const point = await evaluate<{
    x: number
    y: number
    disabled: boolean
  } | null>(page, `(() => {
    const button = document.querySelector('#stt-button')
    if (!(button instanceof HTMLElement)) return null
    const rect = button.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return null
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
      disabled: button.disabled
    }
  })()`)
  if (!point) throw new Error('Microphone button is not visible')
  if (point.disabled) throw new Error('Microphone button is disabled before recording')
  return point
}

function assertMicrophoneInstrumentation(snapshot: CaptureSnapshot): void {
  const media = snapshot.microphone
  if (media.instrumentationError) {
    throw new Error(`Microphone instrumentation failed: ${media.instrumentationError}`)
  }
  const rejected = media.rejects[0]
  if (rejected) {
    throw new Error(`getUserMedia rejected (${rejected.name}): ${rejected.message}`)
  }
}

function speakingTranscript(
  snapshot: CaptureSnapshot,
  requestId?: string
): string {
  assertSttState(snapshot)
  const result = requestId
    ? snapshot.sttResults.find((entry) => entry.requestId === requestId)
    : snapshot.sttResults[0]
  const transcript = result?.text.trim() ?? ''
  if (!transcript) throw new Error('Faster Whisper returned empty text')
  if (!normalizeTranscript(transcript).includes('こんにちは')) {
    throw new Error(`Unexpected transcription for "${SPOKEN_TEXT}": ${transcript}`)
  }
  return transcript
}

async function synthesizeAcousticSource(options: {
  ttsPort: number
  gptSovitsDir: string
  trainingAudioDir: string
  voice: VoiceId
  timeoutMs: number
  outputPath: string
}): Promise<number> {
  const catalog = buildVoiceCatalog({
    gptSovitsDir: options.gptSovitsDir,
    trainingAudioDir: options.trainingAudioDir
  })
  const provider = new GPTSoVITSProvider({
    endpoint: `http://127.0.0.1:${options.ttsPort}`,
    requestTimeoutMs: options.timeoutMs
  })
  const audio = await provider.synthesize(catalog[options.voice], SPOKEN_TEXT)
  const header = String.fromCharCode(...audio.subarray(0, 4))
  const wave = String.fromCharCode(...audio.subarray(8, 12))
  if (audio.byteLength <= 44 || header !== 'RIFF' || wave !== 'WAVE') {
    throw new Error(`GPT-SoVITS returned an invalid acoustic source WAV (${audio.byteLength} bytes)`)
  }
  await writeFile(options.outputPath, audio)
  return audio.byteLength
}

interface PreparedWavPlayer {
  play(): Promise<number>
  cancel(): void
}

function prepareExternalWavPlayer(
  wavPath: string,
  timeoutMs: number
): Promise<PreparedWavPlayer> {
  return new Promise((resolveReady, rejectReady) => {
    const child = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        "Add-Type -AssemblyName System; $player = New-Object System.Media.SoundPlayer -ArgumentList $env:VOICE_MICROPHONE_SOURCE_WAV; [Console]::Out.WriteLine('READY'); [Console]::Out.Flush(); $null = [Console]::In.ReadLine(); $player.PlaySync()"
      ],
      {
        env: {
          ...process.env,
          VOICE_MICROPHONE_SOURCE_WAV: wavPath
        },
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true
      }
    )
    let stdout = ''
    let stderr = ''
    let ready = false
    let playStartedAt: number | null = null
    let exitResolve: ((elapsedMs: number) => void) | null = null
    let exitReject: ((error: Error) => void) | null = null
    let playTimer: ReturnType<typeof setTimeout> | null = null
    let finished = false
    const readyTimer = setTimeout(() => {
      finishStartupError(new Error('External WAV player did not become ready'))
    }, 10_000)
    function finishStartupError(error: Error): void {
      if (ready || finished) return
      finished = true
      clearTimeout(readyTimer)
      child.kill()
      rejectReady(error)
    }
    child.stdout?.on('data', (chunk: unknown) => {
      stdout = `${stdout}${String(chunk)}`.slice(-4_000)
      if (ready || !stdout.includes('READY')) return
      ready = true
      clearTimeout(readyTimer)
      resolveReady({
        play() {
          if (finished) return Promise.reject(new Error('External WAV player already closed'))
          return new Promise<number>((resolvePlay, rejectPlay) => {
            playStartedAt = Date.now()
            exitResolve = resolvePlay
            exitReject = rejectPlay
            playTimer = setTimeout(() => {
              child.kill()
              const error = new Error(`External WAV playback exceeded ${timeoutMs}ms`)
              if (exitReject) exitReject(error)
              else rejectPlay(error)
            }, timeoutMs)
            child.stdin?.end('\n')
          })
        },
        cancel() {
          if (finished) return
          finished = true
          clearTimeout(readyTimer)
          if (playTimer) clearTimeout(playTimer)
          child.kill()
        }
      })
    })
    child.stderr?.on('data', (chunk: unknown) => {
      stderr = `${stderr}${String(chunk)}`.slice(-4_000)
    })
    child.once('error', (error) => {
      if (!ready) {
        finishStartupError(error)
        return
      }
      if (exitReject) exitReject(error)
    })
    child.once('exit', (code, signal) => {
      finished = true
      clearTimeout(readyTimer)
      if (playTimer) clearTimeout(playTimer)
      if (!ready) {
        rejectReady(new Error(
          `External WAV player exited before ready (code=${code ?? 'null'}, signal=${signal ?? 'null'}): ${stderr.trim()}`
        ))
        return
      }
      if (code === 0 && signal === null) {
        const elapsedMs = Date.now() - (playStartedAt ?? Date.now())
        if (exitResolve) exitResolve(elapsedMs)
        return
      }
      const error = new Error(
        `External WAV playback failed (code=${code ?? 'null'}, signal=${signal ?? 'null'}): ${stderr.trim()}`
      )
      if (exitReject) exitReject(error)
    })
  })
}

async function runEngineRound(options: {
  page: CdpClient
  mock: { requests: string[] }
  round: number
  timeoutMs: number
}): Promise<EngineRoundResult> {
  const chatRequestId = roundRequestId(CHAT_REQUEST_ID, options.round)
  const sttRequestId = roundRequestId(STT_REQUEST_ID, options.round)
  await evaluate<boolean>(
    options.page,
    `window.api.sendChatMessage(${JSON.stringify(chatRequestId)}, '请用语音打个招呼'); true`
  )
  const playedCapture = await waitFor(
    () => readCapture(options.page),
    (value) => {
      const chatError = value.chatErrors.find(
        (entry) => entry.requestId === chatRequestId
      )
      if (chatError) throw new Error(`Mock chat failed: ${chatError.message}`)
      const voiceError = value.voiceStates.find(
        (state) => state.runtimeState === 'error'
      )
      if (voiceError) {
        throw new Error(`GPT-SoVITS failed: ${voiceError.message ?? 'unknown'}`)
      }
      assertSttState(value)
      return value.plays.some((play) => play.requestId === chatRequestId)
    },
    `real GPT-SoVITS audio round ${options.round}`,
    options.timeoutMs
  )
  const play = playedCapture.plays.find(
    (entry) => entry.requestId === chatRequestId
  )
  if (!play) {
    throw new Error(`Round ${options.round} did not capture matching voice playback`)
  }
  if (play.riff !== 'RIFF' || play.wave !== 'WAVE' || play.byteLength <= 44) {
    throw new Error(`TTS returned invalid WAV: ${JSON.stringify(play)}`)
  }
  if (options.mock.requests.length !== options.round) {
    throw new Error(
      `Expected ${options.round} mock LLM requests after round ${options.round}, `
      + `got ${options.mock.requests.length}`
    )
  }

  const transcribedCapture = await waitFor(
    () => readCapture(options.page),
    (value) => {
      assertSttState(value)
      if (value.sttResults.some((result) => result.requestId === sttRequestId)) {
        return true
      }
      const idle = value.sttStates.find((state) => (
        state.requestId === sttRequestId && state.runtimeState === 'idle'
      ))
      if (idle && Date.now() - idle.at > 2_000) {
        throw new Error(`Round ${options.round} completed STT without transcript text`)
      }
      return false
    },
    `real Faster Whisper transcription round ${options.round}`,
    options.timeoutMs
  )
  await waitFor(
    () => readCapture(options.page),
    (value) => {
      const voiceError = value.voiceStates.find((state) => (
        state.at >= play.at && state.runtimeState === 'error'
      ))
      if (voiceError) {
        throw new Error(`Audio playback failed: ${voiceError.message ?? 'unknown'}`)
      }
      return value.voiceStates.some((state) => (
        state.at >= play.at
        && state.enabled
        && state.runtimeState === 'idle'
      ))
    },
    `real audio playback completion round ${options.round}`,
    options.timeoutMs
  )

  const transcript = speakingTranscript(transcribedCapture, sttRequestId)
  if (
    !transcribedCapture.chatCompletes.some(
      (entry) => entry.requestId === chatRequestId
    )
  ) {
    throw new Error(`Round ${options.round} did not emit chat:complete`)
  }
  return { play, transcript }
}

async function runVoiceSmoke(): Promise<string> {
  const { values } = parseArgs({
    options: {
      'gpt-sovits-dir': { type: 'string' },
      'training-audio-dir': { type: 'string' },
      source: { type: 'string' },
      voice: { type: 'string' },
      'timeout-ms': { type: 'string' },
      rounds: { type: 'string' },
      'sample-interval-ms': { type: 'string' }
    }
  })
  const source = parseSource(values.source)
  const rounds = parseRounds(values.rounds)
  const sampleIntervalMs = parseSampleInterval(values['sample-interval-ms'])
  if (source === 'microphone' && (rounds !== 1 || sampleIntervalMs > 0)) {
    throw new Error(
      '--rounds greater than 1 and --sample-interval-ms are supported only with --source engine'
    )
  }
  const gptSovitsDir = resolve(
    values['gpt-sovits-dir'] ?? DEFAULT_CONFIG.voice.gptSovitsDir
  )
  const trainingAudioDir = resolve(
    values['training-audio-dir'] ?? DEFAULT_CONFIG.voice.trainingAudioDir
  )
  const voice = values.voice ?? DEFAULT_CONFIG.voice.selectedVoice
  if (!isVoiceId(voice)) throw new Error(`Unsupported voice: ${voice}`)
  const timeoutMs = parseTimeout(values['timeout-ms'])
  await access(gptSovitsDir)
  await access(trainingAudioDir)

  const mock = await createMockLlmServer(SPOKEN_TEXT)
  const userDataDir = await createTempUserData('live2d-voice-smoke-')
  const [ttsPort, sttPort] = await allocateDistinctPorts()
  const config = structuredClone(DEFAULT_CONFIG)
  const character = characterForVoice(voice)
  config.llm.baseUrl = mock.url
  config.llm.model = 'voice-smoke-mock'
  config.llm.timeoutMs = Math.min(timeoutMs, 120_000)
  config.llm.sessionId = `ses_voice_smoke_${Date.now()}`
  config.voice.enabled = false
  config.voice.selectedVoice = voice
  config.voice.ttsEndpoint = `http://127.0.0.1:${ttsPort}`
  config.voice.sttEndpoint = `http://127.0.0.1:${sttPort}`
  config.voice.gptSovitsDir = gptSovitsDir
  config.voice.trainingAudioDir = trainingAudioDir
  config.voice.startupTimeoutMs = timeoutMs
  config.voice.sttTimeoutMs = timeoutMs
  config.voice.sttTranscriptionTimeoutMs = timeoutMs
  config.currentCharacter = character
  config.currentModel = DEFAULT_MODEL_FOR_CHARACTER[character]
  await writeConfig(userDataDir, config)

  const startedAt = Date.now()
  let instance: ElectronInstance | null = null
  let ttsPid: number | null = null
  let sttPid: number | null = null
  let acousticPlayer: PreparedWavPlayer | null = null
  let memorySampler: ProcessMemorySampler | null = null
  let failure: unknown = null
  let summary = ''
  try {
    instance = await launchProductionElectron({
      userDataDir,
      startupTimeoutMs: STARTUP_TIMEOUT_MS
    })
    const page = await instance.connectRenderer()
    await instance.waitForRendererState(
      page,
      isInteractiveRendererState,
      STARTUP_TIMEOUT_MS
    )
    await evaluate<boolean>(page, installCaptureExpression(source))
    await evaluate<boolean>(
      page,
      `window.api.setVoiceEnabled('${ENABLE_REQUEST_ID}', true); true`
    )
    await waitFor(
      () => readVoiceState(page),
      (value) => {
        const checked = voiceStateError(value, 'GPT-SoVITS startup')
        return checked?.state.enabled === true
          && checked.state.runtimeState === 'idle'
      },
      'GPT-SoVITS voice load',
      timeoutMs
    )

    let play: CaptureSnapshot['plays'][number] | null = null
    let transcript = ''
    let microphoneSummary = ''
    let memorySummary = ''
    if (source === 'engine') {
      for (let round = 1; round <= rounds; round += 1) {
        const result = await runEngineRound({
          page,
          mock,
          round,
          timeoutMs
        })
        play = result.play
        transcript = result.transcript
        if (round === 1) {
          ttsPid = await waitForListeningPid(ttsPort, 10_000)
          sttPid = await waitForListeningPid(sttPort, 10_000)
          if (ttsPid === sttPid) {
            throw new Error('TTS and STT unexpectedly share one process')
          }
          if (sampleIntervalMs > 0) {
            const rootPid = await listeningPid(instance.port)
            if (rootPid === null) {
              throw new Error(`Electron root PID was unavailable on CDP port ${instance.port}`)
            }
            memorySampler = startProcessMemorySampler({
              rootPid,
              ttsPid,
              sttPid,
              intervalMs: sampleIntervalMs
            })
          }
        }
      }
    } else {
      const sourcePath = join(userDataDir, 'microphone-source.wav')
      const sourceBytes = await synthesizeAcousticSource({
        ttsPort,
        gptSovitsDir,
        trainingAudioDir,
        voice,
        timeoutMs,
        outputPath: sourcePath
      })
      play = {
        requestId: 'external-acoustic-source',
        playbackId: 'external-acoustic-source',
        byteLength: sourceBytes,
        riff: 'RIFF',
        wave: 'WAVE',
        at: Date.now()
      }
      acousticPlayer = await prepareExternalWavPlayer(
        sourcePath,
        Math.min(timeoutMs, 60_000)
      )
      await openChatPanel(page)
      await microphoneButtonPoint(page)
      await page.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: 1,
        y: 1,
        button: 'none',
        buttons: 0
      })
      await evaluate<boolean>(page, `(() => {
        const button = document.querySelector('#stt-button')
        if (!(button instanceof HTMLElement)) return false
        return button.dispatchEvent(new PointerEvent('pointerdown', {
          bubbles: true,
          cancelable: true,
          pointerId: 1,
          button: 0,
          buttons: 1
        }))
      })()`)
      await waitFor(
        () => readCapture(page),
        (value) => {
          assertMicrophoneInstrumentation(value)
          const media = value.microphone
          if (media.requests !== 1) return false
          const grant = media.grants[0]
          const recording = media.recordings[0]
          return Boolean(
            grant
            && grant.audioTracks >= 1
            && grant.liveTracks === grant.audioTracks
            && recording
            && recording.startedAt !== null
            && recording.stoppedAt === null
          )
        },
        'real microphone recording start',
        20_000
      )

      await delay(200)
      const playbackElapsedMs = await acousticPlayer.play()
      await delay(600)
      await evaluate<boolean>(page, `(() => {
        const button = document.querySelector('#stt-button')
        if (!(button instanceof HTMLElement)) return false
        return button.dispatchEvent(new PointerEvent('pointerup', {
          bubbles: true,
          cancelable: true,
          pointerId: 1,
          button: 0,
          buttons: 0
        }))
      })()`)

      const completedCapture = await waitFor(
        () => readCapture(page),
        (value) => {
          assertMicrophoneInstrumentation(value)
          assertSttState(value)
          if (value.sttResults.length > 0) return true
          const idle = value.sttStates.find((state) => (
            state.runtimeState === 'idle' && state.requestId !== null
          ))
          if (idle && Date.now() - idle.at > 2_000) {
            throw new Error(
              'Faster Whisper completed real microphone recording without text: '
              + JSON.stringify({
                microphone: value.microphone,
                sttStates: value.sttStates
              })
            )
          }
          return false
        },
        'real microphone Faster Whisper transcription',
        timeoutMs
      )
      transcript = speakingTranscript(completedCapture)
      if (completedCapture.chatCompletes.length !== 0 || mock.requests.length !== 0) {
        throw new Error('Microphone smoke unexpectedly invoked the mock chat endpoint')
      }
      if (completedCapture.sttRequested) {
        throw new Error('Microphone smoke unexpectedly sent the generated WAV directly to STT')
      }
      const settled = await waitFor(
        () => readCapture(page),
        (value) => {
          const grant = value.microphone.grants[0]
          const recording = value.microphone.recordings[0]
          return Boolean(
            grant
            && recording
            && recording.stoppedAt !== null
            && recording.chunks > 0
            && recording.bytes > 0
            && recording.analysis.state === 'done'
            && value.microphone.trackStops.length >= grant.audioTracks
          )
        },
        'real microphone release',
        5_000
      )
      const inputValue = await evaluate<string>(
        page,
        `document.querySelector('#chat-input')?.value ?? ''`
      )
      if (inputValue !== transcript) {
        throw new Error('Microphone transcript did not reach the chat input')
      }
      const media = settled.microphone
      const grant = media.grants[0]!
      const recording = media.recordings[0]!
      const pointerUp = [...media.events].reverse().find((event) => event.type === 'pointerup')
      if (
        !pointerUp
        || recording.stoppedAt === null
        || recording.stoppedAt < pointerUp.at
      ) {
        throw new Error(
          `Microphone recording stopped before pointer release: `
          + JSON.stringify({ pointerUp, events: media.events, recording })
        )
      }
      const constraint = media.constraints[0] as { audio?: unknown } | undefined
      if (constraint?.audio !== true) {
        throw new Error(`Unexpected getUserMedia constraints: ${JSON.stringify(media.constraints)}`)
      }
      if (media.requests !== 1 || media.grants.length !== 1 || media.rejects.length !== 0) {
        throw new Error(`Unexpected microphone grant counts: ${JSON.stringify(media)}`)
      }
      const settings = grant.settings[0]
      if (
        !settings
        || settings.sampleRate === null
        || settings.sampleRate <= 0
        || settings.channelCount === null
        || settings.channelCount < 1
      ) {
        throw new Error(`Microphone track settings are incomplete: ${JSON.stringify(grant.settings)}`)
      }
      if (
        recording.startedAt === null
        || recording.stoppedAt === null
        || recording.stoppedAt - recording.startedAt < 1_000
      ) {
        throw new Error(`Microphone recording was too short: ${JSON.stringify(recording)}`)
      }
      const mimeType = recording.mimeType || recording.chunkTypes[0] || ''
      if (!/^audio\//i.test(mimeType)) {
        throw new Error(`MediaRecorder returned an unexpected MIME type: ${mimeType}`)
      }
      if (
        recording.analysis.peak === null
        || recording.analysis.rms === null
        || recording.analysis.maxWindowRms === null
        || recording.analysis.activeWindows === null
        || recording.analysis.peak <= 0
        || recording.analysis.rms <= 0
        || recording.analysis.maxWindowRms <= 0
        || recording.analysis.activeWindows < 1
      ) {
        throw new Error(`Decoded microphone recording is silent: ${JSON.stringify(recording)}`)
      }
      if (media.trackStops.length < grant.audioTracks) {
        throw new Error(`MediaStream tracks were not stopped: ${JSON.stringify(media.trackStops)}`)
      }
      microphoneSummary = (
        `recording=${mimeType}, recordedBytes=${recording.bytes}, `
        + `recordedMs=${recording.stoppedAt - recording.startedAt}, `
        + `sourcePlaybackMs=${playbackElapsedMs}, `
        + `sampleRate=${settings.sampleRate}, channels=${settings.channelCount}, `
        + `decodedRms=${recording.analysis.rms.toFixed(4)}, `
        + `maxWindowRms=${recording.analysis.maxWindowRms.toFixed(4)}, `
        + `activeWindows=${recording.analysis.activeWindows}, `
        + `constraints=${JSON.stringify(media.constraints)}`
      )
    }

    if (!play) throw new Error('Voice smoke did not capture any playback')
    if (memorySampler) {
      memorySummary = summarizeMemorySamples(await memorySampler.stop())
      memorySampler = null
    }

    ttsPid = await waitForListeningPid(ttsPort, 10_000)
    sttPid = await waitForListeningPid(sttPort, 10_000)
    if (ttsPid === sttPid) throw new Error('TTS and STT unexpectedly share one process')

    await evaluate<boolean>(
      page,
      `window.api.setVoiceEnabled('${DISABLE_REQUEST_ID}', false); true`
    )
    await waitFor(
      () => readVoiceState(page),
      (value) => {
        const checked = voiceStateError(value, 'GPT-SoVITS disable')
        return checked?.state.enabled === false
          && checked.state.runtimeState === 'off'
      },
      'GPT-SoVITS disable',
      PROCESS_EXIT_TIMEOUT_MS
    )
    if (!await waitForProcessExit(ttsPid, PROCESS_EXIT_TIMEOUT_MS)) {
      throw new Error(`Managed GPT-SoVITS process ${ttsPid} did not exit after disable`)
    }
    if (!processAlive(sttPid)) {
      throw new Error(`Managed Faster Whisper process ${sttPid} exited unexpectedly`)
    }

    await instance.close()
    instance = null
    if (!await waitForProcessExit(sttPid, PROCESS_EXIT_TIMEOUT_MS)) {
      throw new Error(`Managed Faster Whisper process ${sttPid} did not exit after app close`)
    }
    const soakMode = source === 'engine' && (rounds > 1 || sampleIntervalMs > 0)
    summary = source === 'microphone'
      ? (
        `Electron real microphone smoke passed: voice=${voice}, `
        + `sourceBytes=${play.byteLength}, ${microphoneSummary}, `
        + `transcript=${transcript}, ttsPid=${ttsPid} exited, `
        + `sttPid=${sttPid} exited, elapsedMs=${Date.now() - startedAt}`
      )
      : soakMode
        ? (
          `Electron real voice soak passed: voice=${voice}, rounds=${rounds}, `
          + `transcriptChecks=${rounds}/${rounds}, lastBytes=${play.byteLength}, `
          + `wav=RIFF/WAVE, lastTranscript=${transcript}, `
          + `${memorySummary || 'memorySampler=off'}, `
          + `ttsPid=${ttsPid} exited, sttPid=${sttPid} exited, `
          + `elapsedMs=${Date.now() - startedAt}`
        )
        : (
          `Electron real voice smoke passed: voice=${voice}, bytes=${play.byteLength}, `
          + `wav=RIFF/WAVE, transcript=${transcript}, ttsPid=${ttsPid} exited, `
          + `sttPid=${sttPid} exited, elapsedMs=${Date.now() - startedAt}`
        )
  } catch (error) {
    failure = error
    if (instance) {
      const logs = instance.logs()
      if (logs.stdout.trim()) console.error(`Electron stdout:\n${logs.stdout.trim()}`)
      if (logs.stderr.trim()) console.error(`Electron stderr:\n${logs.stderr.trim()}`)
    }
  } finally {
    if (memorySampler) {
      try {
        await memorySampler.stop()
      } catch {
        // The primary failure is reported above.
      }
      memorySampler = null
    }
    if (instance) {
      try {
        await instance.close()
      } catch (error) {
        failure ??= error
      }
    }
    acousticPlayer?.cancel()
    await mock.close()
    killQuietly(ttsPid)
    killQuietly(sttPid)
    await removeTempUserData(userDataDir)
  }
  if (failure) throw failure
  return summary
}

void runVoiceSmoke()
  .then((summary) => {
    console.log(summary)
  })
  .catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : String(error))
    process.exitCode = 1
  })
