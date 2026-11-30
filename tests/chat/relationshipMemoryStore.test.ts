import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  RelationshipMemoryStore,
  type RelationshipCommitInput
} from '../../src/main/chat/relationshipMemoryStore'
import type { CharacterId } from '../../src/shared/characterTypes'
import { createEmptyRelationshipMemory } from '../../src/shared/relationshipMemory'

const tempDirs: string[] = []
let file = ''

beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'relationships-'))
  tempDirs.push(dir)
  file = join(dir, 'relationships.json')
})

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) =>
    rm(dir, { recursive: true, force: true })
  ))
})

describe('relationship memory store', () => {
  it('persists only the target character and restores it after reload', async () => {
    const store = new RelationshipMemoryStore(file, { now: () => 100 })
    await store.load()
    await store.commit({
      characterId: 'mutsumi',
      requestId: 'req-1',
      candidate: { preferredName: '小羽', likes: ['吉他'], dislikes: [], notes: [] }
    })

    const restored = new RelationshipMemoryStore(file)
    await restored.load()

    expect(restored.snapshot('mutsumi')).toMatchObject({
      completedTurns: 1,
      preferredName: '小羽',
      likes: ['吉他']
    })
    expect(restored.snapshot('anon').completedTurns).toBe(0)
  })

  it('does not count duplicate request ids', async () => {
    const store = new RelationshipMemoryStore(file)
    await store.load()
    const input: RelationshipCommitInput = {
      characterId: 'anon',
      requestId: 'same',
      candidate: { likes: [], dislikes: [], notes: [] }
    }

    expect(await store.commit(input)).toBe(true)
    expect(await store.commit(input)).toBe(false)
    expect(store.snapshot('anon').completedTurns).toBe(1)
  })

  it('backs up a corrupt root and recovers empty', async () => {
    await writeFile(file, 'not-json', 'utf8')
    const recovered: string[] = []
    const store = new RelationshipMemoryStore(file, {
      onRecovery: (backupPath) => recovered.push(backupPath)
    })

    await store.load()

    expect(store.snapshot('mutsumi').completedTurns).toBe(0)
    expect(await readFile(recovered[0], 'utf8')).toBe('not-json')
  })

  it('rejects a stale candidate before writing', async () => {
    const store = new RelationshipMemoryStore(file)
    await store.load()

    expect(await store.commit({
      characterId: 'mutsumi',
      requestId: 'stale',
      candidate: { likes: [], dislikes: [], notes: [] },
      canCommit: () => false
    })).toBe(false)
    expect(store.snapshot('mutsumi').completedTurns).toBe(0)
  })

  it('retains valid siblings while dropping sensitive or overlong candidates', async () => {
    const store = new RelationshipMemoryStore(file, { now: () => 100 })
    await store.load()
    const exactly120 = 'x'.repeat(120)

    await store.commit({
      characterId: 'mutsumi',
      requestId: 'req-mixed',
      candidate: {
        likes: ['吉他', 'api key', exactly120],
        dislikes: ['吵闹', '密码是 secret'],
        notes: ['第一次排练', 'x'.repeat(121)]
      }
    })

    expect(store.snapshot('mutsumi')).toMatchObject({
      completedTurns: 1,
      likes: ['吉他', exactly120],
      dislikes: ['吵闹'],
      notes: ['第一次排练']
    })
  })

  it('serializes concurrent commits without overwriting another character', async () => {
    const store = new RelationshipMemoryStore(file)
    await store.load()
    const characterIds: CharacterId[] = ['mutsumi', 'anon']

    await Promise.all(characterIds.map((characterId) => store.commit({
      characterId,
      requestId: `req-${characterId}`,
      candidate: { likes: [], dislikes: [], notes: [] }
    })))

    expect(store.snapshot('mutsumi').completedTurns).toBe(1)
    expect(store.snapshot('anon').completedTurns).toBe(1)

    const persisted = JSON.parse(await readFile(file, 'utf8')) as {
      characters: Record<string, Record<string, unknown>>
    }
    const serialized = JSON.stringify(persisted)
    expect(serialized).not.toContain('apiKey')
    expect(serialized).not.toContain('userText')
    const allowedFields = new Set([
      'completedTurns',
      'lastCompletedRequestId',
      'preferredName',
      'likes',
      'dislikes',
      'notes',
      'updatedAt'
    ])
    for (const record of Object.values(persisted.characters)) {
      expect(Object.keys(record).every((field) => allowedFields.has(field))).toBe(true)
    }
  })

  it('resets only an invalid character record', async () => {
    const valid = { ...createEmptyRelationshipMemory(), completedTurns: 4, updatedAt: 10 }
    await writeFile(file, JSON.stringify({
      version: 1,
      characters: {
        mutsumi: { ...valid, completedTurns: -1 },
        anon: valid
      }
    }), 'utf8')
    const store = new RelationshipMemoryStore(file)

    await store.load()

    expect(store.snapshot('mutsumi').completedTurns).toBe(0)
    expect(store.snapshot('anon').completedTurns).toBe(4)
  })

  it('keeps the old snapshot when atomic persistence fails', async () => {
    const store = new RelationshipMemoryStore(file)
    await store.load()
    await mkdir(file)

    await expect(store.commit({
      characterId: 'mutsumi',
      requestId: 'write-fails',
      candidate: { likes: [], dislikes: [], notes: [] }
    })).rejects.toThrow()
    expect(store.snapshot('mutsumi').completedTurns).toBe(0)
  })
})
