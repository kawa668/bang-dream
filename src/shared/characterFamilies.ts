import type { CharacterId } from './characterTypes'
import type { OutfitId } from './types'

export type CharacterFamily = 'mutsumi' | 'anon' | 'sakiko'

export const DEFAULT_MODEL_FOR_CHARACTER: Record<CharacterId, OutfitId> = {
  mutsumi: 'casual',
  anon: '037_casual-2023',
  'sakiko-white': '341_casual-2023',
  'sakiko-black': '341_casual-2023',
  mortis: '341_casual-2023'
}

export function characterFamilyForModel(modelId: string): CharacterFamily {
  if (modelId.startsWith('037_')) return 'anon'
  if (modelId.startsWith('341_')) return 'sakiko'
  return 'mutsumi'
}

export function characterFamilyForCharacter(characterId: CharacterId): CharacterFamily {
  if (characterId === 'anon') return 'anon'
  if (
    characterId === 'sakiko-white'
    || characterId === 'sakiko-black'
    || characterId === 'mortis'
  ) {
    return 'sakiko'
  }
  return 'mutsumi'
}
