export class RendererStatusQueue {
  private readonly pending: string[] = []
  private ready = false

  constructor(private readonly send: (message: string) => void) {}

  enqueue(message: string): void {
    if (this.ready) {
      this.send(message)
      return
    }
    this.pending.push(message)
  }

  markReady(initialMessage?: string): void {
    if (this.ready) return
    this.ready = true
    if (initialMessage) this.send(initialMessage)
    for (const message of this.pending.splice(0)) {
      this.send(message)
    }
  }
}
