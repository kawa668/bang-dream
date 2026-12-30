import { spawnSync } from 'node:child_process'
import {
  copyFile,
  mkdir,
  readdir,
  readFile,
  rm,
  writeFile
} from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { delimiter, dirname, join } from 'node:path'

import { DEFAULT_CONFIG } from '../src/main/config'
import { buildVoiceCatalog } from '../src/main/voice/voiceCatalog'
import type { AppConfig } from '../src/shared/chat'
import {
  allocatePort,
  createTempUserData,
  delay,
  evaluate,
  isInteractiveRendererState,
  launchProductionElectron,
  readManifestModelCount,
  removeTempUserData,
  type CdpClient,
  type ElectronInstance
} from './electronHarness'

const EVENT_TIMEOUT_MS = 12_000
const ASYNC_CONDITION_TIMEOUT_MS = 30_000
const MOCK_REQUEST_TIMEOUT_MS = 8_000
const WRITE_BARRIER_FIELD_SIZE = 64 * 1024 * 1024

interface CapturedEvent {
  type: string
  payload?: {
    requestId?: string
    message?: string
    text?: string
    state?: {
      runtimeState?: string
      message?: string
    }
  }
  at: number
}

interface MockLlmRequest {
  userContent: string
  model: string
  messages: Array<{ role?: string; content?: unknown }>
  closed: boolean
  completed: boolean
}

interface ConfigSaveState {
  settled: boolean
  ok: boolean
  error?: string
  model?: string
  temperature?: number
}

interface MockVoiceStats {
  exitRequests: number
  ttsProbes: number
  voiceLoadCommands: number
  transcribeCalls: number
  transcribeContentTypes: string[]
}

type ScenarioLauncher = (options?: {
  env?: NodeJS.ProcessEnv
  startupTimeoutMs?: number
}) => Promise<ElectronInstance>

function expectCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  message: string
): Promise<T> {
  return new Promise<T>((resolveWait, rejectWait) => {
    const timer = setTimeout(() => rejectWait(new Error(message)), timeoutMs)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolveWait(value)
      },
      (error) => {
        clearTimeout(timer)
        rejectWait(error)
      }
    )
  })
}

function baseConfig(suffix: string): AppConfig {
  const config = structuredClone(DEFAULT_CONFIG)
  config.llm.sessionId = `ses_fault_${suffix}`
  return config
}

async function writeConfig(userDataDir: string, config: AppConfig): Promise<void> {
  await writeFile(
    join(userDataDir, 'config.json'),
    JSON.stringify(config, null, 2),
    'utf8'
  )
}

async function installRendererEventCapture(page: CdpClient): Promise<void> {
  await evaluate<boolean>(page, String.raw`(() => {
    if (window.__faultEvents) return true
    const events = []
    const push = (type) => (payload) => {
      events.push({ type, payload, at: Date.now() })
    }
    const offs = [
      window.api.onChatStart(push('chat:start')),
      window.api.onChatDelta(push('chat:delta')),
      window.api.onChatComplete(push('chat:complete')),
      window.api.onChatCancelled(push('chat:cancelled')),
      window.api.onChatError(push('chat:error')),
      window.api.onChatClear(push('chat:clear')),
      window.api.onSttResult(push('stt:result')),
      window.api.onSttState(push('stt:state')),
      window.api.onVoiceState(push('voice:state')),
      window.api.onCharacterChanged(push('character:changed')),
      window.api.onStatus(push('status'))
    ]
    window.__faultEvents = events
    window.__faultCleanup = () => offs.forEach((off) => off())
    return true
  })()`)
}

async function readEvents(page: CdpClient): Promise<CapturedEvent[]> {
  return evaluate<CapturedEvent[]>(page, 'window.__faultEvents ?? []')
}

async function clearEvents(page: CdpClient): Promise<void> {
  await evaluate<boolean>(page, 'window.__faultEvents?.splice(0) ?? true')
}

async function startConfigSave(
  page: CdpClient,
  settings: Record<string, unknown>
): Promise<void> {
  await evaluate<boolean>(page, `(() => {
    window.__barrierSave = { settled: false, ok: false }
    window.api.saveConfig(${JSON.stringify(settings)}).then(
      (view) => {
        window.__barrierSave = {
          settled: true,
          ok: true,
          model: view?.model,
          temperature: view?.temperature
        }
      },
      (error) => {
        window.__barrierSave = {
          settled: true,
          ok: false,
          error: error instanceof Error ? error.message : String(error)
        }
      }
    )
    return true
  })()`)
}

async function readConfigSaveState(page: CdpClient): Promise<ConfigSaveState> {
  return evaluate<ConfigSaveState>(
    page,
    'window.__barrierSave ?? { settled: false, ok: false }'
  )
}

async function waitForConfigSaveSettled(
  page: CdpClient,
  timeoutMs = EVENT_TIMEOUT_MS
): Promise<ConfigSaveState> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const state = await readConfigSaveState(page)
    if (state.settled) return state
    await delay(10)
  }
  throw new Error('Timed out waiting for config save to settle')
}

function isConfigTempFile(name: string): boolean {
  return name.startsWith('config.json.') && name.endsWith('.tmp')
}

async function configTempFiles(userDataDir: string): Promise<string[]> {
  return (await readdir(userDataDir)).filter(isConfigTempFile)
}

async function waitForConfigTempFile(
  userDataDir: string,
  timeoutMs = EVENT_TIMEOUT_MS
): Promise<string> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const files = await configTempFiles(userDataDir)
    if (files.length > 0) return files[0]
    await delay(2)
  }
  throw new Error('Timed out waiting for config atomic temporary file')
}

async function waitForHistoryLength(
  page: CdpClient,
  expected: number,
  timeoutMs = EVENT_TIMEOUT_MS
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  let lastLength = -1
  while (Date.now() < deadline) {
    const history = await evaluate<unknown[]>(page, 'window.api.getChatHistory()')
    lastLength = history.length
    if (lastLength === expected) return
    await delay(25)
  }
  throw new Error(`Timed out waiting for history length ${expected}; last=${lastLength}`)
}

async function waitForEvent(
  page: CdpClient,
  instance: ElectronInstance,
  predicate: (event: CapturedEvent) => boolean,
  label: string,
  timeoutMs = EVENT_TIMEOUT_MS
): Promise<CapturedEvent> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const info = instance.exitInfo()
    if (info) {
      throw new Error(
        `Electron exited while waiting for ${label} `
        + `(code=${info.code ?? 'null'} signal=${info.signal ?? 'null'})`
      )
    }
    const events = await readEvents(page)
    const match = events.find(predicate)
    if (match) return match
    await delay(50)
  }
  const tail = (await readEvents(page)).slice(-20)
  throw new Error(`Timed out waiting for ${label}; recent events=${JSON.stringify(tail)}`)
}

async function waitForMockState(
  predicate: () => boolean,
  label: string,
  timeoutMs = MOCK_REQUEST_TIMEOUT_MS
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return
    await delay(50)
  }
  throw new Error(`Timed out waiting for mock state: ${label}`)
}

async function waitForAsyncCondition(
  predicate: () => Promise<boolean>,
  label: string,
  timeoutMs = ASYNC_CONDITION_TIMEOUT_MS
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await predicate()) return
    await delay(50)
  }
  throw new Error(`Timed out waiting for async condition: ${label}`)
}

function listen(
  server: ReturnType<typeof createServer>,
  port = 0
): Promise<number> {
  return new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen)
    server.listen(port, '127.0.0.1', () => {
      const address = server.address() as AddressInfo
      resolveListen(address.port)
    })
  })
}

function closeServer(server: ReturnType<typeof createServer>): Promise<void> {
  return new Promise((resolveClose, rejectClose) => {
    server.close((error) => error ? rejectClose(error) : resolveClose())
    server.closeAllConnections?.()
  })
}

async function drainRequest(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(Buffer.from(chunk as Uint8Array))
  return Buffer.concat(chunks).toString('utf8')
}

function sendJson(response: ServerResponse, value: unknown, status = 200): void {
  if (response.writableEnded) return
  response.writeHead(status, { 'Content-Type': 'application/json' })
  response.end(JSON.stringify(value))
}

function sseContent(content: string): string {
  return `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`
}

async function createMockLlmServer(): Promise<{
  url: string
  requests: MockLlmRequest[]
  barrierStarted: Promise<void>
  barrierResponseFinished: Promise<void>
  releaseBarrierCompletion(): void
  close(): Promise<void>
}> {
  const requests: MockLlmRequest[] = []
  let resolveBarrierStarted!: () => void
  const barrierStarted = new Promise<void>((resolveStarted) => {
    resolveBarrierStarted = resolveStarted
  })
  let resolveBarrierFinished!: () => void
  const barrierResponseFinished = new Promise<void>((resolveFinished) => {
    resolveBarrierFinished = resolveFinished
  })
  let barrierResponse: ServerResponse | null = null
  const releaseBarrierCompletion = (): void => {
    const response = barrierResponse
    barrierResponse = null
    if (response && !response.writableEnded) {
      response.end(`${sseContent('屏障内完成')}data: [DONE]\n\n`)
    }
  }

  const server = createServer(async (request, response) => {
    if (request.method !== 'POST' || request.url !== '/v1/chat/completions') {
      sendJson(response, { error: 'not found' }, 404)
      return
    }
    try {
      const body = JSON.parse(await drainRequest(request)) as {
        model?: unknown
        messages?: Array<{ role?: string; content?: unknown }>
      }
      const messages = body.messages ?? []
      const lastUser = [...messages].reverse().find((message) => message.role === 'user')
      const userContent = typeof lastUser?.content === 'string' ? lastUser.content : ''
      const record: MockLlmRequest = {
        userContent,
        model: typeof body.model === 'string' ? body.model : '',
        messages,
        closed: false,
        completed: false
      }
      requests.push(record)
      if (userContent.includes('故障注入失败提问')) {
        response.writeHead(500, { 'Content-Type': 'application/json' })
        response.end(JSON.stringify({
          error: { message: '故障注入模拟 LLM 失败' }
        }))
        return
      }
      response.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive'
      })
      if (userContent.includes('故障注入取消')) {
        let sequence = 0
        let timer: ReturnType<typeof setInterval> | null = null
        const finish = (): void => {
          record.closed = true
          if (timer) clearInterval(timer)
          timer = null
        }
        response.once('close', finish)
        response.write(sseContent('部分回复'))
        timer = setInterval(() => {
          if (response.destroyed) {
            finish()
            return
          }
          sequence += 1
          if (sequence <= 30) {
            response.write(sseContent(`迟到片段${sequence}`))
          } else {
            response.end('data: [DONE]\n\n')
            finish()
          }
        }, 100)
        return
      }
      if (userContent.includes('写屏障')) {
        barrierResponse = response
        response.once('finish', () => {
          record.completed = true
          resolveBarrierFinished()
        })
        response.write(sseContent('屏障前片段'))
        resolveBarrierStarted()
        return
      }
      response.once('close', () => {
        record.closed = true
      })
      response.once('finish', () => {
        record.completed = true
      })
      response.end(`${sseContent('正常完成')}data: [DONE]\n\n`)
    } catch (error) {
      sendJson(
        response,
        { error: error instanceof Error ? error.message : String(error) },
        400
      )
    }
  })
  const port = await listen(server)
  return {
    url: `http://127.0.0.1:${port}/v1`,
    requests,
    barrierStarted,
    barrierResponseFinished,
    releaseBarrierCompletion,
    close: async () => {
      releaseBarrierCompletion()
      await closeServer(server)
    }
  }
}

