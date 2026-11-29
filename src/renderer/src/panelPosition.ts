export interface Point {
  x: number
  y: number
}

export interface Size {
  width: number
  height: number
}

export interface Rect extends Point, Size {}

export interface PanelPlacement extends Rect {
  side: 'left' | 'right'
}

export interface PanelPlacementInput {
  click: Point
  modelBounds?: Rect
  viewport: Size
  panelSize?: Size
}

export const VIEWPORT_MARGIN = 12
export const MIN_PANEL_WIDTH = 320
export const MIN_PANEL_HEIGHT = 360

const MAX_PANEL_WIDTH = 420
const MAX_PANEL_HEIGHT = 620
const MODEL_GAP = 12
const VERTICAL_OFFSET = 80

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

export function fitPanelSize(viewport: Size, preferred?: Size): Size {
  const availableWidth = Math.max(0, viewport.width - VIEWPORT_MARGIN * 2)
  const availableHeight = Math.max(0, viewport.height - VIEWPORT_MARGIN * 2)
  const preferredHeight = preferred?.height
    ?? Math.min(MAX_PANEL_HEIGHT, Math.max(MIN_PANEL_HEIGHT, viewport.height * 0.82))
  const minWidth = Math.min(MIN_PANEL_WIDTH, availableWidth)
  const minHeight = Math.min(MIN_PANEL_HEIGHT, availableHeight)
  return {
    width: clamp(preferred?.width ?? MAX_PANEL_WIDTH, minWidth, availableWidth),
    height: clamp(preferredHeight, minHeight, availableHeight)
  }
}

export function movePanel(rect: Rect, delta: Point, viewport: Size): Rect {
  return constrainPanelRect({
    ...rect,
    x: rect.x + delta.x,
    y: rect.y + delta.y
  }, viewport)
}

export function resizePanel(rect: Rect, delta: Point, viewport: Size): Rect {
  const start = normalizePanelStart(rect, viewport)
  const maxWidth = Math.max(0, viewport.width - start.x - VIEWPORT_MARGIN)
  const maxHeight = Math.max(0, viewport.height - start.y - VIEWPORT_MARGIN)
  const minWidth = Math.min(MIN_PANEL_WIDTH, maxWidth)
  const minHeight = Math.min(MIN_PANEL_HEIGHT, maxHeight)
  return {
    ...start,
    width: clamp(start.width + delta.x, minWidth, maxWidth),
    height: clamp(start.height + delta.y, minHeight, maxHeight)
  }
}

function normalizePanelStart(rect: Rect, viewport: Size): Rect {
  const availableWidth = Math.max(0, viewport.width - VIEWPORT_MARGIN * 2)
  const availableHeight = Math.max(0, viewport.height - VIEWPORT_MARGIN * 2)
  const width = clamp(rect.width, 0, availableWidth)
  const height = clamp(rect.height, 0, availableHeight)
  const maxX = Math.max(VIEWPORT_MARGIN, viewport.width - width - VIEWPORT_MARGIN)
  const maxY = Math.max(VIEWPORT_MARGIN, viewport.height - height - VIEWPORT_MARGIN)
  return {
    width,
    height,
    x: clamp(rect.x, VIEWPORT_MARGIN, maxX),
    y: clamp(rect.y, VIEWPORT_MARGIN, maxY)
  }
}

function constrainPanelRect(rect: Rect, viewport: Size): Rect {
  const size = fitPanelSize(viewport, {
    width: rect.width,
    height: rect.height
  })
  const maxX = Math.max(VIEWPORT_MARGIN, viewport.width - size.width - VIEWPORT_MARGIN)
  const maxY = Math.max(VIEWPORT_MARGIN, viewport.height - size.height - VIEWPORT_MARGIN)
  return {
    ...rect,
    ...size,
    x: clamp(rect.x, VIEWPORT_MARGIN, maxX),
    y: clamp(rect.y, VIEWPORT_MARGIN, maxY)
  }
}

export function calculatePanelPlacement(input: PanelPlacementInput): PanelPlacement {
  const panelSize = fitPanelSize(input.viewport, input.panelSize)
  const model = input.modelBounds
  const rightSpace = model
    ? input.viewport.width - (model.x + model.width)
    : input.viewport.width - input.click.x
  const leftSpace = model ? model.x : input.click.x
  const side = rightSpace >= leftSpace ? 'right' : 'left'
  const desiredX = model
    ? side === 'right'
      ? model.x + model.width + MODEL_GAP
      : model.x - MODEL_GAP - panelSize.width
    : side === 'right'
      ? input.click.x + MODEL_GAP
      : input.click.x - MODEL_GAP - panelSize.width

  return {
    side,
    x: clamp(
      desiredX,
      VIEWPORT_MARGIN,
      input.viewport.width - panelSize.width - VIEWPORT_MARGIN
    ),
    y: clamp(
      input.click.y - VERTICAL_OFFSET,
      VIEWPORT_MARGIN,
      input.viewport.height - panelSize.height - VIEWPORT_MARGIN
    ),
    width: panelSize.width,
    height: panelSize.height
  }
}
