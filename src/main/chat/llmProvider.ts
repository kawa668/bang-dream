import type { ChatMessage } from '../../shared/chat'

export interface LLMProviderOptions {
  baseUrl: string
  apiKey: string
  sessionId: string
  model: string
  temperature: number
  timeoutMs: number
  stream?: boolean
  sessionHeader?: boolean
}

export interface LLMProvider {
  chat(messages: ChatMessage[], signal?: AbortSignal): AsyncIterable<string>
}

export class LLMRequestCancelledError extends Error {
  constructor() {
    super('LLM request cancelled')
    this.name = 'LLMRequestCancelledError'
  }
}

export class OpenAICompatibleProvider implements LLMProvider {
  constructor(private readonly options: LLMProviderOptions) {}

  async *chat(messages: ChatMessage[], externalSignal?: AbortSignal): AsyncIterable<string> {
    const baseUrl = this.options.baseUrl.trim()
    if (!baseUrl) {
      throw new Error('请先在“AI”页签填写 Base URL 和模型名；如服务需要鉴权，再填写 API Key。')
    }
    const url = `${baseUrl.replace(/\/+$/, '')}/chat/completions`
    const controller = new AbortController()
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, this.options.timeoutMs)
    const cancel = (): void => controller.abort()
    if (externalSignal?.aborted) cancel()
    else externalSignal?.addEventListener('abort', cancel, { once: true })

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json'
      }
      if (this.options.sessionHeader ?? true) {
        headers['x-opencode-session'] = this.options.sessionId
      }
      if (this.options.apiKey) {
        headers.Authorization = `Bearer ${this.options.apiKey}`
      }
      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: this.options.model,
          messages,
          stream: this.options.stream ?? true,
          temperature: this.options.temperature
        }),
        signal: controller.signal
      })

      if (!response.ok) {
        const body = await response.text()
        throw new Error(`LLM HTTP ${response.status}: ${body.slice(0, 200)}`)
      }

      const contentType = response.headers.get('content-type') ?? ''
      if (!contentType.includes('text/event-stream')) {
        const json = await response.json() as { choices?: Array<{ message?: { content?: string } }> }
        const content = json.choices?.[0]?.message?.content
        if (content) yield content
        return
      }

      const reader = response.body?.getReader()
      if (!reader) throw new Error('LLM response has no body')

      const decoder = new TextDecoder()
      let buffer = ''
      let finished = false
      const parseLine = (line: string): string | null => {
        const trimmed = line.trim()
        if (!trimmed.startsWith('data:')) return null
        const data = trimmed.slice(5).trim()
        if (!data || data === '[DONE]') return null
        try {
          const parsed = JSON.parse(data) as {
            choices?: Array<{
              delta?: { content?: string }
              message?: { content?: string }
            }>
          }
          return parsed.choices?.[0]?.delta?.content
            ?? parsed.choices?.[0]?.message?.content
            ?? null
        } catch {
          throw new Error('LLM 返回了无法解析的 SSE 数据')
        }
      }

      while (!finished) {
        const result = await reader.read()
        if (result.done) break
        buffer += decoder.decode(result.value, { stream: true })

        let newlineIndex = buffer.indexOf('\n')
        while (newlineIndex >= 0) {
          const line = buffer.slice(0, newlineIndex)
          buffer = buffer.slice(newlineIndex + 1)

          if (line.trim() === 'data: [DONE]') {
            finished = true
            break
          }
          const content = parseLine(line)
          if (content) yield content

          newlineIndex = buffer.indexOf('\n')
        }
      }
      if (!finished) {
        buffer += decoder.decode()
        for (const line of buffer.split('\n')) {
          const content = parseLine(line)
          if (content) yield content
        }
      }
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        if (timedOut) {
          throw new Error(`LLM request timed out after ${this.options.timeoutMs}ms`)
        }
        if (externalSignal?.aborted) throw new LLMRequestCancelledError()
      }
      throw error
    } finally {
      clearTimeout(timer)
      externalSignal?.removeEventListener('abort', cancel)
    }
  }
}