async function createMockVoiceService(options: {
  port?: number
  holdFirstTranscription?: boolean
} = {}): Promise<{
  url: string
  stats: MockVoiceStats
  firstTranscribeStarted: Promise<void>
  releaseFirstTranscription(): void
  close(): Promise<void>
}> {
  const stats: MockVoiceStats = {
    exitRequests: 0,
    ttsProbes: 0,
    voiceLoadCommands: 0,
    transcribeCalls: 0,
    transcribeContentTypes: []
  }
  const holdFirstTranscription = options.holdFirstTranscription ?? true
  let resolveFirstStarted!: () => void
  const firstTranscribeStarted = new Promise<void>((resolveStarted) => {
    resolveFirstStarted = resolveStarted
  })
  let firstTranscriptionResponse: ServerResponse | null = null
  const releaseFirstTranscription = (): void => {
    const response = firstTranscriptionResponse
    firstTranscriptionResponse = null
    if (response) sendJson(response, { text: '旧代际结果' })
  }

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1')
    if (request.method === 'GET' && url.pathname === '/tts') {
      stats.ttsProbes += 1
      sendJson(response, { message: 'ref_audio_path is required' })
      return
    }
    if (
      request.method === 'GET'
      && (url.pathname === '/set_gpt_weights' || url.pathname === '/set_sovits_weights')
    ) {
      stats.voiceLoadCommands += 1
      sendJson(response, { ok: true })
      return
    }
    if (request.method === 'GET' && url.pathname === '/health') {
      sendJson(response, { ok: true })
      return
    }
    if (request.method === 'GET' && url.pathname === '/control') {
      stats.exitRequests += 1
      sendJson(response, { ok: true })
      return
    }
    if (request.method === 'POST' && url.pathname === '/transcribe') {
      await drainRequest(request)
      stats.transcribeCalls += 1
      stats.transcribeContentTypes.push(request.headers['content-type'] ?? '')
      if (stats.transcribeCalls === 1 && holdFirstTranscription) {
        firstTranscriptionResponse = response
        resolveFirstStarted()
        return
      }
      sendJson(response, {
        text: holdFirstTranscription ? '新代际结果' : '端口复用结果'
      })
      return
    }
    sendJson(response, { error: 'not found' }, 404)
  })
  const port = await listen(server, options.port)
  return {
    url: `http://127.0.0.1:${port}`,
    stats,
    firstTranscribeStarted,
    releaseFirstTranscription,
    close: async () => {
      releaseFirstTranscription()
      await closeServer(server)
    }
  }
}

async function createMockVoiceServiceOnPort(port: number): Promise<{
  url: string
  stats: MockVoiceStats
  close(): Promise<void>
}> {
  const deadline = Date.now() + 3_000
  let lastError: unknown = null
  while (Date.now() < deadline) {
    try {
      return await createMockVoiceService({
        port,
        holdFirstTranscription: false
      })
    } catch (error) {
      lastError = error
      await delay(100)
    }
  }
  throw new Error(`Timed out binding external voice service to reused port ${port}`, {
    cause: lastError
  })
}

async function createVoiceFixtures(
  gptSovitsDir: string,
  trainingAudioDir: string
): Promise<void> {
  const profile = buildVoiceCatalog({ gptSovitsDir, trainingAudioDir })['若叶睦']
  for (const path of [
    profile.gptWeightsPath,
    profile.sovitsWeightsPath,
    profile.referenceAudioPath
  ]) {
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, 'fault-injection-fixture', 'utf8')
  }
}

interface PythonRuntime {
  executable: string
  home: string
}

function resolvePythonRuntime(): PythonRuntime {
  const candidates: Array<{ command: string; prefix: string[] }> = [
    { command: 'python', prefix: [] },
    { command: 'py', prefix: ['-3'] }
  ]
  for (const candidate of candidates) {
    const result = spawnSync(
      candidate.command,
      [
        ...candidate.prefix,
        '-c',
        'import sys; print(sys.executable)'
      ],
      { encoding: 'utf8', windowsHide: true }
    )
    const executable = result.stdout?.trim()
    if (result.status === 0 && executable) {
      return { executable, home: dirname(executable) }
    }
  }
  throw new Error('A real Python interpreter is required for managed process fault injection')
}

async function createRealPythonRuntime(gptSovitsDir: string): Promise<PythonRuntime> {
  const runtime = resolvePythonRuntime()
  await mkdir(join(gptSovitsDir, 'runtime'), { recursive: true })
  await copyFile(runtime.executable, join(gptSovitsDir, 'runtime', 'python.exe'))
  return runtime
}

function pythonEnvironment(
  runtime: PythonRuntime,
  overrides: NodeJS.ProcessEnv = {}
): NodeJS.ProcessEnv {
  return {
    PYTHONHOME: runtime.home,
    PATH: `${runtime.home}${delimiter}${process.env['PATH'] ?? ''}`,
    ...overrides
  }
}

async function writeFakeTtsScript(gptSovitsDir: string, source: string): Promise<void> {
  await writeFile(join(gptSovitsDir, 'api_v2.py'), source, 'utf8')
}

async function writePythonStub(directory: string, name: string, source: string): Promise<void> {
  await mkdir(directory, { recursive: true })
  await writeFile(join(directory, name), source, 'utf8')
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

async function waitForPidFile(
  path: string,
  label: string,
  timeoutMs = ASYNC_CONDITION_TIMEOUT_MS
): Promise<number> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const pid = Number((await readFile(path, 'utf8')).trim())
      if (Number.isInteger(pid) && pid > 0) return pid
    } catch {
      // The Python process may not have created the PID file yet.
    }
    await delay(25)
  }
  throw new Error(`Timed out waiting for ${label} PID file`)
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await readFile(path)
    return true
  } catch {
    return false
  }
}

async function waitForProcessGone(
  pid: number,
  label: string,
  timeoutMs = 3_000
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (!isProcessAlive(pid)) return
    await delay(25)
  }
  throw new Error(`${label} Python process ${pid} was still alive after ${timeoutMs}ms`)
}

async function cleanupProcessQuietly(pid: number): Promise<void> {
  if (!isProcessAlive(pid)) return
  try {
    process.kill(pid)
  } catch {
    return
  }
  const deadline = Date.now() + 1_000
  while (Date.now() < deadline && isProcessAlive(pid)) await delay(25)
}

function hangingPythonSource(pidFile: string): string {
  return [
    'import os',
    'import time',
    `with open(${JSON.stringify(pidFile)}, "w", encoding="utf-8") as pid_file:`,
    '    pid_file.write(str(os.getpid()))',
    'while True:',
    '    time.sleep(10)',
    ''
  ].join('\n')
}

function ignoringControlServerSource(
  pidFile: string,
  honorControl = false
): string {
  return [
    'from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer',
    'from pathlib import Path',
    'from urllib.parse import urlparse',
    'import json',
    'import os',
    'import sys',
    'import time',
    '',
    `Path(${JSON.stringify(pidFile)}).write_text(str(os.getpid()), encoding="utf-8")`,
    'if "--port" in sys.argv:',
    '    port = int(sys.argv[sys.argv.index("--port") + 1])',
    'else:',
    '    port = int(sys.argv[sys.argv.index("-p") + 1])',
    '',
    'class Handler(BaseHTTPRequestHandler):',
    '    def send_json(self, payload, status=200):',
    '        body = json.dumps(payload).encode("utf-8")',
    '        self.send_response(status)',
    '        self.send_header("Content-Type", "application/json")',
    '        self.send_header("Content-Length", str(len(body)))',
    '        self.end_headers()',
    '        self.wfile.write(body)',
    '',
    '    def do_GET(self):',
    '        path = urlparse(self.path).path',
    '        if path == "/crash":',
    '            os._exit(9)',
    '        if path == "/control":',
    ...(honorControl
      ? [
          '            self.send_json({"ok": True})',
          '            self.wfile.flush()',
          '            os._exit(0)'
        ]
      : [
          '            time.sleep(60)',
          '            return'
        ]),
    '        if path == "/tts":',
    '            self.send_json({"message": "ref_audio_path is required"})',
    '            return',
    '        if path in ("/set_gpt_weights", "/set_sovits_weights"):',
    '            self.send_json({"ok": True})',
    '            return',
    '        if path == "/health":',
    '            self.send_json({"ok": True})',
    '            return',
    '        self.send_json({"error": "not found"}, 404)',
    '',
    '    def do_POST(self):',
    '        if urlparse(self.path).path == "/transcribe":',
    '            time.sleep(60)',
    '            return',
    '        self.send_json({"error": "not found"}, 404)',
    '',
    '    def log_message(self, _format, *_args):',
    '        pass',
    '',
    'ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()',
    ''
  ].join('\n')
}

async function runScenario(
  name: string,
  task: (userDataDir: string, launch: ScenarioLauncher) => Promise<string>
): Promise<string> {
  const userDataDir = await createTempUserData(`live2d-fault-${name}-`)
  const instances: ElectronInstance[] = []
  const launch: ScenarioLauncher = async (options = {}) => {
    const instance = await launchProductionElectron({
      userDataDir,
      env: options.env,
      startupTimeoutMs: options.startupTimeoutMs
    })
    instances.push(instance)
    return instance
  }

  let result = ''
  let failure: unknown = null
  try {
    result = await task(userDataDir, launch)
  } catch (error) {
    failure = error
  }

  let cleanupError: unknown = null
  for (const instance of instances) {
    try {
      await instance.close()
    } catch (error) {
      cleanupError = error
    }
    const { stdout, stderr } = instance.logs()
    if (failure) {
      if (stdout.trim()) console.error(`${name} stdout:\n${stdout.trim()}`)
      if (stderr.trim()) console.error(`${name} stderr:\n${stderr.trim()}`)
    }
  }
  try {
    await removeTempUserData(userDataDir)
  } catch (error) {
    cleanupError ??= error
  }

  if (failure) {
    const message = failure instanceof Error ? failure.message : String(failure)
    throw new Error(`${name}: ${message}`, { cause: failure })
  }
  if (cleanupError) throw cleanupError
  return result
}

