import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ConfigService, DEFAULT_CONFIG } from '../../src/main/config'
import type { SecretStore } from '../../src/main/config'
import type { AppConfig, LLMSettingsSave } from '../../src/shared/chat'

class FakeSecretStore implements SecretStore {
  isAvailable(): boolean {
    return true
  }

  encrypt(plain: string): string {
    return `enc:${Buffer.from(plain).toString('base64')}`
  }

  decrypt(encrypted: string): string {
    return encrypted.startsWith('enc:')
      ? Buffer.from(encrypted.slice(4), 'base64').toString('utf8')
      : encrypted
  }
}

describe('ConfigService', () => {
  let dir: string

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'chat-config-'))
  })

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('returns defaults when config file is missing', async () => {
    const service = new ConfigService(join(dir, 'config.json'), new FakeSecretStore())
    const config = await service.load()

    expect(config.llm.model).toBe('deepseek-v4-flash')
    expect(config.llm.sessionId).toMatch(/^ses_[0-9a-f-]{36}$/)
    expect(config.llm.apiKeyEncrypted).toBe('')
    expect(config.voice.selectedVoice).toBe('若叶睦')
    expect(config.voice.enabled).toBe(false)
    expect(config.voice.sttEndpoint).toBe('http://127.0.0.1:9881')
    expect(config.voice.whisperModel).toBe('large-v3-turbo')
    expect(config.voice.sttPrecision).toBe('auto')
    expect(config.voice.sttTimeoutMs).toBe(600000)
    expect(config.voice.sttTranscriptionTimeoutMs).toBe(120000)
    expect(config.voice.trainingAudioDir).toBe('D:\\GPT-SOVITS\\训练音频')
    expect(config.voice.voiceConversationEnabled).toBe(false)
    expect(config.currentCharacter).toBe('mutsumi')
    expect(config.currentModel).toBe('casual')
    expect(config.llm).not.toHaveProperty('systemPrompt')
    expect(config).not.toHaveProperty('characters')
  })

  it('migrates legacy defaultVoice to selectedVoice', async () => {
    await writeFile(join(dir, 'config.json'), JSON.stringify({
      voice: { defaultVoice: '黑祥' }
    }), 'utf8')
    const service = new ConfigService(join(dir, 'config.json'), new FakeSecretStore())
    const config = await service.load()

    expect(config.voice.selectedVoice).toBe('黑祥')
    expect(config.voice.enabled).toBe(false)
    expect(config.currentCharacter).toBe('sakiko-black')
  })

  it('applies voice config changes without touching LLM settings', async () => {
    const service = new ConfigService(join(dir, 'config.json'), new FakeSecretStore())
    const config = await service.load()
    const updated = service.applyVoiceConfig(config, {
      enabled: true,
      selectedVoice: '白祥'
    })

    expect(updated.voice.enabled).toBe(true)
    expect(updated.voice.selectedVoice).toBe('白祥')
    expect(updated.llm.model).toBe(config.llm.model)
  })

  it('applies a character and its default voice together', async () => {
    const service = new ConfigService(join(dir, 'config.json'), new FakeSecretStore())
    const config = await service.load()
    const updated = service.applyCharacter(config, 'mortis')

    expect(updated.currentCharacter).toBe('mortis')
    expect(updated.voice.selectedVoice).toBe('墨提斯')
    expect(updated.currentModel).toBe('341_casual-2023')
  })

  it('keeps a same-family outfit and resets the model across character families', () => {
    const service = new ConfigService(join(dir, 'config.json'), new FakeSecretStore())
    const config: AppConfig = {
      ...structuredClone(DEFAULT_CONFIG),
      currentCharacter: 'sakiko-black',
      currentModel: '341_school_winter-2023',
      voice: {
        ...structuredClone(DEFAULT_CONFIG.voice),
        selectedVoice: '黑祥'
      }
    }

    const toMortis = service.applyCharacter(config, 'mortis')
    const toAnon = service.applyCharacter(config, 'anon')
    const switched = service.applyModel(toAnon, '037_live_default')

    expect(toMortis.currentModel).toBe('341_school_winter-2023')
    expect(toAnon.currentModel).toBe('037_casual-2023')
    expect(switched.currentModel).toBe('037_live_default')
  })

  it('encrypts API keys and never writes plaintext', async () => {
    const service = new ConfigService(join(dir, 'config.json'), new FakeSecretStore())
    const loaded = await service.load()
    const config = {
      ...loaded,
      llm: { ...loaded.llm, baseUrl: 'https://relay.example.com/v1' }
    }
    const withKey = service.setApiKey(config, 'my-secret')

    expect(withKey.llm.apiKeyEncrypted).toBe('enc:bXktc2VjcmV0')
    expect(withKey.llm.apiKeyOrigin).toBe('https://relay.example.com')
    expect(service.getApiKey(withKey)).toBe('my-secret')

    await service.commit(() => withKey)
    const raw = await readFile(join(dir, 'config.json'), 'utf8')
    expect(raw).not.toContain('my-secret')
    expect(raw).toContain('apiKeyEncrypted')
  })

  it('keeps the existing encrypted key within the same endpoint origin', async () => {
    const service = new ConfigService(join(dir, 'config.json'), new FakeSecretStore())
    const loaded = await service.load()
    let config = service.setApiKey({
      ...loaded,
      llm: { ...loaded.llm, baseUrl: 'https://relay.example.com/v1' }
    }, 'old-key')

    const save: LLMSettingsSave = {
      baseUrl: 'https://relay.example.com/v2',
      apiKey: '',
      model: 'deepseek-v4-flash',
      temperature: 0.7,
      timeoutMs: 10000,
      maxHistory: 10
    }

    const saved = service.applySave(config, save)
    expect(service.getApiKey(saved)).toBe('old-key')
    expect(saved.llm.baseUrl).toBe('https://relay.example.com/v2')
    expect(saved.llm.apiKeyOrigin).toBe('https://relay.example.com')
  })

  it('serializes concurrent semantic updates without losing either change', async () => {
    const service = new ConfigService(join(dir, 'config.json'), new FakeSecretStore())
    await service.load()

    await Promise.all([
      service.commit((config) => service.applySave(config, {
        baseUrl: 'https://relay.example.com/v1',
        apiKey: 'shared-key',
        model: 'gpt-4o',
        temperature: 0.5,
        timeoutMs: 15000,
        maxHistory: 12
      })),
      service.commit((config) => service.applyVoiceConfig(config, {
        enabled: true,
        voiceConversationEnabled: true
      }))
    ])

    const current = service.getCurrent()
    expect(current.llm.model).toBe('gpt-4o')
    expect(current.llm.maxHistory).toBe(12)
    expect(service.getApiKey(current)).toBe('shared-key')
    expect(current.voice.enabled).toBe(true)
    expect(current.voice.voiceConversationEnabled).toBe(true)
    expect(JSON.parse(await readFile(join(dir, 'config.json'), 'utf8')))
      .toEqual(current)
  })

  it('keeps the committed snapshot after a failed update and continues queued writes', async () => {
    const service = new ConfigService(join(dir, 'config.json'), new FakeSecretStore())
    await service.load()
    await service.commit((config) => ({
      ...config,
      llm: { ...config.llm, model: 'kept-model' }
    }))
    const before = service.getCurrent()

    await expect(service.commit(() => {
      throw new Error('invalid update')
    })).rejects.toThrow('invalid update')
    expect(service.getCurrent()).toEqual(before)

    const after = await service.commit((config) => service.applyVoiceConfig(config, {
      enabled: true
    }))
    expect(after.llm.model).toBe('kept-model')
    expect(after.voice.enabled).toBe(true)
  })

  it('returns detached snapshots from the current-config authority', async () => {
    const service = new ConfigService(join(dir, 'config.json'), new FakeSecretStore())
    await service.load()

    const current = service.getCurrent()
    current.llm.model = 'mutated-outside'
    current.voice.enabled = true

    expect(service.getCurrent().llm.model).toBe('deepseek-v4-flash')
    expect(service.getCurrent().voice.enabled).toBe(false)
  })

  it('clears an existing key instead of forwarding it to a different origin', async () => {
    const service = new ConfigService(join(dir, 'config.json'), new FakeSecretStore())
    const loaded = await service.load()
    const config = service.setApiKey({
      ...loaded,
      llm: { ...loaded.llm, baseUrl: 'https://relay.example.com/v1' }
    }, 'old-key')

    const save: LLMSettingsSave = {
      baseUrl: 'https://new-relay.example.net/v1',
      apiKey: '',
      model: 'deepseek-v4-flash',
      temperature: 0.7,
      timeoutMs: 10000,
      maxHistory: 10
    }

    const saved = service.applySave(config, save)
    expect(saved.llm.apiKeyEncrypted).toBe('')
    expect(saved.llm.apiKeyOrigin).toBe('')
    expect(service.getApiKey(saved)).toBe('')
    expect(service.toView(saved).hasApiKey).toBe(false)
  })

  it('binds a newly entered key to the new origin', async () => {
    const service = new ConfigService(join(dir, 'config.json'), new FakeSecretStore())
    const loaded = await service.load()
    const config = service.setApiKey({
      ...loaded,
      llm: { ...loaded.llm, baseUrl: 'https://relay.example.com/v1' }
    }, 'old-key')

    const saved = service.applySave(config, {
      baseUrl: 'https://new-relay.example.net/v1',
      apiKey: 'new-key',
      model: 'deepseek-v4-flash',
      temperature: 0.7,
      timeoutMs: 10000,
      maxHistory: 10
    })

    expect(saved.llm.apiKeyOrigin).toBe('https://new-relay.example.net')
    expect(service.getApiKey(saved)).toBe('new-key')
  })

  it('refuses to decrypt a key when the in-memory origin is stale', async () => {
    const service = new ConfigService(join(dir, 'config.json'), new FakeSecretStore())
    const loaded = await service.load()
    const withKey = service.setApiKey({
      ...loaded,
      llm: { ...loaded.llm, baseUrl: 'https://relay.example.com/v1' }
    }, 'old-key')
    const moved = {
      ...withKey,
      llm: { ...withKey.llm, baseUrl: 'https://new-relay.example.net/v1' }
    }

    expect(service.getApiKey(moved)).toBe('')
    expect(service.toView(moved).apiKeyError).toContain('不匹配')
  })

  it('returns character identity without exposing the system prompt', async () => {
    const service = new ConfigService(join(dir, 'config.json'), new FakeSecretStore())
    const loaded = await service.load()
    let config = {
      ...loaded,
      llm: { ...loaded.llm, baseUrl: 'https://relay.example.com/v1' }
    }
    config = service.setApiKey(config, 'hidden-key')

    const view = service.toView(config)
    expect(view.hasApiKey).toBe(true)
    expect(view.characterId).toBe('mutsumi')
    expect(view.characterName).toBe('若叶睦')
    expect(view.currentModel).toBe('casual')
    expect(view).not.toHaveProperty('systemPrompt')
    expect(JSON.stringify(view)).not.toContain('hidden-key')
    expect(view).not.toHaveProperty('apiKey')
  })

  it('migrates three legacy characters to five global personalities', async () => {
    await writeFile(join(dir, 'config.json'), JSON.stringify({
      llm: {
        model: 'deepseek v4flash',
        systemPrompt: 'legacy prompt',
        sessionId: 'ses_092cf255-41ec-4605-bd6b-70ae3f482362'
      },
      voice: { selectedVoice: '黑祥' },
      currentCharacter: 'sakiko',
      characters: {
        sakiko: { model: 'custom-model', systemPrompt: 'legacy override' }
      }
    }), 'utf8')
    const service = new ConfigService(join(dir, 'config.json'), new FakeSecretStore())
    const config = await service.load()

    expect(config.currentCharacter).toBe('sakiko-black')
    expect(config.currentModel).toBe('341_casual-2023')
    expect(config.llm.model).toBe('custom-model')
    expect(config.llm.sessionId).toBe('ses_092cf255-41ec-4605-bd6b-70ae3f482362')
    expect(config.llm).not.toHaveProperty('systemPrompt')
    expect(config).not.toHaveProperty('characters')
  })

  it('persists a migrated legacy config without legacy fields', async () => {
    const filePath = join(dir, 'config.json')
    await writeFile(filePath, JSON.stringify({
      llm: {
        model: 'deepseek v4flash',
        systemPrompt: 'legacy prompt',
        sessionId: 'ses_092cf255-41ec-4605-bd6b-70ae3f482362'
      },
      voice: { selectedVoice: '黑祥' },
      currentCharacter: 'sakiko',
      characters: {
        sakiko: { model: 'custom-model', systemPrompt: 'legacy override' }
      }
    }), 'utf8')
    const service = new ConfigService(filePath, new FakeSecretStore())

    await service.load()

    const persisted = JSON.parse(await readFile(filePath, 'utf8'))
    expect(persisted.currentCharacter).toBe('sakiko-black')
    expect(persisted.currentModel).toBe('341_casual-2023')
    expect(persisted.llm.model).toBe('custom-model')
    expect(persisted.llm.sessionId).toBe('ses_092cf255-41ec-4605-bd6b-70ae3f482362')
    expect(persisted.llm).not.toHaveProperty('systemPrompt')
    expect(persisted).not.toHaveProperty('characters')
  })

  it('does not rewrite a normalized config on load', async () => {
    const filePath = join(dir, 'config.json')
    const normalized = {
      llm: {
        baseUrl: '',
        apiKeyEncrypted: '',
        apiKeyOrigin: '',
        sessionId: 'ses_092cf255-41ec-4605-bd6b-70ae3f482362',
        model: 'deepseek-v4-flash',
        temperature: 0.8,
        timeoutMs: 30000,
        maxHistory: 20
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
        trainingAudioDir: 'D:\\AGENT\\live\\训练音频',
        startupTimeoutMs: 300000,
        voiceConversationEnabled: false
      },
      currentCharacter: 'mutsumi',
      currentModel: 'casual'
    }
    const before = JSON.stringify(normalized)
    await writeFile(filePath, before, 'utf8')
    const service = new ConfigService(filePath, new FakeSecretStore())

    await service.load()

    expect(await readFile(filePath, 'utf8')).toBe(before)
  })

  it('binds a legacy encrypted key to its persisted endpoint during migration', async () => {
    const filePath = join(dir, 'config.json')
    await writeFile(filePath, JSON.stringify({
      llm: {
        baseUrl: 'https://relay.example.com/v1',
        apiKeyEncrypted: 'enc:b2xkLWtleQ==',
        sessionId: 'ses_092cf255-41ec-4605-bd6b-70ae3f482362',
        model: 'deepseek-v4-flash',
        temperature: 0.8,
        timeoutMs: 30000,
        maxHistory: 20
      }
    }), 'utf8')
    const service = new ConfigService(filePath, new FakeSecretStore())

    const config = await service.load()

    expect(config.llm.apiKeyOrigin).toBe('https://relay.example.com')
    expect(service.getApiKey(config)).toBe('old-key')
    expect(JSON.parse(await readFile(filePath, 'utf8')).llm.apiKeyOrigin)
      .toBe('https://relay.example.com')
  })

  it('migrates the legacy model id to the supported id', async () => {
    await writeFile(join(dir, 'config.json'), JSON.stringify({
      llm: {
        model: 'deepseek v4flash',
        sessionId: 'ses_092cf255-41ec-4605-bd6b-70ae3f482362'
      }
    }), 'utf8')
    const service = new ConfigService(join(dir, 'config.json'), new FakeSecretStore())
    const config = await service.load()

    expect(config.llm.model).toBe('deepseek-v4-flash')
    expect(config.llm.sessionId).toBe('ses_092cf255-41ec-4605-bd6b-70ae3f482362')
    expect(config).not.toHaveProperty('characters')
  })

  it('preserves a configured global model', async () => {
    await writeFile(join(dir, 'config.json'), JSON.stringify({
      llm: { model: 'custom-model' }
    }), 'utf8')
    const service = new ConfigService(join(dir, 'config.json'), new FakeSecretStore())
    const config = await service.load()

    expect(config.llm.model).toBe('custom-model')
  })

  it('preserves a configured OpenCode session id', async () => {
    await writeFile(join(dir, 'config.json'), JSON.stringify({
      llm: { sessionId: 'ses_ffa09605-3186-493d-b5a2-8bf89c95b32d' }
    }), 'utf8')
    const service = new ConfigService(join(dir, 'config.json'), new FakeSecretStore())
    const config = await service.load()

    expect(config.llm.sessionId).toBe('ses_ffa09605-3186-493d-b5a2-8bf89c95b32d')
  })

  it('uses legacy currentCharacter when selectedVoice is missing', async () => {
    await writeFile(join(dir, 'config.json'), JSON.stringify({
      currentCharacter: 'anon',
      llm: { model: 'custom-model' }
    }), 'utf8')
    const service = new ConfigService(join(dir, 'config.json'), new FakeSecretStore())

    const config = await service.load()

    expect(config.currentCharacter).toBe('anon')
    expect(config.voice.selectedVoice).toBe('千早爱音')
    expect(config.currentModel).toBe('037_casual-2023')
  })

  it('repairs a missing or cross-family model preference from the current character', async () => {
    const filePath = join(dir, 'config.json')
    await writeFile(filePath, JSON.stringify({
      currentCharacter: 'anon',
      currentModel: 'casual'
    }), 'utf8')
    const service = new ConfigService(filePath, new FakeSecretStore())

    const config = await service.load()

    expect(config.currentCharacter).toBe('anon')
    expect(config.currentModel).toBe('037_casual-2023')
    expect(JSON.parse(await readFile(filePath, 'utf8')).currentModel)
      .toBe('037_casual-2023')
  })

  it('falls back invalid persisted numeric values instead of applying them', async () => {
    const recovered: string[] = []
    await writeFile(join(dir, 'config.json'), JSON.stringify({
      llm: { temperature: -1, timeoutMs: 0, maxHistory: 0 },
      voice: {
        sttTimeoutMs: 0,
        sttTranscriptionTimeoutMs: 0,
        startupTimeoutMs: 0
      }
    }), 'utf8')
    const service = new ConfigService(
      join(dir, 'config.json'),
      new FakeSecretStore(),
      { onRecovery: (backupPath) => recovered.push(backupPath) }
    )

    const config = await service.load()

    expect(config.llm.temperature).toBe(0.8)
    expect(config.llm.timeoutMs).toBe(30000)
    expect(config.llm.maxHistory).toBe(20)
    expect(config.voice.sttTimeoutMs).toBe(600000)
    expect(config.voice.sttTranscriptionTimeoutMs).toBe(120000)
    expect(config.voice.startupTimeoutMs).toBe(300000)
    expect(recovered).toEqual([])
  })

  it('backs up configs with invalid containers or field types', async () => {
    const invalidConfigs: Array<[string, unknown]> = [
      ['root null', null],
      ['root array', []],
      ['llm container', { llm: [] }],
      ['voice container', { voice: 'invalid' }],
      ['characters container', { characters: [] }],
      ['characters entry', { characters: { mutsumi: 'invalid' } }],
      ['currentCharacter', { currentCharacter: 1 }],
      ['currentModel', { currentModel: 1 }]
    ]
    for (const key of [
      'baseUrl',
      'apiKeyEncrypted',
      'apiKeyOrigin',
      'sessionId',
      'model',
      'systemPrompt'
    ]) {
      invalidConfigs.push([`llm.${key}`, { llm: { [key]: 42 } }])
    }
    for (const key of ['temperature', 'timeoutMs', 'maxHistory']) {
      invalidConfigs.push([`llm.${key}`, { llm: { [key]: 'invalid' } }])
    }
    for (const key of [
      'selectedVoice',
      'defaultVoice',
      'ttsEndpoint',
      'sttEndpoint',
      'whisperModel',
      'sttPrecision',
      'gptSovitsDir',
      'trainingAudioDir'
    ]) {
      invalidConfigs.push([`voice.${key}`, { voice: { [key]: 42 } }])
    }
    for (const key of ['enabled', 'voiceConversationEnabled']) {
      invalidConfigs.push([`voice.${key}`, { voice: { [key]: 'invalid' } }])
    }
    for (const key of [
      'sttTimeoutMs',
      'sttTranscriptionTimeoutMs',
      'startupTimeoutMs'
    ]) {
      invalidConfigs.push([`voice.${key}`, { voice: { [key]: 'invalid' } }])
    }
    for (const key of ['model', 'systemPrompt']) {
      invalidConfigs.push([
        `characters.mutsumi.${key}`,
        { characters: { mutsumi: { [key]: 42 } } }
      ])
    }

    for (const [index, [label, invalid]] of invalidConfigs.entries()) {
      const filePath = join(dir, `invalid-config-${index}.json`)
      const raw = JSON.stringify(invalid)
      const recovered: string[] = []
      await writeFile(filePath, raw, 'utf8')
      const service = new ConfigService(
        filePath,
        new FakeSecretStore(),
        { onRecovery: (backupPath) => recovered.push(backupPath) }
      )

      const config = await service.load()

      expect(config.llm.model, label).toBe('deepseek-v4-flash')
      expect(config.currentCharacter, label).toBe('mutsumi')
      expect(config.voice.selectedVoice, label).toBe('若叶睦')
      expect(recovered, label).toHaveLength(1)
      expect(await readFile(recovered[0], 'utf8'), label).toBe(raw)
    }
  })

  it('backs up corrupted config and returns defaults', async () => {
    const filePath = join(dir, 'config.json')
    const recovered: string[] = []
    await writeFile(filePath, 'not-json', 'utf8')
    const service = new ConfigService(
      filePath,
      new FakeSecretStore(),
      { onRecovery: (backupPath) => recovered.push(backupPath) }
    )

    const config = await service.load()

    expect(config.currentCharacter).toBe('mutsumi')
    expect(recovered).toHaveLength(1)
    expect(await readFile(recovered[0], 'utf8')).toBe('not-json')
  })

  it('reports an undecryptable key without preventing config load', async () => {
    const service = new ConfigService(
      join(dir, 'config.json'),
      {
        isAvailable: () => true,
        encrypt: (plain) => `enc:${plain}`,
        decrypt: () => {
          throw new Error('keychain unavailable')
        }
      }
    )
    const config = await service.load()
    config.llm.apiKeyEncrypted = 'broken'
    config.llm.baseUrl = 'https://relay.example.com/v1'
    config.llm.apiKeyOrigin = 'https://relay.example.com'

    expect(service.getApiKey(config)).toBe('')
    expect(service.toView(config).apiKeyError).toContain('无法解密')
  })
})
