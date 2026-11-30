import { describe, expect, it, vi } from 'vitest'
import type { AppConfig, LLMSettingsSave } from '../../src/shared/chat'
import { registerIpcHandlers } from '../../src/main/ipcHandlers'

type Handler = (event: { sender: unknown }, ...args: unknown[]) => unknown

class FakeIpcMain {
  private readonly listeners = new Map<string, Handler>()
  private readonly handlers = new Map<string, Handler>()

  readonly onChannels: string[] = []
  readonly handleChannels: string[] = []

  readonly on = (channel: string, handler: Handler): void => {
    this.onChannels.push(channel)
    this.listeners.set(channel, handler)
  }

  readonly handle = (channel: string, handler: Handler): void => {
    this.handleChannels.push(channel)
    this.handlers.set(channel, handler)
  }

  emit(channel: string, sender: unknown, ...args: unknown[]): void {
    const handler = this.listeners.get(channel)
    if (!handler) throw new Error(`missing listener: ${channel}`)
    handler({ sender }, ...args)
  }

  invoke(channel: string, sender: unknown, ...args: unknown[]): Promise<unknown> {
    const handler = this.handlers.get(channel)
    if (!handler) throw new Error(`missing handler: ${channel}`)
    return Promise.resolve(handler({ sender }, ...args))
  }
}

function createConfig(): AppConfig {
  return {
    llm: {
      baseUrl: 'https://example.com/v1',
      apiKeyEncrypted: '',
      sessionId: 'session-1',
      model: 'model-1',
      temperature: 0.8,
      timeoutMs: 30000,
      maxHistory: 2
    },
    voice: {
      enabled: false,
      selectedVoice: '若叶睦',
      ttsEndpoint: 'http://127.0.0.1:9880',
      sttEndpoint: 'http://127.0.0.1:9881',
      whisperModel: 'large-v3-turbo',
      sttPrecision: 'auto',
      sttTimeoutMs: 600000,
      sttTranscriptionTimeoutMs: 120000,
      gptSovitsDir: 'D:\\GPT-SOVITS',
      trainingAudioDir: 'D:\\training-audio',
      startupTimeoutMs: 300000,
      voiceConversationEnabled: false
    },
    currentCharacter: 'mutsumi'
  }
}

function createHarness() {
  const ipc = new FakeIpcMain()
  const trustedSender = { id: 'trusted' }
  const config = createConfig()
  let currentConfig: AppConfig | null = config
  const nextConfig = createConfig()
  nextConfig.llm.model = 'model-2'
  const configView = {
    baseUrl: nextConfig.llm.baseUrl,
    model: nextConfig.llm.model,
    characterId: 'mutsumi' as const,
    characterName: '若叶睦',
    temperature: nextConfig.llm.temperature,
    timeoutMs: nextConfig.llm.timeoutMs,
    maxHistory: nextConfig.llm.maxHistory,
    hasApiKey: false
  }
  const chatController = {
    send: vi.fn().mockResolvedValue(undefined),
    clear: vi.fn().mockResolvedValue(undefined),
    switchToVoice: vi.fn().mockResolvedValue(true),
    switchToModel: vi.fn().mockResolvedValue(true),
    updateConfig: vi.fn(async (updated: AppConfig) => {
      currentConfig = updated
    })
  }
  const voiceManager = {
    stateMessage: vi.fn(() => ({
      state: {
        enabled: false,
        selectedVoice: '若叶睦' as const,
        modelId: null,
        runtimeState: 'off' as const,
        voiceConversationEnabled: false
      }
    })),
    setEnabled: vi.fn().mockResolvedValue(undefined),
    setVoiceConversation: vi.fn(),
    trackModel: vi.fn()
  }
  const sttManager = {
    transcribe: vi.fn().mockResolvedValue('')
  }
  const audioSink = {
    handlePlaybackEnded: vi.fn(),
    handlePlaybackError: vi.fn()
  }
  const memoryStore = {
    load: vi.fn().mockResolvedValue([])
  }
  const configService = {
    applySave: vi.fn(() => nextConfig),
    toView: vi.fn(() => configView)
  }
  const context = {
    sendToOutput: vi.fn(),
    isTrustedOutput: vi.fn((sender: unknown) => sender === trustedSender),
    markRendererReady: vi.fn(),
    interactionState: {
      modelBounds: null,
      panelBounds: null,
      dragging: false,
      panelInteracting: false,
      mouseInterceptEnabled: false
    },
    getChatSessionController: () => chatController,
    getVoiceManager: () => voiceManager,
    getSttManager: () => sttManager,
    getAudioSink: () => audioSink,
    getMemoryStore: () => memoryStore,
    getConfigService: () => configService,
    getAppConfig: () => currentConfig,
    writeErrorLog: vi.fn()
  }

  registerIpcHandlers(ipc as never, context)

  return {
    ipc,
    trustedSender,
    chatController,
    voiceManager,
    sttManager,
    audioSink,
    memoryStore,
    configService,
    context
  }
}