async function injectMixedOwnerRecovery(
  userDataDir: string,
  launch: ScenarioLauncher,
  expectedModelCount: number
): Promise<string> {
  const config = baseConfig('mixed_owner')
  config.voice.selectedVoice = '千早爱音'
  config.currentCharacter = 'anon'
  config.currentModel = '037_casual-2023'
  await writeConfig(userDataDir, config)
  await writeFile(
    join(userDataDir, 'memory.json'),
    JSON.stringify({
      version: 2,
      characterId: 'mutsumi',
      entries: [
        { role: 'user', content: '旧角色故障注入消息', createdAt: 1, turnId: 'old-turn' },
        { role: 'assistant', content: '不应挂载到新角色', createdAt: 2, turnId: 'old-turn' }
      ]
    }, null, 2),
    'utf8'
  )

  const instance = await launch()
  const page = await instance.connectRenderer()
  const state = await instance.waitForRendererState(page, (candidate) => (
    isInteractiveRendererState(candidate)
    && candidate.modelButtonCount === expectedModelCount
    && candidate.currentModel === '037_casual-2023'
    && candidate.characterId === 'anon'
    && candidate.status.includes('聊天历史属于其他角色')
  ))
  const history = await evaluate<unknown[]>(page, 'window.api.getChatHistory()')
  expectCondition(history.length === 0, 'Mismatched history was not cleared from renderer view')

  const files = await readdir(userDataDir)
  const backups = files.filter((name) => name.startsWith('memory.json.other-character-'))
  expectCondition(backups.length === 1, `Expected one other-character backup, got ${backups.length}`)
  expectCondition(!files.includes('memory.json'), 'Mismatched memory.json should be renamed away')
  const persisted = JSON.parse(
    await readFile(join(userDataDir, 'config.json'), 'utf8')
  ) as { currentCharacter?: string; currentModel?: string }
  expectCondition(persisted.currentCharacter === 'anon', 'Persisted character should remain anon')
  expectCondition(
    persisted.currentModel === '037_casual-2023',
    'Persisted model should remain 037_casual-2023'
  )
  await instance.close()
  return `混合所有权启动恢复通过：${state.currentModel}，历史隔离为 ${backups[0]}`
}

async function injectConfigSchemaRecovery(
  userDataDir: string,
  launch: ScenarioLauncher,
  expectedModelCount: number
): Promise<string> {
  const configPath = join(userDataDir, 'config.json')
  const raw = JSON.stringify({
    llm: { baseUrl: 42 },
    voice: { enabled: 'invalid' },
    currentCharacter: 'anon',
    currentModel: '037_casual-2023'
  })
  await writeFile(configPath, raw, 'utf8')

  const instance = await launch()
  const page = await instance.connectRenderer()
  const recoveredState = await instance.waitForRendererState(page, (candidate) => (
    isInteractiveRendererState(candidate)
    && candidate.modelButtonCount === expectedModelCount
    && candidate.currentModel === 'casual'
    && candidate.characterId === 'mutsumi'
    && candidate.status.includes('配置文件损坏，已备份原文件并恢复为默认配置')
  ))

  const files = await readdir(userDataDir)
  const backups = files.filter((name) => name.startsWith('config.json.corrupt-'))
  expectCondition(backups.length === 1, `Expected one corrupt config backup, got ${backups.length}`)
  expectCondition(await readFile(join(userDataDir, backups[0]), 'utf8') === raw, 'Config backup content changed')
  expectCondition(!files.includes('config.json'), 'Corrupt config should remain absent until the next commit')

  const saved = await evaluate<{ currentModel?: string; model?: string } | null>(page, `(
    window.api.saveConfig(${JSON.stringify({
      baseUrl: 'http://127.0.0.1:1/v1',
      apiKey: '',
      model: 'recovered-config-model',
      temperature: 0.7,
      timeoutMs: 5000,
      maxHistory: 10
    })})
  )`)
  expectCondition(saved?.model === 'recovered-config-model', 'Saved config view did not update')
  expectCondition(saved?.currentModel === recoveredState.currentModel, 'Saved config changed current model')
  await waitForAsyncCondition(async () => {
    try {
      const persisted = JSON.parse(await readFile(configPath, 'utf8')) as {
        llm?: { baseUrl?: string; model?: string }
      }
      return persisted.llm?.baseUrl === 'http://127.0.0.1:1/v1'
        && persisted.llm?.model === 'recovered-config-model'
    } catch {
      return false
    }
  }, 'first valid config write after schema recovery')

  await instance.close()
  return `配置 schema 恢复通过：默认回退并保留 ${backups[0]}，后续保存重新生成有效配置`
}

async function injectRelationshipRootRecovery(
  userDataDir: string,
  launch: ScenarioLauncher,
  expectedModelCount: number
): Promise<string> {
  const relationshipsPath = join(userDataDir, 'relationships.json')
  const raw = JSON.stringify({ version: 1, characters: [] })
  await writeFile(relationshipsPath, raw, 'utf8')

  const instance = await launch()
  const page = await instance.connectRenderer()
  await instance.waitForRendererState(page, (state) => (
    isInteractiveRendererState(state)
    && state.modelButtonCount === expectedModelCount
    && state.status.includes('角色关系记忆损坏，已备份原文件并恢复为空记录')
  ))

  const files = await readdir(userDataDir)
  const backups = files.filter((name) => name.startsWith('relationships.json.corrupt-'))
  expectCondition(backups.length === 1, `Expected one root relationship backup, got ${backups.length}`)
  expectCondition(
    await readFile(join(userDataDir, backups[0]), 'utf8') === raw,
    'Root relationship backup content changed'
  )
  expectCondition(
    !files.includes('relationships.json'),
    'Corrupt root relationship file should be renamed away until the next commit'
  )

  await instance.close()
  return `关系记忆根 schema 恢复通过：隔离为 ${backups[0]} 并显示恢复提示`
}

async function injectRelationshipRecordRecovery(
  userDataDir: string,
  launch: ScenarioLauncher,
  expectedModelCount: number
): Promise<string> {
  const mock = await createMockLlmServer()
  try {
    const relationshipsPath = join(userDataDir, 'relationships.json')
    const raw = JSON.stringify({
      version: 1,
      characters: {
        mutsumi: {
          completedTurns: -1,
          completedRequestIds: [],
          likes: [],
          dislikes: [],
          notes: [],
          updatedAt: 0
        },
        anon: {
          completedTurns: 3,
          completedRequestIds: ['relationship-before'],
          preferredName: '制作人',
          likes: ['故障恢复保留的喜好'],
          dislikes: ['吵闹'],
          notes: ['保留的关系备注'],
          updatedAt: 10
        }
      }
    }, null, 2)
    await writeFile(relationshipsPath, raw, 'utf8')
    const config = baseConfig('relationship_record_recovery')
    config.currentCharacter = 'anon'
    config.voice.selectedVoice = '千早爱音'
    config.currentModel = '037_casual-2023'
    config.llm.baseUrl = mock.url
    config.llm.model = 'fault-mock'
    await writeConfig(userDataDir, config)

    const instance = await launch()
    const page = await instance.connectRenderer()
    await instance.waitForRendererState(page, (state) => (
      isInteractiveRendererState(state)
      && state.modelButtonCount === expectedModelCount
      && state.currentModel === '037_casual-2023'
      && state.characterId === 'anon'
      && state.status.includes('角色关系记忆损坏（若叶睦）')
    ))

    const files = await readdir(userDataDir)
    const backups = files.filter((name) => name.startsWith('relationships.json.corrupt-'))
    expectCondition(backups.length === 1, `Expected one record relationship backup, got ${backups.length}`)
    expectCondition(await readFile(relationshipsPath, 'utf8') === raw, 'Invalid record should remain until the next commit')
    expectCondition(
      await readFile(join(userDataDir, backups[0]), 'utf8') === raw,
      'Record relationship backup content changed'
    )

    await installRendererEventCapture(page)
    await evaluate<boolean>(page, `(() => {
      window.api.sendChatMessage('relationship-recovery', '关系恢复后的正常提问')
      return true
    })()`)
    await waitForEvent(
      page,
      instance,
      (event) => event.type === 'chat:complete' && event.payload?.requestId === 'relationship-recovery',
      'relationship recovery chat completion'
    )

    const request = mock.requests[0]
    expectCondition(request, 'Expected one mock LLM request after relationship recovery')
    const systemMessage = request.messages.find((message) => message.role === 'system')
    const systemText = typeof systemMessage?.content === 'string'
      ? systemMessage.content
      : ''
    expectCondition(systemText.includes('制作人'), 'Valid sibling preferredName was not used')
    expectCondition(
      systemText.includes('故障恢复保留的喜好'),
      'Valid sibling likes were not used'
    )
    expectCondition(systemText.includes('保留的关系备注'), 'Valid sibling notes were not used')

    await waitForAsyncCondition(async () => {
      try {
        const persisted = JSON.parse(await readFile(relationshipsPath, 'utf8')) as {
          characters?: Record<string, {
            completedTurns?: unknown
            completedRequestIds?: unknown
          }>
        }
        const mutsumi = persisted.characters?.mutsumi
        const anon = persisted.characters?.anon
        return mutsumi?.completedTurns === 0
          && Array.isArray(mutsumi.completedRequestIds)
          && mutsumi.completedRequestIds.length === 0
          && anon?.completedTurns === 4
          && Array.isArray(anon.completedRequestIds)
          && anon.completedRequestIds.includes('relationship-before')
          && anon.completedRequestIds.includes('relationship-recovery')
      } catch {
        return false
      }
    }, 'normalized relationship file writeback')
    expectCondition(
      await readFile(join(userDataDir, backups[0]), 'utf8') === raw,
      'Original record backup was modified during writeback'
    )

    await instance.close()
    return `关系单角色 schema 恢复通过：保留爱音关系事实，重置若叶睦并写回 ${backups[0]}`
  } finally {
    await mock.close()
  }
}

async function injectChatRestartContextIsolation(
  userDataDir: string,
  launch: ScenarioLauncher,
  expectedModelCount: number
): Promise<string> {
  const mock = await createMockLlmServer()
  try {
    const config = baseConfig('chat_restart_context')
    config.llm.baseUrl = mock.url
    config.llm.model = 'fault-mock'
    await writeConfig(userDataDir, config)

    const first = await launch()
    const firstPage = await first.connectRenderer()
    await first.waitForRendererState(firstPage, (state) => (
      isInteractiveRendererState(state) && state.modelButtonCount === expectedModelCount
    ))
    await installRendererEventCapture(firstPage)
    await evaluate<boolean>(firstPage, `(() => {
      window.api.sendChatMessage('restart-ok', '跨重启成功提问')
      return true
    })()`)
    await waitForEvent(
      firstPage,
      first,
      (event) => event.type === 'chat:complete' && event.payload?.requestId === 'restart-ok',
      'pre-restart successful turn'
    )
    await waitForHistoryLength(firstPage, 2)
    await waitForMockState(
      () => Boolean(mock.requests[0]?.completed),
      'pre-restart mock response completion'
    )
    await delay(100)
    await evaluate<boolean>(firstPage, `(() => {
      window.api.sendChatMessage('restart-fail', '故障注入失败提问')
      return true
    })()`)
    const failedRequestEvent = await waitForEvent(
      firstPage,
      first,
      (event) => event.type === 'chat:error' && event.payload?.requestId === 'restart-fail',
      'pre-restart failed user message'
    )
    expectCondition(
      mock.requests.length === 2
        && mock.requests[1]?.userContent === '故障注入失败提问',
      `Failed prompt did not reach the mock LLM: ${failedRequestEvent.payload?.message ?? 'unknown error'}`
    )

    const memoryPath = join(userDataDir, 'memory.json')
    let lastMemory = 'missing'
    try {
      await waitForAsyncCondition(async () => {
        try {
          lastMemory = await readFile(memoryPath, 'utf8')
          const memory = JSON.parse(lastMemory) as { entries?: unknown[] }
          return memory.entries?.length === 3
        } catch {
          return false
        }
      }, 'failed and completed entries persisted before restart')
    } catch (error) {
      throw new Error(
        `Pre-restart memory entries were incomplete; memory=${lastMemory}`,
        { cause: error }
      )
    }
    await first.close()

    const second = await launch()
    const secondPage = await second.connectRenderer()
    await second.waitForRendererState(secondPage, (state) => (
      isInteractiveRendererState(state) && state.modelButtonCount === expectedModelCount
    ))
    await waitForHistoryLength(secondPage, 3)
    await waitForAsyncCondition(async () => {
      const visible = await evaluate<string[]>(secondPage, `(
        Array.from(
          document.querySelectorAll('#chat-messages .chat-content'),
          (node) => node.textContent ?? ''
        )
      )`)
      return visible.length === 3
        && visible[0] === '跨重启成功提问'
        && visible[1] === '正常完成'
        && visible[2] === '故障注入失败提问'
    }, 'restored chat DOM display')

    await installRendererEventCapture(secondPage)
    await evaluate<boolean>(secondPage, `(() => {
      window.api.sendChatMessage('restart-context', '重启后的上下文检查')
      return true
    })()`)
    await waitForEvent(
      secondPage,
      second,
      (event) => event.type === 'chat:complete' && event.payload?.requestId === 'restart-context',
      'post-restart context chat completion'
    )

    const contextRequest = mock.requests[2]
    expectCondition(contextRequest, 'Expected the third mock LLM request after restart')
    const payloadText = JSON.stringify(contextRequest.messages)
    expectCondition(
      payloadText.includes('跨重启成功提问') && payloadText.includes('正常完成'),
      'Successful pre-restart turn was missing from the next LLM payload'
    )
    expectCondition(
      payloadText.includes('重启后的上下文检查'),
      'Current post-restart prompt was missing from the LLM payload'
    )
    expectCondition(
      !payloadText.includes('故障注入失败提问'),
      'Failed pre-restart prompt leaked into the next LLM payload'
    )

    await second.close()
    return '聊天跨重启隔离通过：失败提问仍显示，只有完整成功回合进入后续 LLM 上下文'
  } finally {
    await mock.close()
  }
}

