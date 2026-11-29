import { readFile, rename } from 'node:fs/promises'
import type { ChatHistoryEntry } from '../../shared/chat'
import { SerialTaskQueue, writeJsonAtomic } from '../storage/serialJsonFile'

export type MemoryEntry = ChatHistoryEntry

export interface MemoryStore {
  append(entry: MemoryEntry): Promise<void>
  load(): Promise<MemoryEntry[]>
  clear(): Promise<void>
}

export interface MemoryStoreOptions {
  onRecovery?: (backupPath: string) => void
}

export class JSONMemoryStore implements MemoryStore {
  private readonly queue = new SerialTaskQueue()
  private cache: MemoryEntry[] | null = null

  constructor(
    private readonly filePath: string,
    private readonly options: MemoryStoreOptions = {}
  ) {}

  load(): Promise<MemoryEntry[]> {
    return this.queue.run(async () => [...(await this.loadUnsafe())])
  }

  append(entry: MemoryEntry): Promise<void> {
    return this.queue.run(async () => {
      const entries = [...(await this.loadUnsafe()), entry]
      await writeJsonAtomic(this.filePath, entries)
      this.cache = entries
    })
  }

  clear(): Promise<void> {
    return this.queue.run(async () => {
      await writeJsonAtomic(this.filePath, [])
      this.cache = []
    })
  }

  private async loadUnsafe(): Promise<MemoryEntry[]> {
    if (this.cache) return this.cache
    try {
      const parsed = JSON.parse(await readFile(this.filePath, 'utf8')) as unknown
      if (!Array.isArray(parsed)) throw new SyntaxError('memory root is not an array')
      this.cache = parsed as MemoryEntry[]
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
}
