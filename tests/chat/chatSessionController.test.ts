import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ChatSessionController } from '../../src/main/chat/chatSessionController'
import type {
  ChatSessionControllerOptions
} from '../../src/main/chat/chatSessionController'
import type { ChatEvent } from '../../src/main/chat/chatManager'
import { RelationshipMemoryStore } from '../../src/main/chat/relationshipMemoryStore'
import {
  LLMRequestCancelledError,
  type LLMProvider
} from '../../src/main/chat/llmProvider'
import {
  DEFAULT_VOICE_FOR_CHARACTER,
  profileForCharacter
} from '../../src/shared/characterProfiles'
import { buildCharacterSystemPrompt } from '../../src/shared/characterPrompt'
import { createEmptyRelationshipMemory } from '../../src/shared/relationshipMemory'
import type { CharacterId } from '../../src/shared/characterProfiles'
import type { AppConfig, ChatMessage } from '../../src/shared/chat'
import type { VoiceId } from '../../src/shared/voice'
import { InMemoryRelationshipStore } from './relationshipTestUtils'

const defaultTestConfig: AppConfig = {
  llm: {
    baseUrl: 'https://relay.example.com',
    apiKeyEncrypted: '',
    sessionId: 'ses_test-session',
    model: 'deepseek-v4-flash',
    temperature: 0.8,
    timeoutMs: 5000,
    maxHistory: 10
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
    gptSovitsDir: 'D:/gpt',
    trainingAudioDir: 'D:/audio',
    startupTimeoutMs: 2000,
    voiceConversationEnabled: false
  },
  currentCharacter: 'mutsumi'
}

function immediateProvider(text: string): LLMProvider {
  return {
    async *chat() {
      yield text
    }
  }
}

function expectedSystemPrompt(characterId: CharacterId): string {
  return buildCharacterSystemPrompt(
    profileForCharacter(characterId),
    createEmptyRelationshipMemory()
  )
}

const memoryCleanups: Array<() => Promise<void>> = []

afterEach(async () => {
  await Promise.all(memoryCleanups.splice(0).map((cleanup) => cleanup()))
})

function createController(
  overrides: Partial<ChatSessionControllerOptions> = {}
): ChatSessionController {
  return new ChatSessionController({
    config: defaultTestConfig,
    applyCharacter: (config, characterId) => ({
      ...config,
      currentCharacter: characterId,
      voice: {
        ...config.voice,
        selectedVoice: DEFAULT_VOICE_FOR_CHARACTER[characterId]
      }
    }),
    applyVoiceConfig: (config, changes) => ({
      ...config,
      voice: {
        ...config.voice,
        enabled: changes.enabled ?? config.voice.enabled,
        selectedVoice: changes.selectedVoice ?? config.voice.selectedVoice,
        voiceConversationEnabled: changes.voiceConversationEnabled
          ?? config.voice.voiceConversationEnabled
      }
    }),
    persist: async () => {},
    createProvider: () => immediateProvider('ok'),
    cancelVoice: () => {},
    applyVoice: () => {},
    clearMemory: async () => {},
    onChatEvent: () => {},
    onClear: () => {},
    onCharacterChanged: () => {},
    onError: () => {},
    relationshipStore: new InMemoryRelationshipStore(),
    onRelationshipError: () => {},
    ...overrides
  })
}

async function createControllerWithMemory(
  overrides: Partial<ChatSessionControllerOptions> = {}
) {
  const dir = await mkdtemp(join(tmpdir(), 'controller-relationships-'))
  memoryCleanups.push(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'relationships.json')
  const store = new RelationshipMemoryStore(file)
  await store.load()
  const payloads: ChatMessage[][] = []
  const relationshipErrors: unknown[] = []
  const controller = createController({
    relationshipStore: store,
    onRelationshipError: (error) => relationshipErrors.push(error),
    createProvider: () => ({
      async *chat(messages) {
        payloads.push(messages)
        yield 'ok'
      }
    }),
    ...overrides
  })
  return { controller, store, payloads, relationshipErrors, file }
}

