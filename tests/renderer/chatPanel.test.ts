// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChatPanel } from '../../src/renderer/src/chatPanel'
import type { SttStateMessage } from '../../src/shared/voice'

type ChatStartListener = (event: { requestId: string; text: string }) => void
type ChatCompleteListener = (event: { requestId: string; message: string }) => void
type ChatCancelledListener = (event: { requestId: string; message: string }) => void
type ChatErrorListener = (event: { requestId: string; message: string }) => void
type SttResultListener = (event: { requestId: string; text: string }) => void
type SttStateListener = (message: SttStateMessage) => void

function captureApiListeners(): {
  chatStart?: ChatStartListener
  chatComplete?: ChatCompleteListener
  chatCancelled?: ChatCancelledListener
  chatError?: ChatErrorListener
  sttResult?: SttResultListener
  sttState?: SttStateListener
  sendChatMessage: ReturnType<typeof vi.fn>
  transcribeAudio: ReturnType<typeof vi.fn>
} {
  const listeners: {
    chatStart?: ChatStartListener
    chatComplete?: ChatCompleteListener
    chatCancelled?: ChatCancelledListener
    chatError?: ChatErrorListener
    sttResult?: SttResultListener
    sttState?: SttStateListener
    sendChatMessage: ReturnType<typeof vi.fn>
    transcribeAudio: ReturnType<typeof vi.fn>
  } = {
    sendChatMessage: vi.fn(),
    transcribeAudio: vi.fn()
  }
  const unsubscribe = (): void => {}
  vi.stubGlobal('api', {
    getChatHistory: vi.fn().mockResolvedValue([]),
    onChatStart: vi.fn((callback: ChatStartListener) => {
      listeners.chatStart = callback
      return unsubscribe
    }),
    onChatDelta: vi.fn(() => unsubscribe),
    onChatComplete: vi.fn((callback: ChatCompleteListener) => {
      listeners.chatComplete = callback
      return unsubscribe
    }),
    onChatCancelled: vi.fn((callback: ChatCancelledListener) => {
      listeners.chatCancelled = callback
      return unsubscribe
    }),
    onChatError: vi.fn((callback: ChatErrorListener) => {
      listeners.chatError = callback
      return unsubscribe
    }),
    onChatClear: vi.fn(() => unsubscribe),
    onSttState: vi.fn((callback: SttStateListener) => {
      listeners.sttState = callback
      return unsubscribe
    }),
    onSttResult: vi.fn((callback: SttResultListener) => {
      listeners.sttResult = callback
      return unsubscribe
    }),
    sendChatMessage: listeners.sendChatMessage,
    transcribeAudio: listeners.transcribeAudio
  })
  return listeners
}

class FakeMediaRecorder {
  static instances: FakeMediaRecorder[] = []

  state: RecordingState = 'inactive'
  mimeType = 'audio/webm'
  ondataavailable: ((event: BlobEvent) => void) | null = null
  onstop: (() => void) | null = null

  constructor(readonly stream: MediaStream) {
    FakeMediaRecorder.instances.push(this)
  }

  start(): void {
    this.state = 'recording'
  }

  stop(): void {
    if (this.state === 'inactive') return
    this.state = 'inactive'
    this.onstop?.()
  }
}

const originalMediaDevices = navigator.mediaDevices

