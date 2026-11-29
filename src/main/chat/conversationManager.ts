import type { ChatMessage } from '../../shared/chat'
import { normalizePositiveInteger } from '../configValidation'

export class ConversationManager {
  private messages: ChatMessage[] = []
  private readonly maxHistory: number

  constructor(
    maxHistory: number,
    private readonly systemPrompt: string
  ) {
    this.maxHistory = normalizePositiveInteger(maxHistory, 1)
  }

  append(message: ChatMessage): void {
    this.messages.push(message)
  }

  payload(): ChatMessage[] {
    const recent = this.messages.slice(-this.maxHistory)
    return [{ role: 'system', content: this.systemPrompt }, ...recent]
  }

  compact(): void {
    const overflow = this.messages.length - this.maxHistory
    if (overflow > 0) this.messages.splice(0, overflow)
  }

  clear(): void {
    this.messages = []
  }

  restore(messages: ChatMessage[]): void {
    this.messages = messages.slice(-this.maxHistory)
  }

  snapshot(): ChatMessage[] {
    return this.messages.map((message) => ({ ...message }))
  }

  get size(): number {
    return this.messages.length
  }
}
