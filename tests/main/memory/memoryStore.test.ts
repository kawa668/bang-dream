import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { JSONMemoryStore } from '../../../src/main/memory/memoryStore'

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

  it('loads empty when file missing', async () => {
    const store = new JSONMemoryStore(file)
    await expect(store.load()).resolves.toEqual([])
  })

  it('appends, loads and clears', async () => {
    const store = new JSONMemoryStore(file)
    await store.append({ role: 'user', content: '你好', createdAt: 1 })
    await store.append({ role: 'assistant', content: '嗨', createdAt: 2 })

    const entries = await store.load()
    expect(entries).toHaveLength(2)
    expect(entries[1]).toMatchObject({ role: 'assistant', content: '嗨' })

    await store.clear()
    await expect(store.load()).resolves.toEqual([])
  })

  it('returns empty for corrupted file content', async () => {
    const recovered: string[] = []
    const store = new JSONMemoryStore(file, {
      onRecovery: (backupPath) => recovered.push(backupPath)
    })
    await writeFile(file, 'not-json', 'utf8')

    await expect(store.load()).resolves.toEqual([])
    expect(recovered).toHaveLength(1)
    expect(await readFile(recovered[0], 'utf8')).toBe('not-json')
  })

  it('keeps both entries when appends start concurrently', async () => {
    const store = new JSONMemoryStore(file)

    await Promise.all([
      store.append({ role: 'user', content: 'u', createdAt: 1 }),
      store.append({ role: 'assistant', content: 'a', createdAt: 2 })
    ])

    expect((await store.load()).map((entry) => entry.content)).toEqual(['u', 'a'])
  })

  it('does not resurrect entries when clear races with append', async () => {
    const store = new JSONMemoryStore(file)
    await store.append({ role: 'user', content: 'old', createdAt: 1 })

    await Promise.all([
      store.append({ role: 'user', content: 'new', createdAt: 2 }),
      store.clear()
    ])

    expect((await store.load()).map((entry) => entry.content)).toEqual([])
  })
})