afterEach(() => {
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: originalMediaDevices
  })
  FakeMediaRecorder.instances = []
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

  it('queues a voice-conversation result until the active reply settles', async () => {
    const api = captureApiListeners()
    const root = document.createElement('section')
    const panel = new ChatPanel(root, {
      getCurrentModel: () => 'casual',
      isVoiceConversationEnabled: () => true
    })
    await vi.waitFor(() => {
      expect(root.querySelector<HTMLButtonElement>('#chat-send')?.disabled).toBe(false)
    })

    api.chatStart?.({ requestId: 'req-1', text: 'hello' })
    api.sttResult?.({ requestId: 'stt-1', text: 'voice follow-up' })
    await Promise.resolve()
    expect(api.sendChatMessage).not.toHaveBeenCalled()

    api.chatComplete?.({ requestId: 'req-1', message: 'reply' })

    await vi.waitFor(() => {
      expect(api.sendChatMessage).toHaveBeenCalledOnce()
    })
    expect(api.sendChatMessage).toHaveBeenCalledWith(
      expect.stringMatching(/^chat-/),
      'voice follow-up'
    )
    panel.destroy()
  })

  it('handles cancellation as a terminal event and drops queued voice text', async () => {
    const api = captureApiListeners()
    const root = document.createElement('section')
    const panel = new ChatPanel(root, {
      getCurrentModel: () => 'casual',
      isVoiceConversationEnabled: () => true
    })
    await vi.waitFor(() => {
      expect(root.querySelector<HTMLButtonElement>('#chat-send')?.disabled).toBe(false)
    })

    api.chatStart?.({ requestId: 'req-1', text: 'hello' })
    api.sttResult?.({ requestId: 'stt-1', text: 'stale voice' })
    await Promise.resolve()
    api.chatCancelled?.({ requestId: 'req-1', message: '回复已取消' })

    await vi.waitFor(() => {
      expect(root.querySelector<HTMLButtonElement>('#chat-send')?.disabled).toBe(false)
      expect(root.querySelector('.chat-assistant .chat-content')?.textContent)
        .toContain('回复已取消')
    })
    expect(api.sendChatMessage).not.toHaveBeenCalled()
    panel.destroy()
  })

  it('does not start recording when pointerup happens before microphone permission resolves', async () => {
    const api = captureApiListeners()
    let resolveStream!: (stream: MediaStream) => void
    const getUserMedia = vi.fn(() => new Promise<MediaStream>((resolve) => {
      resolveStream = resolve
    }))
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia }
    })
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder)
    const track = { stop: vi.fn() }
    const stream = { getTracks: () => [track] } as unknown as MediaStream
    const root = document.createElement('section')
    const panel = new ChatPanel(root, {
      getCurrentModel: () => 'casual',
      isVoiceConversationEnabled: () => false
    })
    const mic = root.querySelector<HTMLButtonElement>('#stt-button')
    if (!mic) throw new Error('mic button missing')

    mic.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    mic.dispatchEvent(new Event('pointerup', { bubbles: true }))
    resolveStream(stream)

    await vi.waitFor(() => expect(track.stop).toHaveBeenCalledTimes(1))
    expect(FakeMediaRecorder.instances).toHaveLength(0)
    expect(api.transcribeAudio).not.toHaveBeenCalled()
    panel.destroy()
  })

  it('disables the microphone while STT is busy', () => {
    const listeners = captureApiListeners()
    const root = document.createElement('section')
    const panel = new ChatPanel(root, {
      getCurrentModel: () => 'casual',
      isVoiceConversationEnabled: () => false
    })
    const mic = root.querySelector<HTMLButtonElement>('#stt-button')
    if (!mic) throw new Error('mic button missing')

    listeners.sttState?.({ state: { runtimeState: 'starting' } })
    expect(mic.disabled).toBe(true)
    listeners.sttState?.({ state: { runtimeState: 'transcribing' } })
    expect(mic.disabled).toBe(true)
    listeners.sttState?.({ state: { runtimeState: 'idle' } })
    expect(mic.disabled).toBe(false)
    panel.destroy()
  })

  it('releases the microphone on pointercancel and blur', async () => {
    const api = captureApiListeners()
    const tracks = [{ stop: vi.fn() }, { stop: vi.fn() }]
    const getUserMedia = vi.fn().mockResolvedValue({
      getTracks: () => tracks
    } as unknown as MediaStream)
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia }
    })
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder)

    const cancelRoot = document.createElement('section')
    const cancelPanel = new ChatPanel(cancelRoot, {
      getCurrentModel: () => 'casual',
      isVoiceConversationEnabled: () => false
    })
    const cancelMic = cancelRoot.querySelector<HTMLButtonElement>('#stt-button')
    if (!cancelMic) throw new Error('mic button missing')
    cancelMic.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await vi.waitFor(() => expect(FakeMediaRecorder.instances).toHaveLength(1))
    cancelMic.dispatchEvent(new Event('pointercancel', { bubbles: true }))
    await vi.waitFor(() => expect(tracks[0]?.stop).toHaveBeenCalledTimes(1))
    await vi.waitFor(() => expect(api.transcribeAudio).toHaveBeenCalledTimes(1))
    cancelPanel.destroy()

    FakeMediaRecorder.instances = []
    const blurRoot = document.createElement('section')
    const blurPanel = new ChatPanel(blurRoot, {
      getCurrentModel: () => 'casual',
      isVoiceConversationEnabled: () => false
    })
    blurRoot.querySelector<HTMLButtonElement>('#stt-button')?.dispatchEvent(
      new Event('pointerdown', { bubbles: true })
    )
    await vi.waitFor(() => expect(FakeMediaRecorder.instances).toHaveLength(1))
    window.dispatchEvent(new Event('blur'))
    await vi.waitFor(() => expect(tracks[1]?.stop).toHaveBeenCalled())
    blurPanel.destroy()
  })

  it('releases the microphone without starting transcription when destroyed', async () => {
    const api = captureApiListeners()
    const track = { stop: vi.fn() }
    const getUserMedia = vi.fn().mockResolvedValue({
      getTracks: () => [track]
    } as unknown as MediaStream)
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia }
    })
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder)
    const root = document.createElement('section')
    const panel = new ChatPanel(root, {
      getCurrentModel: () => 'casual',
      isVoiceConversationEnabled: () => false
    })

    root.querySelector<HTMLButtonElement>('#stt-button')?.dispatchEvent(
      new Event('pointerdown', { bubbles: true })
    )
    await vi.waitFor(() => expect(FakeMediaRecorder.instances).toHaveLength(1))
    panel.destroy()

    await vi.waitFor(() => expect(track.stop).toHaveBeenCalledTimes(1))
    expect(api.transcribeAudio).not.toHaveBeenCalled()
  })
})
