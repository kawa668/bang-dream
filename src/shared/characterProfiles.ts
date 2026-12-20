import { CHARACTER_PERSONAS } from './characterPersonas'
import type { CharacterId, CharacterProfile } from './characterTypes'
import type { VoiceId } from './voice'
import {
  characterFamilyForCharacter,
  characterFamilyForModel
} from './characterFamilies'

export type { CharacterId, CharacterProfile, RelationshipStage } from './characterTypes'
export {
  DEFAULT_MODEL_FOR_CHARACTER,
  characterFamilyForCharacter,
  characterFamilyForModel
} from './characterFamilies'
export type { CharacterFamily } from './characterFamilies'
export const CHARACTER_PROFILES = CHARACTER_PERSONAS

export const DEFAULT_VOICE_FOR_CHARACTER = Object.fromEntries(
  Object.entries(CHARACTER_PROFILES).map(([id, profile]) => [id, profile.defaultVoice])
) as Record<CharacterId, VoiceId>

export const CHARACTER_FOR_VOICE = Object.fromEntries(
  Object.values(CHARACTER_PROFILES).map((profile) => [profile.defaultVoice, profile.id])
) as Record<VoiceId, CharacterId>

export function characterForVoice(voiceId: VoiceId): CharacterId {
  return CHARACTER_FOR_VOICE[voiceId]
}

export function characterForModel(
  modelId: string,
  currentCharacter?: CharacterId
): CharacterId {
  const family = characterFamilyForModel(modelId)
  if (family === 'anon') return 'anon'
  if (family === 'sakiko') {
    return currentCharacter && characterFamilyForCharacter(currentCharacter) === 'sakiko'
      ? currentCharacter
      : 'sakiko-white'
  }
  return 'mutsumi'
}

export function profileForCharacter(characterId: CharacterId): CharacterProfile {
  return CHARACTER_PROFILES[characterId]
}
