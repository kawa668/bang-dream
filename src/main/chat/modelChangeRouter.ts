import { profileForCharacter } from '../../shared/characterProfiles'
import type { ModelSwitchResult } from '../../shared/chat'
import { createRequestId } from '../../shared/requestId'
import type { OutfitId } from '../../shared/types'
import type { ChatSessionController } from './chatSessionController'
import type { ConfigService } from '../config'

interface VoiceModelTracker {
  trackModel(id: OutfitId): void
}

export function trackInitialModel(
  id: OutfitId,
  voice: VoiceModelTracker | null
): void {
  voice?.trackModel(id)
}

export async function commitModelSwitch(
  requested: OutfitId,
  controller: Pick<ChatSessionController, 'switchToModel'>,
  configService: Pick<ConfigService, 'getCurrent'>,
  voice: VoiceModelTracker | null
): Promise<ModelSwitchResult> {
  const switched = await controller.switchToModel(
    requested,
    createRequestId('model-switch')
  )
  if (!switched) throw new Error('模型切换提交失败')

  const config = configService.getCurrent()
  const profile = profileForCharacter(config.currentCharacter)
  voice?.trackModel(config.currentModel)
  return {
    model: config.currentModel,
    characterId: profile.id,
    characterName: profile.name
  }
}
