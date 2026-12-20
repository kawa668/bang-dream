import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { JSONMemoryStore } from '../../../src/main/memory/memoryStore'
import type { MemoryStoreOptions } from '../../../src/main/memory/memoryStore'

function createStore(
  file: string,
  options: Partial<MemoryStoreOptions> = {}
): JSONMemoryStore {
  return new JSONMemoryStore(file, {
    characterId: 'mutsumi',
    ...options
  })
}

describe('JSONMemoryStore', () => {
  let dir: string
  let file: string

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'memory-'))
    file = join(dir, 'memory.json')
  })

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('loads empty history and turns when file is missing', async () => {
    const store = createStore(file)
    await expect(store.load()).resolves.toEqual([])
    await expect(store.loadTurns()).resolves.toEqual([])
  })

  it('keeps display entries separate from matched complete turns', async () => {
    const store = createStore(file)
    await store.append({ role: 'user', content: '你好', createdAt: 1, turnId: 'turn-1' })
    await store.append({
      role: 'assistant',
      content: '嗨',
      createdAt: 2,
      turnId: 'turn-1'
    })
    await store.append({ role: 'user', content: '失败的提问', createdAt: 3, turnId: 'turn-2' })

    const entries = await store.load()
    expect(entries).toEqual([
      { role: 'user', content: '你好', createdAt: 1 },
      { role: 'assistant', content: '嗨', createdAt: 2 },
      { role: 'user', content: '失败的提问', createdAt: 3 }
    ])
    expect(entries[0]).not.toHaveProperty('turnId')
    await expect(store.loadTurns()).resolves.toEqual([{ user: '你好', assistant: '嗨' }])

    await store.clear()
    await expect(store.load()).resolves.toEqual([])
    await expect(store.loadTurns()).resolves.toEqual([])
  })

  it('projects turns by turn id instead of raw adjacency', async () => {
    await writeFile(file, JSON.stringify({
      version: 2,
      characterId: 'mutsumi',
      entries: [
        { role: 'user', content: 'first', createdAt: 1, turnId: 'turn-a' },
        { role: 'user', content: 'failed', createdAt: 2, turnId: 'turn-b' },
        { role: 'assistant', content: 'reply-a', createdAt: 3, turnId: 'turn-a' },
        { role: 'assistant', content: 'orphan', createdAt: 4, turnId: 'turn-c' }
      ]
    }), 'utf8')
    const store = createStore(file)

    await expect(store.loadTurns()).resolves.toEqual([
      { user: 'first', assistant: 'reply-a' }
    ])
    expect((await store.load()).map((entry) => entry.content)).toEqual([
      'first',
      'failed',
      'reply-a',
      'orphan'
    ])
  })

  it('writes the version 2 character owner and internal turn ids', async () => {
    const store = createStore(file)
    await store.append({ role: 'user', content: '你好', createdAt: 1, turnId: 'turn-1' })

    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({
      version: 2,
      characterId: 'mutsumi',
      entries: [{ role: 'user', content: '你好', createdAt: 1, turnId: 'turn-1' }]
    })
  })

  it('migrates a legacy bare array and preserves failed vs complete pairs', async () => {
    const legacy = [
      { role: 'user', content: '旧失败', createdAt: 1 },
      { role: 'user', content: '旧成功', createdAt: 2 },
      { role: 'assistant', content: '旧回复', createdAt: 3 }
    ]
    await writeFile(file, JSON.stringify(legacy), 'utf8')
    const store = createStore(file, { characterId: 'anon' })

    await expect(store.load()).resolves.toEqual(legacy)
    await expect(store.loadTurns()).resolves.toEqual([
      { user: '旧成功', assistant: '旧回复' }
    ])
    const persisted = JSON.parse(await readFile(file, 'utf8')) as {
      version: number
      characterId: string
      entries: Array<Record<string, unknown>>
    }
    expect(persisted.version).toBe(2)
    expect(persisted.characterId).toBe('anon')
    expect(persisted.entries.map(({ role, content, createdAt }) => ({
      role,
      content,
      createdAt
    }))).toEqual(legacy)
    expect(persisted.entries[0].turnId).not.toBe(persisted.entries[1].turnId)
    expect(persisted.entries[1].turnId).toBe(persisted.entries[2].turnId)
  })

  it('migrates a version 1 owned file into version 2 turns', async () => {
    await writeFile(file, JSON.stringify({
      version: 1,
      characterId: 'mutsumi',
      entries: [
        { role: 'user', content: 'question', createdAt: 1 },
        { role: 'assistant', content: 'answer', createdAt: 2 },
        { role: 'user', content: 'failed', createdAt: 3 }
      ]
    }), 'utf8')
    const store = createStore(file)

    await expect(store.loadTurns()).resolves.toEqual([
      { user: 'question', assistant: 'answer' }
    ])
    expect((await store.load()).map((entry) => entry.content)).toEqual([
      'question',
      'answer',
      'failed'
    ])
    expect(JSON.parse(await readFile(file, 'utf8')).version).toBe(2)
  })

  it('quarantines history owned by another character instead of migrating it', async () => {
    const original = JSON.stringify({
      version: 1,
      characterId: 'anon',
      entries: [{ role: 'user', content: '旧角色消息', createdAt: 1 }]
    })
    await writeFile(file, original, 'utf8')
    const mismatches: Array<{ path: string; previous: string }> = []
    const store = createStore(file, {
      characterId: 'mortis',
      onCharacterMismatch: (backupPath, previousCharacterId) => {
        mismatches.push({ path: backupPath, previous: previousCharacterId })
      }
    })

    await expect(store.load()).resolves.toEqual([])
    await expect(store.loadTurns()).resolves.toEqual([])
    expect(mismatches).toHaveLength(1)
    expect(mismatches[0].previous).toBe('anon')
    expect(await readFile(mismatches[0].path, 'utf8')).toBe(original)
    await expect(store.append({
      role: 'user',
      content: '新角色消息',
      createdAt: 2,
      turnId: 'new-turn'
    })).resolves.toBeUndefined()
    expect(JSON.parse(await readFile(file, 'utf8'))).toMatchObject({
      version: 2,
      characterId: 'mortis',
      entries: [{ content: '新角色消息', turnId: 'new-turn' }]
    })
  })

  it('updates ownership together with a role-switch clear', async () => {
    const store = createStore(file)
    await store.append({ role: 'user', content: '旧消息', createdAt: 1, turnId: 'old' })

    await store.clear('anon')

    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({
      version: 2,
      characterId: 'anon',
      entries: []
    })
    const reloaded = createStore(file, { characterId: 'anon' })
    await expect(reloaded.load()).resolves.toEqual([])
    await expect(reloaded.loadTurns()).resolves.toEqual([])
  })

  it('returns empty for corrupted file content', async () => {
    const recovered: string[] = []
    const store = createStore(file, {
      onRecovery: (backupPath) => recovered.push(backupPath)
    })
    await writeFile(file, 'not-json', 'utf8')

    await expect(store.load()).resolves.toEqual([])
    await expect(store.loadTurns()).resolves.toEqual([])
    expect(recovered).toHaveLength(1)
    expect(await readFile(recovered[0], 'utf8')).toBe('not-json')
  })

  it('backs up valid JSON with invalid v1 or v2 entries', async () => {
    const invalidFiles = [
      {
        version: 1,
        characterId: 'mutsumi',
        entries: [{ role: 'system', content: 42, createdAt: 'yesterday' }]
      },
      {
        version: 2,
        characterId: 'mutsumi',
        entries: [{ role: 'user', content: 'missing turn id', createdAt: 1 }]
      }
    ]
    for (const [index, invalid] of invalidFiles.entries()) {
      const path = join(dir, `invalid-${index}.json`)
      const recovered: string[] = []
      await writeFile(path, JSON.stringify(invalid), 'utf8')
      const store = createStore(path, {
        onRecovery: (backupPath) => recovered.push(backupPath)
      })

      await expect(store.load()).resolves.toEqual([])
      expect(recovered).toHaveLength(1)
    }
  })

  it('keeps both entries when appends start concurrently', async () => {
    const store = createStore(file)

    await Promise.all([
      store.append({ role: 'user', content: 'u', createdAt: 1, turnId: 't' }),
      store.append({ role: 'assistant', content: 'a', createdAt: 2, turnId: 't' })
    ])

    expect((await store.load()).map((entry) => entry.content)).toEqual(['u', 'a'])
    await expect(store.loadTurns()).resolves.toEqual([{ user: 'u', assistant: 'a' }])
  })

  it('does not resurrect entries when clear races with append', async () => {
    const store = createStore(file)
    await store.append({ role: 'user', content: 'old', createdAt: 1, turnId: 'old' })

    await Promise.all([
      store.append({ role: 'user', content: 'new', createdAt: 2, turnId: 'new' }),
      store.clear()
    ])

    expect((await store.load()).map((entry) => entry.content)).toEqual([])
    await expect(store.loadTurns()).resolves.toEqual([])
  })
})
