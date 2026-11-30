import type { ChatMessage } from '../../shared/chat'
import { normalizePositiveInteger } from '../configValidation'

export class ConversationManager {
  private messages: ChatMessage[] = []
  private readonly maxHistory: number
  private readonly getSystemPrompt: () => string

  constructor(
    maxHistory: number,
    systemPrompt: string | (() => string)
  ) {
    this.maxHistory = normalizePositiveInteger(maxHistory, 1)
    this.getSystemPrompt = typeof systemPrompt === 'string'
      ? () => systemPrompt
      : systemPrompt
  }

  append(message: ChatMessage): void {
    this.messages.push(message)
  }

  payload(): ChatMessage[] {
    const recent = this.messages.slice(-this.maxHistory)
    return [{ role: 'system', content: this.getSystemPrompt() }, ...recent]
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
