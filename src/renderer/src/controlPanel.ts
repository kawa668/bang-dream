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
  getPanelSizeStorage,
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
  captureTarget: HTMLElement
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
    this.activeTab = loadControlTab(getPanelSizeStorage())
    this.resizeObserver = new ResizeObserver(() => this.reportBounds())

    const header = root.querySelector<HTMLElement>('.panel-header')
    const resizeHandle = root.querySelector<HTMLButtonElement>('#panel-resize-handle')
    if (!header || !resizeHandle) throw new Error('control panel interaction element not found')

    header.addEventListener('pointerdown', this.onHeaderPointerDown)
    resizeHandle.addEventListener('pointerdown', this.onResizePointerDown)
    resizeHandle.addEventListener('keydown', this.onResizeKeyDown)
    window.addEventListener('pointermove', this.onPointerMove)
    window.addEventListener('pointerup', this.onPointerUp)
    window.addEventListener('pointercancel', this.onPointerUp)
    window.addEventListener('lostpointercapture', this.onLostPointerCapture)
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
    const captureTarget = event.currentTarget as HTMLElement
    try {
      captureTarget.setPointerCapture(event.pointerId)
    } catch {
      // Window-level pointer listeners still complete the interaction.
    }
    const state: InteractiveState = {
      pointerId: event.pointerId,
      startPointer: { x: event.clientX, y: event.clientY },
      startRect: { ...this.currentRect },
      captureTarget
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
    const state = this.interactionStateFor(event.pointerId)
    if (!state) return
    try {
      if (state.captureTarget.hasPointerCapture(event.pointerId)) {
        state.captureTarget.releasePointerCapture(event.pointerId)
      }
    } catch {
      // Capture may already have been lost.
    }
    this.finishPanelInteraction()
  }

  private onLostPointerCapture = (event: PointerEvent): void => {
    if (!this.interactionStateFor(event.pointerId)) return
    this.finishPanelInteraction()
  }

  private interactionStateFor(pointerId: number): InteractiveState | null {
    return this.dragState?.pointerId === pointerId
      ? this.dragState
      : this.resizeState?.pointerId === pointerId
        ? this.resizeState
        : null
  }

  private finishPanelInteraction(): void {
    if (!this.dragState && !this.resizeState) return
    const wasResizing = this.resizeState !== null
    this.dragState = null
    this.resizeState = null
    this.root.classList.remove('dragging', 'resizing')
    try {
      if (wasResizing && this.currentRect) {
        this.preferredSize = {
          width: this.currentRect.width,
          height: this.currentRect.height
        }
        savePanelSize(getPanelSizeStorage(), this.preferredSize)
      }
    } finally {
      window.api.reportPanelInteraction(false)
      this.reportBounds()
    }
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
    savePanelSize(getPanelSizeStorage(), this.preferredSize)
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
    saveControlTab(getPanelSizeStorage(), tab)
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