async function injectModelFallbackThroughRealElectron(
  userDataDir: string,
  launch: ScenarioLauncher,
  expectedModelCount: number
): Promise<string> {
  const config = baseConfig('model_fallback')
  config.currentCharacter = 'mutsumi'
  config.currentModel = 'event'
  await writeConfig(userDataDir, config)
  await writeFile(
    join(userDataDir, 'memory.json'),
    JSON.stringify({
      version: 2,
      characterId: 'mutsumi',
      entries: [
        {
          role: 'user',
          content: '同族回退保留的提问',
          createdAt: 1,
          turnId: 'fallback-turn'
        },
        {
          role: 'assistant',
          content: '同族回退保留的回复',
          createdAt: 2,
          turnId: 'fallback-turn'
        }
      ]
    }, null, 2),
    'utf8'
  )

  const instance = await launch()
  const page = await instance.connectRenderer()
  await instance.waitForRendererState(page, (state) => (
    isInteractiveRendererState(state)
    && state.modelButtonCount === expectedModelCount
    && state.currentModel === 'event'
  ))

  await page.send('Network.enable')
  await page.send('Network.setCacheDisabled', { cacheDisabled: true })
  await page.send('Network.setBlockedURLs', {
    urls: ['*models/event/model.json']
  })
  await page.send('Page.reload', { ignoreCache: true })

  const fallbackState = await instance.waitForRendererState(page, (state) => (
    isInteractiveRendererState(state)
    && state.modelButtonCount === expectedModelCount
    && state.currentModel === 'casual'
    && state.characterId === 'mutsumi'
    && state.status.includes('偏好模型加载失败，已回退为 casual')
  ))
  await waitForHistoryLength(page, 2)
  await waitForAsyncCondition(async () => {
    const visible = await evaluate<string[]>(page, `(
      Array.from(
        document.querySelectorAll('#chat-messages .chat-content'),
        (node) => node.textContent ?? ''
      )
    )`)
    return visible.length === 2
      && visible[0] === '同族回退保留的提问'
      && visible[1] === '同族回退保留的回复'
  }, 'chat history retained after real Electron model fallback')

  const persisted = JSON.parse(
    await readFile(join(userDataDir, 'config.json'), 'utf8')
  ) as { currentCharacter?: string; currentModel?: string }
  expectCondition(
    persisted.currentCharacter === 'mutsumi' && persisted.currentModel === 'casual',
    `Unexpected persisted fallback config: ${JSON.stringify(persisted)}`
  )

  await instance.close()
  return `模型请求失败同族回退通过：${fallbackState.currentModel} 已提交且保留同角色聊天历史`
}

async function injectChatCancellation(
  userDataDir: string,
  launch: ScenarioLauncher,
  expectedModelCount: number
): Promise<string> {
  const mock = await createMockLlmServer()
  try {
    const config = baseConfig('chat_cancel')
    config.llm.baseUrl = mock.url
    config.llm.model = 'fault-mock'
    config.llm.timeoutMs = 8000
    await writeConfig(userDataDir, config)

    const instance = await launch()
    const page = await instance.connectRenderer()
    await instance.waitForRendererState(page, (state) => (
      isInteractiveRendererState(state) && state.modelButtonCount === expectedModelCount
    ))
    await installRendererEventCapture(page)

    await evaluate<boolean>(page, `(() => {
      window.api.sendChatMessage('cancel-old', '故障注入取消请求')
      return true
    })()`)
    await waitForEvent(
      page,
      instance,
      (event) => event.type === 'chat:delta' && event.payload?.requestId === 'cancel-old',
      'slow chat delta'
    )

    await evaluate<boolean>(page, `(() => {
      window.api.clearChat('clear-old')
      return true
    })()`)
    await waitForEvent(
      page,
      instance,
      (event) => event.type === 'chat:cancelled' && event.payload?.requestId === 'cancel-old',
      'chat cancellation terminal event'
    )
    await waitForEvent(
      page,
      instance,
      (event) => event.type === 'chat:clear' && event.payload?.requestId === 'clear-old',
      'chat clear completion'
    )
    await delay(500)

    const eventsAfterCancel = await readEvents(page)
    expectCondition(
      !eventsAfterCancel.some((event) => (
        event.payload?.requestId === 'cancel-old'
        && (event.type === 'chat:complete' || event.type === 'chat:error')
      )),
      'Cancelled chat emitted a late complete or error event'
    )
    expectCondition(
      eventsAfterCancel.filter((event) => (
        event.type === 'chat:cancelled' && event.payload?.requestId === 'cancel-old'
      )).length === 1,
      'Cancelled chat should emit exactly one cancelled terminal event'
    )
    const slowRequest = mock.requests[0]
    expectCondition(slowRequest, 'Expected one slow mock LLM request')
    await waitForMockState(() => slowRequest.closed, 'cancelled LLM response close')
    const clearedHistory = await evaluate<unknown[]>(page, 'window.api.getChatHistory()')
    expectCondition(clearedHistory.length === 0, 'Chat history should be empty after clear')

    await evaluate<boolean>(page, `(() => {
      window.api.sendChatMessage('after-clear', '清除后的正常消息')
      return true
    })()`)
    await waitForEvent(
      page,
      instance,
      (event) => event.type === 'chat:complete' && event.payload?.requestId === 'after-clear',
      'post-cancel normal completion'
    )
    const restoredHistory = await evaluate<unknown[]>(page, 'window.api.getChatHistory()')
    expectCondition(restoredHistory.length === 2, 'Post-cancel chat should restore one complete turn')
    expectCondition(mock.requests.length === 2, 'Expected two total mock LLM requests')
    const secondPayload = JSON.stringify(mock.requests[1].messages)
    expectCondition(
      !secondPayload.includes('故障注入取消请求'),
      'Cleared cancelled prompt leaked into the next LLM payload'
    )
    await instance.close()
    return '聊天取消通过：SSE 连接中止、仅一个 cancelled 终态、清空后新回合可继续'
  } finally {
    await mock.close()
  }
}

async function prepareBarrierConfig(
  userDataDir: string,
  mockUrl: string,
  suffix: string
): Promise<void> {
  const config = baseConfig(suffix)
  config.llm.baseUrl = mockUrl
  config.llm.model = 'fault-mock-before'
  config.llm.timeoutMs = 8000
  config.voice.whisperModel = 'w'.repeat(WRITE_BARRIER_FIELD_SIZE)
  await writeConfig(userDataDir, config)
}

async function startHeldBarrierReply(
  page: CdpClient,
  instance: ElectronInstance,
  mock: Awaited<ReturnType<typeof createMockLlmServer>>,
  requestId: string,
  prompt: string
): Promise<void> {
  await evaluate<boolean>(page, `(() => {
    window.api.sendChatMessage(${JSON.stringify(requestId)}, ${JSON.stringify(prompt)})
    return true
  })()`)
  await withTimeout(
    mock.barrierStarted,
    MOCK_REQUEST_TIMEOUT_MS,
    'Timed out waiting for held barrier LLM request'
  )
  await waitForEvent(
    page,
    instance,
    (event) => event.type === 'chat:delta' && event.payload?.requestId === requestId,
    'held barrier reply delta'
  )
}

async function proveCompletionInsideBarrier(
  userDataDir: string,
  page: CdpClient,
  mock: Awaited<ReturnType<typeof createMockLlmServer>>
): Promise<void> {
  const tempFile = await waitForConfigTempFile(userDataDir)
  mock.releaseBarrierCompletion()
  await withTimeout(
    mock.barrierResponseFinished,
    MOCK_REQUEST_TIMEOUT_MS,
    'Timed out waiting for held barrier LLM response to finish'
  )
  const stateAtCompletion = await readConfigSaveState(page)
  const tempFilesAtCompletion = await configTempFiles(userDataDir)
  expectCondition(
    !stateAtCompletion.settled,
    'Config save settled before the held LLM response completed'
  )
  expectCondition(
    tempFilesAtCompletion.includes(tempFile),
    'Atomic config temp file disappeared before the held LLM response completed'
  )
}

