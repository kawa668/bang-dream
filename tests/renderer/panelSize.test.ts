import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_PANEL_SIZE,
  PANEL_SIZE_STORAGE_KEY,
  loadPanelSize,
  parsePanelSize,
  savePanelSize
} from '../../src/renderer/src/panelSize'

function createStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value)
    }
  }
}

describe('panelSize', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('parses finite positive sizes', () => {
    expect(parsePanelSize({ width: 640, height: 480 })).toEqual({
      width: 640,
      height: 480
    })
  })

  it('rejects invalid sizes', () => {
    expect(parsePanelSize(null)).toBeNull()
    expect(parsePanelSize({ width: 0, height: 480 })).toBeNull()
    expect(parsePanelSize({ width: 640, height: Number.NaN })).toBeNull()
    expect(parsePanelSize({ width: '640', height: 480 })).toBeNull()
  })

  it('falls back to the default size when storage is empty or malformed', () => {
    expect(loadPanelSize(createStorage())).toEqual(DEFAULT_PANEL_SIZE)
    expect(loadPanelSize(createStorage({
      [PANEL_SIZE_STORAGE_KEY]: '{bad json'
    }))).toEqual(DEFAULT_PANEL_SIZE)
  })

  it('loads a persisted size', () => {
    expect(loadPanelSize(createStorage({
      [PANEL_SIZE_STORAGE_KEY]: JSON.stringify({ width: 500, height: 700 })
    }))).toEqual({
      width: 500,
      height: 700
    })
  })

  it('falls back when storage access throws', () => {
    expect(loadPanelSize({
      getItem() {
        throw new Error('blocked')
      },
      setItem() {}
    })).toEqual(DEFAULT_PANEL_SIZE)
  })

  it('falls back when the browser storage getter throws', () => {
    vi.stubGlobal('window', {
      get localStorage(): never {
        throw new Error('blocked')
      }
    })

    expect(loadPanelSize()).toEqual(DEFAULT_PANEL_SIZE)
  })

  it('saves the size as JSON', () => {
    const storage = createStorage()
    savePanelSize(storage, { width: 512, height: 640 })
    expect(storage.getItem(PANEL_SIZE_STORAGE_KEY)).toBe(
      JSON.stringify({ width: 512, height: 640 })
    )
  })

  it('ignores storage write errors', () => {
    expect(() => savePanelSize({
      getItem: () => null,
      setItem() {
        throw new Error('blocked')
      }
    }, { width: 512, height: 640 })).not.toThrow()
  })
})
