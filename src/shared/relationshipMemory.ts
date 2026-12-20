import type { CharacterId, RelationshipStage } from './characterTypes'

export const COMPLETED_REQUEST_ID_LIMIT = 128

export interface CharacterRelationshipMemory {
  completedTurns: number
  completedRequestIds: string[]
  preferredName?: string
  likes: string[]
  dislikes: string[]
  notes: string[]
  updatedAt: number
}

export interface RelationshipMemoryFile {
  version: 1
  characters: Partial<Record<CharacterId, CharacterRelationshipMemory>>
}

export function createEmptyRelationshipMemory(): CharacterRelationshipMemory {
  return {
    completedTurns: 0,
    completedRequestIds: [],
    likes: [],
    dislikes: [],
    notes: [],
    updatedAt: 0
  }
}

export function createEmptyRelationshipFile(): RelationshipMemoryFile {
  return { version: 1, characters: {} }
}

export function relationshipStageForTurns(turns: number): RelationshipStage {
  if (turns >= 12) return 'close'
  if (turns >= 3) return 'familiar'
  return 'initial'
}
