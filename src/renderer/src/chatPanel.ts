import type { OutfitId } from '../../shared/types'
import { createRequestId } from '../../shared/requestId'
import { iconForModel } from '../../shared/characterIcons'

interface ChatPanelOptions {
  getCurrentModel(): OutfitId
  isVoiceConversationEnabled(): boolean
}

const USER_AVATAR_SVG =
  '<svg viewBox="0 0 24 24" width="14" height="14" role="presentation">' +
  '<circle cx="12" cy="8" r="4" fill="currentColor"/>' +
  '<path d="M4 21c0-4 4-6.5 8-6.5s8 2.5 8 6.5" fill="currentColor"/></svg>'

const STT_STATE_LABELS: Record<string, string> = {
  idle: '语音识别就绪',
  starting: '正在启动识别服务（首次可能下载模型）...',
  transcribing: '正在识别...',
  error: '语音识别错误'
}

export class ChatPanel {
  private readonly assistantBubbles = new Map<string, HTMLDivElement>()
  private readonly unsubscribers: Array<() => void> = []
  private activeRequestId: string | null = null
  private historyLoaded = false
  private historyReady: Promise<void>
  private mediaRecorder: MediaRecorder | null = null
  private recordingStream: MediaStream | null = null
  private sttChunks: Blob[] = []
  private pointerHeld = false
  private recordingStartPending = false
  private sttBusy = false
  private pendingVoiceText: string | null = null
  private destroyed = false
  private readonly onWindowBlur = (): void => this.stopRecording()

  constructor(
    private readonly root: HTMLElement,
    private readonly options: ChatPanelOptions
  ) {
    this.renderShell()
    this.setSending(true)
    this.historyReady = this.loadHistory()
    this.bindEvents()
  }

  setCurrentModel(model: OutfitId): void {
    const source = iconForModel(model)
    for (const avatar of this.root.querySelectorAll<HTMLImageElement>('.chat-avatar--assistant')) {
      avatar.src = source
    }
  }

  clear(): void {
    this.require<HTMLElement>('#chat-messages').innerHTML = ''
    this.assistantBubbles.clear()
    this.activeRequestId = null
    this.pendingVoiceText = null
    this.setChatStatus('')
    this.updateSendingState()
    this.updateEmptyState()
  }

  destroy(): void {
    this.destroyed = true
    this.stopRecording()
    window.removeEventListener('blur', this.onWindowBlur)
    for (const unsubscribe of this.unsubscribers.splice(0)) unsubscribe()
  }

  private renderShell(): void {
    this.root.innerHTML = `
      <div class="chat-window">
        <div id="chat-messages" class="chat-messages"></div>
        <div class="chat-input-row">
          <input id="chat-input" type="text" placeholder="和宠物说话..." />
          <button id="stt-button" class="btn ghost mic" type="button" aria-label="按住说话" title="按住说话">
            <svg viewBox="0 0 24 24" width="16" height="16" role="presentation"><path d="M12 14a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v5a3 3 0 0 0 3 3z" fill="currentColor"/><path d="M5 11a1 1 0 1 1 2 0 5 5 0 0 0 10 0 1 1 0 1 1 2 0 7 7 0 0 1-6 6.92V21h3a1 1 0 1 1 0 2H8a1 1 0 1 1 0-2h3v-3.08A7 7 0 0 1 5 11z" fill="currentColor"/></svg>
          </button>
          <button id="chat-send" class="btn primary" type="button">发送</button>
          <button id="chat-clear" class="btn ghost" type="button">清空</button>
        </div>
      </div>
      <p id="chat-status" class="status" role="status"></p>
      <p id="stt-status" class="status" role="status"></p>
    `
  }

  private async loadHistory(): Promise<void> {
    try {
      const history = await window.api.getChatHistory()
      for (const entry of history) this.appendMessage(entry.role, entry.content)
      this.updateEmptyState()
    } catch (error) {
      this.setChatStatus(error instanceof Error ? error.message : String(error))
      this.updateEmptyState()
    } finally {
      this.historyLoaded = true
      this.updateSendingState()
      this.flushPendingVoiceText()
    }
  }

