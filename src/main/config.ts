import { randomUUID } from 'node:crypto'
import { readFile, rename } from 'node:fs/promises'
import type {
  AppConfig,
  LLMConfig,
  LLMSettingsSave,
  LLMSettingsView,
  VoiceConfig
} from '../shared/chat'
import { isVoiceId } from '../shared/voice'
import type { VoiceId } from '../shared/voice'
import {
  DEFAULT_MODEL_FOR_CHARACTER,
  DEFAULT_VOICE_FOR_CHARACTER,
  characterFamilyForCharacter,
  characterFamilyForModel,
  characterForVoice,
  profileForCharacter
} from '../shared/characterProfiles'
import type { CharacterId } from '../shared/characterProfiles'
import type { OutfitId } from '../shared/types'
import { normalizePositiveInteger } from './configValidation'
import { SerialTaskQueue, writeJsonAtomic } from './storage/serialJsonFile'

const LEGACY_MODEL_IDS: Record<string, string> = {
  'deepseek v4flash': 'deepseek-v4-flash'
}

type LegacyConfig = Partial<AppConfig> & {
  currentCharacter?: string
  llm?: Partial<LLMConfig> & { systemPrompt?: string }
  characters?: Record<string, { model?: string; systemPrompt?: string }>
}

export interface SecretStore {
  isAvailable(): boolean
  encrypt(plain: string): string
  decrypt(encrypted: string): string
}

export interface ConfigServiceOptions {
  onRecovery?: (backupPath: string) => void
}

export const DEFAULT_CONFIG: AppConfig = {
  llm: {
    baseUrl: '',
    apiKeyEncrypted: '',
    apiKeyOrigin: '',
    sessionId: '',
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
    gptSovitsDir: 'D:\\GPT-SOVITS\\GPT-SoVITS-v2pro-20250604-nvidia50\\GPT-SoVITS-v2pro-20250604-nvidia50',
    trainingAudioDir: 'D:\\GPT-SOVITS\\训练音频',
    startupTimeoutMs: 300000,
    voiceConversationEnabled: false
  },
  currentCharacter: 'mutsumi',
  currentModel: 'casual'
}

function cloneDefaults(): AppConfig {
  const base = JSON.parse(JSON.stringify(DEFAULT_CONFIG)) as AppConfig
  base.llm.sessionId = createSessionId()
  return base
}

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new SyntaxError(`${label} is not an object`)
  }
  return value as Record<string, unknown>
}

function assertOptionalString(
  record: Record<string, unknown>,
  key: string,
  label: string
): void {
  if (record[key] !== undefined && typeof record[key] !== 'string') {
    throw new SyntaxError(`${label}.${key} is not a string`)
  }
}

function assertOptionalNumber(
  record: Record<string, unknown>,
  key: string,
  label: string
): void {
  if (record[key] !== undefined && typeof record[key] !== 'number') {
    throw new SyntaxError(`${label}.${key} is not a number`)
  }
}

function assertOptionalBoolean(
  record: Record<string, unknown>,
  key: string,
  label: string
): void {
  if (record[key] !== undefined && typeof record[key] !== 'boolean') {
    throw new SyntaxError(`${label}.${key} is not a boolean`)
  }
}