async function injectWriteBarrierSuccess(
  userDataDir: string,
  launch: ScenarioLauncher,
  expectedModelCount: number
): Promise<string> {
  const mock = await createMockLlmServer()
  try {
    await prepareBarrierConfig(userDataDir, mock.url, 'barrier_success')
    const instance = await launch()
    const page = await instance.connectRenderer()
    await instance.waitForRendererState(page, (state) => (
      isInteractiveRendererState(state) && state.modelButtonCount === expectedModelCount
    ))
    await installRendererEventCapture(page)
    await startHeldBarrierReply(page, instance, mock, 'barrier-ok', '写屏障竞态')

    await startConfigSave(page, {
      baseUrl: mock.url,
      apiKey: '',
      model: 'fault-mock-after',
      temperature: 0.25,
      timeoutMs: 8000,
      maxHistory: 20
    })
    await proveCompletionInsideBarrier(userDataDir, page, mock)

    const saveState = await waitForConfigSaveSettled(page)
    expectCondition(saveState.ok, `Barrier config save failed: ${saveState.error ?? 'unknown'}`)
    expectCondition(saveState.model === 'fault-mock-after', 'Saved model mismatch')
    expectCondition(saveState.temperature === 0.25, 'Saved temperature mismatch')
    await waitForEvent(
      page,
      instance,
      (event) => event.type === 'chat:cancelled' && event.payload?.requestId === 'barrier-ok',
      'barrier success cancelled terminal event'
    )
    await delay(200)

    const eventsAfterSave = await readEvents(page)
    expectCondition(
      !eventsAfterSave.some((event) => (
        event.payload?.requestId === 'barrier-ok'
        && (event.type === 'chat:complete' || event.type === 'chat:error')
      )),
      'Successful write barrier leaked a complete or error event'
    )
    expectCondition(
      eventsAfterSave.filter((event) => (
        event.type === 'chat:cancelled' && event.payload?.requestId === 'barrier-ok'
      )).length === 1,
      'Successful write barrier should emit exactly one cancelled event'
    )
    expectCondition(mock.requests[0]?.completed, 'Held mock reply did not complete normally')
    expectCondition(
      (await configTempFiles(userDataDir)).length === 0,
      'Atomic config temp file remained after successful save'
    )
    const historyAfterBarrier = await evaluate<Array<{ role: string; content: string }>>(
      page,
      'window.api.getChatHistory()'
    )
    expectCondition(
      !historyAfterBarrier.some((entry) => (
        entry.role === 'assistant' && entry.content.includes('屏障内完成')
      )),
      'Successful write barrier persisted a buffered assistant completion'
    )

    await evaluate<boolean>(page, `(() => {
      window.api.sendChatMessage('after-barrier', '屏障后的新消息')
      return true
    })()`)
    await waitForEvent(
      page,
      instance,
      (event) => event.type === 'chat:complete' && event.payload?.requestId === 'after-barrier',
      'post-barrier normal completion'
    )
    expectCondition(mock.requests.length === 2, 'Expected two total requests in barrier success scenario')
    expectCondition(
      mock.requests[1]?.model === 'fault-mock-after',
      'Committed LLM model was not used by the next request'
    )
    expectCondition(
      !JSON.stringify(mock.requests[1]?.messages).includes('写屏障竞态'),
      'Successful barrier discarded turn leaked into the next Provider payload'
    )
    await instance.close()
    return '写屏障成功路径通过：真实临时写入期间完成被丢弃，只发 cancelled，后续使用已提交配置'
  } finally {
    await mock.close()
  }
}

async function injectWriteBarrierFailure(
  userDataDir: string,
  launch: ScenarioLauncher,
  expectedModelCount: number
): Promise<string> {
  const mock = await createMockLlmServer()
  try {
    await prepareBarrierConfig(userDataDir, mock.url, 'barrier_failure')
    const instance = await launch()
    const page = await instance.connectRenderer()
    await instance.waitForRendererState(page, (state) => (
      isInteractiveRendererState(state) && state.modelButtonCount === expectedModelCount
    ))
    await installRendererEventCapture(page)

    const configPath = join(userDataDir, 'config.json')
    await rm(configPath, { force: true })
    await mkdir(configPath)
    await startHeldBarrierReply(
      page,
      instance,
      mock,
      'barrier-fail',
      '写屏障失败竞态'
    )

    await startConfigSave(page, {
      baseUrl: mock.url,
      apiKey: '',
      model: 'fault-mock-should-not-commit',
      temperature: 0.35,
      timeoutMs: 8000,
      maxHistory: 20
    })
    await proveCompletionInsideBarrier(userDataDir, page, mock)

    const saveState = await waitForConfigSaveSettled(page)
    expectCondition(!saveState.ok, 'Expected injected config rename failure to reject save')
    expectCondition(Boolean(saveState.error), 'Failed config save did not expose an error')
    const completeEvent = await waitForEvent(
      page,
      instance,
      (event) => event.type === 'chat:complete' && event.payload?.requestId === 'barrier-fail',
      'failed barrier replayed complete event'
    )
    expectCondition(
      completeEvent.payload?.message === '屏障前片段屏障内完成',
      `Failed barrier replayed the wrong assistant completion: ${completeEvent.payload?.message ?? ''}`
    )
    await delay(200)
    const eventsAfterFailure = await readEvents(page)
    expectCondition(
      !eventsAfterFailure.some((event) => (
        event.type === 'chat:cancelled' && event.payload?.requestId === 'barrier-fail'
      )),
      'Failed write barrier incorrectly emitted cancelled'
    )
    await waitForHistoryLength(page, 2)
    const configView = await evaluate<{ model?: string }>(page, 'window.api.getConfig()')
    expectCondition(
      configView.model === 'fault-mock-before',
      'Failed config commit changed the authoritative model view'
    )

    await evaluate<boolean>(page, `(() => {
      window.api.sendChatMessage('after-failed-barrier', '失败屏障后的新消息')
      return true
    })()`)
    await waitForEvent(
      page,
      instance,
      (event) => (
        event.type === 'chat:complete'
        && event.payload?.requestId === 'after-failed-barrier'
      ),
      'post-failed-barrier normal completion'
    )
    expectCondition(mock.requests.length === 2, 'Expected two total requests in barrier failure scenario')
    expectCondition(
      mock.requests[1]?.model === 'fault-mock-before',
      'Rejected config update changed the next Provider model'
    )
    const secondPayload = JSON.stringify(mock.requests[1]?.messages)
    expectCondition(
      secondPayload.includes('写屏障失败竞态')
      && secondPayload.includes('屏障内完成'),
      'Failed barrier did not preserve the completed turn in conversation context'
    )
    await waitForHistoryLength(page, 4)
    await instance.close()
    return '写屏障失败路径通过：真实 rename 失败后缓冲 complete 放行，回合保留且未提交配置不生效'
  } finally {
    await mock.close()
  }
}

async function injectSpeechEpochAndExternalServices(
  userDataDir: string,
  launch: ScenarioLauncher,
  expectedModelCount: number
): Promise<string> {
  const mock = await createMockVoiceService()
  try {
    const gptSovitsDir = join(userDataDir, 'fake-gpt')
    const trainingAudioDir = join(userDataDir, 'fake-audio')
    await createVoiceFixtures(gptSovitsDir, trainingAudioDir)
    const config = baseConfig('speech_epoch')
    config.voice.enabled = false
    config.voice.selectedVoice = '若叶睦'
    config.voice.ttsEndpoint = mock.url
    config.voice.sttEndpoint = mock.url
    config.voice.gptSovitsDir = gptSovitsDir
    config.voice.trainingAudioDir = trainingAudioDir
    config.voice.startupTimeoutMs = 5000
    config.voice.sttTimeoutMs = 5000
    config.voice.sttTranscriptionTimeoutMs = 5000
    await writeConfig(userDataDir, config)

    const instance = await launch()
    const page = await instance.connectRenderer()
    await instance.waitForRendererState(page, (state) => (
      isInteractiveRendererState(state) && state.modelButtonCount === expectedModelCount
    ))
    await installRendererEventCapture(page)

    await evaluate<boolean>(page, `(() => {
      window.api.setVoiceEnabled('voice-enable', true)
      return true
    })()`)
    await waitForEvent(
      page,
      instance,
      (event) => (
        event.type === 'voice:state'
        && event.payload?.requestId === 'voice-enable'
        && event.payload?.state?.runtimeState === 'idle'
      ),
      'external TTS enable idle'
    )
    await evaluate<boolean>(page, `(() => {
      window.api.setVoiceEnabled('voice-disable', false)
      return true
    })()`)
    await waitForEvent(
      page,
      instance,
      (event) => (
        event.type === 'voice:state'
        && event.payload?.requestId === 'voice-disable'
        && event.payload?.state?.runtimeState === 'off'
      ),
      'external TTS disable off'
    )
    expectCondition(
      mock.stats.ttsProbes >= 1,
      'External TTS probe was not exercised'
    )
    expectCondition(
      mock.stats.voiceLoadCommands === 2,
      `Expected two external TTS voice load commands, got ${mock.stats.voiceLoadCommands}`
    )
    expectCondition(
      mock.stats.exitRequests === 0,
      'Disabling TTS sent exit to an external service'
    )

    await evaluate<boolean>(page, `(() => {
      window.api.transcribeAudio('stt-old', new Uint8Array([1, 2, 3, 4]))
      return true
    })()`)
    await withTimeout(
      mock.firstTranscribeStarted,
      MOCK_REQUEST_TIMEOUT_MS,
      'Timed out waiting for first external STT transcription'
    )
    await evaluate<boolean>(page, `(() => {
      window.api.clearChat('clear-before-stt-release')
      return true
    })()`)
    await waitForEvent(
      page,
      instance,
      (event) => (
        event.type === 'chat:clear'
        && event.payload?.requestId === 'clear-before-stt-release'
      ),
      'clear before releasing old STT result'
    )
    mock.releaseFirstTranscription()
    await waitForEvent(
      page,
      instance,
      (event) => (
        event.type === 'stt:state'
        && event.payload?.requestId === 'stt-old'
        && event.payload?.state?.runtimeState === 'idle'
      ),
      'first STT request finish'
    )
    await delay(300)
    const afterOldResult = await readEvents(page)
    expectCondition(
      !afterOldResult.some((event) => (
        event.type === 'stt:result' && event.payload?.requestId === 'stt-old'
      )),
      'Old STT epoch result was delivered to renderer'
    )

    await evaluate<boolean>(page, `(() => {
      window.api.transcribeAudio('stt-new', new Uint8Array([5, 6, 7, 8]))
      return true
    })()`)
    const newResult = await waitForEvent(
      page,
      instance,
      (event) => event.type === 'stt:result' && event.payload?.requestId === 'stt-new',
      'current STT epoch result'
    )
    expectCondition(newResult.payload?.text === '新代际结果', 'Current STT result text mismatch')
    expectCondition(
      mock.stats.transcribeCalls === 2,
      `Expected two external STT calls, got ${mock.stats.transcribeCalls}`
    )
    expectCondition(
      mock.stats.transcribeContentTypes.every((type) => type.startsWith('multipart/form-data')),
      'STT request did not use multipart/form-data'
    )
    expectCondition(
      mock.stats.exitRequests === 0,
      'STT flow sent exit to an external service'
    )

    await instance.close()
    const health = await fetch(`${mock.url}/health`, {
      signal: AbortSignal.timeout(2_000)
    })
    expectCondition(health.ok, 'External voice service was unavailable after Electron exit')
    return '语音代际通过：旧 STT 结果丢弃、新结果送达、外部 TTS/STT 未被停用或退出误杀'
  } finally {
    await mock.close()
  }
}

