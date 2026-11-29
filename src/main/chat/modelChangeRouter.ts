import type { ChatSessionController } from './chatSessionController'
import type { OutfitId } from '../../shared/types'
import { createRequestId } from '../../shared/requestId'

interface VoiceModelTracker {
  trackModel(id: OutfitId): void
}

export async function handleModelReport(
  payload: { id: OutfitId; initial?: boolean },
  controller: Pick<ChatSessionController, 'switchToModel'>,
  voice: VoiceModelTracker
): Promise<boolean> {
  if (payload.initial) {
    voice.trackModel(payload.id)
    return true
  }
  const switched = await controller.switchToModel(
    payload.id,
    createRequestId('model-change')
  )
  if (switched) voice.trackModel(payload.id)
  return switched
}
