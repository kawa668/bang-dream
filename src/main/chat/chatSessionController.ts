import type { AppConfig, ChatMessage } from '../../shared/chat'
import {
  characterForModel,
  characterForVoice,
  profileForCharacter
} from '../../shared/characterProfiles'
import type { CharacterId, CharacterProfile } from '../../shared/characterProfiles'
import { buildCharacterSystemPrompt } from '../../shared/characterPrompt'
import type { RelationshipMemoryStorage } from './relationshipMemoryStore'
import { RelationshipTurnTracker } from './relationshipTurnTracker'
import type { VoiceId } from '../../shared/voice'
import { ChatManager } from './chatManager'
import type { ChatEvent } from './chatManager'
import { ConversationManager } from './conversationManager'
import type { LLMProvider } from './llmProvider'
import { SerialTaskQueue } from '../storage/serialJsonFile'

export interface ChatSessionControllerOptions {
  config: AppConfig
  applyCharacter: (config: AppConfig, characterId: CharacterId) => AppConfig
  applyVoiceConfig: (
    config: AppConfig,
    changes: VoiceSettingsChanges
  ) => AppConfig
  persist: (config: AppConfig) => Promise<void>
  createProvider: (config: AppConfig, profile: CharacterProfile) => LLMProvider
  cancelVoice: () => void
  applyVoice: (voiceId: VoiceId) => void
  clearMemory: () => Promise<void>
  onChatEvent: (event: ChatEvent) => void
  onClear: (requestId: string) => void
  onCharacterChanged: (character: CharacterProfile) => void
  onError: (requestId: string, message: string) => void
  relationshipStore: RelationshipMemoryStorage
  onRelationshipError: (error: unknown) => void
}

export interface VoiceSettingsChanges {
  enabled?: boolean
  selectedVoice?: VoiceId
  voiceConversationEnabled?: boolean
}

export class ChatSessionUpdateError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ChatSessionUpdateError'
  }
}

interface ChatSession {
  chat: ChatManager
}

export class ChatSessionController {
  private config: AppConfig
  private session: ChatSession
  private generation = 0
  private disposed = false
  private readonly mutationQueue = new SerialTaskQueue()
  private readonly relationshipTurns: RelationshipTurnTracker

  constructor(private readonly options: ChatSessionControllerOptions) {
    this.config = options.config
    this.relationshipTurns = new RelationshipTurnTracker(options.relationshipStore, {
      isCurrent: (characterId, generation) => (
        !this.disposed
        && this.config.currentCharacter === characterId
        && this.generation === generation
      ),
      onError: options.onRelationshipError
    })
    this.session = this.createSession(this.config, this.generation)
  }

  get characterId(): CharacterId {
    return this.config.currentCharacter
  }

  async switchTo(characterId: CharacterId, requestId: string): Promise<boolean> {
    return this.mutate(async () => {
      if (this.disposed) return false
      if (characterId === this.config.currentCharacter) return true

      const previousConfig = this.config
      const nextConfig = this.options.applyCharacter(previousConfig, characterId)
      const nextGeneration = this.generation + 1

      let nextSession: ChatSession
      try {
        nextSession = this.createSession(nextConfig, nextGeneration)
      } catch (error) {
        this.options.onError(requestId, errorMessage(error))
        return false
      }

      try {
        await this.options.persist(nextConfig)
      } catch (error) {
        this.options.onError(requestId, errorMessage(error))
        return false
      }

      try {
        await this.options.clearMemory()
      } catch (error) {
        const rollbackError = await this.options
          .persist(previousConfig)
          .then(() => null)
          .catch((rollback) => rollback)
        this.options.onError(
          requestId,
          rollbackError
            ? `${errorMessage(error)}；回滚配置失败：${errorMessage(rollbackError)}`
            : errorMessage(error)
        )
        return false
      }

      if (this.disposed) return false

      this.relationshipTurns.invalidate()
      this.session.chat.cancel()
      this.options.cancelVoice()
      this.generation = nextGeneration
      this.config = nextConfig
      this.session = nextSession
      this.options.applyVoice(nextConfig.voice.selectedVoice)
      this.options.onClear(requestId)
      this.options.onCharacterChanged(profileForCharacter(nextConfig.currentCharacter))
      return true
    })
  }

