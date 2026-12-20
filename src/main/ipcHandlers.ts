import type { IpcMain, WebContents, WebFrameMain } from 'electron'
import type { ChatSessionController } from './chat/chatSessionController'
import type { ConfigService } from './config'
import { validateLLMSettingsSave } from './configValidation'
import type { MemoryStore } from './memory/memoryStore'
import type { STTManager } from './voice/sttManager'
import type { TTSManager } from './voice/ttsManager'
import type { ElectronAudioSink } from './voice/electronAudioSink'
import type { WindowInteractionState } from './windowInteraction'
import { commitModelSwitch, trackInitialModel } from './chat/modelChangeRouter'
import {
  selectRecentChatHistory,
  type ModelSwitchResult
} from '../shared/chat'
import type { OutfitId } from '../shared/types'
import {
  isBoundedIpcString,
  MAX_IPC_STATUS_LENGTH,
  parseChatSendPayload,
  parseIpcAction,
  parseIpcModelId,
  parseIpcRect,
  parseIpcRequestId,
  parsePlaybackEndedPayload,
  parsePlaybackErrorPayload,
  parseRequestIdPayload,
  parseTranscriptionPayload,
  parseVoiceSelectionPayload,
  parseVoiceTogglePayload
} from './security/ipcValidation'

type IpcRegistrar = Pick<IpcMain, 'on' | 'handle'>
type ChatSessionIpc = Pick<
  ChatSessionController,
  | 'send'
  | 'clear'
  | 'switchToVoice'
  | 'switchToModel'
  | 'updateConfig'
  | 'captureSpeechEpoch'
  | 'isSpeechEpochCurrent'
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
  getConfigService(): Pick<
    ConfigService,
    'applySave' | 'getCurrent' | 'toView'
  > | null
  writeErrorLog(error: unknown): void
}

function isTrustedIpcEvent(
  event: { sender: WebContents; senderFrame: WebFrameMain | null },
  context: IpcHandlerContext
): boolean {
  if (!context.isTrustedOutput(event.sender)) return false
  const frame = event.senderFrame
  const mainFrame = event.sender.mainFrame
  if (!frame || !mainFrame) return false
  if (frame === mainFrame) return true
  return Number.isInteger(frame.processId)
    && Number.isInteger(frame.routingId)
    && frame.processId === mainFrame.processId
    && frame.routingId === mainFrame.routingId
}

function assertTrustedIpcEvent(
  event: { sender: WebContents; senderFrame: WebFrameMain | null },
  context: IpcHandlerContext
): void {
  if (!isTrustedIpcEvent(event, context)) {
    throw new Error('不可信 IPC 来源')
  }
}

