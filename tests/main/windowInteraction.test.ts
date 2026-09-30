import { describe, expect, it, vi } from 'vitest'
import {
  resetWindowInteractionState,
  shouldInterceptCursor,
  type WindowInteractionState
} from '../../src/main/windowInteraction'

const windowBounds = { x: 100, y: 50, width: 1000, height: 800 }
const modelBounds = { x: 300, y: 200, width: 200, height: 400 }
const panelBounds = { x: 520, y: 100, width: 420, height: 620 }

describe('shouldInterceptCursor', () => {
  it('intercepts the model area', () => {
    expect(shouldInterceptCursor({
      cursor: { x: 450, y: 300 },
      windowBounds,
      modelBounds,
      panelBounds: null,
      dragging: false,
      panelInteracting: false
    })).toBe(true)
  })

  it('intercepts the panel area', () => {
    expect(shouldInterceptCursor({
      cursor: { x: 650, y: 200 },
      windowBounds,
      modelBounds,
      panelBounds,
      dragging: false,
      panelInteracting: false
    })).toBe(true)
  })

  it('passes through outside both areas', () => {
    expect(shouldInterceptCursor({
      cursor: { x: 1050, y: 750 },
      windowBounds,
      modelBounds,
      panelBounds,
      dragging: false,
      panelInteracting: false
    })).toBe(false)
  })

  it('intercepts everywhere while dragging the model', () => {
    expect(shouldInterceptCursor({
      cursor: { x: 1050, y: 750 },
      windowBounds,
      modelBounds,
      panelBounds,
      dragging: true,
      panelInteracting: false
    })).toBe(true)
  })

  it('intercepts everywhere while dragging or resizing the panel', () => {
    expect(shouldInterceptCursor({
      cursor: { x: 1050, y: 750 },
      windowBounds,
      modelBounds,
      panelBounds,
      dragging: false,
      panelInteracting: true
    })).toBe(true)
  })
})

describe('resetWindowInteractionState', () => {
  it('clears transient state and restores mouse pass-through', () => {
    const state: WindowInteractionState = {
      modelBounds,
      panelBounds,
      dragging: true,
      panelInteracting: true,
      mouseInterceptEnabled: true
    }
    const setIgnoreMouseEvents = vi.fn()

    resetWindowInteractionState(state, {
      isDestroyed: () => false,
      setIgnoreMouseEvents
    })

    expect(state).toEqual({
      modelBounds: null,
      panelBounds: null,
      dragging: false,
      panelInteracting: false,
      mouseInterceptEnabled: false
    })
    expect(setIgnoreMouseEvents).toHaveBeenCalledWith(true)
  })

  it('still clears state when the window is already destroyed', () => {
    const state: WindowInteractionState = {
      modelBounds,
      panelBounds,
      dragging: true,
      panelInteracting: true,
      mouseInterceptEnabled: true
    }
    const setIgnoreMouseEvents = vi.fn()

    resetWindowInteractionState(state, {
      isDestroyed: () => true,
      setIgnoreMouseEvents
    })

    expect(state.modelBounds).toBeNull()
    expect(state.panelBounds).toBeNull()
    expect(state.dragging).toBe(false)
    expect(state.panelInteracting).toBe(false)
    expect(state.mouseInterceptEnabled).toBe(false)
    expect(setIgnoreMouseEvents).not.toHaveBeenCalled()
  })
})
