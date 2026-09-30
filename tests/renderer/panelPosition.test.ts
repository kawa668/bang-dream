import { describe, expect, it } from 'vitest'
import {
  calculatePanelPlacement,
  fitPanelSize,
  movePanel,
  resizePanel
} from '../../src/renderer/src/panelPosition'

describe('panelPosition', () => {
  it('fits the default panel size inside a normal viewport', () => {
    expect(fitPanelSize({ width: 1200, height: 800 })).toEqual({
      width: 420,
      height: 620
    })
  })

  it('fits a preferred size inside the viewport', () => {
    expect(fitPanelSize(
      { width: 1200, height: 800 },
      { width: 500, height: 700 }
    )).toEqual({
      width: 500,
      height: 700
    })
  })

  it('shrinks the panel inside a small viewport', () => {
    expect(fitPanelSize({ width: 400, height: 300 })).toEqual({
      width: 376,
      height: 276
    })
  })

  it('shrinks an oversized persisted size for a smaller viewport', () => {
    expect(calculatePanelPlacement({
      click: { x: 200, y: 150 },
      viewport: { width: 400, height: 300 },
      panelSize: { width: 500, height: 700 }
    })).toEqual({
      x: 12,
      y: 12,
      width: 376,
      height: 276,
      side: 'right'
    })
  })

  it('moves a panel to the bottom-right boundary', () => {
    expect(movePanel(
      { x: 100, y: 100, width: 420, height: 620 },
      { x: 800, y: 700 },
      { width: 1200, height: 800 }
    )).toEqual({
      x: 768,
      y: 168,
      width: 420,
      height: 620
    })
  })

  it('moves a panel to the top-left boundary', () => {
    expect(movePanel(
      { x: 100, y: 100, width: 420, height: 620 },
      { x: -200, y: -200 },
      { width: 1200, height: 800 }
    )).toEqual({
      x: 12,
      y: 12,
      width: 420,
      height: 620
    })
  })

  it('resizes a panel down to the minimum size', () => {
    expect(resizePanel(
      { x: 400, y: 100, width: 420, height: 620 },
      { x: -500, y: -500 },
      { width: 1200, height: 800 }
    )).toEqual({
      x: 400,
      y: 100,
      width: 320,
      height: 360
    })
  })

  it('limits a resize to the remaining viewport space', () => {
    expect(resizePanel(
      { x: 900, y: 700, width: 200, height: 80 },
      { x: 400, y: 400 },
      { width: 1200, height: 800 }
    )).toEqual({
      x: 900,
      y: 700,
      width: 288,
      height: 88
    })
  })

  it('normalizes an out-of-bounds resize start into the viewport', () => {
    expect(resizePanel(
      { x: 500, y: 500, width: 100, height: 100 },
      { x: 0, y: 0 },
      { width: 400, height: 300 }
    )).toEqual({
      x: 288,
      y: 188,
      width: 100,
      height: 100
    })
  })

  it('chooses the right side when the model is on the left', () => {
    expect(calculatePanelPlacement({
      click: { x: 360, y: 300 },
      modelBounds: { x: 220, y: 140, width: 180, height: 360 },
      viewport: { width: 1200, height: 800 }
    })).toEqual({
      x: 412,
      y: 168,
      width: 420,
      height: 620,
      side: 'right'
    })
  })

  it('chooses the left side when the model is on the right', () => {
    expect(calculatePanelPlacement({
      click: { x: 830, y: 300 },
      modelBounds: { x: 780, y: 140, width: 220, height: 360 },
      viewport: { width: 1200, height: 800 }
    })).toEqual({
      x: 348,
      y: 168,
      width: 420,
      height: 620,
      side: 'left'
    })
  })

  it('clamps the panel to viewport edges', () => {
    expect(calculatePanelPlacement({
      click: { x: 5, y: 790 },
      modelBounds: { x: 0, y: 300, width: 80, height: 300 },
      viewport: { width: 600, height: 420 }
    })).toEqual({
      x: 92,
      y: 48,
      width: 420,
      height: 360,
      side: 'right'
    })
  })

  it('falls back to the click point when model bounds are unavailable', () => {
    expect(calculatePanelPlacement({
      click: { x: 600, y: 300 },
      viewport: { width: 1200, height: 800 }
    })).toEqual({
      x: 612,
      y: 168,
      width: 420,
      height: 620,
      side: 'right'
    })
  })
})
