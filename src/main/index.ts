import { appendFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { app, BrowserWindow, dialog, globalShortcut, ipcMain, screen, session } from 'electron'
import type { ChatEvent } from './chat/chatManager'
import { ChatSessionController } from './chat/chatSessionController'
import { OpenAICompatibleProvider } from './chat/llmProvider'
import { RelationshipMemoryStore } from './chat/relationshipMemoryStore'
import { ConfigService } from './config'
import { ElectronSecretStore } from './electronSecretStore'
import type { AppConfig } from '../shared/chat'
import type { SttStateMessage, VoiceStateMessage } from '../shared/voice'
import { detectEmotion } from '../shared/emotion'
import { GPTSoVITSProvider } from './voice/gptSoVITSProvider'
import { FasterWhisperProvider } from './voice/fasterWhisperProvider'
import { TTSManager } from './voice/ttsManager'
import { STTManager } from './voice/sttManager'
import { JSONMemoryStore } from './memory/memoryStore'
import { ElectronVoiceProcessLauncher } from './voice/electronVoiceProcessLauncher'
import { ElectronSttProcessLauncher } from './voice/electronSttProcessLauncher'
import { buildVoiceCatalog } from './voice/voiceCatalog'
import { AudioPlayer } from './voice/audioPlayer'
import { ElectronAudioSink } from './voice/electronAudioSink'
import {
  resetWindowInteractionState,
  shouldInterceptCursor,
  type WindowInteractionState
} from './windowInteraction'
import { isTrustedRendererUrl } from './security/trustedRenderer'
import { RendererStatusQueue } from './rendererStatusQueue'
import { createOutputWindow as createOutputWindowInstance } from './outputWindow'
import { registerIpcHandlers } from './ipcHandlers'

const SHORTCUTS: Array<[string, string]> = [
  ['F1', 'casual'],
  ['F2', 'event'],
  ['F3', '037_casual-2023'],
  ['F4', '037_birthday_2024_ssr']
]

let outputWindow: BrowserWindow | null = null
const interactionState: WindowInteractionState = {
  modelBounds: null,
  panelBounds: null,
  dragging: false,
  panelInteracting: false,
  mouseInterceptEnabled: false
}
let chatSessionController: ChatSessionController | null = null
let configService: ConfigService | null = null
let appConfig: AppConfig | null = null
let voiceManager: TTSManager | null = null
let sttManager: STTManager | null = null
let audioPlayer: AudioPlayer | null = null
let audioSink: ElectronAudioSink | null = null
let memoryStore: JSONMemoryStore | null = null
let quitting = false
const rendererEntryUrl = pathToFileURL(
  join(__dirname, '../renderer/index.html')
).href
const hasSingleInstanceLock = app.requestSingleInstanceLock()

if (!hasSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!outputWindow) return
    if (outputWindow.isMinimized()) outputWindow.restore()
    outputWindow.show()
    outputWindow.focus()
  })
}

function isTrustedOutput(contents: Electron.WebContents): boolean {
  const win = outputWindow
  return Boolean(
    win
    && !win.isDestroyed()
    && win.webContents === contents
    && isTrustedRendererUrl(
      contents.getURL(),
      rendererEntryUrl,
      process.env['ELECTRON_RENDERER_URL']
    )
  )
}

function sendToOutput(channel: string, payload?: unknown): void {
  if (!outputWindow || outputWindow.isDestroyed()) return
  outputWindow.webContents.send(channel, payload)
}

const outputStatusQueue = new RendererStatusQueue((message) => {
  sendToOutput('app:status', message)
})

function queueOutputStatus(message: string): void {
  outputStatusQueue.enqueue(message)
}

function resetOutputInteractionState(win: BrowserWindow | null = outputWindow): void {
  resetWindowInteractionState(interactionState, win)
}

function createOutputWindow(): BrowserWindow {
  const devRendererUrl = process.env['ELECTRON_RENDERER_URL']
  const win = createOutputWindowInstance({
    rendererEntryUrl,
    devRendererUrl,
    isQuitting: () => quitting,
    onInteractionReset: resetOutputInteractionState,
    onClosed: (closed) => {
      if (outputWindow === closed) outputWindow = null
    },
    onRecoveryExhausted: () => {
      const message = '渲染进程异常，自动恢复 3 次后仍未稳定。请关闭并重新启动应用。'
      void writeErrorLog(new Error(message))
      dialog.showErrorBox('Live2D 渲染进程异常', message)
    }
  })
  outputWindow = win
  return win
}

