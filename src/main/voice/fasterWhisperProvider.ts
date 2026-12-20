import type { SpeechToTextProvider } from './interfaces'

export interface FasterWhisperProviderOptions {
  endpoint: string
  fetchImpl?: typeof fetch
  probeTimeoutMs?: number
  controlTimeoutMs?: number
}

export class FasterWhisperProvider implements SpeechToTextProvider {
  private readonly endpoint: string
  private readonly fetchImpl: typeof fetch
  private readonly probeTimeoutMs: number
  private readonly controlTimeoutMs: number

  constructor(options: FasterWhisperProviderOptions) {
    this.endpoint = options.endpoint.replace(/\/+$/, '')
    this.fetchImpl = options.fetchImpl ?? fetch
    this.probeTimeoutMs = options.probeTimeoutMs ?? 5000
    this.controlTimeoutMs = options.controlTimeoutMs ?? 5000
  }

  async probeReady(): Promise<boolean> {
    try {
      const response = await this.fetchImpl(`${this.endpoint}/health`, {
        signal: AbortSignal.timeout(this.probeTimeoutMs)
      })
      if (!response.ok) return false
      const json = await response.json() as { ok?: boolean }
      return json.ok === true
    } catch {
      return false
    }
  }

  async transcribe(
    audio: Uint8Array,
    language = 'auto',
    signal?: AbortSignal
  ): Promise<string> {
    const form = new FormData()
    const arrayBuffer = audio.buffer.slice(
      audio.byteOffset,
      audio.byteOffset + audio.byteLength
    ) as ArrayBuffer
    form.append('file', new Blob([arrayBuffer], { type: 'audio/webm' }), 'audio.webm')
    form.append('language', language)
    const response = await this.fetchImpl(`${this.endpoint}/transcribe`, {
      method: 'POST',
      body: form,
      signal
    })
    if (!response.ok) {
      const body = await response.text()
      throw new Error(`语音识别失败 HTTP ${response.status}: ${body.slice(0, 200)}`)
    }
    const json = await response.json() as { text?: string }
    return json.text ?? ''
  }

  async requestExit(): Promise<void> {
    try {
      await this.fetchImpl(`${this.endpoint}/control?command=exit`, {
        signal: AbortSignal.timeout(this.controlTimeoutMs)
      })
    } catch {
      // 服务已退出时忽略连接错误
    }
  }
}
