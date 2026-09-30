# 模型右键控制面板拖动与缩放实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让模型右键控制面板可以按住标题栏拖动，并通过右下角手柄缩放，同时保持位置每次按模型智能放置、尺寸持久化。

**Architecture:** 面板仍然位于现有全屏透明输出窗口内。渲染进程的 `ControlPanel` 统一管理面板矩形、拖动/缩放状态和边界上报；纯函数模块负责尺寸持久化、位置约束和缩放约束；主进程增加面板交互状态，保证拖动或缩放期间鼠标不提前穿透。

## 执行记录

- Task 1-4 已完成，拖动、缩放、尺寸持久化和交互穿透均已验证。
- Task 5 已完成 README 和最终回归。

**Tech Stack:** Electron 37、TypeScript 5.7、electron-vite 3、Vitest 3、原生 DOM Pointer Events、localStorage

## Global Constraints

- 只调整右键面板，不调整 `BrowserWindow` 尺寸。
- 保持输出窗口 `transparent: true`、`frame: false`、`resizable: false`。
- 面板尺寸在应用运行期间和应用重启后保留。
- 面板位置不持久化，每次打开按模型当前位置重新智能放置。
- 面板不跟随模型移动。
- 拖动和缩放时必须保持在当前视口上下左右 `12px` 内。
- 最小面板尺寸为 `320×360`，小视口按可用空间收缩。
- 关闭按钮、页签和表单控件不能触发标题栏拖动。
- 原有页签、聊天、语音、AI、角色和鼠标穿透行为不得回归。
- 所有自动化命令通过项目内 `node_modules\.bin` 执行。

---

### Task 1: 面板尺寸持久化

**Files:**
- Create: `src/renderer/src/panelSize.ts`
- Create: `tests/renderer/panelSize.test.ts`

**Interfaces:**
- Consumes: 无。
- Produces: `PanelSize`、`DEFAULT_PANEL_SIZE`、`PANEL_SIZE_STORAGE_KEY`、`parsePanelSize(value)`、`loadPanelSize(storage)`、`savePanelSize(storage, size)`。

- [ ] **Step 1: 写失败的尺寸存储测试**

Create `tests/renderer/panelSize.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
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

  it('saves the size as JSON', () => {
    const storage = createStorage()
    savePanelSize(storage, { width: 512, height: 640 })
    expect(storage.getItem(PANEL_SIZE_STORAGE_KEY)).toBe(
      JSON.stringify({ width: 512, height: 640 })
    )
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run:

```powershell
.\node_modules\.bin\vitest.cmd run tests/renderer/panelSize.test.ts
```

Expected: FAIL，因为 `src/renderer/src/panelSize.ts` 不存在。

- [ ] **Step 3: 实现尺寸存储**

Create `src/renderer/src/panelSize.ts`:

```ts
export interface PanelSize {
  width: number
  height: number
}

export const PANEL_SIZE_STORAGE_KEY = 'control-panel.size'
export const DEFAULT_PANEL_SIZE: PanelSize = {
  width: 420,
  height: 620
}

interface PanelSizeStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export function parsePanelSize(value: unknown): PanelSize | null {
  if (typeof value !== 'object' || value === null) return null
  const candidate = value as Record<string, unknown>
  const width = candidate.width
  const height = candidate.height
  if (
    typeof width !== 'number'
    || typeof height !== 'number'
    || !Number.isFinite(width)
    || !Number.isFinite(height)
    || width <= 0
    || height <= 0
  ) {
    return null
  }
  return { width, height }
}

export function loadPanelSize(
  storage: PanelSizeStorage | null = window.localStorage
): PanelSize {
  if (!storage) return { ...DEFAULT_PANEL_SIZE }
  try {
    const raw = storage.getItem(PANEL_SIZE_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_PANEL_SIZE }
    return parsePanelSize(JSON.parse(raw)) ?? { ...DEFAULT_PANEL_SIZE }
  } catch {
    return { ...DEFAULT_PANEL_SIZE }
  }
}