export function registerIpcHandlers(
  ipc: IpcRegistrar,
  context: IpcHandlerContext
): void {
  ipc.on('status', (event, status: unknown) => {
    if (
      !isTrustedIpcEvent(event, context)
      || !isBoundedIpcString(status, MAX_IPC_STATUS_LENGTH)
    ) {
      return
    }
    context.sendToOutput('app:status', status)
  })

  ipc.on('renderer:ready', (event, initialStatus: unknown) => {
    if (
      !isTrustedIpcEvent(event, context)
      || !isBoundedIpcString(initialStatus, MAX_IPC_STATUS_LENGTH)
    ) {
      return
    }
    context.markRendererReady(initialStatus)
  })

  ipc.on('action:play', (event, action: unknown) => {
    if (!isTrustedIpcEvent(event, context)) return
    const parsed = parseIpcAction(action)
    if (!parsed) return
    context.sendToOutput('action:play', parsed)
  })

  ipc.on('model:initial', (event, id: unknown) => {
    if (!isTrustedIpcEvent(event, context)) return
    const modelId = parseIpcModelId(id)
    if (!modelId) return
    trackInitialModel(modelId as OutfitId, context.getVoiceManager())
  })

  ipc.on('model:switch-request', (event, id: unknown) => {
    if (!isTrustedIpcEvent(event, context)) return
    const modelId = parseIpcModelId(id)
    if (!modelId) return
    context.sendToOutput('model:switch', modelId)
  })

  ipc.handle('model:commit', async (event, id: unknown): Promise<ModelSwitchResult> => {
    assertTrustedIpcEvent(event, context)
    const modelId = parseIpcModelId(id)
    if (!modelId) throw new Error('模型 ID 无效')
    const controller = context.getChatSessionController()
    const configService = context.getConfigService()
    if (!controller || !configService) throw new Error('聊天会话尚未就绪')

    return commitModelSwitch(
      modelId as OutfitId,
      controller,
      configService,
      context.getVoiceManager()
    )
  })

  ipc.on('model:bounds', (event, bounds: unknown) => {
    if (!isTrustedIpcEvent(event, context)) return
    const rect = parseIpcRect(bounds)
    if (!rect) return
    context.interactionState.modelBounds = rect
  })

  ipc.on('panel:bounds', (event, bounds: unknown) => {
    if (!isTrustedIpcEvent(event, context)) return
    if (bounds === null) {
      context.interactionState.panelBounds = null
      return
    }
    const rect = parseIpcRect(bounds)
    if (rect) context.interactionState.panelBounds = rect
  })

  ipc.on('panel:interaction', (event, active: unknown) => {
    if (!isTrustedIpcEvent(event, context) || typeof active !== 'boolean') return
    context.interactionState.panelInteracting = active
  })

  ipc.on('drag-state', (event, dragging: unknown) => {
    if (!isTrustedIpcEvent(event, context) || typeof dragging !== 'boolean') return
    context.interactionState.dragging = dragging
  })

  ipc.on('chat:send', (event, rawPayload: unknown) => {
    if (!isTrustedIpcEvent(event, context)) return
    const payload = parseChatSendPayload(rawPayload)
    if (!payload) return
    void context.getChatSessionController()?.send(payload.requestId, payload.text)
  })

  ipc.on('chat:clear', (event, rawPayload: unknown) => {
    if (!isTrustedIpcEvent(event, context)) return
    const payload = parseRequestIdPayload(rawPayload)
    if (!payload) return
    void context.getChatSessionController()?.clear(payload.requestId)
  })

  ipc.handle('chat:history', async (event) => {
    assertTrustedIpcEvent(event, context)
    const entries = (await context.getMemoryStore()?.load()) ?? []
    const configService = context.getConfigService()
    const maxHistory = configService ? configService.getCurrent().llm.maxHistory : 0
    return selectRecentChatHistory(entries, maxHistory)
  })

  ipc.handle('voice:get', (event, rawRequestId: unknown) => {
    assertTrustedIpcEvent(event, context)
    const requestId = parseIpcRequestId(rawRequestId)
    if (!requestId) return null
    return context.getVoiceManager()?.stateMessage(requestId) ?? null
  })

  ipc.on('stt:transcribe', (event, rawPayload: unknown) => {
    if (!isTrustedIpcEvent(event, context)) return
    const payload = parseTranscriptionPayload(rawPayload)
    if (!payload) return
    const manager = context.getSttManager()
    const controller = context.getChatSessionController()
    if (!manager || !controller) return
    const speechEpoch = controller.captureSpeechEpoch()
    void manager.transcribe(payload.audio, payload.requestId).then((text) => {
      if (!text || !controller.isSpeechEpochCurrent(speechEpoch)) return
      context.sendToOutput('stt:result', { requestId: payload.requestId, text })
    }).catch(context.writeErrorLog)
  })

  ipc.on('voice:set-enabled', (event, rawPayload: unknown) => {
    if (!isTrustedIpcEvent(event, context)) return
    const payload = parseVoiceTogglePayload(rawPayload)
    if (!payload) return
    void context.getVoiceManager()?.setEnabled(payload.enabled, payload.requestId)
  })

  ipc.on('voice:set-voice', (event, rawPayload: unknown) => {
    if (!isTrustedIpcEvent(event, context)) return
    const payload = parseVoiceSelectionPayload(rawPayload)
    if (!payload) return
    void context.getChatSessionController()?.switchToVoice(
      payload.voiceId,
      payload.requestId
    )
  })

  ipc.on('voice:set-conversation', (event, rawPayload: unknown) => {
    if (!isTrustedIpcEvent(event, context)) return
    const payload = parseVoiceTogglePayload(rawPayload)
    if (!payload) return
    context.getVoiceManager()?.setVoiceConversation(payload.enabled)
  })

  ipc.on('voice:playback-ended', (event, rawPayload: unknown) => {
    if (!isTrustedIpcEvent(event, context)) return
    const payload = parsePlaybackEndedPayload(rawPayload)
    if (!payload) return
    context.getAudioSink()?.handlePlaybackEnded(payload.playbackId)
  })

  ipc.on('voice:playback-error', (event, rawPayload: unknown) => {
    if (!isTrustedIpcEvent(event, context)) return
    const payload = parsePlaybackErrorPayload(rawPayload)
    if (!payload) return
    context.getAudioSink()?.handlePlaybackError(payload.playbackId, payload.message)
  })

  ipc.handle('config:get', (event) => {
    assertTrustedIpcEvent(event, context)
    const configService = context.getConfigService()
    if (!configService) return null
    return configService.toView(configService.getCurrent())
  })

  ipc.handle('config:save', async (event, save: unknown) => {
    assertTrustedIpcEvent(event, context)
    const configService = context.getConfigService()
    const controller = context.getChatSessionController()
    if (!configService || !controller) return null
    const validated = validateLLMSettingsSave(save)
    const committed = await controller.updateConfig(
      (current) => configService.applySave(current, validated)
    )
    return configService.toView(committed)
  })
}
