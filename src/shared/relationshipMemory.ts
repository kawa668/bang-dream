import type { CharacterId, RelationshipStage } from './characterTypes'

export interface CharacterRelationshipMemory {
  completedTurns: number
  lastCompletedRequestId?: string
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
