import type { OutfitId } from '../../shared/types'
import type {
  ChatHistoryEntry,
  LLMSettingsSave,
  LLMSettingsView,
  ModelSwitchResult
} from '../../shared/chat'
import type { CharacterId } from '../../shared/characterProfiles'
import type { RequestId } from '../../shared/requestId'
import type { SttStateMessage, VoiceId, VoiceStateMessage } from '../../shared/voice'

declare global {
  interface Window {
    api: {
      onModelSwitch: (callback: (id: OutfitId) => void) => () => void
      reportStatus: (status: string) => void
      reportRendererReady: (initialStatus: string) => void
      onStatus: (callback: (status: string) => void) => () => void
      playAction: (action: string) => void
      onActionPlay: (callback: (action: string) => void) => () => void
      commitModelSwitch: (id: OutfitId) => Promise<ModelSwitchResult>
      reportInitialModel: (id: OutfitId) => void
      requestModelSwitch: (id: OutfitId) => void
      reportModelBounds: (bounds: { x: number; y: number; width: number; height: number }) => void
      reportPanelBounds: (bounds: {
        x: number
        y: number
        width: number
        height: number
      } | null) => void
      reportPanelInteraction: (active: boolean) => void
      reportDragging: (dragging: boolean) => void
      sendChatMessage: (requestId: RequestId, text: string) => void
      clearChat: (requestId: RequestId) => void
      getChatHistory: () => Promise<ChatHistoryEntry[]>
      onChatStart: (callback: (event: { requestId: RequestId; text: string }) => void) => () => void
      onChatDelta: (callback: (event: { requestId: RequestId; delta: string }) => void) => () => void
      onChatComplete: (callback: (event: { requestId: RequestId; message: string; emotion?: string }) => void) => () => void
      onChatCancelled: (callback: (event: { requestId: RequestId; message: string }) => void) => () => void
      onChatError: (callback: (event: { requestId: RequestId; message: string }) => void) => () => void
      onChatClear: (callback: (event: { requestId: RequestId }) => void) => () => void
      onCharacterChanged: (callback: (character: { id: CharacterId; name: string }) => void) => () => void
      onVoicePlay: (callback: (payload: {
        requestId: RequestId
        playbackId: string
        audio: Uint8Array
      }) => void) => () => void
      onVoiceStop: (callback: (payload: {
        requestId: RequestId
        playbackId: string
      }) => void) => () => void
      reportVoiceEnded: (requestId: RequestId, playbackId: string) => void
      reportVoiceError: (requestId: RequestId, playbackId: string, message: string) => void
      getVoiceState: (requestId: RequestId) => Promise<VoiceStateMessage | null>
      setVoiceEnabled: (requestId: RequestId, enabled: boolean) => void
      setVoiceId: (requestId: RequestId, voiceId: VoiceId) => void
      setVoiceConversation: (requestId: RequestId, enabled: boolean) => void
      onVoiceState: (callback: (message: VoiceStateMessage) => void) => () => void
      transcribeAudio: (requestId: RequestId, audio: Uint8Array) => void
      onSttResult: (callback: (payload: { requestId: RequestId; text: string }) => void) => () => void
      onSttState: (callback: (message: SttStateMessage) => void) => () => void
      onAiExpression: (callback: (payload: { emotion: string }) => void) => () => void
      getConfig: () => Promise<LLMSettingsView | null>
      saveConfig: (settings: LLMSettingsSave) => Promise<LLMSettingsView | null>
    }
  }
}

export {}
