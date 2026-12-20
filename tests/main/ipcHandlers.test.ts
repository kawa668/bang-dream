import { describe, expect, it, vi } from 'vitest'
import type { AppConfig, LLMSettingsSave } from '../../src/shared/chat'
import { registerIpcHandlers } from '../../src/main/ipcHandlers'
import { MAX_IPC_STT_AUDIO_BYTES } from '../../src/main/security/ipcValidation'

interface FakeFrame {
  processId: number
  routingId: number
}

interface FakeSender {
  mainFrame?: FakeFrame
}

type Handler = (event: {
  sender: unknown
  senderFrame: FakeFrame | null
}, ...args: unknown[]) => unknown

function mainFrameOf(sender: unknown): FakeFrame | null {
  if (typeof sender !== 'object' || sender === null) return null
  const mainFrame = (sender as FakeSender).mainFrame
  return mainFrame ?? null
}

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
    this.emitFromFrame(channel, sender, mainFrameOf(sender), ...args)
  }

  emitFromFrame(
    channel: string,
    sender: unknown,
    senderFrame: FakeFrame | null,
    ...args: unknown[]
  ): void {
    const handler = this.listeners.get(channel)
    if (!handler) throw new Error(`missing listener: ${channel}`)
    handler({ sender, senderFrame }, ...args)
  }

  invoke(channel: string, sender: unknown, ...args: unknown[]): Promise<unknown> {
    return this.invokeFromFrame(channel, sender, mainFrameOf(sender), ...args)
  }

  invokeFromFrame(
    channel: string,
    sender: unknown,
    senderFrame: FakeFrame | null,
    ...args: unknown[]
  ): Promise<unknown> {
    const handler = this.handlers.get(channel)
    if (!handler) throw new Error(`missing handler: ${channel}`)
    return Promise.resolve().then(() => handler({ sender, senderFrame }, ...args))
  }
}

