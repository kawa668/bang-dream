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

    const older = manager.switchModel('037_casual-2023')
    const latest = manager.switchModel('event')
    await vi.waitFor(() => {
      expect(pending.has('models/event/model.json')).toBe(true)
      expect(pending.has('models/037/model.json')).toBe(true)
    })
    pending.get('models/event/model.json')!()
    pending.get('models/037/model.json')!()

    await expect(latest).resolves.toBe(true)
    await expect(older).resolves.toBe(false)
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

    const older = manager.switchModel('037_casual-2023')
    const latest = manager.switchModel('event')
    await vi.waitFor(() => {
      expect(pending.has('models/event/model.json')).toBe(true)
      expect(pending.has('models/037/model.json')).toBe(true)
    })
    pending.get('models/037/model.json')!()

    await expect(older).resolves.toBe(false)
    expect(manager.getCurrent()).toBe('casual')

    pending.get('models/event/model.json')!()
    await expect(latest).resolves.toBe(true)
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

    const older = manager.switchModel('037_casual-2023')
    const latest = manager.switchModel('event')
    await vi.waitFor(() => {
      expect(pending.has('models/event/model.json')).toBe(true)
      expect(pending.has('models/037/model.json')).toBe(true)
    })
    const failure = new Error('model load failed')
    pending.get('models/event/model.json')!.reject(failure)
    pending.get('models/037/model.json')!.resolve()

    await expect(latest).rejects.toThrow(failure)
    await expect(older).resolves.toBe(false)
    expect(manager.getCurrent()).toBe('casual')
  })
})
