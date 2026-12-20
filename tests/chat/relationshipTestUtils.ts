import type {
  RelationshipCommitInput,
  RelationshipMemoryStorage
} from '../../src/main/chat/relationshipMemoryStore'
import { mergeRelationshipCandidate } from '../../src/main/chat/relationshipExtraction'
import type { CharacterId } from '../../src/shared/characterTypes'
import {
  createEmptyRelationshipFile,
  createEmptyRelationshipMemory,
  type CharacterRelationshipMemory,
  type RelationshipMemoryFile
} from '../../src/shared/relationshipMemory'

export class InMemoryRelationshipStore implements RelationshipMemoryStorage {
  private file: RelationshipMemoryFile = createEmptyRelationshipFile()

  snapshot(characterId: CharacterId): CharacterRelationshipMemory {
    return structuredClone(
      this.file.characters[characterId] ?? createEmptyRelationshipMemory()
    )
  }

  async commit(input: RelationshipCommitInput): Promise<boolean> {
    if (input.canCommit && !input.canCommit()) return false
    const previous = this.snapshot(input.characterId)
    if (previous.completedRequestIds.includes(input.requestId)) return false
    const next = mergeRelationshipCandidate(
      previous, input.candidate, input.requestId, Date.now()
    )
    this.file.characters[input.characterId] = next
    return true
  }
}