const writeErrorLog = (error: unknown): void => {
  appendFile(join(app.getPath('userData'), 'live2d-error.log'), `${new Date().toISOString()} ${error instanceof Error ? error.stack : String(error)}\n`).catch(() => {})
}

function broadcastChatEvent(event: ChatEvent): void {
  if (event.type === 'start') sendToOutput('chat:start', event)
  if (event.type === 'delta') sendToOutput('chat:delta', event)
  if (event.type === 'complete') sendToOutput('chat:complete', event)
  if (event.type === 'error') sendToOutput('chat:error', event)
}

function handleChatEvent(event: ChatEvent): void {
  if (event.type === 'start') {
    void memoryStore?.append({
      role: 'user',
      content: event.text,
      createdAt: Date.now()
    }).catch(writeErrorLog)
    sendToOutput('chat:start', event)
    return
  }
  if (event.type === 'complete') {
    const emotion = detectEmotion(event.message)
    sendToOutput('chat:complete', { ...event, emotion })
    sendToOutput('ai:expression', { emotion })
    void memoryStore?.append({
      role: 'assistant',
      content: event.message,
      createdAt: Date.now()
    }).catch(writeErrorLog)
    void voiceManager?.speak(event.message, event.requestId)
  } else {
    broadcastChatEvent(event)
  }
}

function setupVoiceSystem(): void {
  if (!configService || !appConfig) return
  const sink = new ElectronAudioSink(() => outputWindow)
  audioSink = sink
  const player = new AudioPlayer(sink)
  audioPlayer = player
  voiceManager = new TTSManager({
    voiceConfig: appConfig.voice,
    catalog: buildVoiceCatalog({
      gptSovitsDir: appConfig.voice.gptSovitsDir,
      trainingAudioDir: appConfig.voice.trainingAudioDir
    }),
    provider: new GPTSoVITSProvider({ endpoint: appConfig.voice.ttsEndpoint }),
    launcher: new ElectronVoiceProcessLauncher(),
    persist: (changes) => {
      if (!configService || !appConfig) return
      appConfig = configService.applyVoiceConfig(appConfig, changes)
      chatSessionController?.updateVoiceSettings(changes)
      void configService.save(appConfig).catch(writeErrorLog)
    },
    onState: (message: VoiceStateMessage) => {
      sendToOutput('voice:state', message)
    },
    play: (requestId, audio) => player.enqueue(requestId, audio),
    stopPlayback: () => player.stopAll()
  })
}

function setupSttSystem(): void {
  if (!appConfig) return
  sttManager = new STTManager({
    endpoint: appConfig.voice.sttEndpoint,
    gptSovitsDir: appConfig.voice.gptSovitsDir,
    model: appConfig.voice.whisperModel,
    precision: appConfig.voice.sttPrecision,
    timeoutMs: appConfig.voice.sttTimeoutMs,
    transcriptionTimeoutMs: appConfig.voice.sttTranscriptionTimeoutMs,
    scriptPath: join(app.getAppPath(), 'scripts', 'asr_api.py'),
    launcher: new ElectronSttProcessLauncher(),
    provider: new FasterWhisperProvider({ endpoint: appConfig.voice.sttEndpoint }),
    onState: (message: SttStateMessage) => {
      sendToOutput('stt:state', message)
    },
    onResult: (requestId, text) => {
      sendToOutput('stt:result', { requestId, text })
    }
  })
}

