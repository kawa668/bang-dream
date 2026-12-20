import { spawn, type ChildProcess } from 'node:child_process'
import { access, mkdtemp, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  buildRendererContentSecurityPolicy
} from '../src/main/security/contentSecurityPolicy'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const STARTUP_TIMEOUT_MS = 30_000
const COMMAND_TIMEOUT_MS = 5_000
const EXIT_TIMEOUT_MS = 10_000
const MAX_LOG_LENGTH = 16_000

interface ExitInfo {
  code: number | null
  signal: NodeJS.Signals | null
  error?: Error
}

interface CdpClient {
  send(method: string, params?: Record<string, unknown>): Promise<unknown>
  close(): void
}

interface RendererState {
  readyState: string
  hasApi: boolean
  canvas: { width: number; height: number } | null
  webgl: { version: string | null; contextLost: boolean } | null
  pixiVersion: string | null
  modelButtonCount: number
  currentModel: string | null
  status: string
  characterId: string | null
  fatalText: string | null
  configError: string | null
  cspPolicy: string | null
}

const READ_RENDERER_STATE = String.raw`(async () => {
  const canvas = document.querySelector('#live2d-canvas')
  const fatal = document.querySelector('.fatal-error')
  const api = window.api
  let webgl = null
  if (canvas) {
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl')
    if (gl) {
      webgl = {
        version: gl.getParameter(gl.VERSION) || null,
        contextLost: gl.isContextLost()
      }
    }
  }
  let config = null
  let configError = null
  const cspPolicy = document.querySelector('meta[http-equiv="Content-Security-Policy"]')
    ?.getAttribute('content') ?? null
  try {
    config = typeof api?.getConfig === 'function' ? await api.getConfig() : null
  } catch (error) {
    configError = String(error)
  }
  return {
    readyState: document.readyState,
    hasApi: typeof api === 'object' && api !== null,
    canvas: canvas
      ? { width: canvas.width, height: canvas.height }
      : null,
    webgl,
    pixiVersion: window.PIXI?.VERSION ?? null,
    modelButtonCount: document.querySelectorAll('[data-model-id]').length,
    currentModel: document.querySelector('[data-model-id].active')?.getAttribute('data-model-id') ?? null,
    status: document.querySelector('#panel-global-status')?.textContent?.trim() ?? '',
    characterId: config?.characterId ?? null,
    fatalText: fatal?.textContent?.trim() ?? null,
    configError,
    cspPolicy
  }
})()`

function delay(ms: number): Promise<void> {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, ms))
}

function appendTail(current: string, chunk: unknown): string {
  return `${current}${String(chunk)}`.slice(-MAX_LOG_LENGTH)
}

async function requireProductionFile(path: string, label: string): Promise<void> {
  try {
    await access(path)
  } catch {
    throw new Error(`${label} is missing; run "npm run build" first`)
  }
}

async function readManifestModelCount(): Promise<number> {
  const manifestPath = join(
    REPO_ROOT,
    'src',
    'renderer',
    'public',
    'models',
    'manifest.json'
  )
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as unknown
  if (!Array.isArray(manifest) || manifest.length === 0) {
    throw new Error('Renderer model manifest must be a non-empty array')
  }
  return manifest.length
}

async function allocatePort(): Promise<number> {
  const server = createServer()
  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen)
    server.listen(0, '127.0.0.1', () => resolveListen())
  })
  const address = server.address()
  if (!address || typeof address === 'string') {
    server.close()
    throw new Error('Failed to allocate a local CDP port')
  }
  await new Promise<void>((resolveClose, rejectClose) => {
    server.close((error) => error ? rejectClose(error) : resolveClose())
  })
  return address.port
}

function resolveElectronExecutable(): string {
  const require = createRequire(import.meta.url)
  const executable = require('electron') as unknown
  if (typeof executable !== 'string') {
    throw new Error('Electron executable path is unavailable')
  }
  return executable
}

async function fetchLocalJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { signal: AbortSignal.timeout(1_000) })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return await response.json() as T
}