  async switchToVoice(voiceId: VoiceId, requestId: string): Promise<boolean> {
    return this.switchTo(characterForVoice(voiceId), requestId)
  }

  async switchToModel(modelId: string, requestId: string): Promise<boolean> {
    return this.switchTo(characterForModel(modelId), requestId)
  }

  updateVoiceSettings(changes: VoiceSettingsChanges): void {
    if (this.disposed) return
    this.config = this.options.applyVoiceConfig(this.config, changes)
  }

  async updateConfig(nextConfig: AppConfig): Promise<void> {
    await this.mutate(async () => {
      if (this.disposed) throw new ChatSessionUpdateError('聊天会话已关闭')

      const config = {
        ...nextConfig,
        currentCharacter: this.config.currentCharacter,
        voice: {
          ...nextConfig.voice,
          selectedVoice: this.config.voice.selectedVoice
        }
      }
      const nextGeneration = this.generation + 1
      const snapshot = this.session.chat.snapshot()

      let nextSession: ChatSession
      try {
        nextSession = this.createSession(config, nextGeneration)
        nextSession.chat.restoreConversation(snapshot)
      } catch (error) {
        throw new ChatSessionUpdateError(errorMessage(error))
      }

      try {
        await this.options.persist(config)
      } catch (error) {
        throw new ChatSessionUpdateError(errorMessage(error))
      }

      if (this.disposed) return

      this.relationshipTurns.invalidate()
      this.session.chat.cancel()
      this.options.cancelVoice()
      this.generation = nextGeneration
      this.config = config
      this.session = nextSession
    })
  }

  restore(messages: ChatMessage[]): void {
    if (this.disposed) return
    this.session.chat.restoreConversation(messages)
  }

  async send(requestId: string, text: string): Promise<void> {
    if (this.disposed || !text.trim()) return
    await this.relationshipTurns.waitForIdle()
    if (this.disposed) return
    const characterId = this.config.currentCharacter
    const generation = this.generation
    this.relationshipTurns.begin({
      characterId,
      generation,
      requestId,
      userText: text
    })
    try {
      await this.session.chat.sendUserMessage(requestId, text)
    } catch (error) {
      this.relationshipTurns.fail(requestId)
      throw error
    }
  }

  async clear(requestId: string): Promise<void> {
    await this.mutate(async () => {
      if (this.disposed) return

      const generation = this.generation + 1
      let nextSession: ChatSession
      try {
        nextSession = this.createSession(this.config, generation)
      } catch (error) {
        this.options.onError(requestId, errorMessage(error))
        return
      }

      try {
        await this.options.clearMemory()
      } catch (error) {
        this.options.onError(requestId, errorMessage(error))
        return
      }

      if (this.disposed) return

      this.relationshipTurns.invalidate()
      this.session.chat.cancel()
      this.generation = generation
      this.session = nextSession
      this.options.onClear(requestId)
    })
  }

  dispose(): void {
    if (this.disposed) return

    this.disposed = true
    this.generation += 1
    this.relationshipTurns.invalidate()
    this.session.chat.cancel()
    this.options.cancelVoice()
  }

  private mutate<T>(task: () => Promise<T>): Promise<T> {
    return this.mutationQueue.run(task)
  }

  private createSession(config: AppConfig, generation: number): ChatSession {
    const profile = profileForCharacter(config.currentCharacter)
    const conversation = new ConversationManager(config.llm.maxHistory, () =>
      buildCharacterSystemPrompt(
        profile,
        this.options.relationshipStore.snapshot(profile.id)
      ))
    const provider = this.options.createProvider(config, profile)
    const chat = new ChatManager(conversation, provider, (event) => {
      if (
        this.disposed
        || profile.id !== this.config.currentCharacter
        || generation !== this.generation
      ) return

      if (event.type === 'complete') this.relationshipTurns.complete(event.requestId)
      if (event.type === 'error') this.relationshipTurns.fail(event.requestId)
      this.options.onChatEvent(event)
    })
    return { chat }
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
