// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  addChild: vi.fn(),
  resize: vi.fn()
}))

vi.mock('pixi.js', () => ({
  Application: class {
    stage = { addChild: mocks.addChild }
    renderer = { resize: mocks.resize }
    destroy = vi.fn()
  }
}))

vi.mock('pixi-live2d-display/cubism2', () => ({
  Live2DModel: { from: mocks.from },
  MotionPriority: { FORCE: 3 }
}))

import { Live2DRenderer } from '../../src/renderer/src/live2d'

function createModel() {
  return {
    anchor: { set: vi.fn() },
    scale: { set: vi.fn() },
    position: { set: vi.fn(), x: 0, y: 0 },
    getBounds: () => ({ x: 0, y: 0, width: 100, height: 200 }),
    destroy: vi.fn()
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

describe('Live2DRenderer', () => {
  beforeEach(() => {
    mocks.from.mockReset()
    mocks.addChild.mockReset()
    mocks.resize.mockReset()
    vi.stubGlobal('api', { reportModelBounds: vi.fn() })
  })

  it('does not mount a superseded model that finishes loading later', async () => {
    const olderModel = createModel()
    const latestModel = createModel()
    const olderLoad = deferred<typeof olderModel>()
    const latestLoad = deferred<typeof latestModel>()
    mocks.from
      .mockReturnValueOnce(olderLoad.promise)
      .mockReturnValueOnce(latestLoad.promise)
    const renderer = new Live2DRenderer(document.createElement('canvas'))
    let latestSequence = 1

    const older = renderer.load('models/casual/model.json', () => latestSequence === 1)
    latestSequence = 2
    const latest = renderer.load('models/event/model.json', () => latestSequence === 2)

    latestLoad.resolve(latestModel)
    await expect(latest).resolves.toBe(true)
    olderLoad.resolve(olderModel)
    await expect(older).resolves.toBe(false)

    expect(mocks.addChild).toHaveBeenCalledTimes(1)
    expect(mocks.addChild).toHaveBeenCalledWith(latestModel)
    expect(olderModel.destroy).toHaveBeenCalledOnce()
  })
})