describe('ChatSessionController', () => {
  it('starts with the configured character', () => {
    const controller = createController()

    expect(controller.characterId).toBe('mutsumi')
  })

  it('cancels the old request and ignores its late events', async () => {
    let oldCancelled = false
    const oldProvider: LLMProvider = {
      async *chat(_messages, signal) {
        signal?.addEventListener('abort', () => {
          oldCancelled = true
        })
        await new Promise<void>((resolve) => setTimeout(resolve, 20))
        yield 'old persona'
      }
    }
    const events: ChatEvent[] = []
    const controller = createController({
      createProvider: (_config, character) => character.id === 'mutsumi'
        ? oldProvider
        : immediateProvider('new persona'),
      onChatEvent: (event) => events.push(event)
    })

    const pending = controller.send('req-old', 'hello')
    await controller.switchTo('anon', 'req-switch')
    await pending

    expect(oldCancelled).toBe(true)
    expect(events.some((event) => event.type === 'delta' && event.delta === 'old persona'))
      .toBe(false)
    expect(controller.characterId).toBe('anon')
  })

  it('does not expose the next session when persistence fails', async () => {
    const errors: string[] = []
    const controller = createController({
      persist: async () => {
        throw new Error('disk full')
      },
      onError: (_requestId, message) => errors.push(message)
    })

    await controller.switchTo('anon', 'req-switch')

    expect(controller.characterId).toBe('mutsumi')
    expect(errors).toEqual(['disk full'])
  })

  it('keeps the old session usable when updateConfig provider creation fails', async () => {
    let providers = 0
    const events: string[] = []
    const controller = createController({
      createProvider: () => {
        providers += 1
        if (providers === 2) throw new Error('provider failed')
        return immediateProvider('ok')
      },
      onChatEvent: (event) => events.push(event.type)
    })

    await controller.send('before', 'hello')
    await expect(controller.updateConfig({
      ...defaultTestConfig,
      llm: { ...defaultTestConfig.llm, temperature: 0.2 }
    })).rejects.toThrow('provider failed')
    await controller.send('after', 'again')

    expect(events).toEqual([
      'start',
      'delta',
      'complete',
      'start',
      'delta',
      'complete'
    ])
  })

  it('does not commit a character switch when memory clearing fails', async () => {
    const payloads: ChatMessage[][] = []
    const controller = createController({
      createProvider: () => ({
        async *chat(messages) {
          payloads.push(messages)
          yield 'ok'
        }
      }),
      clearMemory: async () => {
        throw new Error('clear failed')
      }
    })

    await controller.send('before', 'remember this')
    const switched = await controller.switchTo('anon', 'req-switch')
    await controller.send('after', 'hello')

    expect(switched).toBe(false)
    expect(controller.characterId).toBe('mutsumi')
    expect(payloads.at(-1)?.some((message) => message.content === 'remember this'))
      .toBe(true)
  })

  it('updates global LLM settings without changing the current character', async () => {
    const persisted: AppConfig[] = []
    let cancelVoiceCalls = 0
    let clearMemoryCalls = 0
    const controller = createController({
      persist: async (config) => {
        persisted.push(config)
      },
      cancelVoice: () => {
        cancelVoiceCalls += 1
      },
      clearMemory: async () => {
        clearMemoryCalls += 1
      }
    })
    const next = {
      ...defaultTestConfig,
      llm: { ...defaultTestConfig.llm, model: 'gpt-4o' }
    }

    await controller.updateConfig(next)

    expect(controller.characterId).toBe('mutsumi')
    expect(persisted.at(-1)?.llm.model).toBe('gpt-4o')
    expect(cancelVoiceCalls).toBe(1)
    expect(clearMemoryCalls).toBe(0)
  })

  it('preserves current conversation when LLM settings change', async () => {
    const requests: ChatMessage[][] = []
    const controller = createController({
      createProvider: () => ({
        async *chat(messages) {
          requests.push(messages)
          yield 'reply'
        }
      })
    })

    await controller.send('first', 'remember this')
    await controller.updateConfig({
      ...defaultTestConfig,
      llm: { ...defaultTestConfig.llm, temperature: 0.2 }
    })
    await controller.send('second', 'continue')

    expect(requests.at(-1)?.some((message) => message.content === 'remember this'))
      .toBe(true)
  })

  it('surfaces configuration persistence failures to the caller', async () => {
    const controller = createController({
      persist: async () => {
        throw new Error('disk full')
      }
    })
    const next = {
      ...defaultTestConfig,
      llm: { ...defaultTestConfig.llm, model: 'gpt-4o' }
    }

    await expect(controller.updateConfig(next)).rejects.toThrow('disk full')
    expect(controller.characterId).toBe('mutsumi')
  })

  it('restores persisted messages into the current conversation', async () => {
    const payloads: ChatMessage[][] = []
    const provider: LLMProvider = {
      async *chat(messages) {
        payloads.push(messages)
        yield 'ok'
      }
    }
    const controller = createController({
      createProvider: () => provider
    })

    controller.restore([
      { role: 'user', content: 'remembered' },
      { role: 'assistant', content: 'reply' }
    ])
    await controller.send('req-next', 'next')

    expect(payloads[0]).toEqual([
      { role: 'system', content: expectedSystemPrompt('mutsumi') },
      { role: 'user', content: 'remembered' },
      { role: 'assistant', content: 'reply' },
      { role: 'user', content: 'next' }
    ])
  })

  it('switches voices through the configured character mapping', async () => {
    const appliedVoices: VoiceId[] = []
    const changedCharacters: CharacterId[] = []
    const controller = createController({
      applyVoice: (voiceId) => appliedVoices.push(voiceId),
      onCharacterChanged: (character) => changedCharacters.push(character.id)
    })

    await controller.switchToVoice('黑祥', 'req-switch')

    expect(controller.characterId).toBe('sakiko-black')
    expect(appliedVoices).toEqual(['黑祥'])
    expect(changedCharacters).toEqual(['sakiko-black'])
  })

  it('switches models through the configured character mapping', async () => {
    const controller = createController()

    await controller.switchToModel('341_casual-2023', 'req-switch')

    expect(controller.characterId).toBe('sakiko-white')
  })

  it('keeps voice settings when switching to another character', async () => {
    let persisted = defaultTestConfig
    const controller = createController({
      persist: async (config) => {
        persisted = config
      }
    })

    controller.updateVoiceSettings({
      enabled: true,
      voiceConversationEnabled: true
    })
    await controller.switchToModel('341_casual-2023', 'switch')

    expect(persisted.voice.enabled).toBe(true)
    expect(persisted.voice.voiceConversationEnabled).toBe(true)
    expect(persisted.voice.selectedVoice).toBe('白祥')
  })

  it('clears the conversation and persisted memory', async () => {
    const payloads: ChatMessage[][] = []
    const provider: LLMProvider = {
      async *chat(messages) {
        payloads.push(messages)
        yield 'ok'
      }
    }
    let clearMemoryCalls = 0
    const clearedRequestIds: string[] = []
    const controller = createController({
      createProvider: () => provider,
      clearMemory: async () => {
        clearMemoryCalls += 1
      },
      onClear: (requestId) => clearedRequestIds.push(requestId)
    })

    await controller.send('req-1', 'first')
    await controller.clear('req-clear')
    await controller.send('req-2', 'second')

    expect(payloads[1]).toEqual([
      { role: 'system', content: expectedSystemPrompt('mutsumi') },
      { role: 'user', content: 'second' }
    ])
    expect(clearMemoryCalls).toBe(1)
    expect(clearedRequestIds).toEqual(['req-clear'])
  })

  it('cancels active streaming and suppresses late events when clearing history', async () => {
    let releaseStarted!: () => void
    const started = new Promise<void>((resolve) => {
      releaseStarted = resolve
    })
    let requestAborted = false
    const provider: LLMProvider = {
      async *chat(_messages, signal) {
        releaseStarted()
        await new Promise<void>((resolve, reject) => {
          signal?.addEventListener('abort', () => {
            requestAborted = true
            reject(new LLMRequestCancelledError())
          }, { once: true })
          setTimeout(resolve, 20)
        })
        yield 'late reply'
      }
    }
    const events: ChatEvent[] = []
    const controller = createController({
      createProvider: () => provider,
      onChatEvent: (event) => events.push(event)
    })

    const pending = controller.send('req-old', 'hello')
    await started
    await controller.clear('req-clear')
    await pending

    expect(requestAborted).toBe(true)
    expect(events).toEqual([{ type: 'start', requestId: 'req-old', text: 'hello' }])
  })

  it('isolates a cleared stream that ignores cancellation and uses a new generation', async () => {
    let releaseStarted!: () => void
    const started = new Promise<void>((resolve) => {
      releaseStarted = resolve
    })
    let requestAborted = false
    const lateProvider: LLMProvider = {
      async *chat(_messages, signal) {
        signal?.addEventListener('abort', () => {
          requestAborted = true
        })
        releaseStarted()
        await new Promise<void>((resolve) => setTimeout(resolve, 20))
        yield 'late reply'
      }
    }
    const events: ChatEvent[] = []
    let providerCalls = 0
    const controller = createController({
      createProvider: () => {
        providerCalls += 1
        return providerCalls === 1 ? lateProvider : immediateProvider('fresh reply')
      },
      onChatEvent: (event) => events.push(event)
    })

    const pending = controller.send('req-old', 'hello')
    await started
    await controller.clear('req-clear')
    await pending
    await controller.send('req-new', 'hello')

    expect(requestAborted).toBe(true)
    expect(events).toEqual([
      { type: 'start', requestId: 'req-old', text: 'hello' },
      { type: 'start', requestId: 'req-new', text: 'hello' },
      { type: 'delta', requestId: 'req-new', delta: 'fresh reply' },
      { type: 'complete', requestId: 'req-new', message: 'fresh reply' }
    ])
  })

  it('cancels active work and ignores later operations after dispose', async () => {
    const events: ChatEvent[] = []
    let cancelVoiceCalls = 0
    const controller = createController({
      cancelVoice: () => {
        cancelVoiceCalls += 1
      },
      onChatEvent: (event) => events.push(event)
    })

    controller.dispose()
    await controller.send('req-after', 'hello')
    await controller.switchTo('anon', 'req-switch')

    expect(cancelVoiceCalls).toBe(1)
    expect(controller.characterId).toBe('mutsumi')
    expect(events).toEqual([])
  })

  it('uses stored relationship memory in the next turn prompt', async () => {
    const { controller, store, payloads } = await createControllerWithMemory()

    for (let index = 0; index < 3; index += 1) {
      await controller.send(
        `req-${index}`,
        index === 0 ? '以后叫我小羽' : '继续聊天'
      )
    }
    await vi.waitFor(() => {
      expect(store.snapshot('mutsumi').completedTurns).toBe(3)
    })

    await controller.send('req-stage', '检查阶段')

    expect(payloads[3][0].content).toContain('熟悉')
    expect(payloads[3][0].content).toContain('小羽')
  })

  it('preserves relationship memory while clearing chat on character switches', async () => {
    const { controller, store, payloads } = await createControllerWithMemory()

    await controller.send('req-1', '叫我小羽')
    await vi.waitFor(() => {
      expect(store.snapshot('mutsumi').completedTurns).toBe(1)
    })
    await controller.switchTo('anon', 'switch')

    expect(store.snapshot('mutsumi').completedTurns).toBe(1)
    expect(store.snapshot('anon').completedTurns).toBe(0)

    await controller.switchTo('mutsumi', 'switch-back')
    await controller.send('req-2', '继续')
    await vi.waitFor(() => {
      expect(store.snapshot('mutsumi').completedTurns).toBe(2)
    })

    expect(payloads.at(-1)?.[0].content).toContain('小羽')
  })

  it('does not commit failed or stale-generation turns', async () => {
    let release!: () => void
    let started!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const requestStarted = new Promise<void>((resolve) => { started = resolve })
    let providerCalls = 0
    const { controller, store } = await createControllerWithMemory({
      createProvider: () => ({
        async *chat() {
          providerCalls += 1
          if (providerCalls === 1) throw new Error('failed reply')
          started()
          await gate
          yield 'late reply'
        }
      })
    })

    await controller.send('failed-request', '叫我小羽')
    expect(store.snapshot('mutsumi').completedTurns).toBe(0)

    const oldSend = controller.send('stale-request', '叫我小羽')
    await requestStarted
    await controller.switchTo('anon', 'switch')
    release()
    await oldSend

    expect(store.snapshot('mutsumi').completedTurns).toBe(0)
    expect(store.snapshot('anon').completedTurns).toBe(0)
  })

  it('does not count blank user messages or blank assistant replies', async () => {
    let blankReply = true
    const { controller, store } = await createControllerWithMemory({
      createProvider: () => ({
        async *chat() {
          yield blankReply ? '   ' : 'ok'
        }
      })
    })

    await controller.send('blank-user', '   ')
    await controller.send('blank-assistant', '继续')
    blankReply = false
    await controller.send('valid', '继续')
    await vi.waitFor(() => {
      expect(store.snapshot('mutsumi').completedTurns).toBe(1)
    })
  })

  it('keeps complete events and later sends usable when relationship writes fail', async () => {
    const events: string[] = []
    const { controller, relationshipErrors, file } = await createControllerWithMemory({
      onChatEvent: (event) => events.push(event.type)
    })
    await mkdir(file)

    await controller.send('first', '叫我小羽')
    await controller.send('second', '继续')
    await controller.send('third', '继续')

    expect(events.filter((type) => type === 'complete')).toHaveLength(3)
    expect(relationshipErrors).toHaveLength(2)
    await vi.waitFor(() => {
      expect(relationshipErrors).toHaveLength(3)
    })
  })

  it.each(['switch-persist', 'switch-clear', 'config-persist', 'clear-memory'] as const)(
    'does not invalidate a pending turn when %s fails',
    async (failure) => {
      let release!: () => void
      let started!: () => void
      const gate = new Promise<void>((resolve) => { release = resolve })
      const requestStarted = new Promise<void>((resolve) => { started = resolve })
      const { controller, store } = await createControllerWithMemory({
        createProvider: () => ({
          async *chat() {
            started()
            await gate
            yield 'reply'
          }
        }),
        persist: async () => {
          if (failure === 'switch-persist' || failure === 'config-persist') {
            throw new Error('persist failed')
          }
        },
        clearMemory: async () => {
          if (failure === 'switch-clear' || failure === 'clear-memory') {
            throw new Error('clear failed')
          }
        }
      })

      const pending = controller.send('pending', '叫我小羽')
      await requestStarted
      if (failure.startsWith('switch')) {
        await controller.switchTo('anon', 'switch')
      } else if (failure === 'config-persist') {
        await expect(controller.updateConfig({
          ...defaultTestConfig,
          llm: { ...defaultTestConfig.llm, model: 'gpt-4o' }
        })).rejects.toThrow('persist failed')
      } else {
        await controller.clear('clear')
      }

      release()
      await pending

      await vi.waitFor(() => {
        expect(store.snapshot('mutsumi').completedTurns).toBe(1)
      })
    }
  )
})
