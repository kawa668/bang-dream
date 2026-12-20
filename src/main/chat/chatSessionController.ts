import type { AppConfig, ChatTurn } from '../../shared/chat'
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
import type { OutfitId } from '../../shared/types'
import { ChatManager } from './chatManager'
import type { ChatEvent } from './chatManager'
import { ConversationManager } from './conversationManager'
import type { LLMProvider } from './llmProvider'
import { SerialTaskQueue } from '../storage/serialJsonFile'

export type ConfigUpdate = (config: AppConfig) => AppConfig

export interface ChatSessionControllerOptions {
  config: AppConfig
  applyCharacter: (config: AppConfig, characterId: CharacterId) => AppConfig
  applyModel: (config: AppConfig, modelId: OutfitId) => AppConfig
  applyVoiceConfig: (
    config: AppConfig,
    changes: VoiceSettingsChanges
  ) => AppConfig
  persist: (update: ConfigUpdate) => Promise<AppConfig>
  createProvider: (config: AppConfig, profile: CharacterProfile) => LLMProvider
  cancelVoice: () => void
  applyVoice: (voiceId: VoiceId) => void
  clearMemory: (characterId: CharacterId) => Promise<void>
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

interface ChatEventBarrier {
  requestId: string | null
  events: ChatEvent[]
}

export class ChatSessionController {
  private config: AppConfig
  private session: ChatSession
  private generation = 0
  private disposed = false
  private speechEpoch = 0
  private eventBarrier: ChatEventBarrier | null = null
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

  captureSpeechEpoch(): number {
    return this.speechEpoch
  }

  isSpeechEpochCurrent(epoch: number): boolean {
    return !this.disposed && this.speechEpoch === epoch
  }

  async switchTo(characterId: CharacterId, requestId: string): Promise<boolean> {
    this.speechEpoch += 1
    return this.mutate(() => this.switchCharacter(characterId, requestId))
  }

  async switchToVoice(voiceId: VoiceId, requestId: string): Promise<boolean> {
    return this.switchTo(characterForVoice(voiceId), requestId)
  }

  async switchToModel(modelId: OutfitId, requestId: string): Promise<boolean> {
    const normalized = modelId.trim()
    if (
      normalized
      && characterForModel(normalized, this.config.currentCharacter)
        !== this.config.currentCharacter
    ) {
      this.speechEpoch += 1
    }
    return this.mutate(async () => {
      if (this.disposed) return false
      if (!normalized) {
        this.options.onError(requestId, '模型 ID 无效')
        return false
      }

      const targetCharacter = characterForModel(
        normalized,
        this.config.currentCharacter
      )
      if (targetCharacter === this.config.currentCharacter) {
        try {
          const config = await this.options.persist(
            (latest) => this.options.applyModel(latest, normalized)
          )
          if (this.disposed) return false
          this.config = config
          return true
        } catch (error) {
          this.options.onError(requestId, errorMessage(error))
          return false
        }
      }

      return this.switchCharacter(targetCharacter, requestId, normalized)
    })
  }

  async updateVoiceSettings(changes: VoiceSettingsChanges): Promise<AppConfig> {
    return this.mutate(async () => {
      if (this.disposed) throw new ChatSessionUpdateError('聊天会话已关闭')
      const config = await this.options.persist(
        (latest) => this.options.applyVoiceConfig(latest, changes)
      )
      if (!this.disposed) this.config = config
      return config
    })
  }

  async updateConfig(update: ConfigUpdate): Promise<AppConfig> {
    this.speechEpoch += 1
    return this.mutate(async () => {
      if (this.disposed) throw new ChatSessionUpdateError('聊天会话已关闭')

      let prepared: AppConfig | null = null
      const applyUpdate = (current: AppConfig): AppConfig => {
        if (prepared) return prepared
        const updated = update(current)
        prepared = {
          ...updated,
          currentCharacter: current.currentCharacter,
          voice: {
            ...updated.voice,
            selectedVoice: current.voice.selectedVoice
          }
        }
        return prepared
      }
      const config = applyUpdate(this.config)
      const nextGeneration = this.generation + 1
      const snapshot = this.session.chat.snapshot()

      let nextSession: ChatSession
      try {
        nextSession = this.createSession(config, nextGeneration)
        nextSession.chat.restoreConversation(snapshot)
      } catch (error) {
        throw new ChatSessionUpdateError(errorMessage(error))
      }

      this.beginChatBarrier()
      let committed: AppConfig
      try {
        committed = await this.options.persist(applyUpdate)
      } catch (error) {
        this.releaseChatBarrier()
        throw new ChatSessionUpdateError(errorMessage(error))
      }

      if (this.disposed) {
        this.eventBarrier = null
        return committed
      }

      this.cancelBarrierRequest()
      this.options.cancelVoice()
      this.generation = nextGeneration
      this.config = committed
      this.session = nextSession
      return committed
    })
  }