function validatePersistedConfig(value: unknown): LegacyConfig {
  const root = asRecord(value, 'config root')
  assertOptionalString(root, 'currentCharacter', 'config')
  assertOptionalString(root, 'currentModel', 'config')

  if (root.llm !== undefined) {
    const llm = asRecord(root.llm, 'config.llm')
    for (const key of [
      'baseUrl',
      'apiKeyEncrypted',
      'apiKeyOrigin',
      'sessionId',
      'model',
      'systemPrompt'
    ]) {
      assertOptionalString(llm, key, 'config.llm')
    }
    for (const key of ['temperature', 'timeoutMs', 'maxHistory']) {
      assertOptionalNumber(llm, key, 'config.llm')
    }
  }

  if (root.voice !== undefined) {
    const voice = asRecord(root.voice, 'config.voice')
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
      assertOptionalString(voice, key, 'config.voice')
    }
    for (const key of ['enabled', 'voiceConversationEnabled']) {
      assertOptionalBoolean(voice, key, 'config.voice')
    }
    for (const key of [
      'sttTimeoutMs',
      'sttTranscriptionTimeoutMs',
      'startupTimeoutMs'
    ]) {
      assertOptionalNumber(voice, key, 'config.voice')
    }
  }

  if (root.characters !== undefined) {
    const characters = asRecord(root.characters, 'config.characters')
    for (const [characterId, value] of Object.entries(characters)) {
      const character = asRecord(
        value,
        `config.characters.${characterId}`
      )
      assertOptionalString(character, 'model', `config.characters.${characterId}`)
      assertOptionalString(
        character,
        'systemPrompt',
        `config.characters.${characterId}`
      )
    }
  }

  return value as LegacyConfig
}

function normalizeVoice(
  value: (Partial<VoiceConfig> & { defaultVoice?: unknown }) | undefined,
  fallbackVoice: VoiceId
): VoiceConfig {
  const source = value ?? {}
  const selected = source.selectedVoice ?? source.defaultVoice ?? fallbackVoice
  return {
    enabled: typeof source.enabled === 'boolean'
      ? source.enabled
      : DEFAULT_CONFIG.voice.enabled,
    selectedVoice: isVoiceId(selected) ? selected : DEFAULT_CONFIG.voice.selectedVoice,
    ttsEndpoint: source.ttsEndpoint?.trim() || DEFAULT_CONFIG.voice.ttsEndpoint,
    sttEndpoint: source.sttEndpoint?.trim() || DEFAULT_CONFIG.voice.sttEndpoint,
    whisperModel: source.whisperModel?.trim() || DEFAULT_CONFIG.voice.whisperModel,
    sttPrecision: source.sttPrecision?.trim() || DEFAULT_CONFIG.voice.sttPrecision,
    sttTimeoutMs: normalizePositiveInteger(
      source.sttTimeoutMs,
      DEFAULT_CONFIG.voice.sttTimeoutMs
    ),
    sttTranscriptionTimeoutMs: normalizePositiveInteger(
      source.sttTranscriptionTimeoutMs,
      DEFAULT_CONFIG.voice.sttTranscriptionTimeoutMs
    ),
    gptSovitsDir: source.gptSovitsDir?.trim() || DEFAULT_CONFIG.voice.gptSovitsDir,
    trainingAudioDir: source.trainingAudioDir?.trim() || DEFAULT_CONFIG.voice.trainingAudioDir,
    startupTimeoutMs: normalizePositiveInteger(
      source.startupTimeoutMs,
      DEFAULT_CONFIG.voice.startupTimeoutMs
    ),
    voiceConversationEnabled: typeof source.voiceConversationEnabled === 'boolean'
      ? source.voiceConversationEnabled
      : DEFAULT_CONFIG.voice.voiceConversationEnabled
  }
}

