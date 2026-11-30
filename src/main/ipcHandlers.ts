import type { IpcMain, WebContents } from 'electron'
import { handleModelReport } from './chat/modelChangeRouter'
import type { ChatSessionController } from './chat/chatSessionController'
import type { ConfigService } from './config'
import { validateLLMSettingsSave } from './configValidation'
import type { MemoryStore } from './memory/memoryStore'
import type { STTManager } from './voice/sttManager'
import type { TTSManager } from './voice/ttsManager'
import type { ElectronAudioSink } from './voice/electronAudioSink'
import type { WindowInteractionState } from './windowInteraction'
import {
  selectRecentChatHistory,
  type AppConfig
} from '../shared/chat'
import type { VoiceId } from '../shared/voice'
import { isVoiceId } from '../shared/voice'

type IpcRegistrar = Pick<IpcMain, 'on' | 'handle'>
type ChatSessionIpc = Pick<
  ChatSessionController,
  'send' | 'clear' | 'switchToVoice' | 'switchToModel' | 'updateConfig'
>
type VoiceManagerIpc = Pick<
  TTSManager,
  'stateMessage' | 'setEnabled' | 'setVoiceConversation' | 'trackModel'
>
type SttManagerIpc = Pick<STTManager, 'transcribe'>
type AudioSinkIpc = Pick<
  ElectronAudioSink,
  'handlePlaybackEnded' | 'handlePlaybackError'
>
type MemoryStoreIpc = Pick<MemoryStore, 'load'>

export interface IpcHandlerContext {
  sendToOutput(channel: string, payload?: unknown): void
  isTrustedOutput(contents: WebContents): boolean
  markRendererReady(initialStatus: string): void
  interactionState: WindowInteractionState
  getChatSessionController(): ChatSessionIpc | null
  getVoiceManager(): VoiceManagerIpc | null
  getSttManager(): SttManagerIpc | null
  getAudioSink(): AudioSinkIpc | null
  getMemoryStore(): MemoryStoreIpc | null
  getConfigService(): Pick<ConfigService, 'applySave' | 'toView'> | null
  getAppConfig(): AppConfig | null
  writeErrorLog(error: unknown): void
}

export function registerIpcHandlers(
  ipc: IpcRegistrar,
  context: IpcHandlerContext
): void {
  ipc.on('status', (_event, status: string) => {
    context.sendToOutput('app:status', status)
  })

  ipc.on('renderer:ready', (event, initialStatus: unknown) => {
    if (!context.isTrustedOutput(event.sender) || typeof initialStatus !== 'string') return
    context.markRendererReady(initialStatus)
  })

  ipc.on('action:play', (_event, action: string) => {
    context.sendToOutput('action:play', action)
  })

  ipc.on('model:changed', (_event, payload: { id?: string; initial?: boolean }) => {
    if (!payload || typeof payload.id !== 'string') return
    const controller = context.getChatSessionController()
    if (!controller) return
    void handleModelReport(
      { id: payload.id, initial: payload.initial },
      controller,
      { trackModel: (id) => context.getVoiceManager()?.trackModel(id) }
    ).catch(context.writeErrorLog)
  })

  ipc.on('model:switch-request', (_event, id: string) => {
    context.sendToOutput('model:switch', id)
  })

  ipc.on('model:bounds', (_event, bounds: { x: number; y: number; width: number; height: number }) => {
    context.interactionState.modelBounds = bounds
  })

  ipc.on('panel:bounds', (_event, bounds: {
    x: number
    y: number
    width: number
    height: number
  } | null) => {
    context.interactionState.panelBounds = bounds
  })

  ipc.on('panel:interaction', (_event, active: boolean) => {
    context.interactionState.panelInteracting = Boolean(active)
  })

  ipc.on('drag-state', (_event, dragging: boolean) => {
    context.interactionState.dragging = dragging
  })

  ipc.on('chat:send', (_event, payload: { requestId: string; text: string }) => {
    if (!payload?.requestId || typeof payload.text !== 'string') return
    void context.getChatSessionController()?.send(payload.requestId, payload.text)
  })

  ipc.on('chat:clear', (_event, payload: { requestId: string }) => {
    if (!payload?.requestId) return
    void context.getChatSessionController()?.clear(payload.requestId)
  })

  ipc.handle('chat:history', async () => {
    const entries = (await context.getMemoryStore()?.load()) ?? []
    return selectRecentChatHistory(entries, context.getAppConfig()?.llm.maxHistory ?? 0)
  })

  ipc.handle('voice:get', (_event, requestId: string) => (
    context.getVoiceManager()?.stateMessage(requestId) ?? null
  ))

  ipc.on('stt:transcribe', (_event, payload: {
    requestId: string
    audio: Uint8Array
  }) => {
    if (!payload?.requestId) return
    void context.getSttManager()?.transcribe(payload.audio, payload.requestId)
  })

  ipc.on('voice:set-enabled', (_event, payload: {
    requestId: string
    enabled: boolean
  }) => {
    if (!payload?.requestId) return
    void context.getVoiceManager()?.setEnabled(Boolean(payload.enabled), payload.requestId)
  })

  ipc.on('voice:set-voice', (_event, payload: {
    requestId: string
    voiceId: VoiceId
  }) => {
    if (!payload?.requestId || !isVoiceId(payload.voiceId)) return
    void context.getChatSessionController()?.switchToVoice(
      payload.voiceId,
      payload.requestId
    )
  })

  ipc.on('voice:set-conversation', (_event, payload: {
    requestId: string
    enabled: boolean
  }) => {
    if (!payload?.requestId) return
    context.getVoiceManager()?.setVoiceConversation(Boolean(payload.enabled))
  })

  ipc.on('voice:playback-ended', (_event, payload: {
    requestId: string
    playbackId: string
  }) => {
    context.getAudioSink()?.handlePlaybackEnded(payload.playbackId)
  })

  ipc.on('voice:playback-error', (_event, payload: {
    requestId: string
    playbackId: string
    message: string
  }) => {
    context.getAudioSink()?.handlePlaybackError(payload.playbackId, payload.message)
  })

  ipc.handle('config:get', () => {
    const configService = context.getConfigService()
    const config = context.getAppConfig()
    if (!configService || !config) return null
    return configService.toView(config)
  })

  ipc.handle('config:save', async (_event, save: unknown) => {
    const configService = context.getConfigService()
    const config = context.getAppConfig()
    if (!configService || !config) return null
    const validated = validateLLMSettingsSave(save)
    const nextConfig = configService.applySave(config, validated)
    await context.getChatSessionController()?.updateConfig(nextConfig)
    const currentConfig = context.getAppConfig()
    return currentConfig ? configService.toView(currentConfig) : null
  })
}
