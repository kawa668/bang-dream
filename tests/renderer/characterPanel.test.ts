// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { CharacterPanel } from '../../src/renderer/src/characterPanel'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('CharacterPanel', () => {
  it('waits for the initial manifest refresh before reporting readiness', async () => {
    let resolveManifest!: (response: Response) => void
    vi.stubGlobal('api', { requestModelSwitch: vi.fn() })
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => {
      resolveManifest = resolve
    })))

    const panel = new CharacterPanel(document.createElement('section'))
    let ready = false
    const readyPromise = panel.waitUntilReady().then(() => {
      ready = true
    })

    await Promise.resolve()
    expect(ready).toBe(false)

    resolveManifest(new Response(JSON.stringify([
      {
        id: 'casual',
        displayName: '若叶睦·便装',
        modelJsonUrl: 'models/casual/model.json'
      }
    ])))
    await readyPromise

    expect(ready).toBe(true)
  })
})
