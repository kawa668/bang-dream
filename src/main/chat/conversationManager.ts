import type { ChatMessage, ChatTurn } from '../../shared/chat'
import { normalizePositiveInteger } from '../configValidation'

export class ConversationManager {
  private turns: ChatTurn[] = []
  private readonly maxTurns: number
  private readonly getSystemPrompt: () => string

  constructor(
    maxHistory: number,
    systemPrompt: string | (() => string)
  ) {
    const maxMessages = normalizePositiveInteger(maxHistory, 1)
    this.maxTurns = Math.max(1, Math.floor(maxMessages / 2))
    this.getSystemPrompt = typeof systemPrompt === 'string'
      ? () => systemPrompt
      : systemPrompt
  }

  append(turn: ChatTurn): void {
    this.turns.push({ ...turn })
  }

  payload(pendingUser?: string): ChatMessage[] {
    const messages = this.turns.flatMap<ChatMessage>((turn) => [
      { role: 'user', content: turn.user },
      { role: 'assistant', content: turn.assistant }
    ])
    if (pendingUser) messages.push({ role: 'user', content: pendingUser })
    return [{ role: 'system', content: this.getSystemPrompt() }, ...messages]
  }

  compact(): void {
    const overflow = this.turns.length - this.maxTurns
    if (overflow > 0) this.turns.splice(0, overflow)
  }

  clear(): void {
    this.turns = []
  }

  restore(turns: ChatTurn[]): void {
    this.turns = turns.slice(-this.maxTurns).map((turn) => ({ ...turn }))
  }

  snapshot(): ChatTurn[] {
    return this.turns.map((turn) => ({ ...turn }))
  }

  get size(): number {
    return this.turns.length * 2
  }
}
