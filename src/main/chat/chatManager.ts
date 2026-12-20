import type { ConversationManager } from './conversationManager'
import { LLMRequestCancelledError, type LLMProvider } from './llmProvider'
import type { ChatTurn } from '../../shared/chat'

export type ChatEvent =
  | { type: 'start'; requestId: string; text: string }
  | { type: 'delta'; requestId: string; delta: string }
  | { type: 'complete'; requestId: string; message: string }
  | { type: 'error'; requestId: string; message: string }
  | { type: 'cancelled'; requestId: string; message: string }

export class ChatManager {
  private busy = false
  private activeController: AbortController | null = null
  private activeRequestId: string | null = null

  constructor(
    private readonly conversation: ConversationManager,
    private readonly provider: LLMProvider,
    private readonly emit: (event: ChatEvent) => void
  ) {}

  async sendUserMessage(requestId: string, text: string): Promise<void> {
    const content = text.trim()
    if (!content) return

    if (this.busy) {
      this.emit({ type: 'error', requestId, message: '上一条消息还在回复中，请稍候' })
      return
    }

    this.busy = true
    const controller = new AbortController()
    this.activeController = controller
    this.activeRequestId = requestId
    let full = ''
    try {
      this.emit({ type: 'start', requestId, text: content })
      for await (const delta of this.provider.chat(
        this.conversation.payload(content),
        controller.signal
      )) {
        if (controller.signal.aborted) return
        full += delta
        this.emit({ type: 'delta', requestId, delta })
      }
      if (controller.signal.aborted) return
      if (!full.trim()) throw new Error('LLM 返回了空回复')

      this.conversation.append({ user: content, assistant: full })
      this.conversation.compact()
      this.emit({ type: 'complete', requestId, message: full })
    } catch (error) {
      if (controller.signal.aborted || error instanceof LLMRequestCancelledError) return
      const message = error instanceof Error ? error.message : String(error)
      this.emit({ type: 'error', requestId, message })
    } finally {
      if (this.activeController === controller) {
        this.activeController = null
        this.activeRequestId = null
      }
      this.busy = false
    }
  }

  cancel(message = '回复已取消'): boolean {
    const requestId = this.activeRequestId
    if (!requestId || !this.activeController) return false
    this.activeRequestId = null
    this.activeController.abort()
    this.emit({ type: 'cancelled', requestId, message })
    return true
  }

  clear(): void {
    this.conversation.clear()
  }

  snapshot(): ChatTurn[] {
    return this.conversation.snapshot()
  }

  get activeRequest(): string | null {
    return this.activeRequestId
  }

  restoreConversation(turns: ChatTurn[]): void {
    this.conversation.restore(turns)
  }
}