function mergeDefaults(value: LegacyConfig | undefined): AppConfig {
  const defaults = cloneDefaults()
  const legacyCharacter = legacyCharacterId(value?.currentCharacter)
  const fallbackVoice = legacyCharacter
    ? DEFAULT_VOICE_FOR_CHARACTER[legacyCharacter]
    : DEFAULT_CONFIG.voice.selectedVoice
  const voice = normalizeVoice(value?.voice, fallbackVoice)
  const currentCharacter = characterForVoice(voice.selectedVoice)
  const requestedModel = normalizeOutfitId(value?.currentModel)
  const currentModel = requestedModel
    && characterFamilyForModel(requestedModel)
      === characterFamilyForCharacter(currentCharacter)
    ? requestedModel
    : DEFAULT_MODEL_FOR_CHARACTER[currentCharacter]
  const legacyCurrent = value?.currentCharacter
  const promotedModel = legacyCurrent
    ? value?.characters?.[legacyCurrent]?.model
    : undefined
  const model = normalizeModelId(promotedModel ?? value?.llm?.model) ?? defaults.llm.model
  const baseUrl = typeof value?.llm?.baseUrl === 'string'
    ? value.llm.baseUrl
    : defaults.llm.baseUrl
  const apiKeyEncrypted = typeof value?.llm?.apiKeyEncrypted === 'string'
    ? value.llm.apiKeyEncrypted
    : defaults.llm.apiKeyEncrypted
  const hasApiKeyOrigin = Boolean(
    value?.llm
    && Object.prototype.hasOwnProperty.call(value.llm, 'apiKeyOrigin')
  )
  const apiKeyOrigin = apiKeyEncrypted
    ? hasApiKeyOrigin
      ? endpointOrigin(value?.llm?.apiKeyOrigin) ?? ''
      : endpointOrigin(baseUrl) ?? ''
    : ''

  return {
    llm: {
      baseUrl,
      apiKeyEncrypted,
      apiKeyOrigin,
      sessionId: normalizeSessionId(value?.llm?.sessionId) ?? createSessionId(),
      model,
      temperature: normalizeTemperature(value?.llm?.temperature, defaults.llm.temperature),
      timeoutMs: normalizePositiveInteger(value?.llm?.timeoutMs, defaults.llm.timeoutMs),
      maxHistory: normalizePositiveInteger(value?.llm?.maxHistory, defaults.llm.maxHistory)
    },
    voice,
    currentCharacter,
    currentModel
  }
}

function needsMigration(value: LegacyConfig): boolean {
  const legacyCharacter = legacyCharacterId(value.currentCharacter)
  const fallbackVoice = legacyCharacter
    ? DEFAULT_VOICE_FOR_CHARACTER[legacyCharacter]
    : DEFAULT_CONFIG.voice.selectedVoice
  const voice = normalizeVoice(value.voice, fallbackVoice)
  const currentCharacter = characterForVoice(voice.selectedVoice)
  const requestedModel = normalizeOutfitId(value.currentModel)
  const expectedModel = requestedModel
    && characterFamilyForModel(requestedModel)
      === characterFamilyForCharacter(currentCharacter)
    ? requestedModel
    : DEFAULT_MODEL_FOR_CHARACTER[currentCharacter]
  const hasApiKey = typeof value.llm?.apiKeyEncrypted === 'string'
    && value.llm.apiKeyEncrypted.length > 0
  const hasApiKeyOrigin = Boolean(
    value.llm
    && Object.prototype.hasOwnProperty.call(value.llm, 'apiKeyOrigin')
  )
  const normalizedApiKeyOrigin = hasApiKey
    ? hasApiKeyOrigin
      ? endpointOrigin(value.llm?.apiKeyOrigin) ?? ''
      : endpointOrigin(value.llm?.baseUrl) ?? ''
    : ''
  return Object.prototype.hasOwnProperty.call(value, 'characters')
    || Object.prototype.hasOwnProperty.call(value.llm ?? {}, 'systemPrompt')
    || Object.prototype.hasOwnProperty.call(value.voice ?? {}, 'defaultVoice')
    || normalizeSessionId(value.llm?.sessionId) === undefined
    || !isValidTemperature(value.llm?.temperature)
    || !isPositiveInteger(value.llm?.timeoutMs)
    || !isPositiveInteger(value.llm?.maxHistory)
    || !isPositiveInteger(value.voice?.sttTimeoutMs)
    || !isPositiveInteger(value.voice?.sttTranscriptionTimeoutMs)
    || !isPositiveInteger(value.voice?.startupTimeoutMs)
    || (typeof value.llm?.model === 'string'
      && normalizeModelId(value.llm.model) !== value.llm.model)
    || (hasApiKey && !hasApiKeyOrigin)
    || (hasApiKeyOrigin && value.llm?.apiKeyOrigin !== normalizedApiKeyOrigin)
    || value.currentCharacter !== currentCharacter
    || value.currentModel !== expectedModel
}

