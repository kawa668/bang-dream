// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { SettingsPanel } from '../../src/renderer/src/settingsPanel'
import type { LLMSettingsView } from '../../src/shared/chat'

const mortisView: LLMSettingsView = {
  baseUrl: 'http://127.0.0.1:8000/v1',
  model: 'test-model',
  characterId: 'mortis',
  characterName: '墨提斯',
  currentModel: '341_casual-2023',
  temperature: 0.8,
  timeoutMs: 30000,
  maxHistory: 20,
  hasApiKey: false
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('SettingsPanel', () => {
  it('restores the persisted character in the AI view and panel title', async () => {
    vi.stubGlobal('api', {
      getConfig: vi.fn().mockResolvedValue(mortisView)
    })
    const root = document.createElement('section')
    const title = document.createElement('span')

    new SettingsPanel(root, {
      onCharacterNameChange: (name) => {
        title.textContent = name
      }
    })

    await vi.waitFor(() => {
      expect(root.querySelector('#llm-current-character')?.textContent)
        .toBe('当前角色：墨提斯')
      expect(title.textContent).toBe('墨提斯')
    })
  })

  it('does not let a late startup config overwrite a newer character event', async () => {
    let resolveConfig!: (view: LLMSettingsView) => void
    vi.stubGlobal('api', {
      getConfig: vi.fn(() => new Promise<LLMSettingsView>((resolve) => {
        resolveConfig = resolve
      }))
    })
    const root = document.createElement('section')
    const title = document.createElement('span')
    const panel = new SettingsPanel(root, {
      onCharacterNameChange: (name) => {
        title.textContent = name
      }
    })

    panel.setCharacterName('千早爱音')
    resolveConfig(mortisView)

    await vi.waitFor(() => {
      expect(root.querySelector('#llm-base-url')).toHaveProperty(
        'value',
        mortisView.baseUrl
      )
    })
    expect(root.querySelector('#llm-current-character')?.textContent)
      .toBe('当前角色：千早爱音')
    expect(title.textContent).toBe('千早爱音')
  })

  it('explains when changing Base URL cleared the previous API key', async () => {
    const saveConfig = vi.fn().mockResolvedValue({
      ...mortisView,
      baseUrl: 'https://new-relay.example.net/v1',
      hasApiKey: false
    })
    vi.stubGlobal('api', {
      getConfig: vi.fn().mockResolvedValue({ ...mortisView, hasApiKey: true }),
      saveConfig
    })
    const root = document.createElement('section')
    const title = document.createElement('span')
    new SettingsPanel(root, {
      onCharacterNameChange: (name) => {
        title.textContent = name
      }
    })

    await vi.waitFor(() => {
      expect(root.querySelector('#config-status')?.textContent)
        .toBe('API Key 已保存')
    })
    const baseUrl = root.querySelector<HTMLInputElement>('#llm-base-url')!
    baseUrl.value = 'https://new-relay.example.net/v1'
    root.querySelector<HTMLButtonElement>('#config-save')!.click()

    await vi.waitFor(() => {
      expect(root.querySelector('#config-status')?.textContent)
        .toBe('设置已保存；Base URL 已变更，请重新输入 API Key')
    })
    expect(saveConfig).toHaveBeenCalledWith(expect.objectContaining({
      baseUrl: 'https://new-relay.example.net/v1',
      apiKey: ''
    }))
  })
})
