import { CHARACTER_PERSONAS } from './characterPersonas'
import type { CharacterId, CharacterProfile } from './characterTypes'
import type { VoiceId } from './voice'

export type { CharacterId, CharacterProfile, RelationshipStage } from './characterTypes'
export type CharacterFamily = 'mutsumi' | 'anon' | 'sakiko'
export const CHARACTER_PROFILES = CHARACTER_PERSONAS

export function characterFamilyForModel(modelId: string): CharacterFamily {
  if (modelId.startsWith('037_')) return 'anon'
  if (modelId.startsWith('341_')) return 'sakiko'
  return 'mutsumi'
}

export const DEFAULT_VOICE_FOR_CHARACTER = Object.fromEntries(
  Object.entries(CHARACTER_PROFILES).map(([id, profile]) => [id, profile.defaultVoice])
) as Record<CharacterId, VoiceId>

export const CHARACTER_FOR_VOICE = Object.fromEntries(
  Object.values(CHARACTER_PROFILES).map((profile) => [profile.defaultVoice, profile.id])
) as Record<VoiceId, CharacterId>

export function characterForVoice(voiceId: VoiceId): CharacterId {
  return CHARACTER_FOR_VOICE[voiceId]
}

export function characterForModel(modelId: string): CharacterId {
  const family = characterFamilyForModel(modelId)
  if (family === 'anon') return 'anon'
  if (family === 'sakiko') return 'sakiko-white'
  return 'mutsumi'
}

export function profileForCharacter(characterId: CharacterId): CharacterProfile {
  return CHARACTER_PROFILES[characterId]
}
