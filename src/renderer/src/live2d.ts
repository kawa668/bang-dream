import * as PIXI from 'pixi.js'
import { Live2DModel, MotionPriority } from 'pixi-live2d-display/cubism2'
import { install as installUnsafeEval } from '@pixi/unsafe-eval'

installUnsafeEval({ ShaderSystem: PIXI.ShaderSystem })

declare global {
  interface Window { PIXI: typeof PIXI }
}

export function clampModelPosition(
  position: { x: number; y: number },
  viewport: { width: number; height: number }
): { x: number; y: number } {
  return {
    x: Math.min(Math.max(position.x, 0), Math.max(viewport.width, 0)),
    y: Math.min(Math.max(position.y, 0), Math.max(viewport.height, 0))
  }
}

export class Live2DRenderer {
  private app: PIXI.Application
  private model: Live2DModel | null = null
  private readonly canvas: HTMLCanvasElement
  private dragging = false
  private dragPointerId = -1
  private dragOffsetX = 0
  private dragOffsetY = 0
  private position: { x: number; y: number } | null = null

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    window.PIXI = PIXI
    this.app = new PIXI.Application({
      view: canvas,
      backgroundAlpha: 0,
      antialias: true,
      autoDensity: true,
      resolution: window.devicePixelRatio || 1
    })
    this.canvas.style.touchAction = 'none'
    this.canvas.addEventListener('pointerdown', this.onPointerDown)
    this.canvas.addEventListener('pointermove', this.onPointerMove)
    this.canvas.addEventListener('pointerup', this.onPointerUp)
    this.canvas.addEventListener('pointercancel', this.onPointerUp)
    window.addEventListener('resize', () => this.resize())
    this.resize()
  }

  async load(
    modelJsonUrl: string,
    isCurrent: () => boolean = () => true
  ): Promise<boolean> {
    const model = await Live2DModel.from(modelJsonUrl, { autoInteract: false })
    if (!isCurrent()) {
      model.destroy()
      return false
    }
    model.anchor.set(0.5, 0.5)
    if (this.model) {
      this.position = { x: this.model.x, y: this.model.y }
      this.model.destroy()
    }
    this.model = model
    this.app.stage.addChild(model)
    this.resize()
    this.reportBounds()
    return true
  }

  playMotion(group: string): boolean {
    const manager = this.model?.internalModel.motionManager as {
      definitions?: Record<string, unknown>
      motionGroups?: Record<string, unknown>
    } | null
    const definitions = manager?.definitions ?? manager?.motionGroups
    if (!definitions || !(group in definitions)) return false
    this.model?.motion(group, undefined, MotionPriority.FORCE)
    return true
  }

  playRandomMotion(): string | null {
    const manager = this.model?.internalModel.motionManager as {
      definitions?: Record<string, unknown>
      motionGroups?: Record<string, unknown>
    } | null
    const definitions = manager?.definitions ?? manager?.motionGroups
    if (!definitions) return null
    const groups = Object.keys(definitions).filter((group) => group !== 'idle' && group !== 'tap_body')
    if (groups.length === 0) return null
    const group = groups[Math.floor(Math.random() * groups.length)]
    this.model?.motion(group)
    return group
  }

  getAvailableActions(): string[] {
    const manager = this.model?.internalModel.motionManager as {
      definitions?: Record<string, unknown>
      motionGroups?: Record<string, unknown>
    } | null
    const definitions = manager?.definitions ?? manager?.motionGroups
    return Object.keys(definitions ?? {})
      .filter((group) => group !== 'idle' && group !== 'tap_body')
      .sort()
  }

  getModelBounds(): { x: number; y: number; width: number; height: number } | null {
    if (!this.model) return null
    const bounds = this.model.getBounds()
    return {
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height
    }
  }

  hitTest(clientX: number, clientY: number): boolean {
    const rect = this.canvas.getBoundingClientRect()
    return this.isInsideModel({ x: clientX - rect.left, y: clientY - rect.top })
  }

  private toCanvasPoint(event: PointerEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }

  private isInsideModel(point: { x: number; y: number }): boolean {
    const bounds = this.getModelBounds()
    if (!bounds) return false
    return point.x >= bounds.x
      && point.x <= bounds.x + bounds.width
      && point.y >= bounds.y
      && point.y <= bounds.y + bounds.height
  }

  private reportBounds(): void {
    const bounds = this.getModelBounds()
    if (bounds) window.api.reportModelBounds(bounds)
  }

  private onPointerDown = (event: PointerEvent): void => {
    if (!this.model || event.button !== 0) return
    const point = this.toCanvasPoint(event)
    const inside = this.isInsideModel(point)
    if (!inside) return

    window.api.reportDragging(true)
    this.dragging = true
    this.dragPointerId = event.pointerId
    this.dragOffsetX = this.model.x - point.x
    this.dragOffsetY = this.model.y - point.y
    this.canvas.setPointerCapture(event.pointerId)
    event.preventDefault()
  }

  private onPointerMove = (event: PointerEvent): void => {
    const point = this.toCanvasPoint(event)
    if (this.dragging && event.pointerId === this.dragPointerId && this.model) {
      this.position = { x: point.x + this.dragOffsetX, y: point.y + this.dragOffsetY }
      this.model.position.set(this.position.x, this.position.y)
      this.reportBounds()
    }
  }

  private onPointerUp = (event: PointerEvent): void => {
    if (event.pointerId !== this.dragPointerId) return
    this.dragging = false
    this.dragPointerId = -1
    if (this.canvas.hasPointerCapture(event.pointerId)) {
      this.canvas.releasePointerCapture(event.pointerId)
    }
    window.api.reportDragging(false)
    this.reportBounds()
  }

  private resize(): void {
    const width = window.innerWidth
    const height = window.innerHeight
    this.app.renderer.resize(width, height)
    if (this.model) {
      const bounds = this.model.getBounds()
      const targetHeight = Math.min(height * 0.45, 700)
      const scale = Math.min(width / Math.max(bounds.width, 1), targetHeight / Math.max(bounds.height, 1))
      this.model.scale.set(scale)
      this.position = clampModelPosition(
        this.position ?? { x: width / 2, y: height / 2 },
        { width, height }
      )
      this.model.position.set(this.position.x, this.position.y)
      this.reportBounds()
    }
  }

  destroy(): void {
    this.model?.destroy()
    this.app.destroy(true)
  }
}
