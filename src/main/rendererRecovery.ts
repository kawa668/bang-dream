export interface RendererRecoveryOptions {
  maxAttempts?: number
  baseDelayMs?: number
  maxDelayMs?: number
  stableAfterMs?: number
  onExhausted?: () => void
}

export class RendererRecoveryPolicy {
  private readonly maxAttempts: number
  private readonly baseDelayMs: number
  private readonly maxDelayMs: number
  private readonly stableAfterMs: number
  private readonly onExhausted: () => void
  private attempts = 0
  private exhaustedNotified = false
  private reloadTimer: ReturnType<typeof setTimeout> | null = null
  private stableTimer: ReturnType<typeof setTimeout> | null = null
  private disposed = false

  constructor(
    private readonly reload: (attempt: number) => void,
    options: RendererRecoveryOptions = {}
  ) {
    this.maxAttempts = options.maxAttempts ?? 3
    this.baseDelayMs = options.baseDelayMs ?? 500
    this.maxDelayMs = options.maxDelayMs ?? 4000
    this.stableAfterMs = options.stableAfterMs ?? 30000
    this.onExhausted = options.onExhausted ?? (() => {})
  }

  handleGone(): void {
    if (this.disposed || this.reloadTimer) return
    this.clearStableTimer()
    if (this.attempts >= this.maxAttempts) {
      this.notifyExhausted()
      return
    }

    this.attempts += 1
    const delayMs = Math.min(
      this.baseDelayMs * (2 ** (this.attempts - 1)),
      this.maxDelayMs
    )
    this.reloadTimer = setTimeout(() => {
      this.reloadTimer = null
      if (this.disposed) return
      try {
        this.reload(this.attempts)
      } catch {
        this.notifyExhausted()
      }
    }, delayMs)
  }

  handleLoaded(): void {
    if (this.disposed) return
    this.clearStableTimer()
    this.stableTimer = setTimeout(() => {
      this.stableTimer = null
      this.attempts = 0
      this.exhaustedNotified = false
    }, this.stableAfterMs)
  }

  dispose(): void {
    this.disposed = true
    if (this.reloadTimer) {
      clearTimeout(this.reloadTimer)
      this.reloadTimer = null
    }
    this.clearStableTimer()
  }

  private notifyExhausted(): void {
    if (this.exhaustedNotified) return
    this.exhaustedNotified = true
    this.onExhausted()
  }

  private clearStableTimer(): void {
    if (!this.stableTimer) return
    clearTimeout(this.stableTimer)
    this.stableTimer = null
  }
}
