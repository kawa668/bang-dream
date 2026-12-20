import { describe, expect, it } from 'vitest'
import { ChatManager } from '../../src/main/chat/chatManager'
import { ConversationManager } from '../../src/main/chat/conversationManager'
import {
  LLMRequestCancelledError,
  type LLMProvider
} from '../../src/main/chat/llmProvider'
import type { ChatMessage } from '../../src/shared/chat'

function fakeProvider(
  handler: () => AsyncIterable<string>,
  received?: ChatMessage[][]
): LLMProvider {
  return {
    chat(messages: ChatMessage[]): AsyncIterable<string> {
      received?.push(messages)
      return handler()
    }
  }
}

describe('ChatManager', () => {
  it('appends user and assistant messages on success', async () => {
    const conversation = new ConversationManager(10, 'sys')
    const events: unknown[] = []
    const received: ChatMessage[][] = []
    const provider = fakeProvider(async function* () {
      yield '你'
      yield '好'
    }, received)
    const chat = new ChatManager(conversation, provider, (event) => events.push(event))

    await chat.sendUserMessage('req-1', ' 在吗 ')

    expect(events).toEqual([
      { type: 'start', requestId: 'req-1', text: '在吗' },
      { type: 'delta', requestId: 'req-1', delta: '你' },
      { type: 'delta', requestId: 'req-1', delta: '好' },
      { type: 'complete', requestId: 'req-1', message: '你好' }
    ])
    expect(conversation.payload().map((message) => message.content)).toEqual([
      'sys',
      '在吗',
      '你好'
    ])
    expect(received[0].map((message) => message.content)).toEqual([
      'sys',
      '在吗'
    ])
  })

  it('keeps the conversation unchanged when the provider fails', async () => {
    const conversation = new ConversationManager(10, 'sys')
    const events: Array<{ type: string; requestId: string; message?: string }> = []
    const received: ChatMessage[][] = []
    const provider = fakeProvider(async function* () {
      throw new Error('relay down')
    }, received)
    const chat = new ChatManager(conversation, provider, (event) => events.push(event))

    await chat.sendUserMessage('req-1', 'hi')

    expect(events).toEqual([
      { type: 'start', requestId: 'req-1', text: 'hi' },
      { type: 'error', requestId: 'req-1', message: 'relay down' }
    ])
    expect(conversation.payload().map((message) => message.content)).toEqual(['sys'])
    expect(received[0].map((message) => message.content)).toEqual(['sys', 'hi'])
  })

  it('does not keep a pending user message after a blank reply', async () => {
    const conversation = new ConversationManager(10, 'sys')
    const events: unknown[] = []
    const provider = fakeProvider(async function* () {
      yield '   '
    })
    const chat = new ChatManager(conversation, provider, (event) => events.push(event))

    await chat.sendUserMessage('req-blank', 'hello')

    expect(events).toEqual([
      { type: 'start', requestId: 'req-blank', text: 'hello' },
      { type: 'delta', requestId: 'req-blank', delta: '   ' },
      { type: 'error', requestId: 'req-blank', message: 'LLM 返回了空回复' }
    ])
    expect(conversation.payload().map((message) => message.content)).toEqual(['sys'])
  })

  it('does not leak a failed user message into later provider payloads', async () => {
    const conversation = new ConversationManager(10, 'sys')
    const received: ChatMessage[][] = []
    const provider: LLMProvider = {
      async *chat(messages) {
        received.push(messages)
        if (received.length === 1) throw new Error('relay down')
        yield 'ok'
      }
    }
    const chat = new ChatManager(conversation, provider, () => {})

    await chat.sendUserMessage('failed', '只应显示')
    await chat.sendUserMessage('next', '继续')

    expect(received[1].map((message) => message.content)).toEqual(['sys', '继续'])
    expect(conversation.payload().map((message) => message.content)).toEqual([
      'sys',
      '继续',
      'ok'
    ])
  })

  it('ignores blank messages', async () => {
    const conversation = new ConversationManager(10, 'sys')
    const events: string[] = []
    const provider = fakeProvider(async function* () {
      yield 'x'
    })
    const chat = new ChatManager(conversation, provider, (event) => events.push(event.type))

    await chat.sendUserMessage('req-1', '   ')

    expect(events).toEqual([])
    expect(conversation.size).toBe(0)
  })

  it('ignores a second message while the first is still streaming', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const conversation = new ConversationManager(10, 'sys')
    const events: Array<{ type: string; requestId: string; delta?: string; message?: string }> = []
    const provider = fakeProvider(async function* () {
      await gate
      yield 'ok'
    })
    const chat = new ChatManager(conversation, provider, (event) => events.push(event))

    const first = chat.sendUserMessage('req-1', 'first')
    const second = chat.sendUserMessage('req-2', 'second')
    release()
    await first
    await second

    expect(events).toEqual([
      { type: 'start', requestId: 'req-1', text: 'first' },
      { type: 'error', requestId: 'req-2', message: '上一条消息还在回复中，请稍候' },
      { type: 'delta', requestId: 'req-1', delta: 'ok' },
      { type: 'complete', requestId: 'req-1', message: 'ok' }
    ])
    expect(conversation.payload().map((message) => message.content)).toEqual([
      'sys',
      'first',
      'ok'
    ])
  })

  it('cancels the active provider call with one non-error terminal event', async () => {
    const conversation = new ConversationManager(10, 'sys')
    const events: unknown[] = []
    const provider: LLMProvider = {
      async *chat(_messages, signal) {
        await new Promise<void>((resolve, reject) => {
          signal?.addEventListener('abort', () => reject(new LLMRequestCancelledError()), {
            once: true
          })
          setTimeout(resolve, 1000)
        })
        yield 'late'
      }
    }
    const chat = new ChatManager(conversation, provider, (event) => events.push(event))

    const pending = chat.sendUserMessage('req-1', 'hello')
    chat.cancel()
    await pending

    expect(events).toEqual([
      { type: 'start', requestId: 'req-1', text: 'hello' },
      { type: 'cancelled', requestId: 'req-1', message: '回复已取消' }
    ])
    expect(conversation.payload().map((message) => message.content)).toEqual(['sys'])
  })

  it('drops provider chunks that arrive after cancellation', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    let started!: () => void
    const waiting = new Promise<void>((resolve) => {
      started = resolve
    })
    const conversation = new ConversationManager(10, 'sys')
    const events: unknown[] = []
    const chat = new ChatManager(
      conversation,
      {
        async *chat() {
          started()
          await gate
          yield 'late'
        }
      },
      (event) => events.push(event)
    )

    const pending = chat.sendUserMessage('req-late', 'hello')
    await waiting
    chat.cancel('设置已更新，回复已取消')
    release()
    await pending

    expect(events).toEqual([
      { type: 'start', requestId: 'req-late', text: 'hello' },
      {
        type: 'cancelled',
        requestId: 'req-late',
        message: '设置已更新，回复已取消'
      }
    ])
    expect(conversation.payload().map((message) => message.content)).toEqual(['sys'])
  })
})