async function injectManagedProcessEarlyExit(
  userDataDir: string,
  launch: ScenarioLauncher,
  expectedModelCount: number
): Promise<string> {
  expectCondition(process.platform === 'win32', 'Managed process fault injection requires Windows')
  const gptSovitsDir = join(userDataDir, 'fake-gpt')
  const trainingAudioDir = join(userDataDir, 'fake-audio')
  await createVoiceFixtures(gptSovitsDir, trainingAudioDir)
  const runtime = await createRealPythonRuntime(gptSovitsDir)
  await writeFakeTtsScript(
    gptSovitsDir,
    [
      'import sys',
      'sys.stderr.write("injected GPT-SoVITS python early exit\\n")',
      'sys.stderr.flush()',
      'raise SystemExit(2)',
      ''
    ].join('\n')
  )
  const stubDirectory = join(userDataDir, 'python-stubs')
  await writePythonStub(
    stubDirectory,
    'torch.py',
    [
      'import sys',
      'sys.stderr.write("injected torch import early exit\\n")',
      'sys.stderr.flush()',
      'raise SystemExit(2)',
      ''
    ].join('\n')
  )
  const ttsPort = await allocatePort()
  const sttPort = await allocatePort()
  const config = baseConfig('managed_exit')
  config.voice.enabled = false
  config.voice.selectedVoice = '若叶睦'
  config.voice.ttsEndpoint = `http://127.0.0.1:${ttsPort}`
  config.voice.sttEndpoint = `http://127.0.0.1:${sttPort}`
  config.voice.gptSovitsDir = gptSovitsDir
  config.voice.trainingAudioDir = trainingAudioDir
  config.voice.startupTimeoutMs = 5000
  config.voice.sttTimeoutMs = 5000
  config.voice.sttTranscriptionTimeoutMs = 5000
  await writeConfig(userDataDir, config)

  const instance = await launch({
    env: pythonEnvironment(runtime, { PYTHONPATH: stubDirectory })
  })
  const page = await instance.connectRenderer()
  await instance.waitForRendererState(page, (state) => (
    isInteractiveRendererState(state) && state.modelButtonCount === expectedModelCount
  ))
  await installRendererEventCapture(page)

  const ttsStartedAt = Date.now()
  await evaluate<boolean>(page, `(() => {
    window.api.setVoiceEnabled('tts-early-exit', true)
    return true
  })()`)
  const ttsError = await waitForEvent(
    page,
    instance,
    (event) => (
      event.type === 'voice:state'
      && event.payload?.requestId === 'tts-early-exit'
      && event.payload?.state?.runtimeState === 'error'
    ),
    'managed TTS early exit error'
  )
  const ttsElapsedMs = Date.now() - ttsStartedAt
  expectCondition(
    (ttsError.payload?.state?.message ?? '').includes('GPT-SoVITS 启动失败'),
    `Unexpected TTS early-exit message: ${ttsError.payload?.state?.message ?? ''}`
  )

  const sttStartedAt = Date.now()
  await evaluate<boolean>(page, `(() => {
    window.api.transcribeAudio('stt-early-exit', new Uint8Array([9, 8, 7, 6]))
    return true
  })()`)
  const sttError = await waitForEvent(
    page,
    instance,
    (event) => (
      event.type === 'stt:state'
      && event.payload?.requestId === 'stt-early-exit'
      && event.payload?.state?.runtimeState === 'error'
    ),
    'managed STT early exit error'
  )
  const sttElapsedMs = Date.now() - sttStartedAt
  expectCondition(
    (sttError.payload?.state?.message ?? '').includes('语音识别服务启动失败'),
    `Unexpected STT early-exit message: ${sttError.payload?.state?.message ?? ''}`
  )
  await instance.close()
  return (
    `真实 Python 子进程提前退出通过：TTS ${ttsElapsedMs}ms、STT ${sttElapsedMs}ms `
    + '内进入 error，未等待完整启动超时'
  )
}

async function injectManagedProcessStartupTermination(
  userDataDir: string,
  launch: ScenarioLauncher,
  expectedModelCount: number
): Promise<string> {
  expectCondition(
    process.platform === 'win32',
    'Managed process startup termination fault injection requires Windows'
  )
  const gptSovitsDir = join(userDataDir, 'fake-gpt')
  const trainingAudioDir = join(userDataDir, 'fake-audio')
  await createVoiceFixtures(gptSovitsDir, trainingAudioDir)
  const runtime = await createRealPythonRuntime(gptSovitsDir)
  const ttsPidFile = join(gptSovitsDir, 'tts-runtime.pid')
  const sttPidFile = join(userDataDir, 'stt-runtime.pid')
  await writeFakeTtsScript(gptSovitsDir, hangingPythonSource(ttsPidFile))
  const stubDirectory = join(userDataDir, 'python-stubs')
  await writePythonStub(
    stubDirectory,
    'torch.py',
    hangingPythonSource(sttPidFile)
  )
  const ttsPort = await allocatePort()
  const sttPort = await allocatePort()
  const config = baseConfig('managed_startup_termination')
  config.voice.enabled = false
  config.voice.selectedVoice = '若叶睦'
  config.voice.ttsEndpoint = `http://127.0.0.1:${ttsPort}`
  config.voice.sttEndpoint = `http://127.0.0.1:${sttPort}`
  config.voice.gptSovitsDir = gptSovitsDir
  config.voice.trainingAudioDir = trainingAudioDir
  const startupTerminationTimeoutMs = 10_000
  const startupTerminationGraceMs = 3_000
  config.voice.startupTimeoutMs = startupTerminationTimeoutMs
  config.voice.sttTimeoutMs = startupTerminationTimeoutMs
  config.voice.sttTranscriptionTimeoutMs = 5_000
  await writeConfig(userDataDir, config)

  const instance = await launch({
    env: pythonEnvironment(runtime, { PYTHONPATH: stubDirectory })
  })
  const page = await instance.connectRenderer()
  await instance.waitForRendererState(page, (state) => (
    isInteractiveRendererState(state) && state.modelButtonCount === expectedModelCount
  ))
  await installRendererEventCapture(page)

  const spawnedPids = new Set<number>()
  try {
    await rm(ttsPidFile, { force: true })
    await evaluate<boolean>(page, `(() => {
      window.api.setVoiceEnabled('tts-startup-cancel', true)
      return true
    })()`)
    const canceledTtsPid = await waitForPidFile(
      ttsPidFile,
      'TTS startup cancellation',
      startupTerminationTimeoutMs + 2_000
    )
    spawnedPids.add(canceledTtsPid)
    expectCondition(
      isProcessAlive(canceledTtsPid),
      `TTS startup cancellation process ${canceledTtsPid} exited before disable`
    )

    const cancelStartedAt = Date.now()
    await evaluate<boolean>(page, `(() => {
      window.api.setVoiceEnabled('tts-startup-disabled', false)
      return true
    })()`)
    await waitForEvent(
      page,
      instance,
      (event) => (
        event.type === 'voice:state'
        && event.payload?.requestId === 'tts-startup-disabled'
        && event.payload?.state?.runtimeState === 'off'
      ),
      'TTS startup disable to reach off'
    )
    const cancelOffMs = Date.now() - cancelStartedAt
    await waitForProcessGone(canceledTtsPid, 'TTS startup cancellation')

    await rm(ttsPidFile, { force: true })
    const ttsTimeoutStartedAt = Date.now()
    await evaluate<boolean>(page, `(() => {
      window.api.setVoiceEnabled('tts-startup-timeout', true)
      return true
    })()`)
    const timedOutTtsPid = await waitForPidFile(
      ttsPidFile,
      'TTS startup timeout',
      startupTerminationTimeoutMs + 2_000
    )
    spawnedPids.add(timedOutTtsPid)
    expectCondition(
      isProcessAlive(timedOutTtsPid),
      `TTS timeout process ${timedOutTtsPid} exited before timeout`
    )
    const ttsTimeoutEvent = await waitForEvent(
      page,
      instance,
      (event) => (
        event.type === 'voice:state'
        && event.payload?.requestId === 'tts-startup-timeout'
        && event.payload?.state?.runtimeState === 'error'
      ),
      'TTS startup timeout error'
    )
    const ttsTimeoutMs = ttsTimeoutEvent.at - ttsTimeoutStartedAt
    expectCondition(
      (ttsTimeoutEvent.payload?.state?.message ?? '').includes('GPT-SoVITS 启动超时'),
      `Unexpected TTS startup timeout message: ${ttsTimeoutEvent.payload?.state?.message ?? ''}`
    )
    expectCondition(
      ttsTimeoutMs < startupTerminationTimeoutMs + startupTerminationGraceMs,
      `TTS startup timeout took too long: ${ttsTimeoutMs}ms`
    )
    await waitForProcessGone(timedOutTtsPid, 'TTS startup timeout')

    await rm(sttPidFile, { force: true })
    const sttTimeoutStartedAt = Date.now()
    await evaluate<boolean>(page, `(() => {
      window.api.transcribeAudio('stt-startup-timeout', new Uint8Array([1, 2, 3, 4]))
      return true
    })()`)
    const timedOutSttPid = await waitForPidFile(
      sttPidFile,
      'STT startup timeout',
      startupTerminationTimeoutMs + 2_000
    )
    spawnedPids.add(timedOutSttPid)
    expectCondition(
      isProcessAlive(timedOutSttPid),
      `STT timeout process ${timedOutSttPid} exited before timeout`
    )
    const sttTimeoutEvent = await waitForEvent(
      page,
      instance,
      (event) => (
        event.type === 'stt:state'
        && event.payload?.requestId === 'stt-startup-timeout'
        && event.payload?.state?.runtimeState === 'error'
      ),
      'STT startup timeout error'
    )
    const sttTimeoutMs = sttTimeoutEvent.at - sttTimeoutStartedAt
    expectCondition(
      (sttTimeoutEvent.payload?.state?.message ?? '').includes('语音识别服务启动超时'),
      `Unexpected STT startup timeout message: ${sttTimeoutEvent.payload?.state?.message ?? ''}`
    )
    expectCondition(
      sttTimeoutMs < startupTerminationTimeoutMs + startupTerminationGraceMs,
      `STT startup timeout took too long: ${sttTimeoutMs}ms`
    )
    await waitForProcessGone(timedOutSttPid, 'STT startup timeout')

    await instance.close()
    return (
      '真实 Python 启动终止通过：'
      + `TTS 禁用 off ${cancelOffMs}ms 且 PID 已退出、`
      + `TTS 超时 ${ttsTimeoutMs}ms 且 PID 已退出、`
      + `STT 超时 ${sttTimeoutMs}ms 且 PID 已退出`
    )
  } finally {
    for (const pid of spawnedPids) await cleanupProcessQuietly(pid)
  }
}

