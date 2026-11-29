import type { LLMSettingsSave } from '../shared/chat'

export function validateLLMSettingsSave(value: unknown): LLMSettingsSave {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('配置格式无效')
  }
  const source = value as Record<string, unknown>
  if (typeof source.baseUrl !== 'string') throw new Error('baseUrl 无效')
  if (typeof source.model !== 'string') throw new Error('model 无效')
  if (source.apiKey !== undefined && typeof source.apiKey !== 'string') {
    throw new Error('apiKey 无效')
  }

  const baseUrl = source.baseUrl.trim()
  const model = source.model.trim()
  const apiKey = source.apiKey ?? ''
  const temperature = source.temperature
  const timeoutMs = source.timeoutMs
  const maxHistory = source.maxHistory

  let parsedUrl: URL
  try {
    parsedUrl = new URL(baseUrl)
  } catch {
    throw new Error('baseUrl 无效')
  }
  if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
    throw new Error('baseUrl 协议无效')
  }
  if (!model) throw new Error('model 不能为空')
  if (
    typeof temperature !== 'number'
    || !Number.isFinite(temperature)
    || temperature < 0
    || temperature > 2
  ) {
    throw new Error('temperature 必须在 0 到 2 之间')
  }
  if (
    typeof timeoutMs !== 'number'
    || !Number.isInteger(timeoutMs)
    || timeoutMs < 1000
  ) {
    throw new Error('timeoutMs 必须是不小于 1000 的整数')
  }
  if (
    typeof maxHistory !== 'number'
    || !Number.isInteger(maxHistory)
    || maxHistory < 1
  ) {
    throw new Error('maxHistory 必须是不小于 1 的整数')
  }

  return { baseUrl, apiKey, model, temperature, timeoutMs, maxHistory }
}

export function normalizePositiveInteger(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0
    ? value
    : fallback
}
