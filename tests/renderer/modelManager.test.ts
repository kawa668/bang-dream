import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ModelManager } from '../../src/renderer/src/modelManager'
import type { ModelDescriptor } from '../../src/shared/types'

const manifest: ModelDescriptor[] = [
  { id: 'casual', displayName: '若叶睦·便装', modelJsonUrl: 'models/casual/model.json' },
  {
    id: '037_casual-2023',
    displayName: '千早爱音·常服',
    modelJsonUrl: 'models/037/model.json'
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
    const load = vi.fn().mockResolvedValue(undefined)
    const manager = new ModelManager({ load } as never)

    await manager.init('037_casual-2023')

    expect(load).toHaveBeenCalledWith('models/037/model.json')
    expect(manager.getCurrent()).toBe('037_casual-2023')
  })

  it('falls back to casual for an unknown saved model', async () => {
    const load = vi.fn().mockResolvedValue(undefined)
    const manager = new ModelManager({ load } as never)

    await manager.init('missing')

    expect(load).toHaveBeenCalledWith('models/casual/model.json')
  })
})