async function injectManagedProcessActiveForceExit(
  userDataDir: string,
  launch: ScenarioLauncher,
  expectedModelCount: number
): Promise<string> {
  expectCondition(
    process.platform === 'win32',
    'Managed process active force-exit fault injection requires Windows'
  )
  const gptSovitsDir = join(userDataDir, 'fake-gpt')
  const trainingAudioDir = join(userDataDir, 'fake-audio')
  await createVoiceFixtures(gptSovitsDir, trainingAudioDir)
  const runtime = await createRealPythonRuntime(gptSovitsDir)
  const ttsPidFile = join(gptSovitsDir, 'tts-active.pid')
  const sttPidFile = join(userDataDir, 'stt-active.pid')
  await writeFakeTtsScript(
    gptSovitsDir,
    ignoringControlServerSource(ttsPidFile)
  )
  const stubDirectory = join(userDataDir, 'python-stubs')
  await writePythonStub(
    stubDirectory,
    'torch.py',
    ignoringControlServerSource(sttPidFile)
  )
  const ttsPort = await allocatePort()
  const sttPort = await allocatePort()
  const config = baseConfig('managed_active_force_exit')
  config.voice.enabled = false
  config.voice.selectedVoice = '若叶睦'
  config.voice.ttsEndpoint = `http://127.0.0.1:${ttsPort}`
  config.voice.sttEndpoint = `http://127.0.0.1:${sttPort}`
  config.voice.gptSovitsDir = gptSovitsDir
  config.voice.trainingAudioDir = trainingAudioDir
  config.voice.startupTimeoutMs = ASYNC_CONDITION_TIMEOUT_MS
  config.voice.sttTimeoutMs = ASYNC_CONDITION_TIMEOUT_MS
  config.voice.sttTranscriptionTimeoutMs = 20_000
  await writeConfig(userDataDir, config)

  const instance = await launch({
    env: pythonEnvironment(runtime, { PYTHONPATH: stubDirectory })
  })
  const page = await instance.connectRenderer()
  await instance.waitForRendererState(page, (state) => (
    isInteractiveRendererState(state) && state.modelButtonCount === expectedModelCount
  ))
  await installRendererEventCapture(page)

  const spawnedPids = new Set<number>()
  try {
    await rm(ttsPidFile, { force: true })
    await evaluate<boolean>(page, `(() => {
      window.api.setVoiceEnabled('tts-active-start', true)
      return true
    })()`)
    const activeTtsPid = await waitForPidFile(ttsPidFile, 'active TTS startup')
    spawnedPids.add(activeTtsPid)
    await waitForEvent(
      page,
      instance,
      (event) => (
        event.type === 'voice:state'
        && event.payload?.requestId === 'tts-active-start'
        && event.payload?.state?.runtimeState === 'idle'
      ),
      'active TTS voice to become idle',
      ASYNC_CONDITION_TIMEOUT_MS
    )
    expectCondition(
      isProcessAlive(activeTtsPid),
      `Active TTS process ${activeTtsPid} exited before disable`
    )

    const disableStartedAt = Date.now()
    await evaluate<boolean>(page, `(() => {
      window.api.setVoiceEnabled('tts-active-disable', false)
      return true
    })()`)
    await waitForEvent(
      page,
      instance,
      (event) => (
        event.type === 'voice:state'
        && event.payload?.requestId === 'tts-active-disable'
        && event.payload?.state?.runtimeState === 'off'
      ),
      'active TTS ignoring exit command to reach off'
    )
    const ttsDisableMs = Date.now() - disableStartedAt
    expectCondition(
      ttsDisableMs >= 3_500 && ttsDisableMs < 8_000,
      `Unexpected active TTS forced-exit duration: ${ttsDisableMs}ms`
    )
    await waitForProcessGone(activeTtsPid, 'active TTS force exit')

    await rm(sttPidFile, { force: true })
    await evaluate<boolean>(page, `(() => {
      window.api.transcribeAudio('stt-active-start', new Uint8Array([5, 6, 7, 8]))
      return true
    })()`)
    const activeSttPid = await waitForPidFile(sttPidFile, 'active STT startup')
    spawnedPids.add(activeSttPid)
    await waitForEvent(
      page,
      instance,
      (event) => (
        event.type === 'stt:state'
        && event.payload?.requestId === 'stt-active-start'
        && event.payload?.state?.runtimeState === 'transcribing'
      ),
      'active STT to enter transcribing',
      ASYNC_CONDITION_TIMEOUT_MS
    )
    expectCondition(
      isProcessAlive(activeSttPid),
      `Active STT process ${activeSttPid} exited before Electron close`
    )

    const closeStartedAt = Date.now()
    await instance.close()
    const closeMs = Date.now() - closeStartedAt
    expectCondition(
      closeMs >= 3_500 && closeMs < 9_000,
      `Unexpected Electron exit duration with active STT: ${closeMs}ms`
    )
    await waitForProcessGone(activeSttPid, 'active STT force exit on close')

    return (
      '真实 Python 运行中强制退出通过：'
      + `TTS 停用 ${ttsDisableMs}ms 后 PID 已退出，`
      + `STT 应用退出 ${closeMs}ms 后 PID 已退出`
    )
  } finally {
    for (const pid of spawnedPids) await cleanupProcessQuietly(pid)
  }
}

async function injectTtsEnableDisableInterleaving(
  userDataDir: string,
  launch: ScenarioLauncher,
  expectedModelCount: number
): Promise<string> {
  expectCondition(
    process.platform === 'win32',
    'TTS enable/disable interleaving fault injection requires Windows'
  )
  const gptSovitsDir = join(userDataDir, 'fake-gpt')
  const trainingAudioDir = join(userDataDir, 'fake-audio')
  await createVoiceFixtures(gptSovitsDir, trainingAudioDir)
  const runtime = await createRealPythonRuntime(gptSovitsDir)
  const ttsPidFile = join(userDataDir, 'tts-interleaving.pid')
  await writeFakeTtsScript(gptSovitsDir, hangingPythonSource(ttsPidFile))
  const ttsPort = await allocatePort()
  const config = baseConfig('tts_enable_disable_interleaving')
  config.voice.enabled = false
  config.voice.selectedVoice = '若叶睦'
  config.voice.ttsEndpoint = `http://127.0.0.1:${ttsPort}`
  config.voice.gptSovitsDir = gptSovitsDir
  config.voice.trainingAudioDir = trainingAudioDir
  config.voice.startupTimeoutMs = 5_000
  await writeConfig(userDataDir, config)

  const instance = await launch({ env: pythonEnvironment(runtime) })
  const page = await instance.connectRenderer()
  await instance.waitForRendererState(page, (state) => (
    isInteractiveRendererState(state) && state.modelButtonCount === expectedModelCount
  ))
  await installRendererEventCapture(page)

  let resolveFirstProbe!: () => void
  const firstProbeStarted = new Promise<void>((resolveProbe) => {
    resolveFirstProbe = resolveProbe
  })
  let probeCount = 0
  const probeServer = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://127.0.0.1').pathname
    if (request.method === 'GET' && path === '/tts') {
      probeCount += 1
      if (probeCount === 1) {
        resolveFirstProbe()
        setTimeout(() => sendJson(response, { message: 'not ready' }), 800)
        return
      }
      sendJson(response, { message: 'not ready' })
      return
    }
    sendJson(response, { error: 'not found' }, 404)
  })
  await listen(probeServer, ttsPort)
  let probeClosed = false
  const closeProbeServer = async (): Promise<void> => {
    if (probeClosed) return
    probeClosed = true
    await closeServer(probeServer)
  }

  const spawnedPids = new Set<number>()
  try {
    const interleaveStartedAt = Date.now()
    await evaluate<boolean>(page, `(() => {
      window.api.setVoiceEnabled('tts-interleave-enable', true)
      return true
    })()`)
    await withTimeout(
      firstProbeStarted,
      MOCK_REQUEST_TIMEOUT_MS,
      'Timed out waiting for delayed TTS readiness probe'
    )
    await evaluate<boolean>(page, `(() => {
      window.api.setVoiceEnabled('tts-interleave-disable', false)
      window.api.setVoiceEnabled('tts-interleave-reenable', true)
      return true
    })()`)
    const secondPid = await waitForPidFile(ttsPidFile, 'reenabled TTS interleaving start')
    spawnedPids.add(secondPid)
    expectCondition(
      isProcessAlive(secondPid),
      `Reenabled TTS process ${secondPid} was not alive after old probe completed`
    )
    const reenableEvents = (await readEvents(page)).filter((event) => (
      event.payload?.requestId === 'tts-interleave-reenable'
    ))
    expectCondition(
      !reenableEvents.some((event) => event.payload?.state?.runtimeState === 'error'),
      'Reenabled TTS incorrectly entered error while disabling the old process'
    )

    await evaluate<boolean>(page, `(() => {
      window.api.setVoiceEnabled('tts-interleave-final-off', false)
      return true
    })()`)
    await waitForEvent(
      page,
      instance,
      (event) => (
        event.type === 'voice:state'
        && event.payload?.requestId === 'tts-interleave-final-off'
        && event.payload?.state?.runtimeState === 'off'
      ),
      'final interleaved TTS off'
    )
    await waitForProcessGone(secondPid, 'interleaved second TTS')
    const elapsedMs = Date.now() - interleaveStartedAt

    await closeProbeServer()
    await rm(ttsPidFile, { force: true })
    await writeFakeTtsScript(
      gptSovitsDir,
      ignoringControlServerSource(ttsPidFile, true)
    )
    await evaluate<boolean>(page, `(() => {
      window.api.setVoiceEnabled('tts-active-interleave-start', true)
      return true
    })()`)
    const activePid = await waitForPidFile(
      ttsPidFile,
      'active TTS before interleaving stop'
    )
    spawnedPids.add(activePid)
    await waitForEvent(
      page,
      instance,
      (event) => (
        event.type === 'voice:state'
        && event.payload?.requestId === 'tts-active-interleave-start'
        && event.payload?.state?.runtimeState === 'idle'
      ),
      'active TTS ready before stop interleaving'
    )
    expectCondition(
      isProcessAlive(activePid),
      `Active interleaving TTS process ${activePid} exited before disable`
    )
    await rm(ttsPidFile, { force: true })

    const activeInterleaveStartedAt = Date.now()
    await evaluate<boolean>(page, `(() => {
      window.api.setVoiceEnabled('tts-active-interleave-disable', false)
      window.api.setVoiceEnabled('tts-active-interleave-reenable', true)
      return true
    })()`)
    const replacementPid = await waitForPidFile(
      ttsPidFile,
      'replacement TTS during active interleaving stop'
    )
    spawnedPids.add(replacementPid)
    await waitForProcessGone(activePid, 'active interleaving TTS')
    const replacementReadyEvent = await waitForEvent(
      page,
      instance,
      (event) => (
        event.type === 'voice:state'
        && event.payload?.requestId === 'tts-active-interleave-reenable'
        && event.payload?.state?.runtimeState === 'idle'
      ),
      'replacement TTS idle after active stop interleaving'
    )
    const activeInterleaveMs = (
      replacementReadyEvent.at - activeInterleaveStartedAt
    )
    expectCondition(
      activeInterleaveMs < 5_500,
      `Active TTS stop interleaving waited too long: ${activeInterleaveMs}ms`
    )
    expectCondition(
      isProcessAlive(replacementPid),
      `Replacement TTS process ${replacementPid} exited after active stop interleaving`
    )
    await evaluate<boolean>(page, `(() => {
      window.api.setVoiceEnabled('tts-active-interleave-off', false)
      return true
    })()`)
    await waitForEvent(
      page,
      instance,
      (event) => (
        event.type === 'voice:state'
        && event.payload?.requestId === 'tts-active-interleave-off'
        && event.payload?.state?.runtimeState === 'off'
      ),
      'active interleaving replacement TTS off'
    )
    await waitForProcessGone(replacementPid, 'active interleaving replacement TTS')

    await instance.close()
    return (
      'TTS 启停交错通过：'
      + `旧探测未收敛时 ${elapsedMs}ms 内启动新 PID；`
      + `运行中服务禁用并立即重新启用 ${activeInterleaveMs}ms 内完成替换，`
      + '最终 off 且无错误事件'
    )
  } finally {
    for (const pid of spawnedPids) await cleanupProcessQuietly(pid)
    await closeProbeServer()
  }
}