  restore(turns: ChatTurn[]): void {
    if (this.disposed) return
    this.session.chat.restoreConversation(turns)
  }

  async send(requestId: string, text: string): Promise<void> {
    let completion: Promise<void> | null = null
    await this.mutate(async () => {
      if (this.disposed || !text.trim()) return
      await this.relationshipTurns.waitForIdle()
      if (this.disposed) return
      const characterId = this.config.currentCharacter
      const generation = this.generation
      const tracked = this.relationshipTurns.begin({
        characterId,
        generation,
        requestId,
        userText: text
      })
      if (!tracked) return
      completion = this.session.chat.sendUserMessage(requestId, text)
        .catch((error) => {
          this.relationshipTurns.fail(requestId)
          throw error
        })
    })
    if (completion) await completion
  }

  async clear(requestId: string): Promise<void> {
    this.speechEpoch += 1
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

      this.beginChatBarrier()
      try {
        await this.options.clearMemory(this.config.currentCharacter)
      } catch (error) {
        this.releaseChatBarrier()
        this.options.onError(requestId, errorMessage(error))
        return
      }

      if (this.disposed) {
        this.eventBarrier = null
        return
      }

      this.cancelBarrierRequest()
      this.generation = generation
      this.session = nextSession
      this.options.onClear(requestId)
    })
  }

  dispose(): void {
    if (this.disposed) return

    this.disposed = true
    this.generation += 1
    this.speechEpoch += 1
    this.eventBarrier = null
    this.relationshipTurns.invalidate()
    this.session.chat.cancel()
    this.options.cancelVoice()
  }

  async waitForRelationshipIdle(): Promise<void> {
    await this.relationshipTurns.waitForIdle()
  }

  private mutate<T>(task: () => Promise<T>): Promise<T> {
    return this.mutationQueue.run(task)
  }

  private async switchCharacter(
    characterId: CharacterId,
    requestId: string,
    modelId?: OutfitId
  ): Promise<boolean> {
    if (this.disposed) return false
    if (characterId === this.config.currentCharacter) return true

    const previousCharacter = this.config.currentCharacter
    const previousModel = this.config.currentModel
    const applyTarget = (latest: AppConfig): AppConfig => {
      const next = this.options.applyCharacter(latest, characterId)
      return modelId ? this.options.applyModel(next, modelId) : next
    }
    let nextConfig = applyTarget(this.config)
    const nextGeneration = this.generation + 1

    let nextSession: ChatSession
    try {
      nextSession = this.createSession(nextConfig, nextGeneration)
    } catch (error) {
      this.options.onError(requestId, errorMessage(error))
      return false
    }

    this.beginChatBarrier()
    try {
      nextConfig = await this.options.persist(applyTarget)
    } catch (error) {
      this.releaseChatBarrier()
      this.options.onError(requestId, errorMessage(error))
      return false
    }

    try {
      await this.options.clearMemory(nextConfig.currentCharacter)
    } catch (error) {
      this.releaseChatBarrier()
      const rollbackError = await this.options
        .persist((latest) => this.options.applyModel(
          this.options.applyCharacter(latest, previousCharacter),
          previousModel
        ))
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

    if (this.disposed) {
      this.eventBarrier = null
      return false
    }

    this.cancelBarrierRequest()
    this.options.cancelVoice()
    this.generation = nextGeneration
    this.config = nextConfig
    this.session = nextSession
    this.options.applyVoice(nextConfig.voice.selectedVoice)
    this.options.onClear(requestId)
    this.options.onCharacterChanged(profileForCharacter(nextConfig.currentCharacter))
    return true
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

      if (this.eventBarrier) {
        this.eventBarrier.events.push(event)
        return
      }
      this.acceptChatEvent(event)
    })
    return { chat }
  }

  private beginChatBarrier(): void {
    this.eventBarrier = {
      requestId: this.session.chat.activeRequest,
      events: []
    }
  }

  private releaseChatBarrier(): void {
    const barrier = this.eventBarrier
    this.eventBarrier = null
    if (!barrier || this.disposed) return
    for (const event of barrier.events) this.acceptChatEvent(event)
  }

  private cancelBarrierRequest(): void {
    const barrier = this.eventBarrier
    this.eventBarrier = null
    if (!barrier) return
    this.relationshipTurns.invalidate()
    const emitted = this.session.chat.cancel()
    if (!emitted && barrier.requestId) {
      this.acceptChatEvent({
        type: 'cancelled',
        requestId: barrier.requestId,
        message: '回复已取消'
      })
    }
  }

  private acceptChatEvent(event: ChatEvent): void {
    if (event.type === 'complete') this.relationshipTurns.complete(event.requestId)
    if (event.type === 'error' || event.type === 'cancelled') {
      this.relationshipTurns.fail(event.requestId)
    }
    this.options.onChatEvent(event)
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