  private appendMessage(
    role: 'user' | 'assistant' | 'system',
    text: string
  ): HTMLDivElement {
    const message = document.createElement('div')
    message.className = `chat-message chat-${role}`

    if (role === 'assistant') {
      const avatar = document.createElement('img')
      avatar.className = 'chat-avatar chat-avatar--assistant'
      avatar.src = iconForModel(this.options.getCurrentModel())
      avatar.alt = ''
      avatar.setAttribute('aria-hidden', 'true')
      message.appendChild(avatar)
    } else if (role === 'user') {
      const avatar = document.createElement('span')
      avatar.className = 'chat-avatar chat-avatar--user'
      avatar.setAttribute('aria-hidden', 'true')
      avatar.innerHTML = USER_AVATAR_SVG
      message.appendChild(avatar)
    }

    const body = document.createElement('div')
    body.className = 'chat-body'
    const author = document.createElement('span')
    author.className = 'chat-author'
    author.textContent = role === 'user' ? '你' : role === 'assistant' ? '宠物' : '系统'
    const content = document.createElement('div')
    content.className = 'chat-content'
    content.textContent = text
    body.appendChild(author)
    body.appendChild(content)
    message.appendChild(body)

    const messages = this.require<HTMLElement>('#chat-messages')
    messages.appendChild(message)
    messages.scrollTop = messages.scrollHeight
    this.updateEmptyState()
    return message
  }

  private updateEmptyState(): void {
    const messages = this.require<HTMLElement>('#chat-messages')
    const existing = messages.querySelector('.chat-empty')
    if (messages.childElementCount === 0 && !existing) {
      const empty = document.createElement('div')
      empty.className = 'chat-empty'
      empty.textContent = '和宠物说点什么吧'
      messages.appendChild(empty)
    } else if (messages.childElementCount > 0 && existing) {
      existing.remove()
    }
  }

