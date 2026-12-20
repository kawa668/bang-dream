import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ModelManager } from '../../src/renderer/src/modelManager'
import type { ModelDescriptor } from '../../src/shared/types'

const manifest: ModelDescriptor[] = [
  { id: 'casual', displayName: '若叶睦·便装', modelJsonUrl: 'models/casual/model.json' },
  {
    id: '037_casual-2023',
    displayName: '千早爱音·常服',
    modelJsonUrl: 'models/037/model.json'
  },
  {
    id: 'event',
    displayName: '若叶睦·活动',
    modelJsonUrl: 'models/event/model.json'
  }
]

const commitModel = async (id: string): Promise<{ model: string }> => ({
  model: id
})

describe('ModelManager', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(
      JSON.stringify(manifest),
      { headers: { 'Content-Type': 'application/json' } }
    )))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('loads the saved model when it exists in the manifest', async () => {
    const load = vi.fn().mockResolvedValue(true)
    const manager = new ModelManager({ load } as never)

    await manager.init('037_casual-2023')

    expect(load).toHaveBeenCalledWith('models/037/model.json', expect.any(Function))
    expect(manager.getCurrent()).toBe('037_casual-2023')
  })

  it('falls back to casual for an unknown saved model', async () => {
    const load = vi.fn().mockResolvedValue(true)
    const manager = new ModelManager({ load } as never)

    await manager.init('missing')

    expect(load).toHaveBeenCalledWith('models/casual/model.json', expect.any(Function))
  })

  it('commits a same-family fallback when the preferred model is corrupt', async () => {
    const load = vi.fn(async (url: string) => {
      if (url === 'models/event/model.json') throw new Error('corrupt model')
      return true
    })
    const commit = vi.fn(async (id: string) => ({ model: id }))
    const manager = new ModelManager({ load } as never)

    const result = await manager.init('event', {
      characterId: 'mutsumi',
      commit
    })

    expect(load.mock.calls.map(([url]) => url)).toEqual([
      'models/event/model.json',
      'models/casual/model.json'
    ])
    expect(commit).toHaveBeenCalledOnce()
    expect(commit).toHaveBeenCalledWith('casual')
    expect(result).toEqual({
      model: 'casual',
      fallbackFrom: 'event',
      commitResult: { model: 'casual' }
    })
    expect(manager.getCurrent()).toBe('casual')
  })

  it('does not cross character families when every same-family model fails', async () => {
    const error = new Error('all anon models corrupt')
    const load = vi.fn().mockRejectedValue(error)
    const commit = vi.fn()
    const manager = new ModelManager({ load } as never)

    await expect(manager.init('037_casual-2023', {
      characterId: 'anon',
      commit
    })).rejects.toThrow('all anon models corrupt')

    expect(load.mock.calls.map(([url]) => url)).toEqual([
      'models/037/model.json'
    ])
    expect(commit).not.toHaveBeenCalled()
    expect(manager.getCurrent()).toBeNull()
  })

  it('commits the character default when the saved model is absent from the manifest', async () => {
    const load = vi.fn().mockResolvedValue(true)
    const commit = vi.fn(async (id: string) => ({ model: id }))
    const manager = new ModelManager({ load } as never)

    const result = await manager.init('removed-model', {
      characterId: 'mutsumi',
      commit
    })

    expect(commit).toHaveBeenCalledWith('casual')
    expect(result).toMatchObject({
      model: 'casual',
      fallbackFrom: 'removed-model'
    })
  })

  it('rejects initialization when committing the fallback fails', async () => {
    const load = vi.fn(async (url: string) => {
      if (url === 'models/event/model.json') throw new Error('corrupt model')
      return true
    })
    const commit = vi.fn().mockRejectedValue(new Error('disk full'))
    const manager = new ModelManager({ load } as never)

    await expect(manager.init('event', {
      characterId: 'mutsumi',
      commit
    })).rejects.toThrow('模型回退提交失败：disk full')
    expect(manager.getCurrent()).toBeNull()
  })

  it('does not commit when the preferred model loads successfully', async () => {
    const load = vi.fn().mockResolvedValue(true)
    const commit = vi.fn()
    const manager = new ModelManager({ load } as never)

    const result = await manager.init('event', {
      characterId: 'mutsumi',
      commit
    })

    expect(commit).not.toHaveBeenCalled()
    expect(result).toEqual({ model: 'event', fallbackFrom: null })
  })

  it('keeps the latest requested model when loads finish out of order', async () => {
    const pending = new Map<string, () => void>()
    const load = vi.fn((
      url: string,
      isCurrent: () => boolean = () => true
    ): Promise<boolean> => new Promise((resolve) => {
      pending.set(url, () => resolve(isCurrent()))
    }))
    const manager = new ModelManager({ load } as never)
    const init = manager.init('casual')
    await vi.waitFor(() => {
      expect(pending.has('models/casual/model.json')).toBe(true)
    })
    pending.get('models/casual/model.json')!()
    await init

    const older = manager.switchModel('037_casual-2023', commitModel)
    const latest = manager.switchModel('event', commitModel)
    await vi.waitFor(() => {
      expect(pending.has('models/event/model.json')).toBe(true)
      expect(pending.has('models/037/model.json')).toBe(true)
    })
    pending.get('models/event/model.json')!()
    pending.get('models/037/model.json')!()

    await expect(latest).resolves.toMatchObject({ status: 'committed' })
    await expect(older).resolves.toEqual({ status: 'superseded' })
    expect(manager.getCurrent()).toBe('event')
  })

  it('does not apply an earlier request while the latest request is pending', async () => {
    const pending = new Map<string, () => void>()
    const load = vi.fn((
      url: string,
      isCurrent: () => boolean = () => true
    ): Promise<boolean> => new Promise((resolve) => {
      pending.set(url, () => resolve(isCurrent()))
    }))
    const manager = new ModelManager({ load } as never)
    const init = manager.init('casual')
    await vi.waitFor(() => {
      expect(pending.has('models/casual/model.json')).toBe(true)
    })
    pending.get('models/casual/model.json')!()
    await init

    const older = manager.switchModel('037_casual-2023', commitModel)
    const latest = manager.switchModel('event', commitModel)
    await vi.waitFor(() => {
      expect(pending.has('models/event/model.json')).toBe(true)
      expect(pending.has('models/037/model.json')).toBe(true)
    })
    pending.get('models/037/model.json')!()

    await expect(older).resolves.toEqual({ status: 'superseded' })
    expect(manager.getCurrent()).toBe('casual')

    pending.get('models/event/model.json')!()
    await expect(latest).resolves.toMatchObject({ status: 'committed' })
    expect(manager.getCurrent()).toBe('event')
  })

  it('keeps the current model when the latest load fails', async () => {
    const pending = new Map<string, {
      resolve: () => void
      reject: (error: Error) => void
    }>()
    const load = vi.fn((
      url: string,
      isCurrent: () => boolean = () => true
    ): Promise<boolean> => new Promise((resolve, reject) => {
      pending.set(url, {
        resolve: () => resolve(isCurrent()),
        reject
      })
    }))
    const manager = new ModelManager({ load } as never)
    const init = manager.init('casual')
    await vi.waitFor(() => {
      expect(pending.has('models/casual/model.json')).toBe(true)
    })
    pending.get('models/casual/model.json')!.resolve()
    await init

    const older = manager.switchModel('037_casual-2023', commitModel)
    const latest = manager.switchModel('event', commitModel)
    await vi.waitFor(() => {
      expect(pending.has('models/event/model.json')).toBe(true)
      expect(pending.has('models/037/model.json')).toBe(true)
    })
    const failure = new Error('model load failed')
    pending.get('models/event/model.json')!.reject(failure)
    pending.get('models/037/model.json')!.resolve()

    await expect(latest).resolves.toMatchObject({
      status: 'failed',
      error: failure,
      isLatest: true
    })
    await expect(older).resolves.toEqual({ status: 'superseded' })
    expect(manager.getCurrent()).toBe('casual')
  })

  it('commits to the main process before accepting the new current model', async () => {
    const load = vi.fn().mockResolvedValue(true)
    const manager = new ModelManager({ load } as never)
    await manager.init('casual')
    let releaseCommit!: () => void
    const commit = vi.fn(() => new Promise<{ model: string }>((resolve) => {
      releaseCommit = () => resolve({ model: 'event' })
    }))

    const pending = manager.switchModel('event', commit)
    await vi.waitFor(() => expect(commit).toHaveBeenCalledOnce())

    expect(manager.getCurrent()).toBe('casual')
    releaseCommit()
    await expect(pending).resolves.toMatchObject({
      status: 'committed',
      isLatest: true
    })
    expect(manager.getCurrent()).toBe('event')
  })

  it('rolls the canvas back to the committed model when main rejects the switch', async () => {
    const load = vi.fn().mockResolvedValue(true)
    const manager = new ModelManager({ load } as never)
    await manager.init('casual')
    load.mockClear()
    const error = new Error('disk full')

    const outcome = await manager.switchModel('event', async () => {
      throw error
    })

    expect(outcome).toMatchObject({
      status: 'failed',
      error,
      isLatest: true
    })
    expect(load.mock.calls.map(([url]) => url)).toEqual([
      'models/event/model.json',
      'models/casual/model.json'
    ])
    expect(manager.getCurrent()).toBe('casual')
  })

  it('uses a stale commit success as the rollback target for the latest failure', async () => {
    let releaseFirstCommit!: () => void
    let rejectSecondCommit!: (error: Error) => void
    const load = vi.fn().mockResolvedValue(true)
    const manager = new ModelManager({ load } as never)
    await manager.init('casual')
    load.mockClear()
    const first = manager.switchModel('037_casual-2023', () => (
      new Promise<{ model: string }>((resolve) => {
        releaseFirstCommit = () => resolve({ model: '037_casual-2023' })
      })
    ))
    await vi.waitFor(() => expect(typeof releaseFirstCommit).toBe('function'))
    const second = manager.switchModel('event', () => (
      new Promise<{ model: string }>((_resolve, reject) => {
        rejectSecondCommit = reject
      })
    ))
    await vi.waitFor(() => expect(typeof rejectSecondCommit).toBe('function'))

    releaseFirstCommit()
    await expect(first).resolves.toMatchObject({
      status: 'committed',
      isLatest: false
    })
    rejectSecondCommit(new Error('second commit failed'))
    await expect(second).resolves.toMatchObject({
      status: 'failed',
      isLatest: true
    })
    expect(manager.getCurrent()).toBe('037_casual-2023')
    expect(load).toHaveBeenLastCalledWith(
      'models/037/model.json',
      expect.any(Function)
    )
  })

  it('reconciles the canvas when a newer load fails while an older commit also fails', async () => {
    let rejectFirstCommit!: (error: Error) => void
    const load = vi.fn(async (url: string) => {
      if (url === 'models/event/model.json') throw new Error('load failed')
      return true
    })
    const manager = new ModelManager({ load } as never)
    await manager.init('casual')
    load.mockClear()

    const older = manager.switchModel('037_casual-2023', () => (
      new Promise<{ model: string }>((_resolve, reject) => {
        rejectFirstCommit = reject
      })
    ))
    await vi.waitFor(() => expect(typeof rejectFirstCommit).toBe('function'))
    const latest = manager.switchModel('event', commitModel)

    await expect(latest).resolves.toMatchObject({
      status: 'failed',
      isLatest: true
    })
    rejectFirstCommit(new Error('older commit failed'))
    await expect(older).resolves.toMatchObject({
      status: 'failed',
      isLatest: false
    })

    expect(load).toHaveBeenLastCalledWith(
      'models/casual/model.json',
      expect.any(Function)
    )
    expect(manager.getCurrent()).toBe('casual')
  })
})