async function injectVoicePortReuse(
  userDataDir: string,
  launch: ScenarioLauncher,
  expectedModelCount: number
): Promise<string> {
  expectCondition(
    process.platform === 'win32',
    'Voice port reuse fault injection requires Windows'
  )
  const gptSovitsDir = join(userDataDir, 'fake-gpt')
  const trainingAudioDir = join(userDataDir, 'fake-audio')
  await createVoiceFixtures(gptSovitsDir, trainingAudioDir)
  const runtime = await createRealPythonRuntime(gptSovitsDir)
  const ttsPidFile = join(userDataDir, 'tts-reused-port.pid')
  const sttPidFile = join(userDataDir, 'stt-reused-port.pid')
  await writeFakeTtsScript(gptSovitsDir, ignoringControlServerSource(ttsPidFile))
  const stubDirectory = join(userDataDir, 'python-stubs')
  await writePythonStub(
    stubDirectory,
    'torch.py',
    ignoringControlServerSource(sttPidFile)
  )
  const ttsPort = await allocatePort()
  const sttPort = await allocatePort()
  const config = baseConfig('voice_port_reuse')
  config.voice.enabled = false
  config.voice.selectedVoice = '若叶睦'
  config.voice.ttsEndpoint = `http://127.0.0.1:${ttsPort}`
  config.voice.sttEndpoint = `http://127.0.0.1:${sttPort}`
  config.voice.gptSovitsDir = gptSovitsDir
  config.voice.trainingAudioDir = trainingAudioDir
  config.voice.startupTimeoutMs = ASYNC_CONDITION_TIMEOUT_MS
  config.voice.sttTimeoutMs = ASYNC_CONDITION_TIMEOUT_MS
  config.voice.sttTranscriptionTimeoutMs = 5_000
  await writeConfig(userDataDir, config)

  const instance = await launch({
    env: pythonEnvironment(runtime, { PYTHONPATH: stubDirectory })
  })
  const page = await instance.connectRenderer()
  await instance.waitForRendererState(page, (state) => (
    isInteractiveRendererState(state) && state.modelButtonCount === expectedModelCount
  ))
  await installRendererEventCapture(page)

  const spawnedPids = new Set<number>()
  let externalTts: Awaited<ReturnType<typeof createMockVoiceServiceOnPort>> | null = null
  let externalStt: Awaited<ReturnType<typeof createMockVoiceServiceOnPort>> | null = null
  try {
    await evaluate<boolean>(page, `(() => {
      window.api.setVoiceEnabled('tts-reuse-start', true)
      return true
    })()`)
    const managedTtsPid = await waitForPidFile(ttsPidFile, 'managed TTS for port reuse')
    spawnedPids.add(managedTtsPid)
    await waitForEvent(
      page,
      instance,
      (event) => (
        event.type === 'voice:state'
        && event.payload?.requestId === 'tts-reuse-start'
        && event.payload?.state?.runtimeState === 'idle'
      ),
      'managed TTS ready before port reuse',
      ASYNC_CONDITION_TIMEOUT_MS
    )
    expectCondition(
      isProcessAlive(managedTtsPid),
      `Managed TTS process ${managedTtsPid} was unavailable before crash`
    )
    await fetch(`http://127.0.0.1:${ttsPort}/crash`, {
      signal: AbortSignal.timeout(2_000)
    }).catch(() => undefined)
    await waitForProcessGone(managedTtsPid, 'crashed managed TTS')
    await rm(ttsPidFile, { force: true })
    await delay(100)
    externalTts = await createMockVoiceServiceOnPort(ttsPort)

    await evaluate<boolean>(page, `(() => {
      window.api.setVoiceEnabled('tts-reuse-disable', false)
      return true
    })()`)
    await waitForEvent(
      page,
      instance,
      (event) => (
        event.type === 'voice:state'
        && event.payload?.requestId === 'tts-reuse-disable'
        && event.payload?.state?.runtimeState === 'off'
      ),
      'TTS disable after external port reuse'
    )
    expectCondition(
      externalTts.stats.exitRequests === 0,
      'Disabling TTS sent exit to an external service on the reused port'
    )

    await evaluate<boolean>(page, `(() => {
      window.api.setVoiceEnabled('tts-reuse-enable', true)
      return true
    })()`)
    await waitForEvent(
      page,
      instance,
      (event) => (
        event.type === 'voice:state'
        && event.payload?.requestId === 'tts-reuse-enable'
        && event.payload?.state?.runtimeState === 'idle'
      ),
      'external TTS on reused port to reach idle'
    )
    expectCondition(
      externalTts.stats.ttsProbes >= 1,
      'External TTS on the reused port was not probed'
    )
    expectCondition(
      externalTts.stats.voiceLoadCommands === 2,
      `Expected two voice load calls on reused TTS port, got ${externalTts.stats.voiceLoadCommands}`
    )
    expectCondition(
      externalTts.stats.exitRequests === 0,
      'Re-enabling TTS sent exit to an external service on the reused port'
    )
    expectCondition(
      !(await pathExists(ttsPidFile)),
      'TTS launch unexpectedly spawned a managed process on the reused external port'
    )
    await evaluate<boolean>(page, `(() => {
      window.api.setVoiceEnabled('tts-reuse-external-off', false)
      return true
    })()`)
    await waitForEvent(
      page,
      instance,
      (event) => (
        event.type === 'voice:state'
        && event.payload?.requestId === 'tts-reuse-external-off'
        && event.payload?.state?.runtimeState === 'off'
      ),
      'external TTS disable off'
    )
    expectCondition(
      externalTts.stats.exitRequests === 0,
      'Disabling reused external TTS sent exit request'
    )

    await evaluate<boolean>(page, `(() => {
      window.api.transcribeAudio('stt-reuse-managed-crash', new Uint8Array([1, 2, 3, 4]))
      return true
    })()`)
    const managedSttPid = await waitForPidFile(sttPidFile, 'managed STT for port reuse')
    spawnedPids.add(managedSttPid)
    await waitForEvent(
      page,
      instance,
      (event) => (
        event.type === 'stt:state'
        && event.payload?.requestId === 'stt-reuse-managed-crash'
        && event.payload?.state?.runtimeState === 'transcribing'
      ),
      'managed STT to enter transcribing before crash',
      ASYNC_CONDITION_TIMEOUT_MS
    )
    expectCondition(
      isProcessAlive(managedSttPid),
      `Managed STT process ${managedSttPid} was unavailable before crash`
    )
    await fetch(`http://127.0.0.1:${sttPort}/crash`, {
      signal: AbortSignal.timeout(2_000)
    }).catch(() => undefined)
    await waitForProcessGone(managedSttPid, 'crashed managed STT')
    await waitForEvent(
      page,
      instance,
      (event) => (
        event.type === 'stt:state'
        && event.payload?.requestId === 'stt-reuse-managed-crash'
        && event.payload?.state?.runtimeState === 'error'
      ),
      'crashed managed STT error'
    )
    await rm(sttPidFile, { force: true })
    await delay(100)
    externalStt = await createMockVoiceServiceOnPort(sttPort)

    await evaluate<boolean>(page, `(() => {
      window.api.transcribeAudio('stt-reuse-external', new Uint8Array([5, 6, 7, 8]))
      return true
    })()`)
    const reusedResult = await waitForEvent(
      page,
      instance,
      (event) => (
        event.type === 'stt:result'
        && event.payload?.requestId === 'stt-reuse-external'
      ),
      'external STT result on reused port'
    )
    expectCondition(
      reusedResult.payload?.text === '端口复用结果',
      `Unexpected reused-port STT result: ${reusedResult.payload?.text ?? ''}`
    )
    expectCondition(
      externalStt.stats.transcribeCalls === 1,
      `Expected one external STT call on reused port, got ${externalStt.stats.transcribeCalls}`
    )
    expectCondition(
      externalStt.stats.exitRequests === 0,
      'STT flow sent exit to an external service on the reused port'
    )
    expectCondition(
      !(await pathExists(sttPidFile)),
      'STT unexpectedly spawned a managed process on the reused external port'
    )

    await instance.close()
    const [ttsHealth, sttHealth] = await Promise.all([
      fetch(`${externalTts.url}/health`, { signal: AbortSignal.timeout(2_000) }),
      fetch(`${externalStt.url}/health`, { signal: AbortSignal.timeout(2_000) })
    ])
    expectCondition(
      ttsHealth.ok && sttHealth.ok,
      'External service on a reused port was unavailable after Electron exit'
    )
    expectCondition(
      externalTts.stats.exitRequests === 0 && externalStt.stats.exitRequests === 0,
      'Electron exit sent exit requests to reused external services'
    )
    return '语音端口复用通过：托管服务崩溃后外部服务接管端口，TTS/STT 未误杀外部进程且未重复拉起'
  } finally {
    for (const pid of spawnedPids) await cleanupProcessQuietly(pid)
    await externalTts?.close()
    await externalStt?.close()
  }
}

async function main(): Promise<void> {
  const expectedModelCount = await readManifestModelCount()
  const results: string[] = []
  results.push(await runScenario(
    'mixed-owner',
    (userDataDir, launch) => injectMixedOwnerRecovery(userDataDir, launch, expectedModelCount)
  ))
  results.push(await runScenario(
    'config-schema',
    (userDataDir, launch) => injectConfigSchemaRecovery(
      userDataDir,
      launch,
      expectedModelCount
    )
  ))
  results.push(await runScenario(
    'relationship-root-schema',
    (userDataDir, launch) => injectRelationshipRootRecovery(
      userDataDir,
      launch,
      expectedModelCount
    )
  ))
  results.push(await runScenario(
    'relationship-record-schema',
    (userDataDir, launch) => injectRelationshipRecordRecovery(
      userDataDir,
      launch,
      expectedModelCount
    )
  ))
  results.push(await runScenario(
    'chat-restart-context',
    (userDataDir, launch) => injectChatRestartContextIsolation(
      userDataDir,
      launch,
      expectedModelCount
    )
  ))
  results.push(await runScenario(
    'model-fallback',
    (userDataDir, launch) => injectModelFallbackThroughRealElectron(
      userDataDir,
      launch,
      expectedModelCount
    )
  ))
  results.push(await runScenario(
    'chat-cancel',
    (userDataDir, launch) => injectChatCancellation(userDataDir, launch, expectedModelCount)
  ))
  results.push(await runScenario(
    'barrier-success',
    (userDataDir, launch) => injectWriteBarrierSuccess(
      userDataDir,
      launch,
      expectedModelCount
    )
  ))
  results.push(await runScenario(
    'barrier-failure',
    (userDataDir, launch) => injectWriteBarrierFailure(
      userDataDir,
      launch,
      expectedModelCount
    )
  ))
  results.push(await runScenario(
    'speech-epoch',
    (userDataDir, launch) => injectSpeechEpochAndExternalServices(
      userDataDir,
      launch,
      expectedModelCount
    )
  ))
  results.push(await runScenario(
    'managed-exit',
    (userDataDir, launch) => injectManagedProcessEarlyExit(
      userDataDir,
      launch,
      expectedModelCount
    )
  ))
  results.push(await runScenario(
    'managed-startup-termination',
    (userDataDir, launch) => injectManagedProcessStartupTermination(
      userDataDir,
      launch,
      expectedModelCount
    )
  ))
  results.push(await runScenario(
    'managed-active-force-exit',
    (userDataDir, launch) => injectManagedProcessActiveForceExit(
      userDataDir,
      launch,
      expectedModelCount
    )
  ))
  results.push(await runScenario(
    'tts-interleaving',
    (userDataDir, launch) => injectTtsEnableDisableInterleaving(
      userDataDir,
      launch,
      expectedModelCount
    )
  ))
  results.push(await runScenario(
    'port-reuse',
    (userDataDir, launch) => injectVoicePortReuse(
      userDataDir,
      launch,
      expectedModelCount
    )
  ))
  console.log('Electron fault injection passed:')
  for (const result of results) console.log(`- ${result}`)
}

void main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error))
  process.exitCode = 1
})
