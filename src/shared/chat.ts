import type { VoiceId } from './voice'
import type { CharacterId } from './characterProfiles'
import type { OutfitId } from './types'

export type ChatRole = 'system' | 'user' | 'assistant'

export interface ChatMessage {
  role: ChatRole
  content: string
}

export interface LLMConfig {
  baseUrl: string
  apiKeyEncrypted: string
  apiKeyOrigin: string
  sessionId: string
  model: string
  temperature: number
  timeoutMs: number
  maxHistory: number
}

export interface VoiceConfig {
  enabled: boolean
  selectedVoice: VoiceId
  ttsEndpoint: string
  sttEndpoint: string
  whisperModel: string
  sttPrecision: string
  sttTimeoutMs: number
  sttTranscriptionTimeoutMs: number
  gptSovitsDir: string
  trainingAudioDir: string
  startupTimeoutMs: number
  voiceConversationEnabled: boolean
}

export interface AppConfig {
  llm: LLMConfig
  voice: VoiceConfig
  currentCharacter: CharacterId
  currentModel: OutfitId
}

export interface LLMSettingsView {
  baseUrl: string
  model: string
  characterId: CharacterId
  characterName: string
  currentModel: OutfitId
  temperature: number
  timeoutMs: number
  maxHistory: number
  hasApiKey: boolean
  apiKeyError?: string
}

export interface ModelSwitchResult {
  model: OutfitId
  characterId: CharacterId
  characterName: string
}

export interface LLMSettingsSave {
  baseUrl: string
  apiKey: string
  model: string
  temperature: number
  timeoutMs: number
  maxHistory: number
}

export interface ChatHistoryEntry {
  role: 'user' | 'assistant'
  content: string
  createdAt: number
}

export interface ChatTurn {
  user: string
  assistant: string
}

export function selectRecentChatHistory(
  entries: ChatHistoryEntry[],
  maxHistory: number
): ChatHistoryEntry[] {
  const limit = Number.isFinite(maxHistory)
    ? Math.max(0, Math.floor(maxHistory))
    : 0
  return limit === 0 ? [] : entries.slice(-limit)
}
