// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChatPanel } from '../../src/renderer/src/chatPanel'

type ChatStartListener = (event: { requestId: string; text: string }) => void
type ChatErrorListener = (event: { requestId: string; message: string }) => void

function captureApiListeners(): {
  chatStart?: ChatStartListener
  chatError?: ChatErrorListener
} {
  const listeners: {
    chatStart?: ChatStartListener
    chatError?: ChatErrorListener
  } = {}
  const unsubscribe = (): void => {}
  vi.stubGlobal('api', {
    getChatHistory: vi.fn().mockResolvedValue([]),
    onChatStart: vi.fn((callback: ChatStartListener) => {
      listeners.chatStart = callback
      return unsubscribe
    }),
    onChatDelta: vi.fn(() => unsubscribe),
    onChatComplete: vi.fn(() => unsubscribe),
    onChatError: vi.fn((callback: ChatErrorListener) => {
      listeners.chatError = callback
      return unsubscribe
    }),
    onChatClear: vi.fn(() => unsubscribe),
    onSttState: vi.fn(() => unsubscribe),
    onSttResult: vi.fn(() => unsubscribe)
  })
  return listeners
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('ChatPanel', () => {
  it('does not render a busy error inside the active assistant bubble', async () => {
    const listeners = captureApiListeners()
    const root = document.createElement('section')
    const panel = new ChatPanel(root, {
      getCurrentModel: () => 'casual',
      isVoiceConversationEnabled: () => false
    })

    listeners.chatStart?.({ requestId: 'req-1', text: 'hello' })
    listeners.chatError?.({ requestId: 'req-busy', message: '上一条消息还在回复中' })

    await vi.waitFor(() => {
      expect(root.querySelectorAll('.chat-assistant')).toHaveLength(1)
      expect(root.querySelector('.chat-system')?.textContent).toContain('上一条消息还在回复中')
    })
    expect(root.querySelector('.chat-assistant .chat-content')?.textContent).toBe('')
    panel.destroy()
  })
})