describe('registerIpcHandlers', () => {
  it('registers the complete renderer channel surface', () => {
    const { ipc } = createHarness()

    expect(ipc.onChannels.sort()).toEqual([
      'action:play',
      'chat:clear',
      'chat:send',
      'drag-state',
      'model:bounds',
      'model:changed',
      'model:switch-request',
      'panel:bounds',
      'panel:interaction',
      'renderer:ready',
      'status',
      'stt:transcribe',
      'voice:playback-ended',
      'voice:playback-error',
      'voice:set-conversation',
      'voice:set-enabled',
      'voice:set-voice'
    ])
    expect(ipc.handleChannels.sort()).toEqual([
      'chat:history',
      'config:get',
      'config:save',
      'voice:get'
    ])
  })

  it('marks renderer ready only for a trusted sender and string status', () => {
    const { ipc, trustedSender, context } = createHarness()

    ipc.emit('renderer:ready', trustedSender, '正在恢复聊天历史')
    ipc.emit('renderer:ready', { id: 'untrusted' }, '不可信状态')
    ipc.emit('renderer:ready', trustedSender, 42)

    expect(context.markRendererReady).toHaveBeenCalledOnce()
    expect(context.markRendererReady).toHaveBeenCalledWith('正在恢复聊天历史')
  })

  it('forwards chat send and clear requests to the session controller', () => {
    const { ipc, trustedSender, chatController } = createHarness()

    ipc.emit('chat:send', trustedSender, { requestId: 'chat-1', text: '你好' })
    ipc.emit('chat:clear', trustedSender, { requestId: 'chat-2' })

    expect(chatController.send).toHaveBeenCalledWith('chat-1', '你好')
    expect(chatController.clear).toHaveBeenCalledWith('chat-2')
  })

  it('routes valid voice changes through the chat session controller', () => {
    const { ipc, trustedSender, chatController } = createHarness()

    ipc.emit('voice:set-voice', trustedSender, {
      requestId: 'voice-1',
      voiceId: '若叶睦'
    })
    ipc.emit('voice:set-voice', trustedSender, {
      requestId: 'voice-2',
      voiceId: 'invalid-voice'
    })

    expect(chatController.switchToVoice).toHaveBeenCalledOnce()
    expect(chatController.switchToVoice).toHaveBeenCalledWith('若叶睦', 'voice-1')
  })

  it('settles playback by playback id without forwarding request id', () => {
    const { ipc, trustedSender, audioSink } = createHarness()

    ipc.emit('voice:playback-ended', trustedSender, {
      requestId: 'request-ignored',
      playbackId: 'playback-ended'
    })
    ipc.emit('voice:playback-error', trustedSender, {
      requestId: 'request-ignored',
      playbackId: 'playback-error',
      message: '播放失败'
    })

    expect(audioSink.handlePlaybackEnded).toHaveBeenCalledWith('playback-ended')
    expect(audioSink.handlePlaybackError).toHaveBeenCalledWith('playback-error', '播放失败')
  })

  it('returns the recent chat history limited by the current config', async () => {
    const { ipc, trustedSender, memoryStore } = createHarness()
    const history = [
      { role: 'user', content: '最早', createdAt: 1 },
      { role: 'assistant', content: '中间', createdAt: 2 },
      { role: 'user', content: '最新', createdAt: 3 }
    ]
    memoryStore.load.mockResolvedValue(history)

    await expect(ipc.invoke('chat:history', trustedSender)).resolves.toEqual(
      history.slice(-2)
    )
  })

  it('validates config before applying and waits for the session update', async () => {
    const { ipc, trustedSender, chatController, configService } = createHarness()
    const save: LLMSettingsSave = {
      baseUrl: 'https://example.com/v1',
      apiKey: '',
      model: 'model-2',
      temperature: 0.7,
      timeoutMs: 20000,
      maxHistory: 8
    }

    const result = await ipc.invoke('config:save', trustedSender, save)

    expect(configService.applySave).toHaveBeenCalledOnce()
    expect(chatController.updateConfig).toHaveBeenCalledOnce()
    expect(chatController.updateConfig.mock.invocationCallOrder[0]).toBeLessThan(
      configService.toView.mock.invocationCallOrder[0]
    )
    expect(result).toMatchObject({ model: 'model-2' })
  })

  it('rejects invalid config saves before applying them', async () => {
    const { ipc, trustedSender, chatController, configService } = createHarness()

    await expect(ipc.invoke('config:save', trustedSender, {
      baseUrl: 'not a url',
      apiKey: '',
      model: 'model-2',
      temperature: 0.7,
      timeoutMs: 20000,
      maxHistory: 8
    })).rejects.toThrow('baseUrl 无效')

    expect(configService.applySave).not.toHaveBeenCalled()
    expect(chatController.updateConfig).not.toHaveBeenCalled()
  })
})