if (hasSingleInstanceLock) app.whenReady().then(async () => {
  const service = new ConfigService(
    join(app.getPath('userData'), 'config.json'),
    new ElectronSecretStore(),
    {
      onRecovery: () => {
        queueOutputStatus('配置文件损坏，已备份原文件并恢复为默认配置')
      }
    }
  )
  configService = service
  const loadedConfig = await service.load()
  appConfig = loadedConfig
  session.defaultSession.setPermissionRequestHandler(
    (contents, permission, callback, details) => {
      callback(
        permission === 'media'
        && details.isMainFrame
        && isTrustedOutput(contents)
        && isTrustedRendererUrl(
          details.requestingUrl,
          rendererEntryUrl,
          process.env['ELECTRON_RENDERER_URL']
        )
      )
    }
  )
  session.defaultSession.setPermissionCheckHandler(
    (contents, permission, _requestingOrigin, details) => (
      permission === 'media'
      && details.isMainFrame
      && contents !== null
      && Boolean(details.requestingUrl)
      && isTrustedOutput(contents)
      && isTrustedRendererUrl(
        details.requestingUrl!,
        rendererEntryUrl,
        process.env['ELECTRON_RENDERER_URL']
      )
    )
  )
  setupVoiceSystem()
  setupSttSystem()

  const store = new JSONMemoryStore(
    join(app.getPath('userData'), 'memory.json'),
    {
      onRecovery: () => {
        queueOutputStatus('聊天历史文件损坏，已备份原文件并恢复为空历史')
      }
    }
  )
  memoryStore = store
  const relationshipStore = new RelationshipMemoryStore(
    join(app.getPath('userData'), 'relationships.json'),
    {
      onRecovery: () => {
        queueOutputStatus('角色关系记忆损坏，已备份原文件并恢复为空记录')
      }
    }
  )
  await relationshipStore.load()
  chatSessionController = new ChatSessionController({
    config: loadedConfig,
    applyCharacter: (config, characterId) => service.applyCharacter(config, characterId),
    applyVoiceConfig: (config, changes) => service.applyVoiceConfig(config, changes),
    persist: async (config) => {
      await service.save(config)
      appConfig = config
    },
    createProvider: (config) => new OpenAICompatibleProvider({
      baseUrl: config.llm.baseUrl,
      apiKey: service.getApiKey(config),
      sessionId: config.llm.sessionId,
      model: config.llm.model,
      temperature: config.llm.temperature,
      timeoutMs: config.llm.timeoutMs
    }),
    cancelVoice: () => {
      voiceManager?.cancelSpeech()
      audioPlayer?.stopAll()
    },
    applyVoice: (voiceId) => voiceManager?.setVoice(voiceId),
    clearMemory: () => store.clear(),
    onChatEvent: handleChatEvent,
    onClear: (requestId) => {
      sendToOutput('chat:clear', { requestId })
    },
    onCharacterChanged: (character) => {
      sendToOutput('character:changed', {
        id: character.id,
        name: character.name
      })
    },
    onError: (requestId, message) => {
      sendToOutput('chat:error', { requestId, message })
    },
    relationshipStore,
    onRelationshipError: (error) => {
      writeErrorLog(error)
      queueOutputStatus('角色关系记忆保存失败，本次记录可能无法保留')
    }
  })
  const past = await store.load()
  if (past.length > 0) {
    chatSessionController.restore(past.map(({ role, content }) => ({ role, content })))
  }

  registerIpcHandlers(ipcMain, {
    sendToOutput,
    isTrustedOutput,
    markRendererReady: (initialStatus) => outputStatusQueue.markReady(initialStatus),
    interactionState,
    getChatSessionController: () => chatSessionController,
    getVoiceManager: () => voiceManager,
    getSttManager: () => sttManager,
    getAudioSink: () => audioSink,
    getMemoryStore: () => memoryStore,
    getConfigService: () => configService,
    getAppConfig: () => appConfig,
    writeErrorLog
  })

  createOutputWindow()

  setInterval(() => {
    if (!outputWindow || !interactionState.modelBounds) return
    const cursor = screen.getCursorScreenPoint()
    const winBounds = outputWindow.getBounds()
    const shouldIntercept = shouldInterceptCursor({
      cursor,
      windowBounds: winBounds,
      modelBounds: interactionState.modelBounds,
      panelBounds: interactionState.panelBounds,
      dragging: interactionState.dragging,
      panelInteracting: interactionState.panelInteracting
    })
    if (shouldIntercept !== interactionState.mouseInterceptEnabled) {
      interactionState.mouseInterceptEnabled = shouldIntercept
      outputWindow.setIgnoreMouseEvents(!shouldIntercept)
    }
  }, 30)

  for (const [accelerator, id] of SHORTCUTS) {
    const ok = globalShortcut.register(accelerator, () => {
      sendToOutput('model:switch', id)
    })
    if (!ok) console.warn(`shortcut registration failed: ${accelerator}`)
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createOutputWindow()
    }
  })
})

app.on('before-quit', (event) => {
  if ((!voiceManager && !sttManager) || quitting) return
  event.preventDefault()
  quitting = true
  chatSessionController?.dispose()
  void Promise.all([
    voiceManager?.dispose() ?? Promise.resolve(),
    sttManager?.dispose() ?? Promise.resolve()
  ]).finally(() => {
    audioPlayer?.stopAll()
    app.quit()
  })
})

app.on('will-quit', () => globalShortcut.unregisterAll())

process.on('uncaughtException', (error) => {
  writeErrorLog(error)
  console.error('uncaughtException', error)
})

process.on('unhandledRejection', (error) => {
  writeErrorLog(error)
  console.error('unhandledRejection', error)
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
