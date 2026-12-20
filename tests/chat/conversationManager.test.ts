import { describe, expect, it } from 'vitest'
import { ConversationManager } from '../../src/main/chat/conversationManager'

describe('ConversationManager', () => {
  it('prefixes the system prompt and appends a pending user message', () => {
    const manager = new ConversationManager(10, '你是若叶睦')
    manager.append({ user: '你好', assistant: '你好呀' })

    expect(manager.payload('再见')).toEqual([
      { role: 'system', content: '你是若叶睦' },
      { role: 'user', content: '你好' },
      { role: 'assistant', content: '你好呀' },
      { role: 'user', content: '再见' }
    ])
  })

  it('caps history to complete turns derived from maxHistory', () => {
    const manager = new ConversationManager(4, 'sys')
    manager.append({ user: 'u1', assistant: 'a1' })
    manager.append({ user: 'u2', assistant: 'a2' })
    manager.append({ user: 'u3', assistant: 'a3' })
    manager.compact()

    expect(manager.payload()).toEqual([
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'u2' },
      { role: 'assistant', content: 'a2' },
      { role: 'user', content: 'u3' },
      { role: 'assistant', content: 'a3' }
    ])
    expect(manager.size).toBe(4)
  })

  it('does not split a question-answer pair for an odd or tiny history limit', () => {
    const odd = new ConversationManager(3, 'sys')
    odd.append({ user: 'u1', assistant: 'a1' })
    odd.append({ user: 'u2', assistant: 'a2' })
    odd.compact()
    expect(odd.payload().map((message) => message.content)).toEqual([
      'sys',
      'u2',
      'a2'
    ])

    const tiny = new ConversationManager(1, 'sys')
    tiny.append({ user: 'u1', assistant: 'a1' })
    tiny.compact()
    expect(tiny.payload().map((message) => message.content)).toEqual([
      'sys',
      'u1',
      'a1'
    ])
  })

  it('clear removes all non-system messages', () => {
    const manager = new ConversationManager(2, 'sys')
    manager.append({ user: 'hi', assistant: 'hello' })
    manager.clear()

    expect(manager.size).toBe(0)
    expect(manager.payload()).toEqual([{ role: 'system', content: 'sys' }])
  })

  it('compact trims overflow from the front by complete turns', () => {
    const manager = new ConversationManager(2, 'sys')
    manager.append({ user: 'u1', assistant: 'a1' })
    manager.append({ user: 'u2', assistant: 'a2' })
    manager.compact()

    expect(manager.size).toBe(2)
    expect(manager.payload().map((message) => message.content)).toEqual([
      'sys',
      'u2',
      'a2'
    ])
  })

  it('restores history capped by maxHistory', () => {
    const manager = new ConversationManager(4, 'sys')
    manager.restore([
      { user: 'u1', assistant: 'a1' },
      { user: 'u2', assistant: 'a2' },
      { user: 'u3', assistant: 'a3' }
    ])

    expect(manager.size).toBe(4)
    expect(manager.payload()).toEqual([
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'u2' },
      { role: 'assistant', content: 'a2' },
      { role: 'user', content: 'u3' },
      { role: 'assistant', content: 'a3' }
    ])
  })

  it('normalizes a zero maxHistory to one complete turn instead of dropping context', () => {
    const manager = new ConversationManager(0, 'sys')
    manager.append({ user: 'hello', assistant: 'hi' })
    manager.compact()

    expect(manager.payload()).toEqual([
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'hello' },
      { role: 'assistant', content: 'hi' }
    ])
  })

  it('refreshes the system prompt for each payload', () => {
    let prompt = 'initial'
    const manager = new ConversationManager(10, () => prompt)

    expect(manager.payload()[0].content).toBe('initial')

    prompt = 'familiar'
    expect(manager.payload()[0].content).toBe('familiar')
  })
})