function normalizeTemperature(value: unknown, fallback: number): number {
  return isValidTemperature(value) ? value : fallback
}

function isValidTemperature(value: unknown): value is number {
  return typeof value === 'number'
    && Number.isFinite(value)
    && value >= 0
    && value <= 2
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0
}

function normalizeModelId(model: unknown): string | undefined {
  if (typeof model !== 'string') return undefined
  const trimmed = model.trim()
  if (!trimmed) return undefined
  return LEGACY_MODEL_IDS[trimmed] ?? trimmed
}

function normalizeOutfitId(model: unknown): OutfitId | undefined {
  if (typeof model !== 'string') return undefined
  const trimmed = model.trim()
  return trimmed || undefined
}

function normalizeSessionId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const sessionId = value.trim()
  return sessionId || undefined
}

function endpointOrigin(value: unknown): string | null {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value.trim())
    return ['http:', 'https:'].includes(url.protocol) ? url.origin : null
  } catch {
    return null
  }
}

function createSessionId(): string {
  return `ses_${randomUUID()}`
}

function legacyCharacterId(value: unknown): CharacterId | null {
  if (
    value === 'mutsumi'
    || value === 'anon'
    || value === 'sakiko-white'
    || value === 'sakiko-black'
    || value === 'mortis'
  ) {
    return value
  }
  return value === 'sakiko' ? 'sakiko-white' : null
}

export class ConfigService {
  private readonly writeQueue = new SerialTaskQueue()
  private apiKeyError: string | null = null
  private currentConfig: AppConfig | null = null

  constructor(
    private readonly filePath: string,
    private readonly secretStore: SecretStore,
    private readonly options: ConfigServiceOptions = {}
  ) {}

