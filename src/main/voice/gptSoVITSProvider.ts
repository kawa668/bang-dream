import type { TextToSpeechProvider, VoiceProfile } from './interfaces'

export interface GPTSoVITSProviderOptions {
  endpoint: string
  fetchImpl?: typeof fetch
  probeTimeoutMs?: number
  requestTimeoutMs?: number
  controlTimeoutMs?: number
}

export class GPTSoVITSProvider implements TextToSpeechProvider {
  private readonly endpoint: string
  private readonly fetchImpl: typeof fetch
  private readonly probeTimeoutMs: number
  private readonly requestTimeoutMs: number
  private readonly controlTimeoutMs: number

  constructor(options: GPTSoVITSProviderOptions) {
    this.endpoint = options.endpoint.replace(/\/+$/, '')
    this.fetchImpl = options.fetchImpl ?? fetch
    this.probeTimeoutMs = options.probeTimeoutMs ?? 5000
    this.requestTimeoutMs = options.requestTimeoutMs ?? 120000
    this.controlTimeoutMs = options.controlTimeoutMs ?? 5000
  }

  async probeReady(): Promise<boolean> {
    const url = `${this.endpoint}/tts?text_lang=auto&prompt_lang=ja`
    let response: Response
    try {
      response = await this.fetchImpl(url, {
        signal: this.requestSignal(this.probeTimeoutMs)
      })
    } catch {
      return false
    }
    try {
      const text = await response.text()
      const json = JSON.parse(text) as { message?: string }
      return typeof json.message === 'string'
        && json.message.includes('ref_audio_path is required')
    } catch {
      return false
    }
  }

  async loadVoice(profile: VoiceProfile): Promise<void> {
    await this.getCommand('/set_gpt_weights', { weights_path: profile.gptWeightsPath })
    await this.getCommand('/set_sovits_weights', { weights_path: profile.sovitsWeightsPath })
  }

  async synthesize(profile: VoiceProfile, text: string): Promise<Uint8Array> {
    const response = await this.fetchImpl(`${this.endpoint}/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        text_lang: 'auto',
        ref_audio_path: profile.referenceAudioPath,
        prompt_text: profile.promptText,
        prompt_lang: profile.promptLang,
        media_type: 'wav',
        streaming_mode: 0
      }),
      signal: this.requestSignal(this.requestTimeoutMs)
    })
    if (!response.ok) {
      const body = await response.text()
      throw new Error(`语音合成失败 HTTP ${response.status}: ${body.slice(0, 200)}`)
    }
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes.byteLength === 0) throw new Error('语音服务返回空音频')
    return bytes
  }

  async requestExit(): Promise<void> {
    try {
      await this.fetchImpl(`${this.endpoint}/control?command=exit`, {
        signal: this.requestSignal(this.controlTimeoutMs)
      })
    } catch {
      // 服务已退出时忽略连接错误
    }
  }

  private async getCommand(
    path: string,
    params: Record<string, string>
  ): Promise<void> {
    const query = new URLSearchParams(params).toString()
    const response = await this.fetchImpl(`${this.endpoint}${path}?${query}`, {
      signal: this.requestSignal(this.controlTimeoutMs)
    })
    if (!response.ok) {
      const body = await response.text()
      throw new Error(`语音服务切换失败 HTTP ${response.status}: ${body.slice(0, 200)}`)
    }
  }

  private requestSignal(timeoutMs: number): AbortSignal {
    return AbortSignal.timeout(timeoutMs)
  }
}
