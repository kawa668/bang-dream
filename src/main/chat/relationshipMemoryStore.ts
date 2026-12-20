import { copyFile, readFile, rename } from 'node:fs/promises'
import { CHARACTER_PROFILES } from '../../shared/characterProfiles'
import type { CharacterId } from '../../shared/characterTypes'
import {
  COMPLETED_REQUEST_ID_LIMIT,
  createEmptyRelationshipFile,
  createEmptyRelationshipMemory,
  type CharacterRelationshipMemory,
  type RelationshipMemoryFile
} from '../../shared/relationshipMemory'
import { SerialTaskQueue, writeJsonAtomic } from '../storage/serialJsonFile'
import {
  isRetainedMemoryValue,
  mergeRelationshipCandidate,
  type RelationshipCandidate
} from './relationshipExtraction'

export interface RelationshipCommitInput {
  characterId: CharacterId
  requestId: string
  candidate: RelationshipCandidate
  canCommit?: () => boolean
}

export interface RelationshipMemoryStorage {
  snapshot(characterId: CharacterId): CharacterRelationshipMemory
  commit(input: RelationshipCommitInput): Promise<boolean>
}

function memoryList(value: unknown, limit: number): string[] | null {
  if (!Array.isArray(value) || !value.every(isRetainedMemoryValue)) return null
  return [...new Set(value)].slice(-limit)
}

function isStoredRequestId(value: unknown): value is string {
  return typeof value === 'string'
    && value.length > 0
    && value.length <= 128
    && value.trim().length > 0
}

function completedRequestIds(record: Record<string, unknown>): string[] | null {
  let result: string[] = []
  if (record.completedRequestIds !== undefined) {
    if (!Array.isArray(record.completedRequestIds)) return null
    if (!record.completedRequestIds.every(isStoredRequestId)) return null
    const recent = record.completedRequestIds.slice(-COMPLETED_REQUEST_ID_LIMIT)
    result = [...new Set(recent)]
  }

  if (record.lastCompletedRequestId !== undefined) {
    if (!isStoredRequestId(record.lastCompletedRequestId)) return null
    result = [...new Set([...result, record.lastCompletedRequestId])]
  }
  return result.slice(-COMPLETED_REQUEST_ID_LIMIT)
}

function sanitizeMemory(value: unknown): CharacterRelationshipMemory | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  if (!Number.isInteger(record.completedTurns) || (record.completedTurns as number) < 0) {
    return undefined
  }
  if (typeof record.updatedAt !== 'number' || !Number.isFinite(record.updatedAt)) {
    return undefined
  }
  if (record.preferredName !== undefined && !isRetainedMemoryValue(record.preferredName)) {
    return undefined
  }
  const completedIds = completedRequestIds(record)
  if (!completedIds) return undefined

  const likes = memoryList(record.likes, 12)
  const dislikes = memoryList(record.dislikes, 12)
  const notes = memoryList(record.notes, 6)
  if (!likes || !dislikes || !notes) return undefined

  return {
    completedTurns: record.completedTurns as number,
    completedRequestIds: completedIds,
    ...(typeof record.preferredName === 'string'
      ? { preferredName: record.preferredName }
      : {}),
    likes,
    dislikes,
    notes,
    updatedAt: record.updatedAt
  }
}

interface NormalizedRelationshipFile {
  file: RelationshipMemoryFile
  invalidCharacterIds: CharacterId[]
}

function normalizeRelationshipFile(value: unknown): NormalizedRelationshipFile {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new SyntaxError('relationship memory root is not an object')
  }

  const root = value as Record<string, unknown>
  if (root.version !== 1 || !root.characters
    || typeof root.characters !== 'object' || Array.isArray(root.characters)) {
    throw new SyntaxError('relationship memory root is invalid')
  }

  const source = root.characters as Record<string, unknown>
  const file = createEmptyRelationshipFile()
  const invalidCharacterIds: CharacterId[] = []
  for (const id of Object.keys(CHARACTER_PROFILES) as CharacterId[]) {
    if (source[id] === undefined) continue
    const sanitized = sanitizeMemory(source[id])
    if (sanitized) {
      file.characters[id] = sanitized
    } else {
      file.characters[id] = createEmptyRelationshipMemory()
      invalidCharacterIds.push(id)
    }
  }
  return { file, invalidCharacterIds }
}

export interface RelationshipMemoryStoreOptions {
  onRecovery?: (backupPath: string) => void
  onRecordRecovery?: (characterIds: CharacterId[], backupPath: string) => void
  now?: () => number
}

export class RelationshipMemoryStore implements RelationshipMemoryStorage {
  private file: RelationshipMemoryFile = createEmptyRelationshipFile()
  private readonly queue = new SerialTaskQueue()
  private loaded = false

  constructor(
    private readonly filePath: string,
    private readonly options: RelationshipMemoryStoreOptions = {}
  ) {}

  async load(): Promise<void> {
    await this.queue.run(async () => {
      if (this.loaded) return
      try {
        const parsed = JSON.parse(await readFile(this.filePath, 'utf8')) as unknown
        const normalized = normalizeRelationshipFile(parsed)
        if (normalized.invalidCharacterIds.length > 0) {
          const stamp = this.options.now?.() ?? Date.now()
          const backupPath = `${this.filePath}.corrupt-${stamp}`
          await copyFile(this.filePath, backupPath)
          this.options.onRecordRecovery?.(
            normalized.invalidCharacterIds,
            backupPath
          )
        }
        this.file = normalized.file
        this.loaded = true
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          this.file = createEmptyRelationshipFile()
          this.loaded = true
          return
        }
        if (error instanceof SyntaxError) {
          const stamp = this.options.now?.() ?? Date.now()
          const backupPath = `${this.filePath}.corrupt-${stamp}`
          await rename(this.filePath, backupPath)
          this.options.onRecovery?.(backupPath)
          this.file = createEmptyRelationshipFile()
          this.loaded = true
          return
        }
        throw error
      }
    })
  }

  snapshot(characterId: CharacterId): CharacterRelationshipMemory {
    return structuredClone(
      this.file.characters[characterId] ?? createEmptyRelationshipMemory()
    )
  }

  commit(input: RelationshipCommitInput): Promise<boolean> {
    if (!this.loaded) {
      return Promise.reject(new Error('关系记忆存储尚未加载'))
    }
    return this.queue.run(async () => {
      if (input.canCommit && !input.canCommit()) return false

      const previous = this.snapshot(input.characterId)
      if (
        !isStoredRequestId(input.requestId)
        || previous.completedRequestIds.includes(input.requestId)
      ) {
        return false
      }

      const next = mergeRelationshipCandidate(
        previous,
        input.candidate,
        input.requestId,
        this.options.now?.() ?? Date.now()
      )
      const nextFile: RelationshipMemoryFile = {
        version: 1,
        characters: { ...this.file.characters, [input.characterId]: next }
      }
      if (input.canCommit && !input.canCommit()) return false

      await writeJsonAtomic(this.filePath, nextFile)
      this.file = nextFile
      return true
    })
  }
}
