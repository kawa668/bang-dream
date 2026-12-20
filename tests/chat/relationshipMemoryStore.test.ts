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

  it('rejects invalid request ids before writing', async () => {
    const store = new RelationshipMemoryStore(file)
    await store.load()

    const results = await Promise.all([
      store.commit({
        characterId: 'anon',
        requestId: '',
        candidate: { likes: [], dislikes: [], notes: [] }
      }),
      store.commit({
        characterId: 'anon',
        requestId: '   ',
        candidate: { likes: [], dislikes: [], notes: [] }
      }),
      store.commit({
        characterId: 'anon',
        requestId: 'x'.repeat(129),
        candidate: { likes: [], dislikes: [], notes: [] }
      })
    ])

    expect(results).toEqual([false, false, false])
    expect(store.snapshot('anon').completedTurns).toBe(0)
    await expect(readFile(file, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('rejects non-adjacent and concurrent duplicate requests across reloads', async () => {
    const store = new RelationshipMemoryStore(file)
    await store.load()
    const input = (requestId: string): RelationshipCommitInput => ({
      characterId: 'mutsumi',
      requestId,
      candidate: { likes: [], dislikes: [], notes: [] }
    })

    expect(await Promise.all([
      store.commit(input('req-a')),
      store.commit(input('req-a'))
    ])).toEqual([true, false])
    expect(await store.commit(input('req-b'))).toBe(true)
    expect(await store.commit(input('req-a'))).toBe(false)
    expect(store.snapshot('mutsumi')).toMatchObject({
      completedTurns: 2,
      completedRequestIds: ['req-a', 'req-b']
    })

    const reloaded = new RelationshipMemoryStore(file)
    await reloaded.load()
    expect(await reloaded.commit(input('req-a'))).toBe(false)
    expect(await reloaded.commit(input('req-b'))).toBe(false)
    expect(reloaded.snapshot('mutsumi').completedTurns).toBe(2)
  })

  it('migrates the legacy last request id into the completed request list', async () => {
    await writeFile(file, JSON.stringify({
      version: 1,
      characters: {
        mutsumi: {
          completedTurns: 3,
          lastCompletedRequestId: 'legacy-request',
          likes: [],
          dislikes: [],
          notes: [],
          updatedAt: 10
        }
      }
    }), 'utf8')
    const store = new RelationshipMemoryStore(file)

    await store.load()

    expect(store.snapshot('mutsumi')).toMatchObject({
      completedTurns: 3,
      completedRequestIds: ['legacy-request']
    })
    expect(await store.commit({
      characterId: 'mutsumi',
      requestId: 'legacy-request',
      candidate: { likes: [], dislikes: [], notes: [] }
    })).toBe(false)
    expect(await store.commit({
      characterId: 'mutsumi',
      requestId: 'new-request',
      candidate: { likes: [], dislikes: [], notes: [] }
    })).toBe(true)
    const persisted = JSON.parse(await readFile(file, 'utf8')) as {
      characters: { mutsumi: Record<string, unknown> }
    }
    expect(persisted.characters.mutsumi.completedRequestIds)
      .toEqual(['legacy-request', 'new-request'])
    expect(persisted.characters.mutsumi).not.toHaveProperty('lastCompletedRequestId')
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
      'completedRequestIds',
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
    const raw = JSON.stringify({
      version: 1,
      characters: {
        mutsumi: { ...valid, completedTurns: -1 },
        anon: valid
      }
    })
    await writeFile(file, raw, 'utf8')
    const recoveries: Array<{
      characterIds: CharacterId[]
      backupPath: string
    }> = []
    const store = new RelationshipMemoryStore(file, {
      now: () => 500,
      onRecordRecovery: (characterIds, backupPath) => {
        recoveries.push({ characterIds, backupPath })
      }
    })

    await store.load()

    expect(recoveries).toEqual([{
      characterIds: ['mutsumi'],
      backupPath: `${file}.corrupt-500`
    }])
    expect(await readFile(file, 'utf8')).toBe(raw)
    expect(JSON.parse(await readFile(recoveries[0].backupPath, 'utf8')))
      .toMatchObject({ characters: { mutsumi: { completedTurns: -1 } } })
    expect(store.snapshot('mutsumi').completedTurns).toBe(0)
    expect(store.snapshot('anon').completedTurns).toBe(4)

    await store.commit({
      characterId: 'anon',
      requestId: 'after-recovery',
      candidate: { likes: [], dislikes: [], notes: [] }
    })
    const persisted = JSON.parse(await readFile(file, 'utf8')) as {
      characters: Record<string, { completedTurns: number }>
    }
    expect(persisted.characters.mutsumi.completedTurns).toBe(0)
    expect(persisted.characters.anon.completedTurns).toBe(5)
    expect(await readFile(recoveries[0].backupPath, 'utf8')).toBe(raw)
  })

  it('rejects malformed persisted request-id history without affecting valid records', async () => {
    const valid = {
      ...createEmptyRelationshipMemory(),
      completedTurns: 2,
      completedRequestIds: ['req-1', 'req-2'],
      updatedAt: 10
    }
    await writeFile(file, JSON.stringify({
      version: 1,
      characters: {
        mutsumi: { ...valid, completedRequestIds: ['req-1', 42] },
        anon: valid
      }
    }), 'utf8')
    const recoveries: Array<{
      characterIds: CharacterId[]
      backupPath: string
    }> = []
    const store = new RelationshipMemoryStore(file, {
      now: () => 600,
      onRecordRecovery: (characterIds, backupPath) => {
        recoveries.push({ characterIds, backupPath })
      }
    })

    await store.load()

    expect(recoveries).toEqual([{
      characterIds: ['mutsumi'],
      backupPath: `${file}.corrupt-600`
    }])
    expect(store.snapshot('mutsumi').completedTurns).toBe(0)
    expect(store.snapshot('anon').completedRequestIds).toEqual(['req-1', 'req-2'])
  })

  it('backs up a character record with invalid list items', async () => {
    const valid = {
      ...createEmptyRelationshipMemory(),
      completedTurns: 2,
      likes: ['吉他'],
      updatedAt: 10
    }
    const raw = JSON.stringify({
      version: 1,
      characters: {
        mutsumi: { ...valid, likes: ['吉他', 42] },
        anon: valid
      }
    })
    await writeFile(file, raw, 'utf8')
    const recoveries: Array<{
      characterIds: CharacterId[]
      backupPath: string
    }> = []
    const store = new RelationshipMemoryStore(file, {
      now: () => 700,
      onRecordRecovery: (characterIds, backupPath) => {
        recoveries.push({ characterIds, backupPath })
      }
    })

    await store.load()

    expect(recoveries).toEqual([{
      characterIds: ['mutsumi'],
      backupPath: `${file}.corrupt-700`
    }])
    expect(await readFile(recoveries[0].backupPath, 'utf8')).toBe(raw)
    expect(store.snapshot('mutsumi')).toMatchObject({
      completedTurns: 0,
      likes: []
    })
    expect(store.snapshot('anon').likes).toEqual(['吉他'])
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
