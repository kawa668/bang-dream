import { describe, expect, it } from 'vitest'
import {
  createEmptyRelationshipFile,
  createEmptyRelationshipMemory,
  relationshipStageForTurns
} from '../../src/shared/relationshipMemory'

describe('relationship memory', () => {
  it('derives relationship stages from successful turn counts', () => {
    expect(relationshipStageForTurns(0)).toBe('initial')
    expect(relationshipStageForTurns(2)).toBe('initial')
    expect(relationshipStageForTurns(3)).toBe('familiar')
    expect(relationshipStageForTurns(11)).toBe('familiar')
    expect(relationshipStageForTurns(12)).toBe('close')
  })

  it('creates an empty character memory and memory file', () => {
    expect(createEmptyRelationshipMemory()).toEqual({
      completedTurns: 0,
      completedRequestIds: [],
      likes: [],
      dislikes: [],
      notes: [],
      updatedAt: 0
    })
    expect(createEmptyRelationshipFile()).toEqual({
      version: 1,
      characters: {}
    })
  })
})