  async load(): Promise<AppConfig> {
    try {
      const raw = await readFile(this.filePath, 'utf8')
      const parsed = JSON.parse(raw) as unknown
      const value = validatePersistedConfig(parsed)
      const config = mergeDefaults(value)
      if (needsMigration(value)) {
        await this.writeQueue.run(() => writeJsonAtomic(
          this.filePath,
          structuredClone(config)
        ))
      }
      this.currentConfig = structuredClone(config)
      return structuredClone(config)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        const config = cloneDefaults()
        this.currentConfig = structuredClone(config)
        return structuredClone(config)
      }
      if (error instanceof SyntaxError) {
        const backupPath = `${this.filePath}.corrupt-${Date.now()}`
        await rename(this.filePath, backupPath)
        this.options.onRecovery?.(backupPath)
        const config = cloneDefaults()
        this.currentConfig = structuredClone(config)
        return structuredClone(config)
      }
      throw error
    }
  }

  getCurrent(): AppConfig {
    if (!this.currentConfig) throw new Error('配置尚未加载')
    return structuredClone(this.currentConfig)
  }

  async commit(update: (config: AppConfig) => AppConfig): Promise<AppConfig> {
    return this.writeQueue.run(async () => {
      if (!this.currentConfig) throw new Error('配置尚未加载')
      const next = update(structuredClone(this.currentConfig))
      const snapshot = structuredClone(next)
      await writeJsonAtomic(this.filePath, snapshot)
      this.currentConfig = structuredClone(snapshot)
      return structuredClone(snapshot)
    })
  }

  setApiKey(config: AppConfig, plainKey: string): AppConfig {
    const trimmed = plainKey.trim()
    if (!trimmed) return config
    const origin = endpointOrigin(config.llm.baseUrl)
    if (!origin) throw new Error('Base URL 无效，无法绑定 API Key')
    if (!this.secretStore.isAvailable()) {
      throw new Error('系统安全存储不可用，无法保存 API Key')
    }
    return {
      ...config,
      llm: {
        ...config.llm,
        apiKeyEncrypted: this.secretStore.encrypt(trimmed),
        apiKeyOrigin: origin
      }
    }
  }

  getApiKey(config: AppConfig): string {
    if (!config.llm.apiKeyEncrypted) {
      this.apiKeyError = null
      return ''
    }
    const origin = endpointOrigin(config.llm.baseUrl)
    if (!origin || config.llm.apiKeyOrigin !== origin) {
      this.apiKeyError = 'API Key 与当前 Base URL 不匹配，请重新输入'
      return ''
    }
    try {
      const apiKey = this.secretStore.decrypt(config.llm.apiKeyEncrypted)
      this.apiKeyError = null
      return apiKey
    } catch {
      this.apiKeyError = 'API Key 无法解密，请重新输入'
      return ''
    }
  }

  toView(config: AppConfig): LLMSettingsView {
    const profile = profileForCharacter(config.currentCharacter)
    const view: LLMSettingsView = {
      baseUrl: config.llm.baseUrl,
      model: config.llm.model,
      characterId: profile.id,
      characterName: profile.name,
      currentModel: config.currentModel,
      temperature: config.llm.temperature,
      timeoutMs: config.llm.timeoutMs,
      maxHistory: config.llm.maxHistory,
      hasApiKey: config.llm.apiKeyEncrypted.length > 0
    }
    if (this.apiKeyError) view.apiKeyError = this.apiKeyError
    return view
  }

  applySave(config: AppConfig, save: LLMSettingsSave): AppConfig {
    const baseUrl = save.baseUrl.trim()
    const origin = endpointOrigin(baseUrl)
    if (!origin) throw new Error('baseUrl 无效')
    const sameOrigin = origin === config.llm.apiKeyOrigin
    const withBase: AppConfig = {
      ...config,
      llm: {
        ...config.llm,
        baseUrl,
        apiKeyEncrypted: sameOrigin ? config.llm.apiKeyEncrypted : '',
        apiKeyOrigin: sameOrigin ? config.llm.apiKeyOrigin : ''
      }
    }
    const withKey = this.setApiKey(withBase, save.apiKey)
    return {
      ...withKey,
      llm: {
        ...withKey.llm,
        baseUrl,
        model: save.model.trim() || withKey.llm.model,
        temperature: save.temperature,
        timeoutMs: save.timeoutMs,
        maxHistory: save.maxHistory
      }
    }
  }

  applyCharacter(config: AppConfig, characterId: CharacterId): AppConfig {
    const family = characterFamilyForCharacter(characterId)
    return {
      ...config,
      currentCharacter: characterId,
      currentModel: characterFamilyForModel(config.currentModel) === family
        ? config.currentModel
        : DEFAULT_MODEL_FOR_CHARACTER[characterId],
      voice: {
        ...config.voice,
        selectedVoice: DEFAULT_VOICE_FOR_CHARACTER[characterId]
      }
    }
  }

  applyModel(config: AppConfig, modelId: OutfitId): AppConfig {
    const normalized = modelId.trim()
    if (!normalized) throw new Error('模型 ID 无效')
    return {
      ...config,
      currentModel: normalized
    }
  }

  applyVoiceConfig(
    config: AppConfig,
    changes: {
      enabled?: boolean
      selectedVoice?: VoiceId
      voiceConversationEnabled?: boolean
    }
  ): AppConfig {
    const selectedVoice = changes.selectedVoice ?? config.voice.selectedVoice
    return {
      ...config,
      voice: {
        ...config.voice,
        enabled: typeof changes.enabled === 'boolean'
          ? changes.enabled
          : config.voice.enabled,
        selectedVoice: isVoiceId(selectedVoice) ? selectedVoice : config.voice.selectedVoice,
        voiceConversationEnabled: typeof changes.voiceConversationEnabled === 'boolean'
          ? changes.voiceConversationEnabled
          : config.voice.voiceConversationEnabled
      }
    }
  }
}
