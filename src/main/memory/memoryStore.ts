import { readFile, rename } from 'node:fs/promises'
import type { ChatHistoryEntry, ChatTurn } from '../../shared/chat'
import type { CharacterId } from '../../shared/characterProfiles'
import { SerialTaskQueue, writeJsonAtomic } from '../storage/serialJsonFile'

export type MemoryEntry = ChatHistoryEntry

export interface StoredMemoryEntry extends MemoryEntry {
  turnId: string
}

export interface MemoryStore {
  append(entry: StoredMemoryEntry): Promise<void>
  load(): Promise<MemoryEntry[]>
  loadTurns(): Promise<ChatTurn[]>
  clear(characterId?: CharacterId): Promise<void>
}

export interface MemoryStoreOptions {
  characterId: CharacterId
  onRecovery?: (backupPath: string) => void
  onCharacterMismatch?: (backupPath: string, previousCharacterId: CharacterId) => void
}

interface MemoryFile {
  version: 2
  characterId: CharacterId
  entries: StoredMemoryEntry[]
}

interface ValidatedEntry extends MemoryEntry {
  turnId?: string
}

interface ParsedMemoryFile {
  version: 1 | 2
  characterId: CharacterId
  entries: ValidatedEntry[]
}

const MAX_TURN_ID_LENGTH = 128

export class JSONMemoryStore implements MemoryStore {
  private readonly queue = new SerialTaskQueue()
  private cache: StoredMemoryEntry[] | null = null
  private characterId: CharacterId

  constructor(
    private readonly filePath: string,
    private readonly options: MemoryStoreOptions
  ) {
    this.characterId = options.characterId
  }

  load(): Promise<MemoryEntry[]> {
    return this.queue.run(async () => (
      (await this.loadUnsafe()).map(({ role, content, createdAt }) => ({
        role,
        content,
        createdAt
      }))
    ))
  }

  loadTurns(): Promise<ChatTurn[]> {
    return this.queue.run(async () => projectCompletedTurns(await this.loadUnsafe()))
  }

  append(entry: StoredMemoryEntry): Promise<void> {
    return this.queue.run(async () => {
      const [validated] = validateEntries([entry], true) as StoredMemoryEntry[]
      const entries = [...(await this.loadUnsafe()), validated]
      await writeJsonAtomic(this.filePath, this.fileValue(entries))
      this.cache = entries
    })
  }

  clear(characterId: CharacterId = this.characterId): Promise<void> {
    return this.queue.run(async () => {
      await writeJsonAtomic(this.filePath, this.fileValue([], characterId))
      this.cache = []
      this.characterId = characterId
    })
  }

  private async loadUnsafe(): Promise<StoredMemoryEntry[]> {
    if (this.cache) return this.cache
    try {
      const parsed = JSON.parse(await readFile(this.filePath, 'utf8')) as unknown
      if (Array.isArray(parsed)) {
        const entries = migrateLegacyEntries(validateEntries(parsed, false))
        await writeJsonAtomic(this.filePath, this.fileValue(entries))
        this.cache = entries
        return this.cache
      }
      const file = parseMemoryFile(parsed)
      if (file.characterId !== this.characterId) {
        const backupPath = `${this.filePath}.other-character-${Date.now()}`
        await rename(this.filePath, backupPath)
        this.cache = []
        this.options.onCharacterMismatch?.(backupPath, file.characterId)
        return this.cache
      }
      const entries = file.version === 1
        ? migrateLegacyEntries(file.entries)
        : file.entries as StoredMemoryEntry[]
      if (file.version === 1) {
        await writeJsonAtomic(this.filePath, this.fileValue(entries))
      }
      this.cache = entries
      return this.cache
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        this.cache = []
        return this.cache
      }
      if (error instanceof SyntaxError) {
        const backupPath = `${this.filePath}.corrupt-${Date.now()}`
        await rename(this.filePath, backupPath)
        this.options.onRecovery?.(backupPath)
        this.cache = []
        return this.cache
      }
      throw error
    }
  }

  private fileValue(
    entries: StoredMemoryEntry[],
    characterId = this.characterId
  ): MemoryFile {
    return {
      version: 2,
      characterId,
      entries
    }
  }
}

function parseMemoryFile(value: unknown): ParsedMemoryFile {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new SyntaxError('memory root is invalid')
  }
  const source = value as Record<string, unknown>
  if (!isCharacterId(source.characterId) || !Array.isArray(source.entries)) {
    throw new SyntaxError('memory file schema is invalid')
  }
  if (source.version === 1) {
    return {
      version: 1,
      characterId: source.characterId,
      entries: validateEntries(source.entries, false)
    }
  }
  if (source.version === 2) {
    return {
      version: 2,
      characterId: source.characterId,
      entries: validateEntries(source.entries, true)
    }
  }
  throw new SyntaxError('memory file version is invalid')
}

function validateEntries(
  value: unknown[],
  requireTurnId: boolean
): ValidatedEntry[] {
  const entries: ValidatedEntry[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new SyntaxError('memory entry is invalid')
    }
    const entry = item as Record<string, unknown>
    if (
      (entry.role !== 'user' && entry.role !== 'assistant')
      || typeof entry.content !== 'string'
      || typeof entry.createdAt !== 'number'
      || !Number.isFinite(entry.createdAt)
    ) {
      throw new SyntaxError('memory entry schema is invalid')
    }
    if (requireTurnId && !isStoredTurnId(entry.turnId)) {
      throw new SyntaxError('memory entry turn id is invalid')
    }
    entries.push({
      role: entry.role,
      content: entry.content,
      createdAt: entry.createdAt,
      ...(requireTurnId ? { turnId: entry.turnId as string } : {})
    })
  }
  return entries
}

function migrateLegacyEntries(entries: ValidatedEntry[]): StoredMemoryEntry[] {
  const migrated: StoredMemoryEntry[] = []
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index]
    const next = entries[index + 1]
    if (entry.role === 'user' && next?.role === 'assistant') {
      const turnId = `legacy-turn-${index}`
      migrated.push({ ...entry, turnId }, { ...next, turnId })
      index += 1
    } else {
      migrated.push({ ...entry, turnId: `legacy-open-${index}` })
    }
  }
  return migrated
}

function projectCompletedTurns(entries: StoredMemoryEntry[]): ChatTurn[] {
  const pending = new Map<string, string>()
  const turns: ChatTurn[] = []
  for (const entry of entries) {
    if (entry.role === 'user') {
      pending.set(entry.turnId, entry.content)
      continue
    }
    const user = pending.get(entry.turnId)
    if (user === undefined) continue
    turns.push({ user, assistant: entry.content })
    pending.delete(entry.turnId)
  }
  return turns
}

function isStoredTurnId(value: unknown): value is string {
  return typeof value === 'string'
    && value.length > 0
    && value.length <= MAX_TURN_ID_LENGTH
    && value.trim().length > 0
}

function isCharacterId(value: unknown): value is CharacterId {
  return value === 'mutsumi'
    || value === 'anon'
    || value === 'sakiko-white'
    || value === 'sakiko-black'
    || value === 'mortis'
}