function connectCdp(webSocketUrl: string): Promise<CdpClient> {
  return new Promise<CdpClient>((resolveConnect, rejectConnect) => {
    const socket = new WebSocket(webSocketUrl)
    const pending = new Map<number, {
      resolve: (value: unknown) => void
      reject: (error: Error) => void
      timer: ReturnType<typeof setTimeout>
    }>()
    let nextId = 1
    let connected = false

    const rejectPending = (error: Error): void => {
      for (const request of pending.values()) {
        clearTimeout(request.timer)
        request.reject(error)
      }
      pending.clear()
    }

    const connectTimer = setTimeout(() => {
      if (connected) return
      socket.close()
      rejectConnect(new Error('Timed out connecting to Electron CDP'))
    }, COMMAND_TIMEOUT_MS)

    socket.addEventListener('open', () => {
      connected = true
      clearTimeout(connectTimer)
      resolveConnect({
        send: (method, params = {}) => new Promise((resolveSend, rejectSend) => {
          const id = nextId++
          const timer = setTimeout(() => {
            pending.delete(id)
            rejectSend(new Error(`CDP command timed out: ${method}`))
          }, COMMAND_TIMEOUT_MS)
          pending.set(id, { resolve: resolveSend, reject: rejectSend, timer })
          socket.send(JSON.stringify({ id, method, params }))
        }),
        close: () => socket.close()
      })
    })

    socket.addEventListener('message', (event) => {
      let message: {
        id?: number
        result?: unknown
        error?: { message?: string }
      }
      try {
        message = JSON.parse(String(event.data)) as typeof message
      } catch {
        return
      }
      if (typeof message.id !== 'number') return
      const request = pending.get(message.id)
      if (!request) return
      pending.delete(message.id)
      clearTimeout(request.timer)
      if (message.error) {
        request.reject(new Error(message.error.message ?? 'Unknown CDP error'))
      } else {
        request.resolve(message.result)
      }
    })

    socket.addEventListener('error', () => {
      clearTimeout(connectTimer)
      const error = new Error('Electron CDP WebSocket failed')
      if (!connected) rejectConnect(error)
      rejectPending(error)
    })

    socket.addEventListener('close', () => {
      clearTimeout(connectTimer)
      const error = new Error('Electron CDP WebSocket closed')
      if (!connected) rejectConnect(error)
      rejectPending(error)
    })
  })
}

async function evaluate<T>(client: CdpClient, expression: string): Promise<T> {
  const response = await client.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true
  }) as {
    result?: { value?: unknown }
    exceptionDetails?: {
      text?: string
      exception?: { description?: string }
    }
  }
  if (response.exceptionDetails) {
    throw new Error(
      response.exceptionDetails.exception?.description
      ?? response.exceptionDetails.text
      ?? 'Renderer evaluation failed'
    )
  }
  return response.result?.value as T
}

async function waitForRendererTarget(
  port: number,
  getExitInfo: () => ExitInfo | null
): Promise<string> {
  const deadline = Date.now() + STARTUP_TIMEOUT_MS
  let lastError = 'target not published'
  while (Date.now() < deadline) {
    const exitInfo = getExitInfo()
    if (exitInfo) {
      const detail = exitInfo.error?.message
        ?? `code=${exitInfo.code ?? 'null'} signal=${exitInfo.signal ?? 'null'}`
      throw new Error(`Electron exited before renderer startup (${detail})`)
    }
    try {
      const targets = await fetchLocalJson<Array<{
        type?: string
        url?: string
        webSocketDebuggerUrl?: string
      }>>(`http://127.0.0.1:${port}/json/list`)
      const target = targets.find((candidate) => (
        candidate.type === 'page'
        && candidate.url?.replaceAll('\\', '/').endsWith('/out/renderer/index.html')
        && typeof candidate.webSocketDebuggerUrl === 'string'
      ))
      if (target?.webSocketDebuggerUrl) return target.webSocketDebuggerUrl
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error)
    }
    await delay(150)
  }
  throw new Error(`Timed out waiting for production renderer target (${lastError})`)
}

function isReady(state: RendererState, expectedModelCount: number): boolean {
  return (
    state.readyState === 'complete'
    && state.hasApi
    && !state.configError
    && state.canvas !== null
    && state.canvas.width > 0
    && state.canvas.height > 0
    && state.webgl !== null
    && !state.webgl.contextLost
    && typeof state.pixiVersion === 'string'
    && state.pixiVersion.length > 0
    && state.modelButtonCount === expectedModelCount
    && state.currentModel !== null
    && state.status !== ''
    && state.status !== '正在启动...'
    && state.cspPolicy === buildRendererContentSecurityPolicy()
  )
}

async function assertInlineScriptBlocked(client: CdpClient): Promise<boolean> {
  return await evaluate<boolean>(client, `(() => {
    delete window.__cspProbe
    const probe = document.createElement('script')
    probe.textContent = 'window.__cspProbe = true'
    document.head.appendChild(probe)
    probe.remove()
    const executed = window.__cspProbe === true
    delete window.__cspProbe
    return !executed
  })()`)
}

