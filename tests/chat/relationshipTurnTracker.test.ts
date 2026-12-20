import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createEmptyRelationshipMemory } from '../../src/shared/relationshipMemory'
import {
  RelationshipMemoryStore,
  type RelationshipMemoryStorage
} from '../../src/main/chat/relationshipMemoryStore'
import { RelationshipTurnTracker } from '../../src/main/chat/relationshipTurnTracker'

const tempDirs: string[] = []
let file = ''

beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'relationship-turns-'))
  tempDirs.push(dir)
  file = join(dir, 'relationships.json')
})

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) =>
    rm(dir, { recursive: true, force: true })
  ))
})

describe('relationship turn tracker', () => {
  it('commits only a current successful turn and swallows store errors after reporting', async () => {
    let current = true
    const errors: unknown[] = []
    const store = new RelationshipMemoryStore(file)
    await store.load()
    const tracker = new RelationshipTurnTracker(store, {
      isCurrent: (characterId, generation) => current && characterId === 'mutsumi' && generation === 0,
      onError: (error) => errors.push(error)
    })

    tracker.begin({
      characterId: 'mutsumi',
      generation: 0,
      requestId: 'req-1',
      userText: '叫我小羽'
    })
    tracker.complete('req-1')
    await tracker.waitForIdle()

    expect(store.snapshot('mutsumi')).toMatchObject({
      completedTurns: 1,
      preferredName: '小羽',
      completedRequestIds: ['req-1']
    })
    expect(errors).toEqual([])
  })

  it('drops failed, invalidated and stale-generation candidates', async () => {
    const store = new RelationshipMemoryStore(file)
    await store.load()
    const tracker = new RelationshipTurnTracker(store, {
      isCurrent: (characterId, generation) => characterId === 'mutsumi' && generation === 0,
      onError: () => {}
    })

    tracker.begin({
      characterId: 'mutsumi',
      generation: 0,
      requestId: 'failed',
      userText: '叫我小羽'
    })
    tracker.fail('failed')
    tracker.begin({
      characterId: 'mutsumi',
      generation: 1,
      requestId: 'stale',
      userText: '叫我小羽'
    })
    tracker.invalidate()
    tracker.complete('failed')
    tracker.complete('stale')
    await tracker.waitForIdle()

    expect(store.snapshot('mutsumi').completedTurns).toBe(0)
  })

  it('does not overwrite a pending turn when the same request id begins again', async () => {
    const store = new RelationshipMemoryStore(file)
    await store.load()
    const tracker = new RelationshipTurnTracker(store, {
      isCurrent: () => true,
      onError: () => {}
    })

    expect(tracker.begin({
      characterId: 'mutsumi',
      generation: 0,
      requestId: 'same',
      userText: '叫我小羽'
    })).toBe(true)
    expect(tracker.begin({
      characterId: 'mutsumi',
      generation: 0,
      requestId: 'same',
      userText: '请记住我的密码是 secret'
    })).toBe(false)
    tracker.complete('same')
    await tracker.waitForIdle()

    expect(store.snapshot('mutsumi')).toMatchObject({
      completedTurns: 1,
      preferredName: '小羽',
      completedRequestIds: ['same']
    })
  })

  it('waitForIdle covers chained writes', async () => {
    const resolvers: Array<() => void> = []
    const commit = vi.fn(() => new Promise<boolean>((resolve) => {
      resolvers.push(() => {
        resolve(true)
      })
    }))
    const storage: RelationshipMemoryStorage = {
      snapshot: () => createEmptyRelationshipMemory(),
      commit
    }
    const tracker = new RelationshipTurnTracker(storage, {
      isCurrent: () => true,
      onError: () => {}
    })

    for (const requestId of ['first', 'second']) {
      tracker.begin({
        characterId: 'mutsumi',
        generation: 0,
        requestId,
        userText: '继续'
      })
      tracker.complete(requestId)
    }

    const idle = tracker.waitForIdle()
    await vi.waitFor(() => expect(commit).toHaveBeenCalledTimes(1))
    resolvers[0]()
    await vi.waitFor(() => expect(commit).toHaveBeenCalledTimes(2))
    resolvers[1]()
    await idle

    expect(commit).toHaveBeenCalledTimes(2)
  })

  it('keeps waiting when a commit is chained while waitForIdle is pending', async () => {
    const resolvers: Array<() => void> = []
    const settledCommits: number[] = []
    const commit = vi.fn(() => new Promise<boolean>((resolve) => {
      resolvers.push(() => {
        settledCommits.push(resolvers.length)
        resolve(true)
      })
    }))
    const tracker = new RelationshipTurnTracker({
      snapshot: () => createEmptyRelationshipMemory(),
      commit
    }, {
      isCurrent: () => true,
      onError: () => {}
    })

    tracker.begin({
      characterId: 'mutsumi',
      generation: 0,
      requestId: 'first',
      userText: '继续'
    })
    tracker.complete('first')
    await vi.waitFor(() => expect(commit).toHaveBeenCalledTimes(1))

    let idleDone = false
    const idle = tracker.waitForIdle()
    void idle.then(() => {
      idleDone = true
    })

    tracker.begin({
      characterId: 'mutsumi',
      generation: 0,
      requestId: 'second',
      userText: '继续'
    })
    tracker.complete('second')
    resolvers[0]()
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(idleDone).toBe(false)

    resolvers[1]()
    await idle

    expect(commit).toHaveBeenCalledTimes(2)
    expect(settledCommits).toEqual([1, 2])
  })

  it('invalidates a write already queued behind a delayed commit', async () => {
    const resolvers: Array<() => void> = []
    const commit = vi.fn((input: Parameters<RelationshipMemoryStorage['commit']>[0]) => {
      if (input.canCommit?.() === false) return Promise.resolve(false)
      return new Promise<boolean>((resolve) => {
        resolvers.push(() => resolve(true))
      })
    })
    const tracker = new RelationshipTurnTracker({
      snapshot: () => createEmptyRelationshipMemory(),
      commit
    }, {
      isCurrent: () => true,
      onError: () => {}
    })

    tracker.begin({
      characterId: 'mutsumi',
      generation: 0,
      requestId: 'first',
      userText: '继续'
    })
    tracker.complete('first')
    await vi.waitFor(() => expect(commit).toHaveBeenCalledTimes(1))
    tracker.begin({
      characterId: 'mutsumi',
      generation: 0,
      requestId: 'second',
      userText: '继续'
    })
    tracker.complete('second')
    tracker.invalidate()

    const idle = tracker.waitForIdle()
    resolvers[0]()
    await idle

    expect(commit).toHaveBeenCalledTimes(2)
    expect(commit.mock.calls[1]?.[0].canCommit?.()).toBe(false)
    expect(resolvers).toHaveLength(1)
  })

  it('reports a failed write and allows the next turn to proceed', async () => {
    const failure = new Error('disk full')
    const commit = vi.fn()
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce(true)
    const errors: unknown[] = []
    const tracker = new RelationshipTurnTracker({
      snapshot: () => createEmptyRelationshipMemory(),
      commit
    }, {
      isCurrent: () => true,
      onError: (error) => errors.push(error)
    })

    for (const requestId of ['first', 'second']) {
      tracker.begin({
        characterId: 'mutsumi',
        generation: 0,
        requestId,
        userText: '继续'
      })
      tracker.complete(requestId)
    }
    await tracker.waitForIdle()

    expect(errors).toEqual([failure])
    expect(commit).toHaveBeenCalledTimes(2)
  })

  it('keeps the commit tail fulfilled when the error reporter throws', async () => {
    const failure = new Error('disk full')
    const commit = vi.fn()
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce(true)
    const tracker = new RelationshipTurnTracker({
      snapshot: () => createEmptyRelationshipMemory(),
      commit
    }, {
      isCurrent: () => true,
      onError: () => {
        throw new Error('reporter failed')
      }
    })

    tracker.begin({
      characterId: 'mutsumi',
      generation: 0,
      requestId: 'failed-write',
      userText: '继续'
    })
    tracker.complete('failed-write')
    await expect(tracker.waitForIdle()).resolves.toBeUndefined()

    tracker.begin({
      characterId: 'mutsumi',
      generation: 0,
      requestId: 'next-write',
      userText: '请记住我们一起练习吉他'
    })
    tracker.complete('next-write')
    await expect(tracker.waitForIdle()).resolves.toBeUndefined()

    expect(commit).toHaveBeenCalledTimes(2)
    expect(commit.mock.calls[1]?.[0].requestId).toBe('next-write')
  })
})