  private bindEvents(): void {
    this.require<HTMLButtonElement>('#chat-send').addEventListener('click', () => {
      void this.sendMessage()
    })
    this.require<HTMLInputElement>('#chat-input').addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return
      event.preventDefault()
      void this.sendMessage()
    })
    this.require<HTMLButtonElement>('#chat-clear').addEventListener('click', () => {
      window.api.clearChat(createRequestId('chat-clear'))
    })

    const mic = this.require<HTMLButtonElement>('#stt-button')
    mic.addEventListener('pointerdown', (event) => {
      event.preventDefault()
      void this.startRecording()
    })
    mic.addEventListener('pointerup', () => this.stopRecording())
    mic.addEventListener('pointercancel', () => this.stopRecording())
    mic.addEventListener('pointerleave', () => this.stopRecording())
    window.addEventListener('blur', this.onWindowBlur)

    this.unsubscribers.push(
      window.api.onChatStart((event) => {
        void this.historyReady.then(() => this.handleChatStart(event))
      }),
      window.api.onChatDelta((event) => {
        void this.historyReady.then(() => this.handleChatDelta(event))
      }),
      window.api.onChatComplete((event) => {
        void this.historyReady.then(() => this.handleChatComplete(event))
      }),
      window.api.onChatCancelled((event) => {
        void this.historyReady.then(() => this.handleChatCancelled(event))
      }),
      window.api.onChatError((event) => {
        void this.historyReady.then(() => this.handleChatError(event))
      }),
      window.api.onChatClear(() => {
        void this.historyReady.then(() => this.clear())
      })
    )
    this.unsubscribers.push(window.api.onSttState((message) => {
      const label = STT_STATE_LABELS[message.state.runtimeState] ?? message.state.runtimeState
      this.setSttBusy(
        message.state.runtimeState === 'starting'
        || message.state.runtimeState === 'transcribing'
      )
      this.setSttStatus(
        message.state.message && message.state.runtimeState === 'error'
          ? `${label}：${message.state.message}`
          : label
      )
    }))
    this.unsubscribers.push(window.api.onSttResult((event) => {
      const input = this.require<HTMLInputElement>('#chat-input')
      if (this.options.isVoiceConversationEnabled()) {
        input.value = ''
        this.pendingVoiceText = event.text
        void this.historyReady.then(() => this.flushPendingVoiceText())
      } else {
        input.value = event.text
        input.focus()
      }
    }))
  }

  private async sendMessage(): Promise<void> {
    await this.historyReady
    const input = this.require<HTMLInputElement>('#chat-input')
    const text = input.value.trim()
    if (!text) return
    input.value = ''
    this.sendText(text)
  }

  private sendText(text: string): void {
    const content = text.trim()
    if (!content) return
    this.pendingVoiceText = null
    const requestId = createRequestId('chat')
    this.activeRequestId = requestId
    this.updateSendingState()
    window.api.sendChatMessage(requestId, content)
  }

  private handleChatStart(event: { requestId: string; text: string }): void {
    this.appendMessage('user', event.text)
    const message = this.appendMessage('assistant', '')
    const content = message.querySelector<HTMLDivElement>('.chat-content')
    if (content) this.assistantBubbles.set(event.requestId, content)
    this.activeRequestId = event.requestId
    this.setChatStatus('正在回复...')
    this.updateSendingState()
  }

  private handleChatDelta(event: { requestId: string; delta: string }): void {
    const content = this.assistantBubbles.get(event.requestId)
    if (!content) return
    content.textContent += event.delta
    const messages = this.require<HTMLElement>('#chat-messages')
    messages.scrollTop = messages.scrollHeight
  }

  private handleChatComplete(event: { requestId: string; message: string }): void {
    const content = this.assistantBubbles.get(event.requestId)
    if (!content) return
    content.textContent = event.message
    this.assistantBubbles.delete(event.requestId)
    if (this.activeRequestId === event.requestId) {
      this.activeRequestId = null
      this.setChatStatus('')
      this.updateSendingState()
      this.flushPendingVoiceText()
    }
  }

  private handleChatCancelled(event: { requestId: string; message: string }): void {
    const content = this.assistantBubbles.get(event.requestId)
    if (content) {
      content.textContent += `\n[${event.message}]`
      this.assistantBubbles.delete(event.requestId)
    } else {
      this.appendMessage('system', event.message)
    }
    this.pendingVoiceText = null
    if (this.activeRequestId === event.requestId) {
      this.activeRequestId = null
      this.setChatStatus('')
      this.updateSendingState()
    }
  }

  private handleChatError(event: { requestId: string; message: string }): void {
    const content = this.assistantBubbles.get(event.requestId)
    if (content) {
      content.textContent += `\n[${event.message}]`
      this.assistantBubbles.delete(event.requestId)
    } else {
      this.appendMessage('system', event.message)
    }
    if (this.activeRequestId === event.requestId) {
      this.activeRequestId = null
      this.setChatStatus('')
      this.updateSendingState()
      this.flushPendingVoiceText()
    }
  }

  private flushPendingVoiceText(): void {
    if (
      !this.pendingVoiceText
      || this.destroyed
      || !this.historyLoaded
      || this.activeRequestId
    ) {
      return
    }
    const text = this.pendingVoiceText
    this.pendingVoiceText = null
    if (this.options.isVoiceConversationEnabled()) {
      this.sendText(text)
      return
    }
    const input = this.require<HTMLInputElement>('#chat-input')
    input.value = text
    if (!input.disabled) input.focus()
  }

  private updateSendingState(): void {
    this.setSending(!this.historyLoaded || this.activeRequestId !== null)
  }

  private setSending(active: boolean): void {
    this.require<HTMLButtonElement>('#chat-send').disabled = active
    this.require<HTMLInputElement>('#chat-input').disabled = active
  }

  private async startRecording(): Promise<void> {
    if (
      this.destroyed
      || this.sttBusy
      || this.mediaRecorder
      || this.recordingStartPending
    ) {
      return
    }
    const mic = this.require<HTMLButtonElement>('#stt-button')
    this.pointerHeld = true
    this.recordingStartPending = true
    mic.classList.add('recording')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (this.destroyed || !this.pointerHeld) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      this.recordingStream = stream
      const recorder = new MediaRecorder(stream)
      this.mediaRecorder = recorder
      this.sttChunks = []
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) this.sttChunks.push(event.data)
      }
      recorder.onstop = () => {
        const type = recorder.mimeType || 'audio/webm'
        const blob = new Blob(this.sttChunks, { type })
        this.cleanupRecording()
        if (this.destroyed) return
        this.setSttBusy(true)
        void blob.arrayBuffer()
          .then((buffer) => {
            if (this.destroyed) return
            window.api.transcribeAudio(createRequestId('stt'), new Uint8Array(buffer))
          })
          .catch((error) => {
            this.setSttBusy(false)
            this.setSttStatus(error instanceof Error ? error.message : String(error))
          })
      }
      recorder.start()
    } catch (error) {
      if (this.pointerHeld && !this.destroyed) {
        this.setSttStatus(error instanceof Error ? error.message : String(error))
      }
      this.cleanupRecording()
    } finally {
      this.recordingStartPending = false
      if (!this.mediaRecorder && (!this.pointerHeld || this.destroyed)) {
        this.cleanupRecording()
      }
    }
  }

  stopRecording(): void {
    this.pointerHeld = false
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      this.mediaRecorder.stop()
    } else if (!this.recordingStartPending) {
      this.cleanupRecording()
    }
  }

  private cleanupRecording(): void {
    this.pointerHeld = false
    this.mediaRecorder = null
    this.recordingStream?.getTracks().forEach((track) => track.stop())
    this.recordingStream = null
    this.sttChunks = []
    this.require<HTMLButtonElement>('#stt-button').classList.remove('recording')
  }

  private setSttBusy(busy: boolean): void {
    this.sttBusy = busy
    this.require<HTMLButtonElement>('#stt-button').disabled = busy
  }

  private setChatStatus(text: string): void {
    this.require<HTMLElement>('#chat-status').textContent = text
  }

  private setSttStatus(text: string): void {
    this.require<HTMLElement>('#stt-status').textContent = text
  }

  private require<T extends Element>(selector: string): T {
    const element = this.root.querySelector<T>(selector)
    if (!element) throw new Error(`Missing chat panel element: ${selector}`)
    return element
  }
}