async function waitForReadyRenderer(
  client: CdpClient,
  expectedModelCount: number,
  getExitInfo: () => ExitInfo | null
): Promise<RendererState> {
  const deadline = Date.now() + STARTUP_TIMEOUT_MS
  let lastState: RendererState | null = null
  let lastError = ''
  while (Date.now() < deadline) {
    const exitInfo = getExitInfo()
    if (exitInfo) {
      const detail = exitInfo.error?.message
        ?? `code=${exitInfo.code ?? 'null'} signal=${exitInfo.signal ?? 'null'}`
      throw new Error(`Electron exited before renderer became ready (${detail})`)
    }
    try {
      lastState = await evaluate<RendererState>(client, READ_RENDERER_STATE)
      if (lastState.fatalText) {
        throw new Error(`Renderer displayed a fatal error: ${lastState.fatalText}`)
      }
      if (isReady(lastState, expectedModelCount)) return lastState
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('Renderer displayed')) throw error
      lastError = error instanceof Error ? error.message : String(error)
    }
    await delay(200)
  }
  const diagnostic = lastState
    ? JSON.stringify(lastState)
    : `evaluation error: ${lastError || 'none'}`
  throw new Error(`Timed out waiting for renderer readiness: ${diagnostic}`)
}

async function closeElectron(
  child: ChildProcess,
  getExitInfo: () => ExitInfo | null,
  port: number,
  clients: CdpClient[]
): Promise<void> {
  try {
    const version = await fetchLocalJson<{ webSocketDebuggerUrl?: string }>(
      `http://127.0.0.1:${port}/json/version`
    )
    if (version.webSocketDebuggerUrl) {
      const browserClient = await connectCdp(version.webSocketDebuggerUrl)
      clients.push(browserClient)
      void browserClient.send('Browser.close').catch(() => {})
    }
  } catch {
    // The process may already be gone or DevTools may not have started.
  }

  const gracefulDeadline = Date.now() + EXIT_TIMEOUT_MS
  while (!getExitInfo() && Date.now() < gracefulDeadline) await delay(100)
  if (!getExitInfo()) {
    child.kill()
    const killDeadline = Date.now() + EXIT_TIMEOUT_MS
    while (!getExitInfo() && Date.now() < killDeadline) await delay(100)
  }
  if (!getExitInfo()) {
    child.unref()
    throw new Error('Electron production smoke process did not exit cleanly')
  }
  for (const client of clients) client.close()
}

async function runSmoke(): Promise<string> {
  await requireProductionFile(join(REPO_ROOT, 'out', 'main', 'index.js'), 'Main bundle')
  await requireProductionFile(join(REPO_ROOT, 'out', 'preload', 'index.js'), 'Preload bundle')
  await requireProductionFile(
    join(REPO_ROOT, 'out', 'renderer', 'index.html'),
    'Renderer bundle'
  )
  const expectedModelCount = await readManifestModelCount()
  const userDataDir = await mkdtemp(join(tmpdir(), 'live2d-electron-smoke-'))
  const port = await allocatePort()
  const electronExecutable = resolveElectronExecutable()
  const env = { ...process.env }
  delete env['ELECTRON_RENDERER_URL']

  let stdout = ''
  let stderr = ''
  let exitInfo: ExitInfo | null = null
  let child: ChildProcess | null = null
  const clients: CdpClient[] = []

  try {
    child = spawn(
      electronExecutable,
      [
        REPO_ROOT,
        `--user-data-dir=${userDataDir}`,
        `--remote-debugging-port=${port}`
      ],
      {
        cwd: REPO_ROOT,
        env,
        stdio: ['ignore', 'pipe', 'pipe']
      }
    )
    child.stdout?.on('data', (chunk: unknown) => {
      stdout = appendTail(stdout, chunk)
    })
    child.stderr?.on('data', (chunk: unknown) => {
      stderr = appendTail(stderr, chunk)
    })
    child.once('error', (error) => {
      exitInfo ??= { code: null, signal: null, error }
    })
    child.once('exit', (code, signal) => {
      exitInfo ??= { code, signal }
    })

    const pageSocketUrl = await waitForRendererTarget(port, () => exitInfo)
    const pageClient = await connectCdp(pageSocketUrl)
    clients.push(pageClient)
    const state = await waitForReadyRenderer(pageClient, expectedModelCount, () => exitInfo)
    if (!await assertInlineScriptBlocked(pageClient)) {
      throw new Error('Renderer CSP did not block an inline script')
    }
    return (
      `Electron production smoke passed: model=${state.currentModel}, `
      + `character=${state.characterId}, buttons=${state.modelButtonCount}, `
      + `pixi=${state.pixiVersion}, webgl=${state.webgl?.version}, `
      + `status=${state.status}`
    )
  } catch (error) {
    const details = [
      stdout.trim() ? `stdout:\n${stdout.trim()}` : '',
      stderr.trim() ? `stderr:\n${stderr.trim()}` : ''
    ].filter(Boolean).join('\n')
    if (details) console.error(details)
    throw error
  } finally {
    if (child) await closeElectron(child, () => exitInfo, port, clients)
    await rm(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}

void runSmoke()
  .then((summary) => {
    console.log(summary)
  })
  .catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : String(error))
    process.exitCode = 1
  })