function createConfig(): AppConfig {
  return {
    llm: {
      baseUrl: 'https://example.com/v1',
      apiKeyEncrypted: '',
      apiKeyOrigin: '',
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
    currentCharacter: 'mutsumi',
    currentModel: 'casual'
  }
}

function createHarness() {
  const ipc = new FakeIpcMain()
  const trustedSender = {
    id: 'trusted',
    mainFrame: { processId: 1, routingId: 1 }
  }
  let currentConfig = createConfig()
  const nextConfig = createConfig()
  nextConfig.llm.model = 'model-2'
  const configView = {
    baseUrl: nextConfig.llm.baseUrl,
    model: nextConfig.llm.model,
    characterId: 'mutsumi' as const,
    characterName: '若叶睦',
    currentModel: 'casual',
    temperature: nextConfig.llm.temperature,
    timeoutMs: nextConfig.llm.timeoutMs,
    maxHistory: nextConfig.llm.maxHistory,
    hasApiKey: false
  }
  const chatController = {
    send: vi.fn().mockResolvedValue(undefined),
    clear: vi.fn().mockResolvedValue(undefined),
    switchToVoice: vi.fn().mockResolvedValue(true),
    switchToModel: vi.fn(async (id: string) => {
      currentConfig = { ...currentConfig, currentModel: id }
      return true
    }),
    updateConfig: vi.fn(async (update: (config: AppConfig) => AppConfig) => {
      currentConfig = update(currentConfig)
      return currentConfig
    }),
    captureSpeechEpoch: vi.fn(() => 1),
    isSpeechEpochCurrent: vi.fn(() => true)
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
    applySave: vi.fn((_config: AppConfig, save: LLMSettingsSave) => ({
      ...nextConfig,
      llm: {
        ...nextConfig.llm,
        baseUrl: save.baseUrl,
        model: save.model,
        temperature: save.temperature,
        timeoutMs: save.timeoutMs,
        maxHistory: save.maxHistory
      }
    })),
    getCurrent: vi.fn(() => currentConfig),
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
      'model:initial',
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
      'model:commit',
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

  it('forwards STT results only while their captured chat context is current', async () => {
    const { ipc, trustedSender, chatController, sttManager, context } = createHarness()
    let resolveStale!: (text: string) => void
    sttManager.transcribe.mockReturnValueOnce(new Promise<string>((resolve) => {
      resolveStale = resolve
    }))
    chatController.captureSpeechEpoch.mockReturnValueOnce(3)
    chatController.isSpeechEpochCurrent.mockReturnValueOnce(false)

    ipc.emit('stt:transcribe', trustedSender, {
      requestId: 'stt-stale',
      audio: new Uint8Array([1])
    })
    resolveStale('过期识别')
    await vi.waitFor(() => {
      expect(chatController.isSpeechEpochCurrent).toHaveBeenCalledWith(3)
    })
    expect(context.sendToOutput).not.toHaveBeenCalledWith(
      'stt:result',
      expect.anything()
    )

    sttManager.transcribe.mockResolvedValueOnce('当前识别')
    chatController.captureSpeechEpoch.mockReturnValueOnce(4)
    chatController.isSpeechEpochCurrent.mockReturnValueOnce(true)
    ipc.emit('stt:transcribe', trustedSender, {
      requestId: 'stt-current',
      audio: new Uint8Array([2])
    })

    await vi.waitFor(() => {
      expect(context.sendToOutput).toHaveBeenCalledWith('stt:result', {
        requestId: 'stt-current',
        text: '当前识别'
      })
    })
  })

  it('tracks the initial model without changing the configured character', async () => {
    const { ipc, trustedSender, chatController, voiceManager } = createHarness()

    ipc.emit('model:initial', trustedSender, '037_casual-2023')
    ipc.emit('model:initial', { id: 'untrusted' }, 'casual')

    expect(chatController.switchToModel).not.toHaveBeenCalled()
    expect(voiceManager.trackModel).toHaveBeenCalledOnce()
    expect(voiceManager.trackModel).toHaveBeenCalledWith('037_casual-2023')
  })

  it('commits a model switch and returns the authoritative character', async () => {
    const { ipc, trustedSender, chatController, configService, voiceManager } = createHarness()

    const result = await ipc.invoke('model:commit', trustedSender, '037_casual-2023')

    expect(chatController.switchToModel).toHaveBeenCalledWith(
      '037_casual-2023',
      expect.stringMatching(/^model-switch-/)
    )
    expect(configService.getCurrent).toHaveBeenCalled()
    expect(voiceManager.trackModel).toHaveBeenCalledWith('037_casual-2023')
    expect(result).toEqual({
      model: '037_casual-2023',
      characterId: 'mutsumi',
      characterName: '若叶睦'
    })
  })

  it('rejects invalid or untrusted model commits before switching', async () => {
    const { ipc, trustedSender, chatController } = createHarness()

    await expect(ipc.invoke('model:commit', { id: 'untrusted' }, 'casual'))
      .rejects.toThrow('不可信')
    await expect(ipc.invoke('model:commit', trustedSender, '   '))
      .rejects.toThrow('无效')
    expect(chatController.switchToModel).not.toHaveBeenCalled()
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

  it('rejects untrusted senders and child frames on every channel', async () => {
    const {
      ipc,
      trustedSender,
      chatController,
      voiceManager,
      sttManager,
      audioSink,
      memoryStore,
      configService,
      context
    } = createHarness()
    const untrustedSender = {
      id: 'untrusted',
      mainFrame: { processId: 2, routingId: 1 }
    }
    const emitCalls: Record<string, unknown[]> = {
      'action:play': ['Idle'],
      'chat:clear': [{ requestId: 'clear-1' }],
      'chat:send': [{ requestId: 'chat-1', text: '你好' }],
      'drag-state': [true],
      'model:bounds': [{ x: 0, y: 0, width: 10, height: 10 }],
      'model:initial': ['casual'],
      'model:switch-request': ['event'],
      'panel:bounds': [{ x: 0, y: 0, width: 10, height: 10 }],
      'panel:interaction': [true],
      'renderer:ready': ['就绪'],
      status: ['状态'],
      'stt:transcribe': [{ requestId: 'stt-1', audio: new Uint8Array([1]) }],
      'voice:playback-ended': [{ requestId: 'voice-1', playbackId: 'playback-1' }],
      'voice:playback-error': [{
        requestId: 'voice-1',
        playbackId: 'playback-1',
        message: '失败'
      }],
      'voice:set-conversation': [{ requestId: 'voice-1', enabled: true }],
      'voice:set-enabled': [{ requestId: 'voice-1', enabled: true }],
      'voice:set-voice': [{ requestId: 'voice-1', voiceId: '若叶睦' }]
    }
    const invokeCalls: Record<string, unknown[]> = {
      'chat:history': [],
      'config:get': [],
      'config:save': [{
        baseUrl: 'https://example.com/v1',
        apiKey: '',
        model: 'model-2',
        temperature: 0.7,
        timeoutMs: 20000,
        maxHistory: 8
      }],
      'model:commit': ['casual'],
      'voice:get': ['voice-1']
    }

    for (const [channel, args] of Object.entries(emitCalls)) {
      ipc.emit(channel, untrustedSender, ...args)
    }
    for (const [channel, args] of Object.entries(invokeCalls)) {
      await expect(ipc.invoke(channel, untrustedSender, ...args))
        .rejects.toThrow('不可信')
    }

    const childFrame = { processId: 1, routingId: 2 }
    ipc.emitFromFrame('status', trustedSender, childFrame, '子帧状态')
    ipc.emitFromFrame('chat:send', trustedSender, childFrame, {
      requestId: 'chat-child',
      text: '子帧消息'
    })
    await expect(
      ipc.invokeFromFrame('chat:history', trustedSender, childFrame)
    ).rejects.toThrow('不可信')
    await expect(
      ipc.invokeFromFrame('config:get', trustedSender, null)
    ).rejects.toThrow('不可信')

    expect(context.sendToOutput).not.toHaveBeenCalled()
    expect(context.markRendererReady).not.toHaveBeenCalled()
    expect(context.interactionState).toEqual({
      modelBounds: null,
      panelBounds: null,
      dragging: false,
      panelInteracting: false,
      mouseInterceptEnabled: false
    })
    expect(chatController.send).not.toHaveBeenCalled()
    expect(chatController.clear).not.toHaveBeenCalled()
    expect(chatController.switchToVoice).not.toHaveBeenCalled()
    expect(chatController.switchToModel).not.toHaveBeenCalled()
    expect(chatController.updateConfig).not.toHaveBeenCalled()
    expect(chatController.captureSpeechEpoch).not.toHaveBeenCalled()
    expect(voiceManager.stateMessage).not.toHaveBeenCalled()
    expect(voiceManager.setEnabled).not.toHaveBeenCalled()
    expect(voiceManager.setVoiceConversation).not.toHaveBeenCalled()
    expect(voiceManager.trackModel).not.toHaveBeenCalled()
    expect(sttManager.transcribe).not.toHaveBeenCalled()
    expect(audioSink.handlePlaybackEnded).not.toHaveBeenCalled()
    expect(audioSink.handlePlaybackError).not.toHaveBeenCalled()
    expect(memoryStore.load).not.toHaveBeenCalled()
    expect(configService.applySave).not.toHaveBeenCalled()
    expect(configService.getCurrent).not.toHaveBeenCalled()
    expect(configService.toView).not.toHaveBeenCalled()
  })

  it('ignores malformed runtime payloads before calling services', async () => {
    const {
      ipc,
      trustedSender,
      chatController,
      voiceManager,
      sttManager,
      audioSink,
      context
    } = createHarness()
    const long = (length: number): string => 'x'.repeat(length)
    const invalidRects: unknown[] = [
      null,
      [],
      {},
      { x: Number.NaN, y: 0, width: 10, height: 10 },
      { x: 0, y: Number.POSITIVE_INFINITY, width: 10, height: 10 },
      { x: 0, y: 0, width: -1, height: 10 },
      { x: 0, y: 0, width: 10, height: -1 },
      { x: 0, y: 0, width: '10', height: 10 }
    ]

    for (const value of [42, long(1025)]) {
      ipc.emit('status', trustedSender, value)
      ipc.emit('renderer:ready', trustedSender, value)
    }
    for (const action of ['', '   ', long(129), 42]) {
      ipc.emit('action:play', trustedSender, action)
    }
    for (const modelId of ['', '   ', long(129), 42]) {
      ipc.emit('model:initial', trustedSender, modelId)
      ipc.emit('model:switch-request', trustedSender, modelId)
    }
    for (const rect of invalidRects) {
      ipc.emit('model:bounds', trustedSender, rect)
      if (rect !== null) ipc.emit('panel:bounds', trustedSender, rect)
    }
    for (const value of ['true', 1, null]) {
      ipc.emit('panel:interaction', trustedSender, value)
      ipc.emit('drag-state', trustedSender, value)
    }

    const inheritedPayload = Object.create({
      requestId: 'inherited',
      text: '不应读取继承字段'
    }) as unknown
    for (const payload of [
      null,
      [],
      {},
      { requestId: '', text: '你好' },
      { requestId: '   ', text: '你好' },
      { requestId: long(129), text: '你好' },
      { requestId: 'chat-1', text: 42 },
      { requestId: 'chat-1', text: '   ' },
      { requestId: 'chat-1', text: long(32001) },
      inheritedPayload
    ]) {
      ipc.emit('chat:send', trustedSender, payload)
    }
    for (const payload of [
      null,
      {},
      { requestId: '' },
      { requestId: long(129) }
    ]) {
      ipc.emit('chat:clear', trustedSender, payload)
    }

    const oversizedAudio = new Uint8Array(MAX_IPC_STT_AUDIO_BYTES + 1)
    for (const payload of [
      null,
      {},
      { requestId: '', audio: new Uint8Array([1]) },
      { requestId: long(129), audio: new Uint8Array([1]) },
      { requestId: 'stt-1', audio: null },
      { requestId: 'stt-1', audio: [] },
      { requestId: 'stt-1', audio: new Uint8Array(0) },
      { requestId: 'stt-1', audio: oversizedAudio }
    ]) {
      ipc.emit('stt:transcribe', trustedSender, payload)
    }

    for (const payload of [
      null,
      {},
      { requestId: 'voice-1', enabled: 'true' },
      { requestId: 'voice-1', enabled: 1 },
      { requestId: '', enabled: true },
      { requestId: long(129), enabled: true }
    ]) {
      ipc.emit('voice:set-enabled', trustedSender, payload)
      ipc.emit('voice:set-conversation', trustedSender, payload)
    }
    for (const payload of [
      null,
      {},
      { requestId: 'voice-1', voiceId: '不存在' },
      { requestId: '', voiceId: '若叶睦' }
    ]) {
      ipc.emit('voice:set-voice', trustedSender, payload)
    }
    for (const payload of [
      null,
      {},
      { requestId: 'voice-1', playbackId: '' },
      { requestId: 'voice-1', playbackId: long(129) },
      { requestId: '', playbackId: 'playback-1' }
    ]) {
      ipc.emit('voice:playback-ended', trustedSender, payload)
      ipc.emit('voice:playback-error', trustedSender, {
        ...(payload as Record<string, unknown>),
        message: '失败'
      })
    }
    for (const message of [42, long(1025)]) {
      ipc.emit('voice:playback-error', trustedSender, {
        requestId: 'voice-1',
        playbackId: 'playback-1',
        message
      })
    }

    for (const requestId of ['', '   ', long(129), 42]) {
      await expect(ipc.invoke('voice:get', trustedSender, requestId))
        .resolves.toBeNull()
    }

    expect(context.sendToOutput).not.toHaveBeenCalled()
    expect(context.markRendererReady).not.toHaveBeenCalled()
    expect(context.interactionState).toEqual({
      modelBounds: null,
      panelBounds: null,
      dragging: false,
      panelInteracting: false,
      mouseInterceptEnabled: false
    })
    expect(chatController.send).not.toHaveBeenCalled()
    expect(chatController.clear).not.toHaveBeenCalled()
    expect(chatController.switchToVoice).not.toHaveBeenCalled()
    expect(chatController.captureSpeechEpoch).not.toHaveBeenCalled()
    expect(voiceManager.stateMessage).not.toHaveBeenCalled()
    expect(voiceManager.setEnabled).not.toHaveBeenCalled()
    expect(voiceManager.setVoiceConversation).not.toHaveBeenCalled()
    expect(voiceManager.trackModel).not.toHaveBeenCalled()
    expect(sttManager.transcribe).not.toHaveBeenCalled()
    expect(audioSink.handlePlaybackEnded).not.toHaveBeenCalled()
    expect(audioSink.handlePlaybackError).not.toHaveBeenCalled()
  })

  it('applies validated interaction bounds and forwards voice controls', async () => {
    const { ipc, trustedSender, voiceManager, context } = createHarness()

    ipc.emit('status', trustedSender, '已就绪')
    ipc.emit('action:play', trustedSender, 'Idle')
    ipc.emit('model:switch-request', trustedSender, '  event  ')
    ipc.emit('model:bounds', trustedSender, {
      x: -12.5,
      y: 4,
      width: 320.5,
      height: 480
    })
    ipc.emit('panel:bounds', trustedSender, {
      x: 10,
      y: 20,
      width: 300,
      height: 400
    })
    ipc.emit('panel:interaction', trustedSender, true)
    ipc.emit('drag-state', trustedSender, true)
    ipc.emit('voice:set-enabled', trustedSender, {
      requestId: 'voice-enabled',
      enabled: true
    })
    ipc.emit('voice:set-conversation', trustedSender, {
      requestId: 'voice-conversation',
      enabled: true
    })
    const voiceState = await ipc.invoke('voice:get', trustedSender, 'voice-get')

    expect(context.sendToOutput).toHaveBeenCalledWith('app:status', '已就绪')
    expect(context.sendToOutput).toHaveBeenCalledWith('action:play', 'Idle')
    expect(context.sendToOutput).toHaveBeenCalledWith('model:switch', 'event')
    expect(context.interactionState.modelBounds).toEqual({
      x: -12.5,
      y: 4,
      width: 320.5,
      height: 480
    })
    expect(context.interactionState.panelBounds).toEqual({
      x: 10,
      y: 20,
      width: 300,
      height: 400
    })
    expect(context.interactionState.panelInteracting).toBe(true)
    expect(context.interactionState.dragging).toBe(true)
    expect(voiceManager.setEnabled).toHaveBeenCalledWith(true, 'voice-enabled')
    expect(voiceManager.setVoiceConversation).toHaveBeenCalledWith(true)
    expect(voiceManager.stateMessage).toHaveBeenCalledWith('voice-get')
    expect(voiceState).toMatchObject({ state: { runtimeState: 'off' } })

    ipc.emit('panel:bounds', trustedSender, null)
    expect(context.interactionState.panelBounds).toBeNull()
  })
})