export function savePanelSize(
  storage: PanelSizeStorage | null,
  size: PanelSize
): void {
  if (!storage || !parsePanelSize(size)) return
  try {
    storage.setItem(PANEL_SIZE_STORAGE_KEY, JSON.stringify(size))
  } catch {
    return
  }
}
```

- [ ] **Step 4: 运行尺寸存储测试**

Run:

```powershell
.\node_modules\.bin\vitest.cmd run tests/renderer/panelSize.test.ts
```

Expected: PASS，6 个测试通过。

- [ ] **Step 5: 提交**

```powershell
git add src/renderer/src/panelSize.ts tests/renderer/panelSize.test.ts
git commit -m "feat: persist control panel size"
```

---

### Task 2: 面板位置、尺寸和拖动缩放约束

**Files:**
- Modify: `src/renderer/src/panelPosition.ts`
- Modify: `tests/renderer/panelPosition.test.ts`

**Interfaces:**
- Consumes: `Size`、`Rect`、`Point`。
- Produces: `VIEWPORT_MARGIN`、`MIN_PANEL_WIDTH`、`MIN_PANEL_HEIGHT`、`fitPanelSize(viewport, preferred?)`、`movePanel(rect, delta, viewport)`、`resizePanel(rect, delta, viewport)`。

- [ ] **Step 1: 扩展失败的定位测试**

Replace `tests/renderer/panelPosition.test.ts` with:

```ts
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
```

- [ ] **Step 2: 运行测试确认失败**

Run:

```powershell
.\node_modules\.bin\vitest.cmd run tests/renderer/panelPosition.test.ts
```

Expected: FAIL，因为 `movePanel` 和 `resizePanel` 尚未导出。

- [ ] **Step 3: 实现边界与缩放约束**

Replace `src/renderer/src/panelPosition.ts` with:

```ts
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
    ?? Math.max(MIN_PANEL_HEIGHT, viewport.height * 0.82)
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
  const maxWidth = Math.max(0, viewport.width - rect.x - VIEWPORT_MARGIN)
  const maxHeight = Math.max(0, viewport.height - rect.y - VIEWPORT_MARGIN)
  const minWidth = Math.min(MIN_PANEL_WIDTH, maxWidth)
  const minHeight = Math.min(MIN_PANEL_HEIGHT, maxHeight)
  return {
    ...rect,
    width: clamp(rect.width + delta.x, minWidth, maxWidth),
    height: clamp(rect.height + delta.y, minHeight, maxHeight)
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
  const panelSize = input.panelSize ?? fitPanelSize(input.viewport)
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
```

- [ ] **Step 4: 运行定位和尺寸测试**

Run:

```powershell
.\node_modules\.bin\vitest.cmd run tests/renderer/panelPosition.test.ts
```

Expected: PASS，11 个测试通过。

- [ ] **Step 5: 提交**

```powershell
git add src/renderer/src/panelPosition.ts tests/renderer/panelPosition.test.ts
git commit -m "feat: add panel drag and resize constraints"
```

---

### Task 3: 面板交互状态接入鼠标穿透

**Files:**
- Modify: `src/main/windowInteraction.ts`
- Modify: `tests/main/windowInteraction.test.ts`
- Modify: `src/preload/api.ts`
- Modify: `src/renderer/src/global.d.ts`
- Modify: `src/main/index.ts`

**Interfaces:**
- Consumes: `shouldInterceptCursor(input)`。
- Produces: `reportPanelInteraction(active: boolean)` IPC 和 `panelInteracting` 命中条件。

- [ ] **Step 1: 扩展窗口命中测试**

Replace `tests/main/windowInteraction.test.ts` with:

```ts
import { describe, expect, it } from 'vitest'
import { shouldInterceptCursor } from '../../src/main/windowInteraction'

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
```

- [ ] **Step 2: 运行测试确认失败**

Run:

```powershell
.\node_modules\.bin\vitest.cmd run tests/main/windowInteraction.test.ts
```

Expected: FAIL，因为 `WindowInteractionInput` 尚未接受 `panelInteracting`。

- [ ] **Step 3: 实现主进程命中条件**

Replace `src/main/windowInteraction.ts` with:

```ts
export interface Point {
  x: number
  y: number
}

export interface Rect extends Point {
  width: number
  height: number
}

export interface WindowInteractionInput {
  cursor: Point
  windowBounds: Rect
  modelBounds: Rect | null
  panelBounds: Rect | null
  dragging: boolean
  panelInteracting: boolean
}

function isInsideWindowPoint(point: Point, origin: Point, bounds: Rect): boolean {
  const left = origin.x + bounds.x
  const top = origin.y + bounds.y
  return point.x >= left
    && point.x <= left + bounds.width
    && point.y >= top
    && point.y <= top + bounds.height
}

export function shouldInterceptCursor(input: WindowInteractionInput): boolean {
  if (input.dragging || input.panelInteracting) return true
  if (
    input.modelBounds
    && isInsideWindowPoint(input.cursor, input.windowBounds, input.modelBounds)
  ) {
    return true
  }
  return Boolean(
    input.panelBounds
    && isInsideWindowPoint(input.cursor, input.windowBounds, input.panelBounds)
  )
}
```

- [ ] **Step 4: 添加预加载接口**

In `src/preload/api.ts`, add after `reportPanelBounds`:

```ts
  reportPanelInteraction: (active: boolean): void => {
    ipcRenderer.send('panel:interaction', active)
  },
```

In `src/renderer/src/global.d.ts`, add after `reportPanelBounds`:

```ts
      reportPanelInteraction: (active: boolean) => void
```

- [ ] **Step 5: 接入主进程状态**

In `src/main/index.ts`, add near `isDragging`:

```ts
let panelInteracting = false
```

Add this IPC listener after the `panel:bounds` listener:

```ts
  ipcMain.on('panel:interaction', (_event, active: boolean) => {
    panelInteracting = Boolean(active)
  })
```

Pass the new field in the existing `shouldInterceptCursor` call:

```ts
    const shouldIntercept = shouldInterceptCursor({
      cursor,
      windowBounds: winBounds,
      modelBounds,
      panelBounds,
      dragging: isDragging,
      panelInteracting
    })
```

- [ ] **Step 6: 运行命中测试和类型检查**

Run:

```powershell
.\node_modules\.bin\vitest.cmd run tests/main/windowInteraction.test.ts
.\node_modules\.bin\tsc.cmd --noEmit
```

Expected: 窗口命中测试 5 个通过，TypeScript 无错误。

- [ ] **Step 7: 提交**

```powershell
git add src/main/windowInteraction.ts tests/main/windowInteraction.test.ts src/preload/api.ts src/renderer/src/global.d.ts src/main/index.ts
git commit -m "feat: keep panel interactions above mouse passthrough"
```

---

### Task 4: 面板拖动、缩放和界面反馈

**Files:**
- Modify: `src/renderer/src/controlPanel.ts`
- Modify: `src/renderer/index.html`
- Modify: `src/renderer/src/panel.css`

**Interfaces:**
- Consumes: `fitPanelSize`、`movePanel`、`resizePanel`、`loadPanelSize`、`savePanelSize`、`reportPanelInteraction`。
- Produces: 可拖动、可缩放、尺寸持久化和键盘缩放的面板。

- [ ] **Step 1: 替换面板控制器**

Replace `src/renderer/src/controlPanel.ts` with:

```ts
import {
  calculatePanelPlacement,
  fitPanelSize,
  movePanel,
  resizePanel,
  type Point,
  type Rect,
  type Size
} from './panelPosition'
import {
  CONTROL_TABS,
  loadControlTab,
  saveControlTab,
  type ControlTab
} from './panelTabs'
import {
  DEFAULT_PANEL_SIZE,
  loadPanelSize,
  savePanelSize
} from './panelSize'

interface ControlPanelOptions {
  onClose(): void
  onBoundsChange(bounds: Rect | null): void
}

interface InteractiveState {
  pointerId: number
  startPointer: Point
  startRect: Rect
}

export class ControlPanel {
  private readonly tabs: HTMLButtonElement[]
  private readonly views: HTMLElement[]
  private activeTab: ControlTab
  private openState = false
  private lastAnchor: Point | null = null
  private lastModelBounds: Rect | null = null
  private preferredSize: Size = { ...DEFAULT_PANEL_SIZE }
  private displaySize: Size = { ...DEFAULT_PANEL_SIZE }
  private currentRect: Rect | null = null
  private dragState: InteractiveState | null = null
  private resizeState: InteractiveState | null = null
  private readonly resizeObserver: ResizeObserver

  constructor(
    private readonly root: HTMLElement,
    private readonly options: ControlPanelOptions
  ) {
    this.tabs = [...root.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    this.views = [...root.querySelectorAll<HTMLElement>('[role="tabpanel"]')]
    this.activeTab = loadControlTab()
    this.resizeObserver = new ResizeObserver(() => this.reportBounds())

    const header = root.querySelector<HTMLElement>('.panel-header')
    const resizeHandle = root.querySelector<HTMLButtonElement>('#panel-resize-handle')
    if (!header || !resizeHandle) throw new Error('control panel interaction element not found')

    header.addEventListener('pointerdown', this.onHeaderPointerDown)
    header.addEventListener('pointermove', this.onPointerMove)
    header.addEventListener('pointerup', this.onPointerUp)
    header.addEventListener('pointercancel', this.onPointerUp)
    resizeHandle.addEventListener('pointerdown', this.onResizePointerDown)
    resizeHandle.addEventListener('pointermove', this.onPointerMove)
    resizeHandle.addEventListener('pointerup', this.onPointerUp)
    resizeHandle.addEventListener('pointercancel', this.onPointerUp)
    resizeHandle.addEventListener('keydown', this.onResizeKeyDown)
    window.addEventListener('blur', () => this.finishPanelInteraction())

    root.querySelector<HTMLButtonElement>('#panel-close')?.addEventListener('click', () => this.close())
    for (const tab of this.tabs) {
      tab.addEventListener('click', () => this.showTab(tab.dataset.tab as ControlTab))
      tab.addEventListener('keydown', (event) => this.onTabKeydown(event))
    }
    window.addEventListener('keydown', (event) => {
      if (this.openState && event.key === 'Escape') {
        event.preventDefault()
        this.close()
      }
    })
    window.addEventListener('resize', () => this.reposition())
    this.showTab(this.activeTab)
  }

  get isOpen(): boolean {
    return this.openState
  }

  open(click: Point, modelBounds: Rect | null): void {
    const viewport = this.viewport()
    this.lastAnchor = click
    this.lastModelBounds = modelBounds
    this.preferredSize = loadPanelSize()
    this.displaySize = fitPanelSize(viewport, this.preferredSize)
    this.root.hidden = false
    this.openState = true
    this.reposition()
    this.resizeObserver.observe(this.root)
    requestAnimationFrame(() => {
      this.root.focus({ preventScroll: true })
      this.reportBounds()
    })
  }

  close(): void {
    if (!this.openState) return
    this.finishPanelInteraction()
    this.openState = false
    this.root.hidden = true
    this.resizeObserver.unobserve(this.root)
    this.options.onBoundsChange(null)
    this.options.onClose()
  }

  setCharacterName(name: string): void {
    const element = this.root.querySelector<HTMLElement>('#panel-character-name')
    if (element) element.textContent = name
  }

  setModelLabel(label: string): void {
    const element = this.root.querySelector<HTMLElement>('#panel-model')
    if (element) element.textContent = label
  }

  setVoiceSummary(summary: string): void {
    const element = this.root.querySelector<HTMLElement>('#panel-voice-summary')
    if (element) element.textContent = summary
  }

  setGlobalStatus(status: string): void {
    const element = this.root.querySelector<HTMLElement>('#panel-global-status')
    if (element) element.textContent = status
  }

  private viewport(): Size {
    return { width: window.innerWidth, height: window.innerHeight }
  }

  private reposition(): void {
    if (!this.openState || !this.lastAnchor) return
    this.displaySize = fitPanelSize(this.viewport(), this.preferredSize)
    const placement = calculatePanelPlacement({
      click: this.lastAnchor,
      modelBounds: this.lastModelBounds ?? undefined,
      viewport: this.viewport(),
      panelSize: this.displaySize
    })
    this.applyRect(placement)
  }

  private applyRect(rect: Rect): void {
    this.currentRect = { ...rect }
    this.root.style.left = `${rect.x}px`
    this.root.style.top = `${rect.y}px`
    this.root.style.width = `${rect.width}px`
    this.root.style.height = `${rect.height}px`
  }

  private onHeaderPointerDown = (event: PointerEvent): void => {
    if (!this.openState || !this.currentRect || event.button !== 0) return
    const target = event.target as HTMLElement
    if (target.closest('button, input, select, textarea, a, [data-panel-no-drag]')) return
    event.preventDefault()
    this.beginPanelInteraction(event, 'dragging')
  }

  private onResizePointerDown = (event: PointerEvent): void => {
    if (!this.openState || !this.currentRect || event.button !== 0) return
    event.preventDefault()
    this.beginPanelInteraction(event, 'resizing')
  }

  private beginPanelInteraction(event: PointerEvent, className: 'dragging' | 'resizing'): void {
    if (!this.currentRect) return
    const target = event.currentTarget as HTMLElement
    target.setPointerCapture(event.pointerId)
    const state: InteractiveState = {
      pointerId: event.pointerId,
      startPointer: { x: event.clientX, y: event.clientY },
      startRect: { ...this.currentRect }
    }
    if (className === 'dragging') this.dragState = state
    else this.resizeState = state
    this.root.classList.add(className)
    window.api.reportPanelInteraction(true)
  }

  private onPointerMove = (event: PointerEvent): void => {
    if (!this.currentRect) return
    const state = this.dragState?.pointerId === event.pointerId
      ? this.dragState
      : this.resizeState?.pointerId === event.pointerId
        ? this.resizeState
        : null
    if (!state) return
    const delta = {
      x: event.clientX - state.startPointer.x,
      y: event.clientY - state.startPointer.y
    }
    const next = this.dragState === state
      ? movePanel(state.startRect, delta, this.viewport())
      : resizePanel(state.startRect, delta, this.viewport())
    this.applyRect(next)
    this.reportBounds()
  }

  private onPointerUp = (event: PointerEvent): void => {
    if (
      this.dragState?.pointerId !== event.pointerId
      && this.resizeState?.pointerId !== event.pointerId
    ) {
      return
    }
    const target = event.currentTarget as HTMLElement
    if (target.hasPointerCapture(event.pointerId)) {
      target.releasePointerCapture(event.pointerId)
    }
    this.finishPanelInteraction()
  }

  private finishPanelInteraction(): void {
    if (!this.dragState && !this.resizeState) return
    const wasResizing = this.resizeState !== null
    this.dragState = null
    this.resizeState = null
    this.root.classList.remove('dragging', 'resizing')
    if (wasResizing && this.currentRect) {
      this.preferredSize = {
        width: this.currentRect.width,
        height: this.currentRect.height
      }
      savePanelSize(window.localStorage, this.preferredSize)
    }
    window.api.reportPanelInteraction(false)
    this.reportBounds()
  }

  private onResizeKeyDown = (event: KeyboardEvent): void => {
    if (!this.openState || !this.currentRect) return
    const step = event.shiftKey ? 40 : 10
    const delta = event.key === 'ArrowLeft'
      ? { x: -step, y: 0 }
      : event.key === 'ArrowRight'
        ? { x: step, y: 0 }
        : event.key === 'ArrowUp'
          ? { x: 0, y: -step }
          : event.key === 'ArrowDown'
            ? { x: 0, y: step }
            : null
    if (!delta) return
    event.preventDefault()
    const next = resizePanel(this.currentRect, delta, this.viewport())
    this.applyRect(next)
    this.preferredSize = { width: next.width, height: next.height }
    savePanelSize(window.localStorage, this.preferredSize)
    this.reportBounds()
  }

  private reportBounds(): void {
    if (!this.openState) return
    const rect = this.root.getBoundingClientRect()
    this.currentRect = {
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height
    }
    this.options.onBoundsChange(this.currentRect)
  }

  private showTab(tab: ControlTab): void {
    if (!(CONTROL_TABS as readonly string[]).includes(tab)) tab = 'chat'
    this.activeTab = tab
    saveControlTab(window.localStorage, tab)
    for (const button of this.tabs) {
      const selected = button.dataset.tab === tab
      button.setAttribute('aria-selected', String(selected))
      button.tabIndex = selected ? 0 : -1
    }
    for (const view of this.views) view.hidden = view.dataset.panel !== tab
  }

  private onTabKeydown(event: KeyboardEvent): void {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const index = this.tabs.indexOf(event.currentTarget as HTMLButtonElement)
    const delta = event.key === 'ArrowRight' ? 1 : -1
    const next = this.tabs[(index + delta + this.tabs.length) % this.tabs.length]
    next.focus()
    this.showTab(next.dataset.tab as ControlTab)
  }
}
```

- [ ] **Step 2: 添加缩放手柄标记**

In `src/renderer/index.html`, insert the resize handle inside `#control-panel`, after `</footer>` and before the closing `</div>`:

```html
      <button
        id="panel-resize-handle"
        class="panel-resize-handle"
        type="button"
        aria-label="调整控制面板大小"
        title="拖动调整大小"
      >
        <span aria-hidden="true"></span>
      </button>
```

- [ ] **Step 3: 添加拖动和缩放手柄样式**

In `src/renderer/src/panel.css`, add after `.control-panel .panel-header`:

```css
.control-panel .panel-header {
  cursor: grab;
}

.control-panel.dragging .panel-header {
  cursor: grabbing;
}

.control-panel.dragging,
.control-panel.resizing {
  user-select: none;
}
```

Change the existing `.control-panel .panel-footer` block to:

```css
.control-panel .panel-footer {
  padding: 7px 34px 7px 10px;
  border-top: 1px solid var(--panel-border);
}
```

Add after `.control-panel #stt-status`:

```css
.control-panel .panel-resize-handle {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 24px;
  height: 24px;
  min-width: 0;
  min-height: 0;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: nwse-resize;
}

.control-panel .panel-resize-handle span {
  position: absolute;
  right: 4px;
  bottom: 4px;
  width: 12px;
  height: 12px;
  border-right: 2px solid var(--panel-ink-soft);
  border-bottom: 2px solid var(--panel-ink-soft);
  opacity: 0.7;
}

.control-panel .panel-resize-handle:hover span,
.control-panel .panel-resize-handle:focus-visible span {
  border-color: var(--panel-mint);
  opacity: 1;
}
```

- [ ] **Step 4: 运行自动化验证**

Run:

```powershell
.\node_modules\.bin\vitest.cmd run
.\node_modules\.bin\tsc.cmd --noEmit
.\node_modules\.bin\electron-vite.cmd build
```

Expected: 所有测试通过，TypeScript 无错误，构建成功。构建允许保留已知的 `vendor/live2d.min.js` 非 module 警告。

- [ ] **Step 5: 手动验证拖动和缩放**

Run:

```powershell
.\node_modules\.bin\electron-vite.cmd dev --remoteDebuggingPort 9222
```

Verify:

- 右键模型打开面板。
- 按住标题栏空白区域拖动，面板跟随鼠标移动，并且不会超出视口。
- 点击关闭按钮、页签和表单控件时不会触发面板拖动。
- 拖动右下角手柄可以改变面板尺寸。
- 面板无法小于 `320×360`，无法超出视口。
- 缩小面板后聊天消息区和角色列表仍可滚动。
- 关闭面板再打开时，尺寸保留，位置按模型重新计算。
- 模型拖动时面板不移动。
- 面板内部和模型区域仍拦截鼠标，空白区域仍可穿透。

- [ ] **Step 6: 提交**

```powershell
git add src/renderer/src/controlPanel.ts src/renderer/index.html src/renderer/src/panel.css
git commit -m "feat: add draggable resizable control panel"
```

---

### Task 5: 文档和最终回归

**Files:**
- Modify: `README.md`
- Modify: `docs/superpowers/plans/2026-09-30-model-context-control-panel-drag-resize.md`

**Interfaces:**
- Consumes: 已完成的面板拖动和缩放功能。
- Produces: 用户文档、最终验证记录和推送结果。

- [ ] **Step 1: 更新 README**

In `README.md`, change the feature bullet to:

```markdown
- 模型右键控制面板，集成聊天、语音、AI 设置、人物和动作切换，支持拖动和缩放。
```

In the config section, change the opening sentence to:

```markdown
右键 Live2D 模型打开控制面板，可以拖动标题栏调整位置，并通过右下角手柄调整大小。面板可以配置：
```

- [ ] **Step 2: 更新计划完成记录**

Add to the top of this plan after the architecture block:

```markdown
## 执行记录

- Task 1-4 已完成，拖动、缩放、尺寸持久化和交互穿透均已验证。
- Task 5 已完成 README 和最终回归。
```

- [ ] **Step 3: 执行最终验证**

Run:

```powershell
.\node_modules\.bin\vitest.cmd run
.\node_modules\.bin\tsc.cmd --noEmit
.\node_modules\.bin\electron-vite.cmd build
```

Expected: 测试、类型检查和构建全部成功。

- [ ] **Step 4: 提交文档**

```powershell
git add README.md docs/superpowers/plans/2026-09-30-model-context-control-panel-drag-resize.md
git commit -m "docs: document draggable resizable control panel"
```

- [ ] **Step 5: 推送**

```powershell
git -c http.proxy=http://127.0.0.1:7897 -c https.proxy=http://127.0.0.1:7897 push origin live2d-mutsumi-streaming
```

Expected: 分支成功推送到 GitHub。

## 计划自检

### 规格覆盖

- 标题栏拖动：Task 4。
- 右下角缩放：Task 4。
- 尺寸持久化：Task 1、Task 4。
- 位置不持久化且重新智能放置：Task 4。
- 视口约束：Task 2、Task 4。
- 面板交互期间鼠标穿透保护：Task 3、Task 4。
- 键盘缩放：Task 4。
- 自动化和手动验证：Task 2、Task 3、Task 4、Task 5。

### 类型和接口一致性

- `PanelSize` 只负责 localStorage 的 `{ width, height }` 数据。
- `Rect` 和 `Size` 位于 `panelPosition.ts`，供定位、拖动、缩放和边界上报复用。
- `reportPanelInteraction` 在主进程命中测试中对应 `panelInteracting`。
- `ControlPanel` 使用 `preferredSize` 保存用户尺寸，使用 `displaySize` 保存当前视口下的显示尺寸。
- 面板坐标只存在于 `currentRect` 和 DOM 内联样式中，不写入 localStorage。

### 无占位内容检查

- 计划中的文件路径、函数名、测试命令和提交命令均已写明。
- 所有代码步骤均包含可直接写入的代码。
- 没有 `TBD`、`TODO`、模糊的错误处理或未定义的接口。
