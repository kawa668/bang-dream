import { describe, expect, it } from 'vitest'
import { validateLLMSettingsSave } from '../../src/main/configValidation'

const valid = {
  baseUrl: 'https://relay.example.com/v1',
  apiKey: '',
  model: 'deepseek-v4-flash',
  temperature: 0.8,
  timeoutMs: 30000,
  maxHistory: 20
}

describe('validateLLMSettingsSave', () => {
  it('accepts valid settings', () => {
    expect(validateLLMSettingsSave(valid)).toEqual(valid)
  })

  it.each([
    [{ ...valid, temperature: -1 }, 'temperature'],
    [{ ...valid, temperature: 3 }, 'temperature'],
    [{ ...valid, timeoutMs: 0 }, 'timeoutMs'],
    [{ ...valid, timeoutMs: 2_147_483_648 }, 'timeoutMs'],
    [{ ...valid, timeoutMs: Number.MAX_SAFE_INTEGER + 1 }, 'timeoutMs'],
    [{ ...valid, maxHistory: 0 }, 'maxHistory'],
    [{ ...valid, maxHistory: 1.5 }, 'maxHistory'],
    [{ ...valid, maxHistory: Number.MAX_SAFE_INTEGER + 1 }, 'maxHistory'],
    [{ ...valid, baseUrl: `https://example.com/${'x'.repeat(2048)}` }, 'baseUrl'],
    [{ ...valid, model: 'x'.repeat(257) }, 'model'],
    [{ ...valid, apiKey: 'x'.repeat(8193) }, 'apiKey'],
    [{ ...valid, baseUrl: 'not-a-url' }, 'baseUrl']
  ])('rejects invalid settings: %j', (value, field) => {
    expect(() => validateLLMSettingsSave(value)).toThrow(field)
  })
})
