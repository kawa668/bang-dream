import type { OutfitId } from '../../shared/types'
import type { ModelSwitchResult } from '../../shared/chat'
import { pickExpressionAction } from '../../shared/emotion'
import type { Emotion } from '../../shared/emotion'
import { Live2DRenderer } from './live2d'
import { ModelManager } from './modelManager'
import { clearLegacyModelPreference } from './modelPreference'
import { modelShortcutIndex } from './keyboardShortcuts'
import { ControlPanel } from './controlPanel'
import { ChatPanel } from './chatPanel'
import { VoicePanel } from './voicePanel'
import { SettingsPanel } from './settingsPanel'
import { CharacterPanel } from './characterPanel'
import { showFatalError } from './fatalError'
import './panel.css'

let manualActionUntil = 0
let currentVoiceUrl: string | null = null

async function main(): Promise<void> {
  clearLegacyModelPreference()
  const canvas = document.querySelector<HTMLCanvasElement>('#live2d-canvas')
  if (!canvas) throw new Error('canvas not found')

  const renderer = new Live2DRenderer(canvas)
  const modelManager = new ModelManager(renderer)
  const initialConfig = await window.api.getConfig()
  const modelInit = await modelManager.init(initialConfig?.currentModel ?? null, {
    characterId: initialConfig?.characterId ?? null,
    commit: (id) => window.api.commitModelSwitch(id)
  })

  const panelRoot = document.querySelector<HTMLElement>('#control-panel')
  const chatRoot = document.querySelector<HTMLElement>('#panel-chat')
  const voiceRoot = document.querySelector<HTMLElement>('#panel-voice')
  const settingsRoot = document.querySelector<HTMLElement>('#panel-ai')
  const characterRoot = document.querySelector<HTMLElement>('#panel-character')
  if (!panelRoot || !chatRoot || !voiceRoot || !settingsRoot || !characterRoot) {
    throw new Error('control panel root not found')
  }

  let chatPanel: ChatPanel | null = null
  const panel = new ControlPanel(panelRoot, {
    onClose: () => {
      chatPanel?.stopRecording()
      canvas.focus({ preventScroll: true })
    },
    onBoundsChange: (bounds) => window.api.reportPanelBounds(bounds)
  })
  const voicePanel = new VoicePanel(voiceRoot, {
    onSummaryChange: (summary) => panel.setVoiceSummary(summary)
  })
  chatPanel = new ChatPanel(chatRoot, {
    getCurrentModel: () => modelManager.getCurrent() ?? 'casual',
    isVoiceConversationEnabled: () => voicePanel.getConversationEnabled()
  })
  const chat = chatPanel
  const settingsPanel = new SettingsPanel(settingsRoot, {
    onCharacterNameChange: (name) => panel.setCharacterName(name)
  })
  const characterPanel = new CharacterPanel(characterRoot)

  canvas.addEventListener('contextmenu', (event) => {
    if (!renderer.hitTest(event.clientX, event.clientY)) return
    event.preventDefault()
    panel.open(
      { x: event.clientX, y: event.clientY },
      renderer.getModelBounds()
    )
  })

  setInterval(() => {
    if (Date.now() < manualActionUntil || panel.isOpen) return
    const action = renderer.playRandomMotion()
    if (action) window.api.reportStatus(`动作：${action}`)
  }, 15000)

  const localShortcutIds: OutfitId[] = ['casual', 'event', 'school_summer', 'school_winter']
  const applyModelUi = (id: OutfitId): void => {
    panel.setModelLabel(id)
    chat.setCurrentModel(id)
    void characterPanel.setCurrentModel(id).catch((error) => console.error(error))
  }
  const switchModel = (id: OutfitId): void => {
    void modelManager.switchModel(id, (requestedId) => (
      window.api.commitModelSwitch(requestedId)
    ))
      .then((outcome) => {
        if (outcome.status === 'committed') {
          applyModelUi(outcome.value.model)
          return
        }
        if (outcome.status === 'failed' && outcome.isLatest) {
          const message = outcome.error instanceof Error
            ? outcome.error.message
            : String(outcome.error)
          window.api.reportStatus(`模型切换失败，已保留原模型：${message}`)
        }
      })
      .catch((error) => console.error(error))
  }

  window.addEventListener('keydown', (event) => {
    const index = modelShortcutIndex(event.key, event.target as HTMLElement | null)
    if (index === null) return
    switchModel(localShortcutIds[index])
  })

  window.api.onModelSwitch((id) => {
    switchModel(id)
  })

  window.api.onActionPlay((action) => {
    manualActionUntil = Date.now() + 8000
    const played = renderer.playMotion(action)
    window.api.reportStatus(played ? `动作：${action}` : `当前模型没有动作：${action}`)
  })

  window.api.onAiExpression(({ emotion }) => {
    const action = pickExpressionAction(
      renderer.getAvailableActions(),
      emotion as Emotion
    )
    if (!action) return
    manualActionUntil = Date.now() + 8000
    renderer.playMotion(action)
    window.api.reportStatus(`情绪动作：${action}`)
  })

  window.api.onCharacterChanged((character) => {
    settingsPanel.setCharacterName(character.name)
  })

  window.api.onStatus((message) => {
    panel.setGlobalStatus(message)
  })

  const voiceAudio = document.querySelector<HTMLAudioElement>('#voice-audio')
  if (voiceAudio) {
    window.api.onVoicePlay(({ requestId, playbackId, audio }) => {
      if (currentVoiceUrl) URL.revokeObjectURL(currentVoiceUrl)
      const arrayBuffer = audio.buffer.slice(
        audio.byteOffset,
        audio.byteOffset + audio.byteLength
      ) as ArrayBuffer
      const blob = new Blob([arrayBuffer], { type: 'audio/wav' })
      currentVoiceUrl = URL.createObjectURL(blob)
      voiceAudio.src = currentVoiceUrl
      voiceAudio.onended = () => window.api.reportVoiceEnded(requestId, playbackId)
      voiceAudio.onerror = () => {
        window.api.reportVoiceError(requestId, playbackId, '音频播放失败')
      }
      void voiceAudio.play().catch((error) => {
        window.api.reportVoiceError(requestId, playbackId, String(error))
      })
    })

    window.api.onVoiceStop(() => {
      voiceAudio.pause()
      voiceAudio.currentTime = 0
      voiceAudio.onended = null
      voiceAudio.onerror = null
      if (currentVoiceUrl) {
        URL.revokeObjectURL(currentVoiceUrl)
        currentVoiceUrl = null
      }
    })
  }

  const initialModel = modelManager.getCurrent() ?? 'casual'
  panel.setModelLabel(initialModel)
  chat.setCurrentModel(initialModel)
  await characterPanel.waitUntilReady()
  await characterPanel.setCurrentModel(initialModel)
    .catch((error) => console.error(error))
  window.api.reportInitialModel(initialModel)
  window.api.reportRendererReady('随机动作模式')
  if (modelInit.fallbackFrom) {
    const committed = modelInit.commitResult as ModelSwitchResult | undefined
    if (committed) settingsPanel.setCharacterName(committed.characterName)
    window.api.reportStatus(`偏好模型加载失败，已回退为 ${modelInit.model}`)
  }
}

main().catch(showFatalError)
